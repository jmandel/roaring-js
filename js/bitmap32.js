"use strict";

/**
 * `RoaringBitmap32` implementation on Design 3 (Hybrid Memory Architecture):
 * - Flat (`cell.handle === 0`): V8-owned portable `Uint8Array` (GC-managed, zero Wasm heap).
 *   Point queries (`has`, `rank`, `select`, `minimum`, `maximum`, `size`, `rangeUint32Array`,
 *   `hasRange`, `rangeCardinality`, `intersectsWithRange`, `statistics`, chunked iteration,
 *   and portable `serialize`) execute directly in JS with zero Wasm boundary crossings.
 * - Handle (`cell.handle !== 0`): Lazily promoted to a Wasm slab handle on first mutation,
 *   registered in a `FinalizationRegistry` keyed on the shared backing cell, and freed
 *   immediately on `clear()` / `dispose()` / `freeze()`.
 * - Live readonly views (`asReadonlyView()` / `new RoaringBitmap32(src, "readonly")`) share
 *   `src[SYM_CELL]` so mutations to `src` are reflected immediately while mutations on the view throw.
 */

const {
  getWasm,
  getU8,
  getU32,
  getF64,
  writeScratchIn,
  writeScratchInPair,
  writeScratchInU32,
  copyBytesFast,
  readOutCopy,
  isInitialized,
} = require("./wasm-loader");

const {
  EMPTY_PORTABLE,
  isStrictUint32,
  portableSize,
  portableHas,
  portableMinimum,
  portableMaximum,
  portableRank,
  portableSelect,
  portableRangeUint32,
  portableToUint32Reversed,
  portableCreateChunkState,
  portableReadChunk,
  portableHasRange,
  portableRangeCardinality,
  portableIntersectsWithRange,
  portableStatistics,
  portableIntersects,
  portableIsSubset,
  portableIsEqual,
} = require("./portable-js");

const {
  validatePortableHeaderFast,
  parseFrozenCroaringMeta,
  frozenSize,
  frozenHas,
  frozenMinimum,
  frozenMaximum,
  frozenRank,
  frozenSelect,
  frozenRangeUint32,
  frozenToUint32Reversed,
  frozenCreateChunkState,
  frozenReadChunk,
  frozenHasRange,
  frozenRangeCardinality,
  frozenIntersectsWithRange,
  frozenStatistics,
  validateFrozenPortable,
  validateFrozenCroaring,
} = require("./frozen-js");

const {
  SerializationFormat,
  FileSerializationFormat,
  DeserializationFormat,
  FileDeserializationFormat,
  FrozenViewFormat,
  hasBuffer,
  isArrayBuffer,
  isSharedArrayBuffer,
  isValidSerializeOutputBuffer,
  toUint8Array,
  wrapOutputSlice,
  allocOutputBuffer,
  isBufferAligned,
  serializeUint32Array,
  deserializeUint32Array,
  serializeTextFormat,
  deserializeTextFormat,
  isTextFormat,
  tryParseFormat,
  parseFormatAndBufferArgs,
} = require("./formats");

const { createIteratorClasses } = require("./iterators");

const UINT32_MAX = 0xffffffff;
const UINT32_SPAN = 4294967296;
const MAX_STRING_LEN = 536870880;
const FROZEN_ERROR_MSG = "This bitmap is frozen and cannot be modified";

const SYM_CELL = Symbol("roaring.cell");
const SYM_FROZEN = Symbol("roaring.frozen");
const SYM_VIEW = Symbol("roaring.readonlyView");

const DESC_SIZE = {
  get() {
    return cellSize(this[SYM_CELL]);
  },
  enumerable: true,
  configurable: true,
};
const DESC_IS_EMPTY = {
  get() {
    return cellSize(this[SYM_CELL]) === 0;
  },
  enumerable: true,
  configurable: true,
};
const DESC_IS_FROZEN = {
  get() {
    return this[SYM_FROZEN] !== 0;
  },
  enumerable: true,
  configurable: true,
};

function defineOwnBitmapProps(bm) {
  Object.defineProperty(bm, "size", DESC_SIZE);
  Object.defineProperty(bm, "isEmpty", DESC_IS_EMPTY);
  Object.defineProperty(bm, "isFrozen", DESC_IS_FROZEN);
}

// FinalizationRegistry freeing Wasm slab handles when a backing cell becomes unreachable.
const handleRegistry = new FinalizationRegistry((handle) => {
  if (isInitialized()) {
    getWasm().handle_free(handle);
  }
});

// Track live non-readonly-view instances for RoaringBitmap32.getInstancesCount().
let _instancesCount = 0;
const instanceRegistry = new FinalizationRegistry(() => {
  _instancesCount--;
});

function createCell(flat, size, frozenCroaring = null, frozenMeta = null) {
  return {
    handle: 0,
    flat,
    frozenCroaring,
    frozenMeta,
    size,
    version: 0,
    mutCount: 0,
  };
}

function registerInstance(inst) {
  _instancesCount++;
  instanceRegistry.register(inst, 1);
}

function checkNotFrozen(bm) {
  if (bm[SYM_FROZEN] !== 0) {
    throw new Error(FROZEN_ERROR_MSG);
  }
}

function checkNotFrozenHard(bm) {
  if (bm[SYM_FROZEN] === -2 || bm[SYM_FROZEN] > 0) {
    throw new Error(FROZEN_ERROR_MSG);
  }
}

function beginTempFreeze(bm) {
  if (bm[SYM_FROZEN] >= 0) {
    bm[SYM_FROZEN]++;
    return true;
  }
  return false;
}

function endTempFreeze(bm, acquired) {
  if (acquired && bm[SYM_FROZEN] > 0) {
    bm[SYM_FROZEN]--;
  }
}

/**
 * Permissive Path B coercion (`v8ValueToUint32Fast` in native roaring-node.cpp).
 * Returns uint32 in `0..=0xFFFFFFFF`, or `-1` if rejected.
 * Throws `TypeError` on `Symbol` or `BigInt` (via unary `+`, matching V8 `ToNumber`).
 */
function toUint32Fast(val) {
  if (typeof val === "number") {
    if ((val >>> 0) === val) return val === 0 ? 0 : val;
    if (!(val > -1 && val < UINT32_SPAN)) return -1;
    const t = Math.trunc(val);
    return t === 0 ? 0 : t;
  }
  if (val === null || val === undefined) return -1;
  const num = +val; // Throws TypeError on Symbol and BigInt
  if (!(num > -1 && num < UINT32_SPAN)) return -1;
  const t = Math.trunc(num);
  return t === 0 ? 0 : t;
}

/**
 * Matches V8 `IntegerValue(context)` for `indexOf` / `lastIndexOf` `fromIndex`.
 */
function toV8Integer(val) {
  const n = +val; // Throws TypeError on Symbol and BigInt
  if (Number.isNaN(n) || n === 0) return 0;
  if (!Number.isFinite(n)) return n;
  return Math.trunc(n);
}

/**
 * Matches `getRangeOperationParameters` in native `roaring-node.cpp`.
 * Returns `[min, max]` half-open integers in `[0, 2^32]`, or `null` if empty/invalid.
 */
function parseRangeParams(arg0, arg1) {
  let min;
  if (arg0 === undefined) {
    min = 0;
  } else if (typeof arg0 === "number") {
    min = arg0;
  } else {
    return null;
  }

  let max;
  if (arg1 === undefined) {
    max = UINT32_SPAN;
  } else if (typeof arg1 === "number") {
    max = arg1;
  } else {
    return null;
  }

  if (Number.isNaN(min) || Number.isNaN(max) || min > UINT32_MAX || max <= 0) {
    return null;
  }
  if (min < 0) min = 0;
  min = Math.ceil(min);
  max = Math.ceil(max);
  if (max > UINT32_SPAN) max = UINT32_SPAN;
  if (!(min < UINT32_SPAN && min < max)) return null;
  return [min, max];
}

function clampNonNegInt(val, fallback) {
  if (typeof val !== "number" || Number.isNaN(val)) return fallback;
  if (val <= 0) return 0;
  if (val >= UINT32_SPAN) return UINT32_SPAN;
  return Math.floor(val);
}

function parseRangeU32LimitOrOffset(val, name) {
  if (typeof val !== "number" || Number.isNaN(val)) {
    throw new Error(`RoaringBitmap32::rangeUint32Array - ${name} argument must be a valid integer`);
  }
  if (val <= 0) return 0;
  if (val >= UINT32_SPAN) return UINT32_SPAN;
  return Math.floor(val);
}

function extractU32OutputBuffer(out, methodName) {
  if (out instanceof Uint32Array) {
    return { output: out, view: out, isU32: true };
  }
  if (out instanceof Int32Array) {
    return {
      output: out,
      view: new Uint32Array(out.buffer, out.byteOffset, out.length),
      isU32: false,
    };
  }
  if (isArrayBuffer(out) || isSharedArrayBuffer(out)) {
    return {
      output: out,
      view: new Uint32Array(out, 0, out.byteLength >>> 2),
      isU32: false,
    };
  }
  throw new Error(
    `RoaringBitmap32::${methodName} - ${methodName === "rangeUint32Array" ? "output " : ""}argument must be a UInt32Array, Int32Array or ArrayBuffer`,
  );
}

function finalizeU32Output(info, written) {
  if (info.isU32 && info.output.length === written) {
    return info.output;
  }
  return new Uint32Array(info.view.buffer, info.view.byteOffset, written);
}

/**
 * Normalizes an accepted JS bulk input (`Uint32Array`, `Int32Array`, `ArrayBuffer`,
 * `SharedArrayBuffer`, `Array`, or iterable/array-like via `Uint32Array.from`) WITHOUT touching
 * Wasm scratch buffers (so callers can safely promote handles before writing to `scratch_in`).
 */
function normalizeBulkU32(values, allowArrayBuffer) {
  if (values instanceof Uint32Array || values instanceof Int32Array || Array.isArray(values)) {
    return values;
  }
  if (allowArrayBuffer && (isArrayBuffer(values) || isSharedArrayBuffer(values))) {
    const count = values.byteLength >>> 2;
    return count === 0 ? null : new Uint32Array(values, 0, count);
  }
  return Uint32Array.from(values);
}

function buildFlatFromBulkU32(values, allowArrayBuffer) {
  const arr = normalizeBulkU32(values, allowArrayBuffer);
  if (arr === null || arr.length === 0) {
    return { flat: EMPTY_PORTABLE, size: 0 };
  }
  const ptr = writeScratchInU32(arr);
  const w = getWasm();
  const outLen = w.flat_from_unsorted_u32(ptr, arr.length) >>> 0;
  return { flat: readOutCopy(outLen), size: -1 };
}

function promoteCellToHandle(cell) {
  if (cell.handle !== 0) return cell.handle;
  const w = getWasm();
  const flat = cell.flat;
  let h;
  if (flat === EMPTY_PORTABLE || flat.byteLength === 8) {
    h = w.handle_new() >>> 0;
  } else {
    const ptr = writeScratchIn(flat);
    h = w.handle_from_flat(ptr, flat.byteLength) >>> 0;
    if (h === 0) {
      throw new Error("RoaringBitmap32 internal error: failed to promote flat bitmap to handle");
    }
  }
  cell.handle = h;
  cell.flat = null;
  cell.size = -1;
  handleRegistry.register(cell, h, cell);
  return h;
}

function freeCellHandleToFlat(cell, flat, size, frozenCroaring = null, frozenMeta = null) {
  if (cell.handle !== 0) {
    handleRegistry.unregister(cell);
    getWasm().handle_free(cell.handle);
    cell.handle = 0;
  }
  cell.flat = flat;
  cell.frozenCroaring = frozenCroaring;
  cell.frozenMeta = frozenMeta;
  cell.size = size;
  cell.mutCount = 0;
}

function cellSize(cell) {
  if (cell.handle !== 0) {
    return getWasm().handle_size(cell.handle);
  }
  if (cell.size < 0) {
    if (cell.frozenCroaring !== null) {
      cell.size = frozenSize(cell.frozenCroaring, cell.frozenMeta);
    } else {
      cell.size = portableSize(cell.flat);
    }
  }
  return cell.size;
}

function cellCopyToFlat(cell) {
  if (cell.handle !== 0) {
    const w = getWasm();
    const sz = w.handle_size(cell.handle);
    const outLen = w.handle_to_flat(cell.handle) >>> 0;
    return { flat: readOutCopy(outLen), size: sz };
  }
  if (cell.frozenCroaring !== null) {
    if (cell.frozenMeta.numC === 0) {
      return { flat: EMPTY_PORTABLE, size: 0 };
    }
    const fc = cell.frozenCroaring;
    const ptr = writeScratchIn(fc);
    const outLen = getWasm().mixed_serialize(0, 2, ptr, fc.byteLength) >>> 0;
    return { flat: readOutCopy(outLen), size: cell.size };
  }
  const f = cell.flat;
  if (f === EMPTY_PORTABLE) {
    return { flat: EMPTY_PORTABLE, size: cell.size };
  }
  return {
    flat: copyBytesFast(f),
    size: cell.size,
  };
}

/**
 * Prepares two bitmap operands (each Flat=0, Handle=1, or FrozenCroaring=2) for a mixed Wasm binary call.
 * Uses a single `scratch_in` allocation when neither operand is a Handle.
 */
function prepareMixedPair(cellA, cellB) {
  const kindA = cellA.handle !== 0 ? 1 : cellA.frozenCroaring !== null ? 2 : 0;
  const kindB = cellB.handle !== 0 ? 1 : cellB.frozenCroaring !== null ? 2 : 0;
  if (kindA === 1 && kindB === 1) {
    return [1, cellA.handle, 0, 1, cellB.handle, 0];
  }
  if (kindA !== 1 && kindB !== 1) {
    const ba = kindA === 2 ? cellA.frozenCroaring : cellA.flat;
    const bb = kindB === 2 ? cellB.frozenCroaring : cellB.flat;
    const ptrA = writeScratchInPair(ba, bb);
    return [kindA, ptrA, ba.byteLength, kindB, ptrA + ba.byteLength, bb.byteLength];
  }
  if (kindA !== 1) {
    const ba = kindA === 2 ? cellA.frozenCroaring : cellA.flat;
    const ptrA = writeScratchIn(ba);
    return [kindA, ptrA, ba.byteLength, 1, cellB.handle, 0];
  }
  const bb = kindB === 2 ? cellB.frozenCroaring : cellB.flat;
  const ptrB = writeScratchIn(bb);
  return [1, cellA.handle, 0, kindB, ptrB, bb.byteLength];
}

function createFromCell(cell, frozenState) {
  const bm = Object.create(RoaringBitmap32.prototype);
  bm[SYM_CELL] = cell;
  bm[SYM_FROZEN] = frozenState;
  bm[SYM_VIEW] = null;
  defineOwnBitmapProps(bm);
  registerInstance(bm);
  return bm;
}

function createFromFlat(flat, size) {
  return createFromCell(createCell(flat, size, null, null), 0);
}

function runMixedBinaryToFlat(opCode, a, b) {
  const w = getWasm();
  const [aKind, a1, a2, bKind, b1, b2] = prepareMixedPair(a[SYM_CELL], b[SYM_CELL]);
  const outLen = w.mixed_op_to_flat(opCode, aKind, a1, a2, bKind, b1, b2) >>> 0;
  return createFromFlat(readOutCopy(outLen), -1);
}

const MANY_BATCH_BYTES = 4 * 1024 * 1024;
const MANY_BATCH_COUNT = 65536;

function isCellEmptyFast(cell) {
  if (cell.size === 0) return true;
  if (cell.handle === 0 && cell.frozenCroaring === null) {
    const f = cell.flat;
    return f === EMPTY_PORTABLE || (f.byteLength === 8 && f[4] === 0 && f[5] === 0 && f[6] === 0 && f[7] === 0);
  }
  return false;
}

function runMixedManyCells(isXor, cells, start, end, totalBytes) {
  const count = end - start;
  const w = getWasm();
  // Allocate BOTH non-aliasing scratch buffers before grabbing typed array views.
  const dataPtr = totalBytes > 0 ? (w.scratch_in_ptr(totalBytes) >>> 0) : 0;
  const descPtr = w.scratch_in2_ptr(count * 12) >>> 0;
  const u8 = getU8();
  const u32 = getU32();
  const descBase = descPtr >>> 2;
  let curData = dataPtr;

  for (let i = 0; i < count; i++) {
    const cell = cells[start + i];
    const off = descBase + i * 3;
    if (cell.handle !== 0) {
      u32[off] = 1;
      u32[off + 1] = cell.handle;
      u32[off + 2] = 0;
    } else if (cell.frozenCroaring !== null) {
      const fc = cell.frozenCroaring;
      const len = fc.byteLength;
      u8.set(fc, curData);
      u32[off] = 2;
      u32[off + 1] = curData;
      u32[off + 2] = len;
      curData += len;
    } else {
      const flat = cell.flat;
      const len = flat.byteLength;
      u8.set(flat, curData);
      u32[off] = 0;
      u32[off + 1] = curData;
      u32[off + 2] = len;
      curData += len;
    }
  }

  const outLen = (isXor ? w.xor_many_mixed(descPtr, count) : w.or_many_descs(descPtr, count)) >>> 0;
  return readOutCopy(outLen);
}

function runMixedMany(isXor, args) {
  const list = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
  const count = list.length;
  if (count === 0) return new RoaringBitmap32();
  if (count === 1) return new RoaringBitmap32(list[0]);

  const errMsg = isXor
    ? "RoaringBitmap32::xorMany accepts only RoaringBitmap32 instances"
    : "RoaringBitmap32::orMany accepts only RoaringBitmap32 instances";

  const activeCells = [];
  let totalBytes = 0;
  for (let i = 0; i < count; i++) {
    const bm = list[i];
    if (!(bm instanceof RoaringBitmap32)) {
      throw new TypeError(errMsg);
    }
    const cell = bm[SYM_CELL];
    // For orMany, empty inputs are a strict identity in CRoaring's min-heap; skip them completely.
    // For xorMany, preserve indices 0 and 1 so container_lazy_xor(x[0], x[1]) matches CRoaring.
    if ((!isXor || i >= 2) && isCellEmptyFast(cell)) {
      continue;
    }
    activeCells.push(cell);
    if (cell.handle === 0) {
      totalBytes += (cell.frozenCroaring !== null ? cell.frozenCroaring : cell.flat).byteLength;
    }
  }

  const activeCount = activeCells.length;
  if (activeCount === 0) return new RoaringBitmap32();
  if (activeCount === 1) {
    const cloned = cellCopyToFlat(activeCells[0]);
    return createFromFlat(cloned.flat, cloned.size);
  }

  // Fast single-call path when total flat payload fits inside the bounded scratch budget.
  if (totalBytes <= MANY_BATCH_BYTES && activeCount <= MANY_BATCH_COUNT) {
    return createFromFlat(runMixedManyCells(isXor, activeCells, 0, activeCount, totalBytes), -1);
  }

  // Bounded-memory batched reduction: keeps Wasm scratch_in capped at ~MANY_BATCH_BYTES
  // even when unioning tens of thousands of multi-kilobyte bitmaps.
  let curCells = activeCells;
  while (true) {
    const nextCells = [];
    let nextTotalBytes = 0;
    let i = 0;
    const n = curCells.length;
    while (i < n) {
      const batchStart = i;
      let batchBytes = 0;
      let batchCount = 0;
      while (i < n && batchCount < MANY_BATCH_COUNT) {
        const c = curCells[i];
        const cb = c.handle === 0 ? (c.frozenCroaring !== null ? c.frozenCroaring : c.flat).byteLength : 0;
        if (batchCount > 0 && batchBytes + cb > MANY_BATCH_BYTES) break;
        batchBytes += cb;
        batchCount++;
        i++;
      }
      if (batchCount === 1) {
        const c = curCells[batchStart];
        nextCells.push(c);
        if (c.handle === 0) {
          nextTotalBytes += (c.frozenCroaring !== null ? c.frozenCroaring : c.flat).byteLength;
        }
      } else {
        const flat = runMixedManyCells(isXor, curCells, batchStart, batchStart + batchCount, batchBytes);
        const cell = createCell(flat, -1, null, null);
        nextCells.push(cell);
        nextTotalBytes += flat.byteLength;
      }
    }
    if (nextCells.length === 1) {
      const c = nextCells[0];
      if (c.handle === 0 && c.frozenCroaring === null) {
        return createFromFlat(c.flat, c.size);
      }
      const cloned = cellCopyToFlat(c);
      return createFromFlat(cloned.flat, cloned.size);
    }
    if (nextTotalBytes <= MANY_BATCH_BYTES && nextCells.length <= MANY_BATCH_COUNT) {
      return createFromFlat(runMixedManyCells(isXor, nextCells, 0, nextCells.length, nextTotalBytes), -1);
    }
    curCells = nextCells;
  }
}

/**
 * Validates portable bytes in Wasm and returns `{ flat, size }`, or throws if invalid.
 */
function deserializePortableSlice(u8, errMsg) {
  const w = getWasm();
  const ptr = writeScratchIn(u8);
  const card = w.flat_validate_portable(ptr, u8.byteLength);
  if (card < 0) {
    throw new Error(errMsg);
  }
  const consumed = w.out_len() >>> 0;
  let flat;
  if (card === 0) {
    flat = EMPTY_PORTABLE;
  } else {
    flat = copyBytesFast(consumed === u8.byteLength ? u8 : u8.subarray(0, consumed));
  }
  return { flat, size: card };
}

/**
 * Parses and validates deserialization buffer + format, returning
 * `{ flat, frozenCroaring, frozenMeta, size, hardFrozen }`.
 */
function deserializeToFlatData(arg1, arg2) {
  const { format, buffer } = parseFormatAndBufferArgs(arg1, arg2, DeserializationFormat, {
    allowBoolean: true,
    errorMessage: "RoaringBitmap32 deserialization format argument was invalid",
  });

  if (buffer === null || buffer === undefined) {
    return { flat: EMPTY_PORTABLE, frozenCroaring: null, frozenMeta: null, size: 0, hardFrozen: false };
  }

  if (isTextFormat(format)) {
    const u32 = deserializeTextFormat(buffer, format);
    if (u32.length === 0) {
      return { flat: EMPTY_PORTABLE, frozenCroaring: null, frozenMeta: null, size: 0, hardFrozen: false };
    }
    const built = buildFlatFromBulkU32(u32, false);
    return { flat: built.flat, frozenCroaring: null, frozenMeta: null, size: built.size, hardFrozen: false };
  }

  const u8 = toUint8Array(buffer);
  if (u8 === null) {
    throw new Error("RoaringBitmap32 deserialization buffer argument was invalid");
  }
  if (u8.byteLength === 0) {
    return { flat: EMPTY_PORTABLE, frozenCroaring: null, frozenMeta: null, size: 0, hardFrozen: false };
  }

  if (format === "uint32_array") {
    const u32 = deserializeUint32Array(u8);
    if (u32.length === 0) {
      return { flat: EMPTY_PORTABLE, frozenCroaring: null, frozenMeta: null, size: 0, hardFrozen: false };
    }
    const built = buildFlatFromBulkU32(u32, false);
    return { flat: built.flat, frozenCroaring: null, frozenMeta: null, size: built.size, hardFrozen: false };
  }

  if (format === "portable") {
    const res = deserializePortableSlice(u8, "RoaringBitmap32 deserialization - portable deserialization failed");
    return { flat: res.flat, frozenCroaring: null, frozenMeta: null, size: res.size, hardFrozen: false };
  }

  if (format === "croaring") {
    const tag = u8[0];
    if (tag === 1) {
      // CROARING_SERIALIZATION_ARRAY_UINT32: [0x01][card: u32_le][vals: u32_le[card]]
      if (u8.byteLength < 5) {
        throw new Error("RoaringBitmap32 deserialization corrupted data, wrong cardinality header");
      }
      const card = (u8[1] | (u8[2] << 8) | (u8[3] << 16) | (u8[4] << 24)) >>> 0;
      if (card * 4 + 5 !== u8.byteLength) {
        throw new Error("RoaringBitmap32 deserialization corrupted data, wrong cardinality header");
      }
      if (card === 0) {
        return { flat: EMPTY_PORTABLE, frozenCroaring: null, frozenMeta: null, size: 0, hardFrozen: false };
      }
      const w = getWasm();
      const payloadBytes = card * 4;
      const ptr = w.scratch_in_ptr(payloadBytes) >>> 0;
      getU8().set(u8.subarray(5, 5 + payloadBytes), ptr);
      const outLen = w.flat_from_unsorted_u32(ptr, card) >>> 0;
      return {
        flat: readOutCopy(outLen),
        frozenCroaring: null,
        frozenMeta: null,
        size: -1,
        hardFrozen: false,
      };
    }
    if (tag === 2) {
      // CROARING_SERIALIZATION_CONTAINER: [0x02][portable bytes...]
      const res = deserializePortableSlice(
        u8.subarray(1),
        "RoaringBitmap32 deserialization - container deserialization failed",
      );
      return { flat: res.flat, frozenCroaring: null, frozenMeta: null, size: res.size, hardFrozen: false };
    }
    throw new Error("RoaringBitmap32 deserialization - invalid portable header byte");
  }

  if (format === "unsafe_frozen_portable") {
    const hdr = validatePortableHeaderFast(u8);
    if (hdr === null) {
      throw new Error("RoaringBitmap32 deserialization - failed to create a frozen view");
    }
    const copy = copyBytesFast(hdr.consumed === u8.byteLength ? u8 : u8.subarray(0, hdr.consumed));
    return { flat: copy, frozenCroaring: null, frozenMeta: null, size: hdr.size, hardFrozen: true };
  }

  // format === "unsafe_frozen_croaring"
  const meta = parseFrozenCroaringMeta(u8);
  if (meta === null) {
    throw new Error("RoaringBitmap32 deserialization - failed to create a frozen view");
  }
  const copy = new Uint8Array(u8.byteLength);
  copy.set(u8);
  return { flat: null, frozenCroaring: copy, frozenMeta: meta, size: -1, hardFrozen: true };
}

function getNodeFs() {
  if (typeof require === "function") {
    return require("fs");
  }
  throw new Error("File serialization/deserialization is only supported in Node.js-compatible environments");
}

function dispatchCallbackOrPromise(cb, fn) {
  if (typeof cb === "function") {
    Promise.resolve()
      .then(fn)
      .then(
        (res) => cb(null, res),
        (err) => cb(err, undefined),
      );
    return undefined;
  }
  return Promise.resolve().then(fn);
}

// --- Main Constructor (classic function so both `RoaringBitmap32(...)` without `new` AND `class Sub extends RoaringBitmap32` work) ---

function RoaringBitmap32(arg0, arg1) {
  if (!new.target) {
    return arguments.length < 1 ? new RoaringBitmap32() : new RoaringBitmap32(arg0);
  }

  // Live readonly view overload: `new RoaringBitmap32(src, "readonly")`
  if (arguments.length >= 2 && typeof arg1 === "string" && arg1 === "readonly") {
    if (!(arg0 instanceof RoaringBitmap32)) {
      throw new Error("Invalid RoaringBitmap32 object");
    }
    this[SYM_CELL] = arg0[SYM_CELL];
    this[SYM_FROZEN] = -2; // Hard-frozen live view
    this[SYM_VIEW] = null;
    defineOwnBitmapProps(this);
    // Note: intentionally does NOT increment _instancesCount (matches native roaring@2.7.0)
    return;
  }

  this[SYM_CELL] = createCell(EMPTY_PORTABLE, 0);
  this[SYM_FROZEN] = 0;
  this[SYM_VIEW] = null;
  defineOwnBitmapProps(this);
  registerInstance(this);

  if (arg0 === undefined || arg0 === null) {
    return;
  }

  // Number -> capacity hint (empty bitmap)
  if (typeof arg0 === "number") {
    return;
  }

  // Copy constructor
  if (arg0 instanceof RoaringBitmap32) {
    const copied = cellCopyToFlat(arg0[SYM_CELL]);
    this[SYM_CELL].flat = copied.flat;
    this[SYM_CELL].size = copied.size;
    return;
  }

  // Primitives (boolean, string, symbol, bigint)
  if (typeof arg0 !== "object") {
    throw new TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected");
  }

  // Bulk construction -> flat JS Uint8Array (zero Wasm handles)
  const built = buildFlatFromBulkU32(arg0, true);
  this[SYM_CELL].flat = built.flat;
  this[SYM_CELL].size = built.size;
}

// --- Iterators wired to Design 3 (zero-Wasm-crossing on flat, cursor on handle) ---

function createChunkReader(bitmap, chunk, reverse) {
  const cell = bitmap[SYM_CELL];
  if (cell.handle === 0) {
    if (cell.frozenCroaring !== null) {
      const fc = cell.frozenCroaring;
      const meta = cell.frozenMeta;
      const state = frozenCreateChunkState(fc, meta, reverse);
      return {
        fill() {
          return frozenReadChunk(fc, meta, state, chunk, reverse);
        },
        close() {
          state.done = true;
        },
      };
    }
    const flat = cell.flat;
    const state = portableCreateChunkState(flat, reverse);
    return {
      fill() {
        return portableReadChunk(flat, state, chunk, reverse);
      },
      close() {
        state.done = true;
      },
    };
  }

  let cIdx = reverse ? UINT32_MAX : 0;
  let innerIdx = reverse ? UINT32_MAX : 0;
  let closed = false;
  const revFlag = reverse ? 1 : 0;

  return {
    fill() {
      if (closed) return 0;
      const h = cell.handle;
      if (h === 0) {
        closed = true;
        return 0;
      }
      const w = getWasm();
      const cap = chunk.length;
      const auxPtr = w.scratch_aux_ptr(8 + cap * 4) >>> 0;
      const statePtr = auxPtr;
      const outPtr = auxPtr + 8;
      const n = w.handle_iter_chunk(h, cIdx, innerIdx, outPtr, cap, revFlag, statePtr) >>> 0;
      const u32 = getU32();
      const stateBase = statePtr >>> 2;
      cIdx = u32[stateBase];
      innerIdx = u32[stateBase + 1];
      if (n === 0) {
        closed = true;
        return 0;
      }
      const outBase = outPtr >>> 2;
      chunk.set(u32.subarray(outBase, outBase + n));
      return n;
    },
    close() {
      closed = true;
    },
  };
}

const { RoaringBitmap32Iterator, RoaringBitmap32ReverseIterator } = createIteratorClasses({
  getRoaringBitmap32: () => RoaringBitmap32,
  createChunkReader,
});

// --- Prototype Properties ---

Object.defineProperty(RoaringBitmap32.prototype, "_version", {
  get() {
    return this[SYM_CELL].version;
  },
  enumerable: false,
  configurable: true,
});

// --- Internal Prototype Helpers ---

RoaringBitmap32.prototype._fillRangeU32 = function _fillRangeU32(offset, limit, outView) {
  const maxWrite = limit < outView.length ? limit : outView.length;
  if (maxWrite <= 0 || offset >= UINT32_SPAN) return 0;
  const cell = this[SYM_CELL];
  if (cell.handle === 0) {
    if (cell.frozenCroaring !== null) {
      return frozenRangeUint32(cell.frozenCroaring, cell.frozenMeta, offset, maxWrite, outView);
    }
    return portableRangeUint32(cell.flat, offset, maxWrite, outView);
  }
  const w = getWasm();
  const auxPtr = w.scratch_aux_ptr(maxWrite * 4) >>> 0;
  const written = w.handle_range_u32(cell.handle, offset, maxWrite, auxPtr) >>> 0;
  if (written > 0) {
    const u32 = getU32();
    const base = auxPtr >>> 2;
    outView.set(u32.subarray(base, base + written));
  }
  return written;
};

RoaringBitmap32.prototype._fillReversedU32 = function _fillReversedU32(skipFromEnd, limit, outView) {
  const maxWrite = limit < outView.length ? limit : outView.length;
  if (maxWrite <= 0 || skipFromEnd >= UINT32_SPAN) return 0;
  const cell = this[SYM_CELL];
  if (cell.handle === 0) {
    if (cell.frozenCroaring !== null) {
      return frozenToUint32Reversed(cell.frozenCroaring, cell.frozenMeta, outView, maxWrite, skipFromEnd);
    }
    return portableToUint32Reversed(cell.flat, outView, maxWrite, skipFromEnd);
  }
  const w = getWasm();
  const auxPtr = w.scratch_aux_ptr(maxWrite * 4) >>> 0;
  const written = w.handle_to_u32_reversed(cell.handle, skipFromEnd, maxWrite, auxPtr) >>> 0;
  if (written > 0) {
    const u32 = getU32();
    const base = auxPtr >>> 2;
    outView.set(u32.subarray(base, base + written));
  }
  return written;
};

// --- Point Queries, Indexing, Rank & Select ---

function hasImpl(val) {
  if (!isStrictUint32(val)) return false;
  const cell = this[SYM_CELL];
  if (cell.handle !== 0) {
    return getWasm().handle_has(cell.handle, val) !== 0;
  }
  if (cell.frozenCroaring !== null) {
    return frozenHas(cell.frozenCroaring, cell.frozenMeta, val);
  }
  return portableHas(cell.flat, val);
}

RoaringBitmap32.prototype.has = function has(val) {
  return hasImpl.call(this, val);
};
RoaringBitmap32.prototype.contains = function contains(val) {
  return hasImpl.call(this, val);
};
RoaringBitmap32.prototype.includes = function includes(val) {
  return hasImpl.call(this, val);
};

RoaringBitmap32.prototype.minimum = function minimum() {
  const cell = this[SYM_CELL];
  if (cell.handle !== 0) {
    return getWasm().handle_minimum(cell.handle) >>> 0;
  }
  if (cell.frozenCroaring !== null) {
    return frozenMinimum(cell.frozenCroaring, cell.frozenMeta);
  }
  return portableMinimum(cell.flat);
};

RoaringBitmap32.prototype.maximum = function maximum() {
  const cell = this[SYM_CELL];
  if (cell.handle !== 0) {
    return getWasm().handle_maximum(cell.handle) >>> 0;
  }
  if (cell.frozenCroaring !== null) {
    return frozenMaximum(cell.frozenCroaring, cell.frozenMeta);
  }
  return portableMaximum(cell.flat);
};

RoaringBitmap32.prototype.rank = function rank(val) {
  if (!isStrictUint32(val)) return 0;
  const cell = this[SYM_CELL];
  if (cell.handle !== 0) {
    return getWasm().handle_rank(cell.handle, val);
  }
  if (cell.frozenCroaring !== null) {
    return frozenRank(cell.frozenCroaring, cell.frozenMeta, val);
  }
  return portableRank(cell.flat, val);
};

RoaringBitmap32.prototype.select = function select(rank) {
  if (!isStrictUint32(rank)) return undefined;
  const cell = this[SYM_CELL];
  if (cell.handle !== 0) {
    const v = getWasm().handle_select(cell.handle, rank);
    return v < 0 ? undefined : v;
  }
  if (cell.frozenCroaring !== null) {
    return frozenSelect(cell.frozenCroaring, cell.frozenMeta, rank);
  }
  return portableSelect(cell.flat, rank);
};

RoaringBitmap32.prototype.at = function at(index) {
  if (arguments.length === 0 || index === null || index === undefined) return undefined;
  const fast = toUint32Fast(index);
  if (fast >= 0) {
    return this.select(fast);
  }
  const d = +index;
  if (!Number.isFinite(d)) return undefined;
  let idx = Math.trunc(d);
  if (idx < 0) {
    idx += cellSize(this[SYM_CELL]);
  }
  if (idx < 0 || idx >= UINT32_SPAN) return undefined;
  return this.select(idx);
};

RoaringBitmap32.prototype.indexOf = function indexOf(value, fromIndex) {
  if (!isStrictUint32(value)) return -1;
  if (!hasImpl.call(this, value)) return -1;
  const r = this.rank(value) - 1;
  if (arguments.length > 1) {
    let fi = toV8Integer(fromIndex);
    if (fi < 0) fi += cellSize(this[SYM_CELL]);
    if (r < fi) return -1;
  }
  return r;
};

RoaringBitmap32.prototype.lastIndexOf = function lastIndexOf(value, fromIndex) {
  if (!isStrictUint32(value)) return -1;
  if (!hasImpl.call(this, value)) return -1;
  const r = this.rank(value) - 1;
  if (arguments.length > 1) {
    let fi = toV8Integer(fromIndex);
    if (fi < 0) fi += cellSize(this[SYM_CELL]);
    if (r > fi) return -1;
  }
  return r;
};

// --- Range Queries ---

function hasRangeImpl(min, max) {
  if (arguments.length < 2 || typeof min !== "number" || typeof max !== "number") {
    return false;
  }
  const s = Math.ceil(min);
  const e = Math.ceil(max);
  if (!(s >= 0 && e <= UINT32_SPAN && s < e)) return false;
  const cell = this[SYM_CELL];
  if (cell.handle !== 0) {
    return getWasm().handle_has_range(cell.handle, s, e) !== 0;
  }
  if (cell.frozenCroaring !== null) {
    return frozenHasRange(cell.frozenCroaring, cell.frozenMeta, s, e);
  }
  return portableHasRange(cell.flat, s, e);
}

RoaringBitmap32.prototype.hasRange = function hasRange(min, max) {
  return arguments.length < 2 ? false : hasRangeImpl.call(this, min, max);
};
RoaringBitmap32.prototype.containsRange = function containsRange(min, max) {
  return arguments.length < 2 ? false : hasRangeImpl.call(this, min, max);
};

RoaringBitmap32.prototype.rangeCardinality = function rangeCardinality(min, max) {
  const params = parseRangeParams(min, max);
  if (params === null) return 0;
  const cell = this[SYM_CELL];
  if (cell.handle !== 0) {
    return getWasm().handle_range_cardinality(cell.handle, params[0], params[1]);
  }
  if (cell.frozenCroaring !== null) {
    return frozenRangeCardinality(cell.frozenCroaring, cell.frozenMeta, params[0], params[1]);
  }
  return portableRangeCardinality(cell.flat, params[0], params[1]);
};

RoaringBitmap32.prototype.intersectsWithRange = function intersectsWithRange(min, max) {
  const params = parseRangeParams(min, max);
  if (params === null) return false;
  // Matches native roaring@2.7.0 exact semantics: tests half-open [ceil(min), ceil(max) - 1).
  const s = params[0];
  const e = params[1] - 1;
  if (e <= s) return false;
  const cell = this[SYM_CELL];
  if (cell.handle !== 0) {
    return getWasm().handle_intersects_with_range(cell.handle, s, e) !== 0;
  }
  if (cell.frozenCroaring !== null) {
    return frozenIntersectsWithRange(cell.frozenCroaring, cell.frozenMeta, s, e);
  }
  return portableIntersectsWithRange(cell.flat, s, e);
};

// --- Mutators ---

RoaringBitmap32.prototype.add = function add() {
  checkNotFrozen(this);
  const len = arguments.length;
  if (len === 0) return this;
  const w = getWasm();
  let h = this[SYM_CELL].handle;
  let mutated = false;
  for (let i = 0; i < len; i++) {
    const v = toUint32Fast(arguments[i]);
    if (v >= 0) {
      if (h === 0) h = promoteCellToHandle(this[SYM_CELL]);
      if (w.handle_add(h, v) !== 0) mutated = true;
    }
  }
  if (mutated) this[SYM_CELL].version++;
  return this;
};

RoaringBitmap32.prototype.tryAdd = function tryAdd() {
  checkNotFrozen(this);
  const len = arguments.length;
  if (len === 0) return false;
  const w = getWasm();
  let h = this[SYM_CELL].handle;
  let added = false;
  for (let i = 0; i < len; i++) {
    const v = toUint32Fast(arguments[i]);
    if (v >= 0) {
      if (h === 0) h = promoteCellToHandle(this[SYM_CELL]);
      if (w.handle_add(h, v) !== 0) added = true;
    }
  }
  if (added) this[SYM_CELL].version++;
  return added;
};

function removeImpl(args) {
  checkNotFrozen(this);
  const len = args.length;
  if (len === 0) return false;
  const w = getWasm();
  const cell = this[SYM_CELL];
  let h = cell.handle;
  let removed = false;
  for (let i = 0; i < len; i++) {
    const v = toUint32Fast(args[i]);
    if (v >= 0) {
      if (h === 0) {
        if (!portableHas(cell.flat, v)) continue;
        h = promoteCellToHandle(cell);
      }
      if (w.handle_remove(h, v) !== 0) removed = true;
    }
  }
  if (removed) cell.version++;
  return removed;
}

RoaringBitmap32.prototype.delete = function del() {
  return removeImpl.call(this, arguments);
};
RoaringBitmap32.prototype.remove = function remove() {
  return removeImpl.call(this, arguments);
};

function runHandleInPlaceBitmapOp(op, h, otherCell) {
  const w = getWasm();
  if (otherCell.handle !== 0) {
    w.handle_in_place_mixed_op(op, h, 1, otherCell.handle, 0);
  } else if (otherCell.frozenCroaring !== null) {
    const fc = otherCell.frozenCroaring;
    const ptr = writeScratchIn(fc);
    w.handle_in_place_mixed_op(op, h, 2, ptr, fc.byteLength);
  } else {
    const flat = otherCell.flat;
    const ptr = writeScratchIn(flat);
    w.handle_in_place_mixed_op(op, h, 0, ptr, flat.byteLength);
  }
}

function runInPlaceBitmapOp(bm, cell, otherCell, opCode) {
  if (otherCell === cell) {
    if (opCode === 2 || opCode === 3) {
      bm.clear();
    }
    return;
  }
  if (cell.handle === 0 && cell.frozenCroaring === null) {
    if (isCellEmptyFast(cell)) {
      if (opCode === 0 || opCode === 2) return;
      if (isCellEmptyFast(otherCell)) return;
      const c = cellCopyToFlat(otherCell);
      cell.flat = c.flat;
      cell.size = c.size;
      cell.version++;
      cell.mutCount++;
      return;
    }
    if (isCellEmptyFast(otherCell)) {
      if (opCode === 0) {
        cell.flat = EMPTY_PORTABLE;
        cell.size = 0;
        cell.mutCount = 0;
        cell.version++;
      }
      return;
    }
    if (cell.mutCount === 0) {
      const w = getWasm();
      const [aKind, a1, a2, bKind, b1, b2] = prepareMixedPair(cell, otherCell);
      const outLen = w.mixed_op_to_flat(opCode, aKind, a1, a2, bKind, b1, b2) >>> 0;
      if (outLen === 8) {
        cell.flat = EMPTY_PORTABLE;
        cell.size = 0;
      } else {
        cell.flat = readOutCopy(outLen);
        cell.size = -1;
      }
      cell.version++;
      cell.mutCount = 1;
      return;
    }
  } else if (isCellEmptyFast(otherCell)) {
    if (opCode === 0) {
      bm.clear();
    }
    return;
  }
  const h = promoteCellToHandle(cell);
  runHandleInPlaceBitmapOp(opCode, h, otherCell);
  cell.version++;
}

function addManyImpl(values, argLen) {
  checkNotFrozen(this);
  if (argLen === 0) {
    throw new TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected");
  }
  if (values === null || values === undefined) {
    return this;
  }
  const cell = this[SYM_CELL];
  if (values instanceof RoaringBitmap32) {
    runInPlaceBitmapOp(this, cell, values[SYM_CELL], 1);
    return this;
  }
  if (typeof values !== "object") {
    throw new TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected");
  }
  const arr = normalizeBulkU32(values, true);
  if (arr !== null && arr.length > 0) {
    const h = promoteCellToHandle(cell);
    const ptr = writeScratchInU32(arr);
    getWasm().handle_add_many_u32(h, ptr, arr.length);
    cell.version++;
  }
  return this;
}

RoaringBitmap32.prototype.addMany = function addMany(values) {
  return addManyImpl.call(this, values, arguments.length);
};
RoaringBitmap32.prototype.orInPlace = function orInPlace(values) {
  return addManyImpl.call(this, values, arguments.length);
};

function removeManyImpl(values, argLen) {
  checkNotFrozen(this);
  if (argLen === 0) {
    throw new TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected");
  }
  const cell = this[SYM_CELL];
  if (values instanceof RoaringBitmap32) {
    runInPlaceBitmapOp(this, cell, values[SYM_CELL], 2);
    return this;
  }
  // Native removeMany fast-paths ONLY Uint32Array & Int32Array; everything else uses Uint32Array.from
  const arr = normalizeBulkU32(values, false);
  if (arr !== null && arr.length > 0 && cellSize(cell) > 0) {
    const h = promoteCellToHandle(cell);
    const ptr = writeScratchInU32(arr);
    getWasm().handle_remove_many_u32(h, ptr, arr.length);
    cell.version++;
  }
  return this;
}

RoaringBitmap32.prototype.removeMany = function removeMany(values) {
  return removeManyImpl.call(this, values, arguments.length);
};
RoaringBitmap32.prototype.andNotInPlace = function andNotInPlace(values) {
  return removeManyImpl.call(this, values, arguments.length);
};

RoaringBitmap32.prototype.andInPlace = function andInPlace(values) {
  checkNotFrozen(this);
  if (arguments.length === 0) {
    throw new TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected");
  }
  const cell = this[SYM_CELL];
  if (values instanceof RoaringBitmap32) {
    runInPlaceBitmapOp(this, cell, values[SYM_CELL], 0);
    return this;
  }
  if (values === null || values === undefined) {
    this.clear();
    return this;
  }
  if (typeof values !== "object") {
    throw new TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected");
  }
  const built = buildFlatFromBulkU32(values, true);
  if (built.size === 0) {
    this.clear();
    return this;
  }
  const h = promoteCellToHandle(cell);
  const ptr = writeScratchIn(built.flat);
  getWasm().handle_and_in_place_flat(h, ptr, built.flat.byteLength);
  cell.version++;
  return this;
};

RoaringBitmap32.prototype.xorInPlace = function xorInPlace(values) {
  checkNotFrozen(this);
  if (arguments.length === 0) {
    throw new TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected");
  }
  const cell = this[SYM_CELL];
  if (values instanceof RoaringBitmap32) {
    runInPlaceBitmapOp(this, cell, values[SYM_CELL], 3);
    return this;
  }
  // Matches native roaring@2.7.0 quirk: non-object primitives leave `this` unchanged without throwing
  if (values === null || values === undefined || typeof values !== "object") {
    return this;
  }
  const built = buildFlatFromBulkU32(values, true);
  if (built.size === 0) return this;
  const h = promoteCellToHandle(cell);
  const ptr = writeScratchIn(built.flat);
  getWasm().handle_xor_in_place_flat(h, ptr, built.flat.byteLength);
  cell.version++;
  return this;
};

RoaringBitmap32.prototype.copyFrom = function copyFrom(values) {
  checkNotFrozen(this);
  if (arguments.length === 0) {
    throw new Error("RoaringBitmap32::copyFrom expects a RoaringBitmap32, an Uint32Array or an Iterable");
  }
  const cell = this[SYM_CELL];
  if (values === null || values === undefined) {
    this.clear();
    return this;
  }
  if (values instanceof RoaringBitmap32) {
    if (values[SYM_CELL] === cell) return this;
    const srcCell = values[SYM_CELL];
    if (cell.handle !== 0) {
      const w = getWasm();
      if (srcCell.handle !== 0) {
        w.handle_copy_from_handle(cell.handle, srcCell.handle);
      } else if (srcCell.frozenCroaring !== null) {
        const fc = srcCell.frozenCroaring;
        const ptr = writeScratchIn(fc);
        w.handle_copy_from_mixed(cell.handle, 2, ptr, fc.byteLength);
      } else {
        const flat = srcCell.flat;
        const ptr = writeScratchIn(flat);
        w.handle_copy_from_flat(cell.handle, ptr, flat.byteLength);
      }
    } else {
      const copied = cellCopyToFlat(srcCell);
      cell.flat = copied.flat;
      cell.frozenCroaring = null;
      cell.frozenMeta = null;
      cell.size = copied.size;
      cell.mutCount = 0;
    }
    cell.version++;
    return this;
  }
  if (typeof values !== "object") {
    throw new Error("RoaringBitmap32::copyFrom expects a RoaringBitmap32, an Uint32Array or an Iterable");
  }
  const built = buildFlatFromBulkU32(values, true);
  freeCellHandleToFlat(cell, built.flat, built.size);
  cell.version++;
  return this;
};

RoaringBitmap32.prototype.addRange = function addRange(min, max) {
  checkNotFrozen(this);
  const params = parseRangeParams(min, max);
  if (params === null) return this;
  const h = promoteCellToHandle(this[SYM_CELL]);
  getWasm().handle_add_range(h, params[0], params[1]);
  this[SYM_CELL].version++;
  return this;
};

RoaringBitmap32.prototype.removeRange = function removeRange(min, max) {
  checkNotFrozen(this);
  const params = parseRangeParams(min, max);
  if (params === null) return this;
  if (cellSize(this[SYM_CELL]) === 0) return this;
  const h = promoteCellToHandle(this[SYM_CELL]);
  getWasm().handle_remove_range(h, params[0], params[1]);
  this[SYM_CELL].version++;
  return this;
};

RoaringBitmap32.prototype.flipRange = function flipRange(min, max) {
  checkNotFrozen(this);
  const params = parseRangeParams(min, max);
  if (params === null) return this;
  const h = promoteCellToHandle(this[SYM_CELL]);
  getWasm().handle_flip_range(h, params[0], params[1]);
  this[SYM_CELL].version++;
  return this;
};

RoaringBitmap32.prototype.clear = function clear() {
  checkNotFrozen(this);
  const cell = this[SYM_CELL];
  if (cell.handle !== 0) {
    const w = getWasm();
    const wasNonEmpty = w.handle_clear(cell.handle) !== 0;
    freeCellHandleToFlat(cell, EMPTY_PORTABLE, 0);
    if (wasNonEmpty) cell.version++;
    return wasNonEmpty;
  }
  const wasNonEmpty = !isCellEmptyFast(cell) && cellSize(cell) !== 0;
  cell.flat = EMPTY_PORTABLE;
  cell.size = 0;
  cell.mutCount = 0;
  if (wasNonEmpty) cell.version++;
  return wasNonEmpty;
};

RoaringBitmap32.prototype.dispose = function dispose() {
  this.clear();
};

if (typeof Symbol.dispose === "symbol") {
  RoaringBitmap32.prototype[Symbol.dispose] = RoaringBitmap32.prototype.dispose;
}

RoaringBitmap32.prototype.pop = function pop() {
  checkNotFrozen(this);
  const cell = this[SYM_CELL];
  if (cellSize(cell) === 0) return undefined;
  const h = promoteCellToHandle(cell);
  const v = getWasm().handle_pop(h);
  if (v < 0) return undefined;
  cell.version++;
  return v;
};

RoaringBitmap32.prototype.shift = function shift() {
  checkNotFrozen(this);
  const cell = this[SYM_CELL];
  if (cellSize(cell) === 0) return undefined;
  const h = promoteCellToHandle(cell);
  const v = getWasm().handle_shift(h);
  if (v < 0) return undefined;
  cell.version++;
  return v;
};

// --- Optimization & Freeze ---

RoaringBitmap32.prototype.runOptimize = function runOptimize() {
  checkNotFrozenHard(this);
  const cell = this[SYM_CELL];
  const w = getWasm();
  if (cell.handle !== 0) {
    return w.handle_run_optimize(cell.handle) !== 0;
  }
  const flat = cell.flat;
  if (flat === EMPTY_PORTABLE || flat.byteLength === 8) return false;
  const ptr = writeScratchIn(flat);
  const outLen = w.flat_run_optimize(ptr, flat.byteLength) >>> 0;
  const hasRuns = w.last_bool() !== 0;
  cell.flat = readOutCopy(outLen);
  return hasRuns;
};

RoaringBitmap32.prototype.removeRunCompression = function removeRunCompression() {
  checkNotFrozenHard(this);
  const cell = this[SYM_CELL];
  const w = getWasm();
  if (cell.handle !== 0) {
    return w.handle_remove_run_compression(cell.handle) !== 0;
  }
  const flat = cell.flat;
  if (flat === EMPTY_PORTABLE || flat.byteLength === 8) return false;
  const ptr = writeScratchIn(flat);
  const outLen = w.flat_remove_run_compression(ptr, flat.byteLength) >>> 0;
  const changed = w.last_bool() !== 0;
  if (changed && outLen > 0) {
    cell.flat = readOutCopy(outLen);
  }
  return changed;
};

RoaringBitmap32.prototype.shrinkToFit = function shrinkToFit() {
  checkNotFrozenHard(this);
  const cell = this[SYM_CELL];
  if (cell.handle !== 0) {
    return getWasm().handle_shrink_to_fit(cell.handle) >>> 0;
  }
  return 0;
};

RoaringBitmap32.prototype.freeze = function freeze() {
  if (this[SYM_FROZEN] === 0) {
    this[SYM_FROZEN] = -1; // Soft-frozen
    const cell = this[SYM_CELL];
    if (cell.handle !== 0) {
      const copied = cellCopyToFlat(cell);
      freeCellHandleToFlat(cell, copied.flat, copied.size);
    }
  }
  return this;
};

RoaringBitmap32.prototype.asReadonlyView = function asReadonlyView() {
  if (this[SYM_VIEW] !== null) {
    return this[SYM_VIEW];
  }
  if (this[SYM_FROZEN] < 0) {
    return this;
  }
  this[SYM_VIEW] = new RoaringBitmap32(this, "readonly");
  return this[SYM_VIEW];
};

RoaringBitmap32.prototype.clone = function clone() {
  const copied = cellCopyToFlat(this[SYM_CELL]);
  return createFromFlat(copied.flat, copied.size);
};

// --- Pairwise Comparisons, Cardinalities, Jaccard & Statistics ---

RoaringBitmap32.prototype.isEqual = function isEqual(other) {
  if (!(other instanceof RoaringBitmap32)) return false;
  const cellA = this[SYM_CELL];
  const cellB = other[SYM_CELL];
  if (cellA === cellB) return true;
  if (cellA.size >= 0 && cellB.size >= 0 && cellA.size !== cellB.size) return false;
  if (cellA.handle === 0 && cellA.frozenCroaring === null && cellB.handle === 0 && cellB.frozenCroaring === null) {
    return portableIsEqual(cellA.flat, cellB.flat);
  }
  if (cellSize(cellA) !== cellSize(cellB)) return false;
  const [aIsH, a1, a2, bIsH, b1, b2] = prepareMixedPair(cellA, cellB);
  return getWasm().mixed_relation_op(1, aIsH, a1, a2, bIsH, b1, b2) !== 0;
};

RoaringBitmap32.prototype.isSubset = function isSubset(other) {
  if (!(other instanceof RoaringBitmap32)) return false;
  const cellA = this[SYM_CELL];
  const cellB = other[SYM_CELL];
  if (cellA === cellB) return true;
  if (cellA.size >= 0 && cellB.size >= 0 && cellA.size > cellB.size) return false;
  if (cellA.handle === 0 && cellA.frozenCroaring === null && cellB.handle === 0 && cellB.frozenCroaring === null) {
    return portableIsSubset(cellA.flat, cellB.flat);
  }
  const szA = cellSize(cellA);
  if (szA === 0) return true;
  if (szA > cellSize(cellB)) return false;
  const [aIsH, a1, a2, bIsH, b1, b2] = prepareMixedPair(cellA, cellB);
  return getWasm().mixed_relation_op(2, aIsH, a1, a2, bIsH, b1, b2) !== 0;
};

RoaringBitmap32.prototype.isStrictSubset = function isStrictSubset(other) {
  if (!(other instanceof RoaringBitmap32)) return false;
  const cellA = this[SYM_CELL];
  const cellB = other[SYM_CELL];
  if (cellA === cellB) return false;
  if (cellSize(cellA) >= cellSize(cellB)) return false;
  if (cellA.handle === 0 && cellA.frozenCroaring === null && cellB.handle === 0 && cellB.frozenCroaring === null) {
    return portableIsSubset(cellA.flat, cellB.flat);
  }
  return this.isSubset(other);
};

RoaringBitmap32.prototype.isSuperset = function isSuperset(other) {
  if (!(other instanceof RoaringBitmap32)) return false;
  return other.isSubset(this);
};

RoaringBitmap32.prototype.isStrictSuperset = function isStrictSuperset(other) {
  if (!(other instanceof RoaringBitmap32)) return false;
  return other.isStrictSubset(this);
};

RoaringBitmap32.prototype.intersects = function intersects(other) {
  if (!(other instanceof RoaringBitmap32)) return false;
  const cellA = this[SYM_CELL];
  const cellB = other[SYM_CELL];
  if (cellA === cellB) {
    if (isCellEmptyFast(cellA)) return false;
    return cellSize(cellA) > 0;
  }
  if (isCellEmptyFast(cellA) || isCellEmptyFast(cellB)) return false;
  if (cellA.handle === 0 && cellA.frozenCroaring === null && cellB.handle === 0 && cellB.frozenCroaring === null) {
    return portableIntersects(cellA.flat, cellB.flat);
  }
  if (cellSize(cellA) === 0 || cellSize(cellB) === 0) return false;
  const [aIsH, a1, a2, bIsH, b1, b2] = prepareMixedPair(cellA, cellB);
  return getWasm().mixed_relation_op(0, aIsH, a1, a2, bIsH, b1, b2) !== 0;
};

RoaringBitmap32.prototype.andCardinality = function andCardinality(other) {
  if (!(other instanceof RoaringBitmap32)) return -1;
  if (this[SYM_CELL] === other[SYM_CELL]) return cellSize(this[SYM_CELL]);
  const [aIsH, a1, a2, bIsH, b1, b2] = prepareMixedPair(this[SYM_CELL], other[SYM_CELL]);
  return getWasm().mixed_card_op(0, aIsH, a1, a2, bIsH, b1, b2);
};

RoaringBitmap32.prototype.orCardinality = function orCardinality(other) {
  if (!(other instanceof RoaringBitmap32)) return -1;
  if (this[SYM_CELL] === other[SYM_CELL]) return cellSize(this[SYM_CELL]);
  const [aIsH, a1, a2, bIsH, b1, b2] = prepareMixedPair(this[SYM_CELL], other[SYM_CELL]);
  return getWasm().mixed_card_op(1, aIsH, a1, a2, bIsH, b1, b2);
};

RoaringBitmap32.prototype.andNotCardinality = function andNotCardinality(other) {
  if (!(other instanceof RoaringBitmap32)) return -1;
  if (this[SYM_CELL] === other[SYM_CELL]) return 0;
  const [aIsH, a1, a2, bIsH, b1, b2] = prepareMixedPair(this[SYM_CELL], other[SYM_CELL]);
  return getWasm().mixed_card_op(2, aIsH, a1, a2, bIsH, b1, b2);
};

RoaringBitmap32.prototype.xorCardinality = function xorCardinality(other) {
  if (!(other instanceof RoaringBitmap32)) return -1;
  if (this[SYM_CELL] === other[SYM_CELL]) return 0;
  const [aIsH, a1, a2, bIsH, b1, b2] = prepareMixedPair(this[SYM_CELL], other[SYM_CELL]);
  return getWasm().mixed_card_op(3, aIsH, a1, a2, bIsH, b1, b2);
};

RoaringBitmap32.prototype.jaccardIndex = function jaccardIndex(other) {
  if (!(other instanceof RoaringBitmap32)) return -1;
  if (this[SYM_CELL] === other[SYM_CELL]) {
    return cellSize(this[SYM_CELL]) === 0 ? NaN : 1;
  }
  const [aIsH, a1, a2, bIsH, b1, b2] = prepareMixedPair(this[SYM_CELL], other[SYM_CELL]);
  return getWasm().mixed_jaccard(aIsH, a1, a2, bIsH, b1, b2);
};

RoaringBitmap32.prototype.statistics = function statistics() {
  const cell = this[SYM_CELL];
  const isFrozen = this[SYM_FROZEN] !== 0;
  if (cell.handle === 0) {
    if (cell.frozenCroaring !== null) {
      return frozenStatistics(cell.frozenCroaring, cell.frozenMeta, isFrozen);
    }
    return portableStatistics(cell.flat, isFrozen);
  }
  const w = getWasm();
  const auxPtr = w.scratch_aux_ptr(104) >>> 0;
  w.handle_statistics(cell.handle, auxPtr);
  const f64 = getF64();
  const base = auxPtr >>> 3;
  return {
    containers: f64[base],
    arrayContainers: f64[base + 1],
    runContainers: f64[base + 2],
    bitsetContainers: f64[base + 3],
    valuesInArrayContainers: f64[base + 4] >>> 0,
    valuesInRunContainers: f64[base + 5] >>> 0,
    valuesInBitsetContainers: f64[base + 6] >>> 0,
    bytesInArrayContainers: f64[base + 7],
    bytesInRunContainers: f64[base + 8],
    bytesInBitsetContainers: f64[base + 9],
    maxValue: f64[base + 10],
    minValue: f64[base + 11],
    size: f64[base + 12],
    isFrozen,
  };
};

RoaringBitmap32.prototype.validate = function validate() {
  const cell = this[SYM_CELL];
  if (cell.handle === 0) {
    if (cell.frozenCroaring !== null) {
      return validateFrozenCroaring(cell.frozenCroaring, cell.frozenMeta);
    }
    return validateFrozenPortable(cell.flat);
  }
  return true;
};

// --- Extraction & String Methods ---

RoaringBitmap32.prototype.toUint32Array = function toUint32Array(outputOrMaxSize) {
  const sz = cellSize(this[SYM_CELL]);
  if (arguments.length === 0 || outputOrMaxSize === undefined) {
    const out = new Uint32Array(sz);
    if (sz > 0) this._fillRangeU32(0, sz, out);
    return out;
  }
  if (typeof outputOrMaxSize === "number") {
    if (Number.isNaN(outputOrMaxSize)) {
      throw new Error("RoaringBitmap32::toUint32Array - argument must be a valid integer number");
    }
    if (outputOrMaxSize <= 0 || sz === 0) return new Uint32Array(0);
    const n = Math.min(Math.floor(outputOrMaxSize), sz);
    const out = new Uint32Array(n);
    this._fillRangeU32(0, n, out);
    return out;
  }
  const info = extractU32OutputBuffer(outputOrMaxSize, "toUint32Array");
  const limit = Math.min(sz, info.view.length);
  const written = limit > 0 ? this._fillRangeU32(0, limit, info.view) : 0;
  return finalizeU32Output(info, written);
};

RoaringBitmap32.prototype.rangeUint32Array = function rangeUint32Array(arg0, arg1, arg2) {
  if (arguments.length === 0) {
    throw new Error("RoaringBitmap32::rangeUint32Array - output argument must be a UInt32Array, Int32Array or ArrayBuffer");
  }

  if (typeof arg0 === "number") {
    const offset = parseRangeU32LimitOrOffset(arg0, "offset");
    if (arguments.length < 2) {
      throw new Error("RoaringBitmap32::rangeUint32Array - missing limit or output argument");
    }
    if (typeof arg1 === "number") {
      const limit = parseRangeU32LimitOrOffset(arg1, "limit");
      if (arguments.length >= 3 && arg2 !== undefined) {
        // (offset, limit, output)
        const info = extractU32OutputBuffer(arg2, "rangeUint32Array");
        const effLimit = Math.min(limit, info.view.length);
        const written = effLimit > 0 ? this._fillRangeU32(offset, effLimit, info.view) : 0;
        return finalizeU32Output(info, written);
      }
      // (offset, limit)
      const sz = cellSize(this[SYM_CELL]);
      const avail = offset >= sz ? 0 : Math.min(limit, sz - offset);
      if (avail <= 0) return new Uint32Array(0);
      const out = new Uint32Array(avail);
      const written = this._fillRangeU32(offset, avail, out);
      return written === avail ? out : out.subarray(0, written);
    }
    // (offset, output)
    const info = extractU32OutputBuffer(arg1, "rangeUint32Array");
    const written = info.view.length > 0 ? this._fillRangeU32(offset, info.view.length, info.view) : 0;
    return finalizeU32Output(info, written);
  }

  // (output, offset?, limit?)
  const info = extractU32OutputBuffer(arg0, "rangeUint32Array");
  const offset = arguments.length >= 2 && arg1 !== undefined ? parseRangeU32LimitOrOffset(arg1, "offset") : 0;
  const limit =
    arguments.length >= 3 && arg2 !== undefined
      ? Math.min(parseRangeU32LimitOrOffset(arg2, "limit"), info.view.length)
      : info.view.length;
  const written = limit > 0 ? this._fillRangeU32(offset, limit, info.view) : 0;
  return finalizeU32Output(info, written);
};

RoaringBitmap32.prototype.toArray = function toArray(maxLengthOrOutput, maxLength, offset) {
  const sz = cellSize(this[SYM_CELL]);
  if (arguments.length === 0 || maxLengthOrOutput === undefined) {
    if (sz === 0) return [];
    const u32 = this.toUint32Array();
    const arr = new Array(u32.length);
    for (let i = 0; i < u32.length; i++) arr[i] = u32[i];
    return arr;
  }
  if (typeof maxLengthOrOutput === "number") {
    if (Number.isNaN(maxLengthOrOutput) || maxLengthOrOutput <= 0 || sz === 0) return [];
    const n = Math.min(Math.floor(maxLengthOrOutput), sz);
    const u32 = this.toUint32Array(n);
    const arr = new Array(u32.length);
    for (let i = 0; i < u32.length; i++) arr[i] = u32[i];
    return arr;
  }
  if (!Array.isArray(maxLengthOrOutput)) {
    throw new TypeError("RoaringBitmap32::toArray - argument must be an array");
  }
  const out = maxLengthOrOutput;
  let maxLen = sz;
  if (arguments.length >= 2 && maxLength !== undefined) {
    if (typeof maxLength !== "number" || Number.isNaN(maxLength)) {
      throw new TypeError("RoaringBitmap32::toArray - maxLength argument must be a number");
    }
    maxLen = maxLength <= 0 ? 0 : Math.min(Math.floor(maxLength), sz);
  }
  let off = out.length;
  if (arguments.length >= 3 && offset !== undefined) {
    if (typeof offset !== "number" || Number.isNaN(offset) || offset < 0 || offset > UINT32_MAX) {
      throw new TypeError("RoaringBitmap32::toArray - offset argument must be a valid uint32");
    }
    off = Math.floor(offset);
  }
  if (maxLen > 0) {
    const u32 = this.toUint32Array(maxLen);
    for (let i = 0; i < u32.length; i++) {
      out[off + i] = u32[i];
    }
  }
  return out;
};

RoaringBitmap32.prototype.toReversed = function toReversed(arg0, arg1, arg2, arg3) {
  const sz = cellSize(this[SYM_CELL]);
  if (arguments.length === 0 || arg0 === undefined) {
    if (sz === 0) return [];
    const u32 = new Uint32Array(sz);
    const n = this._fillReversedU32(0, sz, u32);
    const arr = new Array(n);
    for (let i = 0; i < n; i++) arr[i] = u32[i];
    return arr;
  }
  if (typeof arg0 === "number") {
    const limit = clampNonNegInt(arg0, 0);
    const skip = arguments.length >= 2 ? clampNonNegInt(arg1, 0) : 0;
    const avail = skip >= sz ? 0 : Math.min(limit, sz - skip);
    if (avail <= 0) return [];
    const u32 = new Uint32Array(avail);
    const n = this._fillReversedU32(skip, avail, u32);
    const arr = new Array(n);
    for (let i = 0; i < n; i++) arr[i] = u32[i];
    return arr;
  }
  if (!Array.isArray(arg0)) {
    throw new TypeError("RoaringBitmap32::toReversed - argument must be an array");
  }
  const out = arg0;
  const limit = arguments.length >= 2 && arg1 !== undefined ? clampNonNegInt(arg1, 0) : sz;
  const offset = arguments.length >= 3 && arg2 !== undefined ? clampNonNegInt(arg2, 0) : out.length;
  const skip = arguments.length >= 4 && arg3 !== undefined ? clampNonNegInt(arg3, 0) : 0;
  const avail = skip >= sz ? 0 : Math.min(limit, sz - skip);
  if (avail > 0) {
    const u32 = new Uint32Array(avail);
    const n = this._fillReversedU32(skip, avail, u32);
    for (let i = 0; i < n; i++) {
      out[offset + i] = u32[i];
    }
  }
  return out;
};

RoaringBitmap32.prototype.toSet = function toSet(maxLengthOrOutput, maxLength) {
  const sz = cellSize(this[SYM_CELL]);
  if (arguments.length === 0 || maxLengthOrOutput === undefined) {
    const s = new Set();
    if (sz > 0) {
      const u32 = this.toUint32Array();
      for (let i = 0; i < u32.length; i++) s.add(u32[i]);
    }
    return s;
  }
  if (typeof maxLengthOrOutput === "number") {
    const s = new Set();
    const limit = Number.isNaN(maxLengthOrOutput)
      ? sz
      : maxLengthOrOutput <= 0
        ? 0
        : Math.min(Math.floor(maxLengthOrOutput), sz);
    if (limit > 0) {
      const u32 = this.toUint32Array(limit);
      for (let i = 0; i < u32.length; i++) s.add(u32[i]);
    }
    return s;
  }
  if (!(maxLengthOrOutput instanceof Set)) {
    throw new Error("RoaringBitmap32::toSet - argument must be a Set");
  }
  const out = maxLengthOrOutput;
  let limit = sz;
  if (arguments.length >= 2 && maxLength !== undefined) {
    if (typeof maxLength !== "number") {
      throw new TypeError("RoaringBitmap32::toSet - maxLength argument must be a number");
    }
    limit = Number.isNaN(maxLength) ? sz : maxLength <= 0 ? 0 : Math.min(Math.floor(maxLength), sz);
  }
  if (limit > 0) {
    const u32 = this.toUint32Array(limit);
    for (let i = 0; i < u32.length; i++) out.add(u32[i]);
  }
  return out;
};

RoaringBitmap32.prototype.toSorted = function toSorted(cmp) {
  if (cmp && typeof cmp !== "function") {
    throw new TypeError(`${cmp} is not a function`);
  }
  const result = this.toArray();
  return cmp ? result.sort(cmp) : result;
};

RoaringBitmap32.prototype.toJSON = function toJSON() {
  return this.toArray();
};

RoaringBitmap32.prototype.toString = function toString() {
  return "RoaringBitmap32";
};

RoaringBitmap32.prototype.contentToString = function contentToString(maxLength) {
  if (cellSize(this[SYM_CELL]) === 0) return "[]";
  let maxLen = 32000;
  if (typeof maxLength === "number" && !Number.isNaN(maxLength) && maxLength >= 0) {
    maxLen = Math.min(Math.floor(maxLength), MAX_STRING_LEN);
  }
  let str = "";
  let first = true;
  for (const v of this) {
    if (str.length >= maxLen) {
      str += "...";
      break;
    }
    str += (first ? "[" : ",") + v;
    first = false;
  }
  return str + "]";
};

RoaringBitmap32.prototype.join = function join(separator) {
  if (cellSize(this[SYM_CELL]) === 0) return "";
  const sep = typeof separator === "string" ? separator : ",";
  let str = "";
  let first = true;
  for (const v of this) {
    if (str.length >= MAX_STRING_LEN) break;
    if (first) {
      str = String(v);
      first = false;
    } else {
      str += sep + v;
    }
  }
  return str;
};

// --- Serialization & Deserialization (Instance) ---

function writeSerializedOutput(src, buffer, aligned) {
  const reqLen = src.byteLength;
  if (buffer !== undefined) {
    if (buffer.byteLength < reqLen) {
      throw new Error("RoaringBitmap32 serialization buffer is too small");
    }
    const dest = toUint8Array(buffer);
    dest.set(src, 0);
    return wrapOutputSlice(buffer, reqLen);
  }
  const out = allocOutputBuffer(reqLen, aligned);
  out.set(src);
  return out;
}

function serializeCellViaWasm(cell, fmtCode) {
  const w = getWasm();
  let outLen;
  if (cell.handle !== 0) {
    outLen = w.mixed_serialize(fmtCode, 1, cell.handle, 0) >>> 0;
  } else if (cell.frozenCroaring !== null) {
    const fc = cell.frozenCroaring;
    const ptr = writeScratchIn(fc);
    outLen = w.mixed_serialize(fmtCode, 2, ptr, fc.byteLength) >>> 0;
  } else {
    const flat = cell.flat;
    const ptr = writeScratchIn(flat);
    outLen = w.mixed_serialize(fmtCode, 0, ptr, flat.byteLength) >>> 0;
  }
  const outPtr = w.out_ptr() >>> 0;
  return getU8().subarray(outPtr, outPtr + outLen);
}

function getCellSerializedSizeViaWasm(cell, fmtCode) {
  const w = getWasm();
  if (cell.handle !== 0) {
    return w.mixed_serialized_size(fmtCode, 1, cell.handle, 0);
  }
  if (cell.frozenCroaring !== null) {
    const fc = cell.frozenCroaring;
    const ptr = writeScratchIn(fc);
    return w.mixed_serialized_size(fmtCode, 2, ptr, fc.byteLength);
  }
  const flat = cell.flat;
  const ptr = writeScratchIn(flat);
  return w.mixed_serialized_size(fmtCode, 0, ptr, flat.byteLength);
}

RoaringBitmap32.prototype.getSerializationSizeInBytes = function getSerializationSizeInBytes(format) {
  const parsed = tryParseFormat(format, SerializationFormat, true);
  if (parsed === null || parsed === "uint32_array") {
    throw new Error("RoaringBitmap32::getSerializationSizeInBytes format argument was invalid");
  }
  const cell = this[SYM_CELL];
  if (parsed === "portable") {
    if (cell.handle === 0 && cell.frozenCroaring === null) {
      return cell.flat.byteLength;
    }
    return getCellSerializedSizeViaWasm(cell, 0);
  }
  if (parsed === "croaring") {
    if (cell.handle === 0 && cell.frozenCroaring === null) {
      const portSize = cell.flat.byteLength;
      const sizeAsArray = cellSize(cell) * 4 + 4;
      return portSize < sizeAsArray || sizeAsArray >= 0x00fffffe ? portSize + 1 : sizeAsArray + 1;
    }
    return getCellSerializedSizeViaWasm(cell, 1);
  }
  // parsed === "unsafe_frozen_croaring"
  if (cell.handle === 0 && cell.frozenCroaring !== null) {
    return cell.frozenCroaring.byteLength;
  }
  if (cell.handle === 0 && cell.flat === EMPTY_PORTABLE) {
    return 4;
  }
  return getCellSerializedSizeViaWasm(cell, 2);
};

RoaringBitmap32.prototype.serialize = function serialize(arg1, arg2) {
  if (arguments.length === 0) {
    throw new Error("RoaringBitmap32 serialization format argument was invalid");
  }
  const { format, buffer } = parseFormatAndBufferArgs(arg1, arg2, SerializationFormat, {
    allowBoolean: true,
    errorMessage: "RoaringBitmap32 serialization format argument was invalid",
  });

  if (buffer !== undefined && !isValidSerializeOutputBuffer(buffer)) {
    throw new Error("RoaringBitmap32 serialization buffer argument was invalid");
  }

  if (format === "uint32_array") {
    return serializeUint32Array(this.toUint32Array(), buffer);
  }

  const cell = this[SYM_CELL];

  if (format === "portable") {
    const src =
      cell.handle === 0 && cell.frozenCroaring === null
        ? cell.flat
        : serializeCellViaWasm(cell, 0);
    return writeSerializedOutput(src, buffer, false);
  }

  if (format === "croaring") {
    // Fast path for Flat portable when container mode (0x02 + portable) is selected: zero Wasm crossing.
    if (cell.handle === 0 && cell.frozenCroaring === null) {
      const flat = cell.flat;
      const portSize = flat.byteLength;
      const sizeAsArray = cellSize(cell) * 4 + 4;
      if (portSize < sizeAsArray || sizeAsArray >= 0x00fffffe) {
        const reqLen = portSize + 1;
        if (buffer !== undefined) {
          if (buffer.byteLength < reqLen) {
            throw new Error("RoaringBitmap32 serialization buffer is too small");
          }
          const dest = toUint8Array(buffer);
          dest[0] = 2;
          dest.set(flat, 1);
          return wrapOutputSlice(buffer, reqLen);
        }
        const out = allocOutputBuffer(reqLen, false);
        out[0] = 2;
        out.set(flat, 1);
        return out;
      }
    }
    const src = serializeCellViaWasm(cell, 1);
    return writeSerializedOutput(src, buffer, false);
  }

  // format === "unsafe_frozen_croaring" (newly allocated output is 32-byte aligned)
  const src =
    cell.handle === 0 && cell.frozenCroaring !== null
      ? cell.frozenCroaring
      : serializeCellViaWasm(cell, 2);
  return writeSerializedOutput(src, buffer, true);
};

RoaringBitmap32.prototype.deserialize = function deserialize(arg1, arg2) {
  checkNotFrozen(this);
  const data = deserializeToFlatData(arg1, arg2);
  freeCellHandleToFlat(this[SYM_CELL], data.flat, data.size, data.frozenCroaring, data.frozenMeta);
  this[SYM_CELL].version++;
  if (data.hardFrozen) {
    this[SYM_FROZEN] = -2;
  }
  return this;
};

// --- Async & File Instance Methods ---

RoaringBitmap32.prototype.serializeAsync = function serializeAsync(arg1, arg2) {
  const argLen = arguments.length;
  const acquired = beginTempFreeze(this);
  return Promise.resolve()
    .then(() => {
      if (argLen === 0) return this.serialize();
      if (argLen === 1) return this.serialize(arg1);
      return this.serialize(arg1, arg2);
    })
    .finally(() => {
      endTempFreeze(this, acquired);
    });
};

RoaringBitmap32.prototype.serializeFileAsync = function serializeFileAsync(filePath, format) {
  const acquired = beginTempFreeze(this);
  return Promise.resolve()
    .then(async () => {
      if (typeof filePath !== "string" || filePath.length === 0) {
        throw new TypeError("RoaringBitmap32::serializeFileAsync expects a valid file path");
      }
      const parsed = tryParseFormat(format, FileSerializationFormat, true);
      if (parsed === null) {
        throw new Error("RoaringBitmap32::serializeFileAsync format argument was invalid");
      }
      const fs = getNodeFs();
      if (isTextFormat(parsed)) {
        const content = serializeTextFormat(this.toUint32Array(), parsed);
        await fs.promises.writeFile(filePath, content, "utf8");
      } else {
        const buf = this.serialize(parsed);
        await fs.promises.writeFile(filePath, buf);
      }
      return this;
    })
    .finally(() => {
      endTempFreeze(this, acquired);
    });
};

RoaringBitmap32.prototype.toUint32ArrayAsync = function toUint32ArrayAsync(maxSizeOrOut) {
  const argLen = arguments.length;
  const acquired = beginTempFreeze(this);
  return Promise.resolve()
    .then(() => (argLen === 0 ? this.toUint32Array() : this.toUint32Array(maxSizeOrOut)))
    .finally(() => {
      endTempFreeze(this, acquired);
    });
};

// --- Iteration Methods ---

function iteratorMethod() {
  return new RoaringBitmap32Iterator(this);
}

RoaringBitmap32.prototype[Symbol.iterator] = iteratorMethod;
RoaringBitmap32.prototype.iterator = iteratorMethod;
RoaringBitmap32.prototype.keys = iteratorMethod;
RoaringBitmap32.prototype.values = iteratorMethod;

RoaringBitmap32.prototype.reverseIterator = function reverseIterator() {
  return new RoaringBitmap32ReverseIterator(this);
};

RoaringBitmap32.prototype.entries = function* entries() {
  for (const v of this) {
    yield [v, v];
  }
};

// --- Higher-Order Collection Methods ---

RoaringBitmap32.prototype.forEach = function forEach(fn, thisArg) {
  if (typeof fn !== "function") {
    throw new TypeError(`${fn} is not a function`);
  }
  let idx = 0;
  for (const v of this) {
    fn.call(thisArg, v, idx++, this);
  }
  return this;
};

RoaringBitmap32.prototype.map = function map(fn, thisArg, output) {
  if (typeof fn !== "function") {
    throw new TypeError(`${fn} is not a function`);
  }
  if (!output) {
    const result = new Array(cellSize(this[SYM_CELL]));
    let idx = 0;
    for (const v of this) {
      result[idx] = fn.call(thisArg, v, idx, this);
      idx++;
    }
    return result;
  }
  let idx = 0;
  for (const v of this) {
    output.push(fn.call(thisArg, v, idx++, this));
  }
  return output;
};

RoaringBitmap32.prototype.filter = function filter(fn, thisArg, output = []) {
  if (typeof fn !== "function") {
    throw new TypeError(`${fn} is not a function`);
  }
  let idx = 0;
  for (const v of this) {
    if (fn.call(thisArg, v, idx++, this)) {
      output.push(v);
    }
  }
  return output;
};

RoaringBitmap32.prototype.every = function every(fn, thisArg) {
  if (typeof fn !== "function") {
    throw new TypeError(`${fn} is not a function`);
  }
  let idx = 0;
  for (const v of this) {
    if (!fn.call(thisArg, v, idx++, this)) {
      return false;
    }
  }
  return true;
};

RoaringBitmap32.prototype.some = function some(fn, thisArg) {
  if (typeof fn !== "function") {
    throw new TypeError(`${fn} is not a function`);
  }
  let idx = 0;
  for (const v of this) {
    if (fn.call(thisArg, v, idx++, this)) {
      return true;
    }
  }
  return false;
};

RoaringBitmap32.prototype.find = function find(fn, thisArg) {
  if (typeof fn !== "function") {
    throw new TypeError(`${fn} is not a function`);
  }
  let idx = 0;
  for (const v of this) {
    if (fn.call(thisArg, v, idx++, this)) {
      return v;
    }
  }
  return undefined;
};

RoaringBitmap32.prototype.findIndex = function findIndex(fn, thisArg) {
  if (typeof fn !== "function") {
    throw new TypeError(`${fn} is not a function`);
  }
  let idx = 0;
  for (const v of this) {
    if (fn.call(thisArg, v, idx, this)) {
      return idx;
    }
    idx++;
  }
  return -1;
};

RoaringBitmap32.prototype.reduce = function reduce(fn, initialValue = 0) {
  if (typeof fn !== "function") {
    throw new TypeError(`${fn} is not a function`);
  }
  let acc = initialValue;
  let idx = 0;
  for (const v of this) {
    acc = fn(acc, v, idx++, this);
  }
  return acc;
};

RoaringBitmap32.prototype.reduceRight = function reduceRight(fn, initialValue = 0) {
  if (typeof fn !== "function") {
    throw new TypeError(`${fn} is not a function`);
  }
  let acc = initialValue;
  let idx = cellSize(this[SYM_CELL]) - 1;
  for (const v of this.reverseIterator()) {
    acc = fn(acc, v, idx--, this);
  }
  return acc;
};

// --- ES2025 Set Methods ---

RoaringBitmap32.prototype.union = function union(other) {
  if (other instanceof RoaringBitmap32) {
    return RoaringBitmap32.or(this, other);
  }
  const result = this.toSet();
  if (other) {
    const iter = other.keys();
    let step;
    while (!(step = iter.next()).done) {
      result.add(step.value);
    }
  }
  return result;
};

RoaringBitmap32.prototype.intersection = function intersection(other) {
  if (other instanceof RoaringBitmap32) {
    return RoaringBitmap32.and(this, other);
  }
  const result = new Set();
  if (other) {
    if (cellSize(this[SYM_CELL]) <= other.size) {
      for (const v of this) {
        if (other.has(v)) result.add(v);
      }
    } else {
      const iter = other.keys();
      let step;
      while (!(step = iter.next()).done) {
        if (hasImpl.call(this, step.value)) result.add(step.value);
      }
    }
  }
  return result;
};

RoaringBitmap32.prototype.difference = function difference(other) {
  if (other instanceof RoaringBitmap32) {
    return RoaringBitmap32.andNot(this, other);
  }
  const result = new Set();
  for (const v of this) {
    if (!other || !other.has(v)) result.add(v);
  }
  return result;
};

RoaringBitmap32.prototype.symmetricDifference = function symmetricDifference(other) {
  if (other instanceof RoaringBitmap32) {
    return RoaringBitmap32.xor(this, other);
  }
  const result = this.toSet();
  if (other) {
    const iter = other.keys();
    let step;
    while (!(step = iter.next()).done) {
      const v = step.value;
      if (result.has(v)) result.delete(v);
      else result.add(v);
    }
  }
  return result;
};

RoaringBitmap32.prototype.isSupersetOf = function isSupersetOf(other) {
  if (other instanceof RoaringBitmap32) {
    return this.isSuperset(other);
  }
  if (!other) return true;
  if (cellSize(this[SYM_CELL]) < other.size) return false;
  const iter = other.keys();
  let step;
  while (!(step = iter.next()).done) {
    if (!hasImpl.call(this, step.value)) return false;
  }
  return true;
};

RoaringBitmap32.prototype.isSubsetOf = function isSubsetOf(other) {
  if (other instanceof RoaringBitmap32) {
    return this.isSubset(other);
  }
  if (!other) return cellSize(this[SYM_CELL]) === 0;
  if (cellSize(this[SYM_CELL]) > other.size) return false;
  for (const v of this) {
    if (!other.has(v)) return false;
  }
  return true;
};

RoaringBitmap32.prototype.isDisjointFrom = function isDisjointFrom(other) {
  if (other instanceof RoaringBitmap32) {
    return !this.intersects(other);
  }
  if (!other) return true;
  if (cellSize(this[SYM_CELL]) <= other.size) {
    for (const v of this) {
      if (other.has(v)) return false;
    }
  } else {
    const iter = other.keys();
    let step;
    while (!(step = iter.next()).done) {
      if (hasImpl.call(this, step.value)) return false;
    }
  }
  return true;
};

// --- Static Methods ---

RoaringBitmap32.from = RoaringBitmap32;

RoaringBitmap32.of = function of() {
  const len = arguments.length;
  if (len === 0) return new RoaringBitmap32();
  const valid = new Uint32Array(len);
  let n = 0;
  for (let i = 0; i < len; i++) {
    const v = toUint32Fast(arguments[i]);
    if (v >= 0) valid[n++] = v;
  }
  if (n === 0) return new RoaringBitmap32();
  const slice = n === len ? valid : valid.subarray(0, n);
  const built = buildFlatFromBulkU32(slice, false);
  return createFromFlat(built.flat, built.size);
};

RoaringBitmap32.fromRange = function fromRange(start, end, step) {
  const params = parseRangeParams(start, end);
  if (params === null) return new RoaringBitmap32();
  let stepU32 = 1;
  if (typeof step === "number") {
    stepU32 = step >>> 0;
    if (stepU32 === 0) stepU32 = 1;
  }
  const w = getWasm();
  const outLen = w.flat_from_range(params[0], params[1], stepU32) >>> 0;
  return createFromFlat(readOutCopy(outLen), -1);
};

RoaringBitmap32.addOffset = function addOffset(bitmap, offset) {
  if (arguments.length < 2 || !(bitmap instanceof RoaringBitmap32)) {
    throw new TypeError("RoaringBitmap32::addOffset expects a RoaringBitmap32 and a number");
  }
  let off = +offset;
  if (Number.isNaN(off)) {
    off = 0;
  } else if (off > UINT32_SPAN) {
    off = UINT32_SPAN;
  } else if (off < -UINT32_SPAN) {
    off = -UINT32_SPAN;
  } else {
    off = Math.trunc(off);
  }
  const cell = bitmap[SYM_CELL];
  const w = getWasm();
  let outLen;
  if (cell.handle !== 0) {
    outLen = w.add_offset_mixed(1, cell.handle, 0, off) >>> 0;
  } else if (cell.frozenCroaring !== null) {
    const fc = cell.frozenCroaring;
    const ptr = writeScratchIn(fc);
    outLen = w.add_offset_mixed(2, ptr, fc.byteLength, off) >>> 0;
  } else {
    const ptr = writeScratchIn(cell.flat);
    outLen = w.add_offset_mixed(0, ptr, cell.flat.byteLength, off) >>> 0;
  }
  return createFromFlat(readOutCopy(outLen), -1);
};

RoaringBitmap32.and = function and(a, b) {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap32) || !(b instanceof RoaringBitmap32)) {
    throw new TypeError("RoaringBitmap32::and expects two RoaringBitmap32 instances");
  }
  return runMixedBinaryToFlat(0, a, b);
};

RoaringBitmap32.or = function or(a, b) {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap32) || !(b instanceof RoaringBitmap32)) {
    throw new TypeError("RoaringBitmap32::or expects two RoaringBitmap32 instances");
  }
  return runMixedBinaryToFlat(1, a, b);
};

RoaringBitmap32.andNot = function andNot(a, b) {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap32) || !(b instanceof RoaringBitmap32)) {
    throw new TypeError("RoaringBitmap32::andnot expects two RoaringBitmap32 instances");
  }
  return runMixedBinaryToFlat(2, a, b);
};

RoaringBitmap32.xor = function xor(a, b) {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap32) || !(b instanceof RoaringBitmap32)) {
    throw new TypeError("RoaringBitmap32::xor expects two RoaringBitmap32 instances");
  }
  return runMixedBinaryToFlat(3, a, b);
};

RoaringBitmap32.orMany = function orMany() {
  return runMixedMany(false, arguments);
};

RoaringBitmap32.xorMany = function xorMany() {
  return runMixedMany(true, arguments);
};

RoaringBitmap32.swap = function swap(a, b) {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap32) || !(b instanceof RoaringBitmap32)) {
    throw new TypeError("RoaringBitmap32::swap expects two RoaringBitmap32 instances");
  }
  if (a[SYM_FROZEN] !== 0 || b[SYM_FROZEN] !== 0) {
    throw new Error(FROZEN_ERROR_MSG);
  }
  if (a === b || a[SYM_CELL] === b[SYM_CELL]) return undefined;

  const ca = a[SYM_CELL];
  const cb = b[SYM_CELL];
  if (ca.handle !== 0 && cb.handle !== 0) {
    getWasm().handle_swap(ca.handle, cb.handle);
  } else {
    if (ca.handle !== 0) handleRegistry.unregister(ca);
    if (cb.handle !== 0) handleRegistry.unregister(cb);

    const tmpH = ca.handle;
    const tmpF = ca.flat;
    const tmpS = ca.size;
    const tmpM = ca.mutCount;

    ca.handle = cb.handle;
    ca.flat = cb.flat;
    ca.size = cb.size;
    ca.mutCount = cb.mutCount;

    cb.handle = tmpH;
    cb.flat = tmpF;
    cb.size = tmpS;
    cb.mutCount = tmpM;

    if (ca.handle !== 0) handleRegistry.register(ca, ca.handle, ca);
    if (cb.handle !== 0) handleRegistry.register(cb, cb.handle, cb);
  }
  ca.version++;
  cb.version++;
  return undefined;
};

RoaringBitmap32.deserialize = function deserialize(arg1, arg2) {
  const data = deserializeToFlatData(arg1, arg2);
  const cell = createCell(data.flat, data.size, data.frozenCroaring, data.frozenMeta);
  return createFromCell(cell, data.hardFrozen ? -2 : 0);
};

RoaringBitmap32.unsafeFrozenView = function unsafeFrozenView(arg1, arg2) {
  if (arguments.length < 2) {
    throw new Error("RoaringBitmap32::unsafeFrozenView expects a format and a buffer arguments");
  }
  const { format, buffer } = parseFormatAndBufferArgs(arg1, arg2, FrozenViewFormat, {
    allowBoolean: false,
    errorMessage: "RoaringBitmap32::unsafeFrozenView format argument is invalid",
  });

  if (buffer === null || buffer === undefined) {
    throw new Error("RoaringBitmap32::unsafeFrozenView failed to deserialize the input");
  }
  const u8 = toUint8Array(buffer);
  if (u8 === null) {
    throw new Error("RoaringBitmap32::unsafeFrozenView buffer argument was invalid");
  }

  if (format === "unsafe_frozen_croaring") {
    if (!isBufferAligned(buffer, 32)) {
      throw new Error(
        "RoaringBitmap32::unsafeFrozenView with format unsafe_frozen_croaring requires the buffer to be 32 bytes aligned. " +
          "You can use bufferAlignedAlloc, bufferAlignedAllocUnsafe or ensureBufferAligned exposed by the roaring library.",
      );
    }
    const meta = parseFrozenCroaringMeta(u8);
    if (meta === null) {
      throw new Error("RoaringBitmap32::unsafeFrozenView failed to deserialize the input");
    }
    // True zero-copy, zero-container-build hard-frozen view over caller's bytes
    return createFromCell(createCell(null, -1, u8, meta), -2);
  }

  // format === "unsafe_frozen_portable"
  const hdr = validatePortableHeaderFast(u8);
  if (hdr === null) {
    throw new Error("RoaringBitmap32::unsafeFrozenView failed to deserialize the input");
  }
  const viewBytes = hdr.consumed === u8.byteLength ? u8 : u8.subarray(0, hdr.consumed);
  // True zero-copy, zero-container-build hard-frozen view over caller's portable bytes
  return createFromCell(createCell(viewBytes, hdr.size, null, null), -2);
};

RoaringBitmap32.deserializeAsync = function deserializeAsync(arg1, arg2, cb) {
  const callback = typeof cb === "function" ? cb : undefined;
  return dispatchCallbackOrPromise(callback, () => RoaringBitmap32.deserialize(arg1, arg2));
};

function normalizeFileReadError(err, filePath) {
  if (err && err.code === "ENOENT") {
    err.message = `ENOENT, No such file or directory, open '${filePath}'`;
    if (!err.syscall) err.syscall = "open";
    if (!err.path) err.path = filePath;
  }
  return err;
}

RoaringBitmap32.deserializeFile = function deserializeFile(filePath, format) {
  if (typeof filePath !== "string" || filePath.length === 0) {
    throw new TypeError("RoaringBitmap32::deserializeFile expects a valid file path");
  }
  const parsed = tryParseFormat(format, FileDeserializationFormat, true);
  if (parsed === null) {
    throw new Error("RoaringBitmap32::deserializeFile format argument was invalid");
  }
  const fs = getNodeFs();
  let buf;
  try {
    buf = fs.readFileSync(filePath);
  } catch (err) {
    throw normalizeFileReadError(err, filePath);
  }
  return RoaringBitmap32.deserialize(buf, parsed);
};

RoaringBitmap32.deserializeFileAsync = function deserializeFileAsync(filePath, format, cb) {
  const callback = typeof cb === "function" ? cb : undefined;
  return dispatchCallbackOrPromise(callback, async () => {
    if (typeof filePath !== "string" || filePath.length === 0) {
      throw new TypeError("RoaringBitmap32::deserializeFileAsync expects a valid file path");
    }
    const parsed = tryParseFormat(format, FileDeserializationFormat, true);
    if (parsed === null) {
      throw new Error("RoaringBitmap32::deserializeFileAsync format argument was invalid");
    }
    const fs = getNodeFs();
    let buf;
    try {
      buf = await fs.promises.readFile(filePath);
    } catch (err) {
      throw normalizeFileReadError(err, filePath);
    }
    return RoaringBitmap32.deserialize(buf, parsed);
  });
};

RoaringBitmap32.deserializeParallelAsync = function deserializeParallelAsync(buffers, format, cb) {
  const callback = typeof cb === "function" ? cb : undefined;
  return dispatchCallbackOrPromise(callback, () => {
    if (!Array.isArray(buffers)) {
      throw new TypeError("RoaringBitmap32::deserializeParallelAsync expects an array of buffers");
    }
    if (buffers.length > 0x01ffffff) {
      throw new RangeError("RoaringBitmap32::deserializeParallelAsync array length exceeds maximum");
    }
    const parsed = tryParseFormat(format, DeserializationFormat, true);
    if (parsed === null) {
      throw new Error("RoaringBitmap32::deserializeParallelAsync format argument was invalid");
    }
    const len = buffers.length;
    const result = new Array(len);
    for (let i = 0; i < len; i++) {
      result[i] = RoaringBitmap32.deserialize(buffers[i], parsed);
    }
    return result;
  });
};

RoaringBitmap32.fromArrayAsync = function fromArrayAsync(values, cb) {
  if (values instanceof RoaringBitmap32) {
    throw new TypeError("RoaringBitmap32::fromArrayAsync cannot be called with a RoaringBitmap32 instance");
  }
  let input = values;
  let callback = typeof cb === "function" ? cb : undefined;
  if (typeof values === "function") {
    callback = values;
    input = undefined;
  }
  return dispatchCallbackOrPromise(callback, () => {
    const bm = new RoaringBitmap32(input);
    bm.runOptimize();
    bm.shrinkToFit();
    return bm;
  });
};

RoaringBitmap32.getInstancesCount = function getInstancesCount() {
  return _instancesCount;
};

function getRoaringUsedMemory() {
  if (!isInitialized()) return 0;
  return getWasm().handle_live_bytes() >>> 0;
}

module.exports = {
  RoaringBitmap32,
  RoaringBitmap32Iterator,
  RoaringBitmap32ReverseIterator,
  getRoaringUsedMemory,
};
