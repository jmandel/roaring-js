"use strict";

/**
 * `RoaringBitmap64` — 64-bit Roaring bitmap (RoaringTreemap architecture over `RoaringBitmap32`).
 *
 * Representation:
 * - Sorted parallel arrays `cell.keys: number[]` (strictly increasing uint32 high words `0..=0xFFFFFFFF`)
 *   and `cell.chunks: RoaringBitmap32[]` (every chunk strictly non-empty).
 * - Automatically inherits Wasm `simd128` 32-bit kernels and the V8-GC-visible Hybrid memory design
 *   (zero Wasm memory leak even without `dispose()`).
 * - Strict `BigInt` domain `[0n, 18446744073709551615n]` (`0n..=0xFFFFFFFFFFFFFFFFn`):
 *   no string coercion, no number/float coercion, nothing through float32.
 * - Portable 64-bit wire format compatible with CRoaring / Rust `roaring::RoaringTreemap` / Java / Go
 *   (`RoaringFormatSpec#extension-for-64-bit-implementations`).
 */

const { RoaringBitmap32 } = require("./bitmap32");
const {
  hasBuffer,
  isArrayBuffer,
  isSharedArrayBuffer,
  isValidSerializeOutputBuffer,
  toUint8Array,
  wrapOutputSlice,
  allocOutputBuffer,
  isTextFormat,
  tryParseFormat,
} = require("./formats");
const { createIterator64Classes } = require("./iterators64");

const UINT32_MAX = 0xffffffff;
const UINT32_SPAN = 4294967296;
const MAX_U64 = 0xffffffffffffffffn;
const SPAN_U64 = 0x10000000000000000n;
const MASK_32 = 0xffffffffn;
const MAX_STRING_LEN = 536870880;
const MAX_TYPED_ARRAY_U64_LEN = 0x0fffffff; // 2 GiB / 8 bytes
const MAX_RANGE_CHUNKS = 65536;
const FROZEN_ERROR_MSG = "This bitmap is frozen and cannot be modified";

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

const SERIAL_COOKIE_NO_RUN = 12346;
const SERIAL_COOKIE = 12347;
const NO_OFFSET_THRESHOLD = 4;
const MAX_ARRAY_CARD = 4096;
const BITSET_BYTES = 8192;

const SerializationFormat64 = Object.freeze({
  portable: "portable",
  biguint64_array: "biguint64_array",
  comma_separated_values: "comma_separated_values",
  tab_separated_values: "tab_separated_values",
  newline_separated_values: "newline_separated_values",
  json_array: "json_array",
});

const DeserializationFormat64 = SerializationFormat64;
const FileSerializationFormat64 = SerializationFormat64;
const FileDeserializationFormat64 = SerializationFormat64;

const SYM_CELL = Symbol("roaring64.cell");
const SYM_FROZEN = Symbol("roaring64.frozen");
const SYM_VIEW = Symbol("roaring64.readonlyView");

// Track live non-readonly-view instances for RoaringBitmap64.getInstancesCount().
let _instancesCount = 0;
const instanceRegistry = new FinalizationRegistry(() => {
  _instancesCount--;
});

function registerInstance(inst) {
  _instancesCount++;
  instanceRegistry.register(inst, 1);
}

function createCell(keys, chunks, size = -1n) {
  return {
    keys,
    chunks,
    size,
    version: 0,
  };
}

function cellSize(cell) {
  if (cell.size >= 0n) return cell.size;
  const chunks = cell.chunks;
  let total = 0n;
  for (let i = 0; i < chunks.length; i++) {
    total += BigInt(chunks[i].size);
  }
  cell.size = total;
  return total;
}

const DESC_SIZE = {
  get() {
    return cellSize(this[SYM_CELL]);
  },
  enumerable: true,
  configurable: true,
};
const DESC_IS_EMPTY = {
  get() {
    return this[SYM_CELL].chunks.length === 0;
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

function disposeChunks(chunks) {
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    if (!c.isFrozen) {
      c.dispose();
    }
  }
}

// --- Value & Index Helpers ---

function isStrictUint64(v) {
  return typeof v === "bigint" && v >= 0n && v <= MAX_U64;
}

function isStrictNonNegRank(v) {
  if (typeof v === "bigint") {
    return v >= 0n && v <= MAX_U64;
  }
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && (v !== 0 || 1 / v === Infinity);
}

function parseFromIndex(val) {
  if (typeof val === "bigint") return { kind: "finite", value: val };
  if (typeof val === "number") {
    if (Number.isNaN(val) || val === 0) return { kind: "finite", value: 0n };
    if (val === Infinity) return { kind: "posInf", value: 0n };
    if (val === -Infinity) return { kind: "negInf", value: 0n };
    return { kind: "finite", value: BigInt(Math.trunc(val)) };
  }
  if (val === undefined) return { kind: "finite", value: 0n };
  if (typeof val === "symbol") {
    throw new TypeError("Cannot convert a Symbol value to a number");
  }
  const n = Number(val);
  if (Number.isNaN(n) || n === 0) return { kind: "finite", value: 0n };
  if (n === Infinity) return { kind: "posInf", value: 0n };
  if (n === -Infinity) return { kind: "negInf", value: 0n };
  return { kind: "finite", value: BigInt(Math.trunc(n)) };
}

function parseRangeParams64(arg0, arg1) {
  let min;
  if (arg0 === undefined) {
    min = 0n;
  } else if (typeof arg0 === "bigint") {
    min = arg0;
  } else {
    return null;
  }

  let max;
  if (arg1 === undefined) {
    max = SPAN_U64;
  } else if (typeof arg1 === "bigint") {
    max = arg1;
  } else {
    return null;
  }

  if (min > MAX_U64 || max <= 0n) return null;
  if (min < 0n) min = 0n;
  if (max > SPAN_U64) max = SPAN_U64;
  if (min >= max) return null;
  return [min, max];
}

function parseRangeU64Offset(val) {
  if (typeof val === "bigint") {
    if (val <= 0n) return 0n;
    if (val >= SPAN_U64) return SPAN_U64;
    return val;
  }
  if (typeof val === "number") {
    if (Number.isNaN(val)) {
      throw new Error("RoaringBitmap64::rangeBigUint64Array - offset argument must be a valid integer");
    }
    if (val <= 0) return 0n;
    if (!Number.isFinite(val)) return SPAN_U64;
    return BigInt(Math.floor(val));
  }
  throw new Error("RoaringBitmap64::rangeBigUint64Array - offset argument must be a valid integer");
}

function parseRangeU64Limit(val) {
  if (typeof val === "bigint") {
    if (val <= 0n) return 0;
    if (val >= BigInt(MAX_TYPED_ARRAY_U64_LEN)) return MAX_TYPED_ARRAY_U64_LEN;
    return Number(val);
  }
  if (typeof val === "number") {
    if (Number.isNaN(val)) {
      throw new Error("RoaringBitmap64::rangeBigUint64Array - limit argument must be a valid integer");
    }
    if (val <= 0) return 0;
    if (val >= MAX_TYPED_ARRAY_U64_LEN) return MAX_TYPED_ARRAY_U64_LEN;
    return Math.floor(val);
  }
  throw new Error("RoaringBitmap64::rangeBigUint64Array - limit argument must be a valid integer");
}

function clampNonNegSafeInt(val, fallback) {
  if (typeof val === "bigint") {
    if (val <= 0n) return 0;
    if (val >= BigInt(MAX_TYPED_ARRAY_U64_LEN)) return MAX_TYPED_ARRAY_U64_LEN;
    return Number(val);
  }
  if (typeof val !== "number" || Number.isNaN(val)) return fallback;
  if (val <= 0) return 0;
  if (val >= MAX_TYPED_ARRAY_U64_LEN) return MAX_TYPED_ARRAY_U64_LEN;
  return Math.floor(val);
}

function clampNonNegBigInt(val, fallback) {
  if (typeof val === "bigint") {
    if (val <= 0n) return 0n;
    if (val >= SPAN_U64) return SPAN_U64;
    return val;
  }
  if (typeof val !== "number" || Number.isNaN(val)) return fallback;
  if (val <= 0) return 0n;
  if (!Number.isFinite(val)) return SPAN_U64;
  return BigInt(Math.floor(val));
}

function extractU64OutputBuffer(out, methodName) {
  if (out instanceof BigUint64Array) {
    return { output: out, view: out, isU64: true };
  }
  if (out instanceof BigInt64Array) {
    return {
      output: out,
      view: new BigUint64Array(out.buffer, out.byteOffset, out.length),
      isU64: false,
    };
  }
  if (isArrayBuffer(out) || isSharedArrayBuffer(out)) {
    return {
      output: out,
      view: new BigUint64Array(out, 0, Math.floor(out.byteLength / 8)),
      isU64: false,
    };
  }
  throw new Error(
    `RoaringBitmap64::${methodName} - ${methodName === "rangeBigUint64Array" ? "output " : ""}argument must be a BigUint64Array, BigInt64Array or ArrayBuffer`,
  );
}

function finalizeU64Output(info, written) {
  if (info.isU64 && info.output.length === written) {
    return info.output;
  }
  return new BigUint64Array(info.view.buffer, info.view.byteOffset, written);
}

// --- Sorted Key Search Helpers ---

function findKey(keys, target) {
  let lo = 0;
  let hi = keys.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const k = keys[mid];
    if (k === target) return mid;
    if (k < target) lo = mid + 1;
    else hi = mid - 1;
  }
  return ~lo;
}

function lowerBound(keys, target) {
  let lo = 0;
  let hi = keys.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (keys[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// --- Bulk Grouping Helpers ---

/**
 * Growable Uint32 bucket for high-speed bulk grouping without per-element JS boxing.
 */
function createBucket(initialCap = 16) {
  return {
    data: new Uint32Array(initialCap),
    len: 0,
  };
}

function pushBucket(bucket, lo) {
  if (bucket.len === bucket.data.length) {
    const nextCap = bucket.data.length < 65536 ? bucket.data.length * 2 : bucket.data.length + (bucket.data.length >>> 1);
    const next = new Uint32Array(nextCap);
    next.set(bucket.data);
    bucket.data = next;
  }
  bucket.data[bucket.len++] = lo;
}

/**
 * Groups `BigUint64Array`, `BigInt64Array`, `ArrayBuffer`/`SharedArrayBuffer` (when allowed),
 * `Array<bigint>`, or `Iterable<bigint>` into sorted `{ keys: number[], chunks: RoaringBitmap32[] }`.
 *
 * When `filterKeys` is provided (a `Set<number>` or `null`), only entries whose `hi` is in `filterKeys`
 * are collected (fast path for `removeMany` / `andInPlace`).
 */
function groupBulkValues(values, allowArrayBuffer, filterKeySet = null) {
  const buckets = new Map();
  let lastHi = -1;
  let lastBucket = null;

  function addPair(hi, lo) {
    if (filterKeySet !== null && !filterKeySet.has(hi)) return;
    if (hi === lastHi) {
      pushBucket(lastBucket, lo);
      return;
    }
    let b = buckets.get(hi);
    if (b === undefined) {
      b = createBucket();
      buckets.set(hi, b);
    }
    lastHi = hi;
    lastBucket = b;
    pushBucket(b, lo);
  }

  if (values instanceof BigUint64Array || values instanceof BigInt64Array) {
    const count = values.length;
    if (count > 0) {
      if (IS_LITTLE_ENDIAN) {
        const u32 = new Uint32Array(values.buffer, values.byteOffset, count * 2);
        for (let i = 0; i < count; i++) {
          addPair(u32[i * 2 + 1], u32[i * 2]);
        }
      } else {
        const dv = new DataView(values.buffer, values.byteOffset, values.byteLength);
        for (let i = 0; i < count; i++) {
          const lo = dv.getUint32(i * 8, true);
          const hi = dv.getUint32(i * 8 + 4, true);
          addPair(hi, lo);
        }
      }
    }
  } else if (allowArrayBuffer && (isArrayBuffer(values) || isSharedArrayBuffer(values))) {
    const count = Math.floor(values.byteLength / 8);
    if (count > 0) {
      if (IS_LITTLE_ENDIAN) {
        const u32 = new Uint32Array(values, 0, count * 2);
        for (let i = 0; i < count; i++) {
          addPair(u32[i * 2 + 1], u32[i * 2]);
        }
      } else {
        const dv = new DataView(values, 0, count * 8);
        for (let i = 0; i < count; i++) {
          addPair(dv.getUint32(i * 8 + 4, true), dv.getUint32(i * 8, true));
        }
      }
    }
  } else if (Array.isArray(values)) {
    const count = values.length;
    for (let i = 0; i < count; i++) {
      const v = values[i];
      if (isStrictUint64(v)) {
        addPair(Number(v >> 32n), Number(v & MASK_32));
      }
    }
  } else if (values !== null && typeof values === "object" && typeof values[Symbol.iterator] === "function") {
    for (const v of values) {
      if (isStrictUint64(v)) {
        addPair(Number(v >> 32n), Number(v & MASK_32));
      }
    }
  } else if (values !== null && typeof values === "object" && typeof values.length === "number") {
    const count = Math.max(0, Math.floor(values.length));
    for (let i = 0; i < count; i++) {
      const v = values[i];
      if (isStrictUint64(v)) {
        addPair(Number(v >> 32n), Number(v & MASK_32));
      }
    }
  } else if (values === null || typeof values !== "object") {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }

  if (buckets.size === 0) {
    return { keys: [], chunks: [] };
  }

  const keys = Array.from(buckets.keys()).sort((a, b) => a - b);
  const chunks = new Array(keys.length);
  for (let i = 0; i < keys.length; i++) {
    const b = buckets.get(keys[i]);
    const slice = b.len === b.data.length ? b.data : b.data.subarray(0, b.len);
    chunks[i] = new RoaringBitmap32(slice);
  }
  return { keys, chunks };
}

function createFromParts(keys, chunks, size = -1n) {
  const bm = Object.create(RoaringBitmap64.prototype);
  bm[SYM_CELL] = createCell(keys, chunks, size);
  bm[SYM_FROZEN] = 0;
  bm[SYM_VIEW] = null;
  defineOwnBitmapProps(bm);
  registerInstance(bm);
  return bm;
}

// --- Portable 64-bit, BigUint64Array & Text Codecs ---

function readU16LE(b, off) {
  return b[off] | (b[off + 1] << 8);
}

function readU32LE(b, off) {
  return (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0;
}

/**
 * Computes and strictly validates the exact byte length of a single portable 32-bit RoaringBitmap
 * starting at `u8[start]`. Throws on any invalid cookie, header, offset mismatch, or truncation.
 */
function measurePortable32(u8, start) {
  const rem = u8.byteLength - start;
  if (rem < 4) {
    throw new Error("RoaringBitmap64 deserialization - truncated 32-bit portable chunk header");
  }
  const cookieWord = readU32LE(u8, start);
  const low16 = cookieWord & 0xffff;

  if (low16 === SERIAL_COOKIE_NO_RUN) {
    if (cookieWord !== SERIAL_COOKIE_NO_RUN || rem < 8) {
      throw new Error("RoaringBitmap64 deserialization - invalid 32-bit portable cookie");
    }
    const numContainers = readU32LE(u8, start + 4);
    if (numContainers === 0) return 8;
    if (numContainers > 65536) {
      throw new Error("RoaringBitmap64 deserialization - invalid container count");
    }
    const descOff = start + 8;
    const offsetsOff = descOff + 4 * numContainers;
    let expectedRel = 8 + 8 * numContainers;
    if (expectedRel > rem) {
      throw new Error("RoaringBitmap64 deserialization - truncated 32-bit portable header");
    }
    for (let i = 0; i < numContainers; i++) {
      const off = readU32LE(u8, offsetsOff + 4 * i);
      if (off !== expectedRel) {
        throw new Error("RoaringBitmap64 deserialization - invalid 32-bit portable container offset");
      }
      const card = readU16LE(u8, descOff + 4 * i + 2) + 1;
      expectedRel += card <= MAX_ARRAY_CARD ? card * 2 : BITSET_BYTES;
      if (expectedRel > rem) {
        throw new Error("RoaringBitmap64 deserialization - truncated 32-bit portable container data");
      }
    }
    return expectedRel;
  }

  if (low16 === SERIAL_COOKIE) {
    const numContainers = (cookieWord >>> 16) + 1;
    if (numContainers > 65536) {
      throw new Error("RoaringBitmap64 deserialization - invalid container count");
    }
    const rbOff = start + 4;
    const rbLen = (numContainers + 7) >> 3;
    const descOff = rbOff + rbLen;
    const hasOffsets = numContainers >= NO_OFFSET_THRESHOLD;
    const offsetsOff = descOff + 4 * numContainers;
    let expectedRel = 4 + rbLen + 4 * numContainers + (hasOffsets ? 4 * numContainers : 0);
    if (expectedRel > rem) {
      throw new Error("RoaringBitmap64 deserialization - truncated 32-bit portable run header");
    }
    for (let i = 0; i < numContainers; i++) {
      if (hasOffsets) {
        const off = readU32LE(u8, offsetsOff + 4 * i);
        if (off !== expectedRel) {
          throw new Error("RoaringBitmap64 deserialization - invalid 32-bit portable container offset");
        }
      }
      const isRun = ((u8[rbOff + (i >> 3)] >> (i & 7)) & 1) !== 0;
      if (isRun) {
        if (expectedRel + 2 > rem) {
          throw new Error("RoaringBitmap64 deserialization - truncated run container header");
        }
        const nRuns = readU16LE(u8, start + expectedRel);
        expectedRel += 2 + 4 * nRuns;
      } else {
        const card = readU16LE(u8, descOff + 4 * i + 2) + 1;
        expectedRel += card <= MAX_ARRAY_CARD ? card * 2 : BITSET_BYTES;
      }
      if (expectedRel > rem) {
        throw new Error("RoaringBitmap64 deserialization - truncated 32-bit portable container data");
      }
    }
    return expectedRel;
  }

  throw new Error("RoaringBitmap64 deserialization - invalid 32-bit portable cookie");
}

function serializeBigUint64Array(u64arr, outBuf) {
  const count = u64arr.length;
  const reqBytes = count * 8;

  let destU8;
  let result;
  if (outBuf !== undefined) {
    if (!isValidSerializeOutputBuffer(outBuf)) {
      throw new Error("RoaringBitmap64 serialization buffer argument was invalid");
    }
    if (outBuf.byteLength < reqBytes) {
      throw new Error("RoaringBitmap64 serialization buffer is too small");
    }
    destU8 = toUint8Array(outBuf);
    result = wrapOutputSlice(outBuf, reqBytes);
  } else {
    result = allocOutputBuffer(reqBytes, false);
    destU8 = toUint8Array(result);
  }

  if (count > 0) {
    if (IS_LITTLE_ENDIAN) {
      const srcU8 = new Uint8Array(u64arr.buffer, u64arr.byteOffset, reqBytes);
      destU8.set(srcU8, 0);
    } else {
      const dv = new DataView(destU8.buffer, destU8.byteOffset, reqBytes);
      for (let i = 0; i < count; i++) {
        dv.setBigUint64(i * 8, u64arr[i], true);
      }
    }
  }

  return result;
}

function deserializeBigUint64Array(u8) {
  const len = u8.byteLength;
  if (len === 0) return new BigUint64Array(0);
  if ((len & 7) !== 0) {
    throw new Error("RoaringBitmap64 deserialization - biguint64_array buffer length must be a multiple of 8");
  }
  const count = len / 8;
  const out = new BigUint64Array(count);
  if (IS_LITTLE_ENDIAN) {
    new Uint8Array(out.buffer).set(u8);
  } else {
    const dv = new DataView(u8.buffer, u8.byteOffset, len);
    for (let i = 0; i < count; i++) {
      out[i] = dv.getBigUint64(i * 8, true);
    }
  }
  return out;
}

function serializeTextFormat64(bm, format) {
  let sep;
  let prefix = "";
  let suffix = "";
  let emptyResult = "";

  switch (format) {
    case "comma_separated_values":
      sep = ",";
      emptyResult = "";
      break;
    case "tab_separated_values":
      sep = "\t";
      emptyResult = "";
      break;
    case "newline_separated_values":
      sep = "\n";
      suffix = "\n";
      emptyResult = "\n";
      break;
    case "json_array":
      sep = ",";
      prefix = "[";
      suffix = "]";
      emptyResult = "[]";
      break;
    default:
      throw new Error(`RoaringBitmap64 text serialization format "${format}" is invalid`);
  }

  if (bm.isEmpty) return emptyResult;

  const chunks = [];
  const CHUNK = 8192;
  let parts = [];
  for (const v of bm) {
    parts.push(v.toString());
    if (parts.length === CHUNK) {
      chunks.push(parts.join(sep));
      parts = [];
    }
  }
  if (parts.length > 0) {
    chunks.push(parts.join(sep));
  }
  return prefix + chunks.join(sep) + suffix;
}

function encodeAsciiBytes(str) {
  if (hasBuffer) return Buffer.from(str, "utf8");
  if (typeof TextEncoder === "function") return new TextEncoder().encode(str);
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
  return out;
}

function deserializeTextFormat64(buf, format) {
  if (!isTextFormat(format)) {
    throw new Error(`RoaringBitmap64 text deserialization format "${format}" is invalid`);
  }
  if (buf === null || buf === undefined) {
    return { keys: [], chunks: [] };
  }

  let u8;
  if (typeof buf === "string") {
    if (buf.length === 0) return { keys: [], chunks: [] };
    u8 = encodeAsciiBytes(buf);
  } else {
    u8 = toUint8Array(buf);
    if (u8 === null) {
      throw new Error("RoaringBitmap64 deserialization buffer argument was invalid");
    }
  }

  const len = u8.byteLength;
  if (len === 0) return { keys: [], chunks: [] };

  const buckets = new Map();
  let lastHi = -1;
  let lastBucket = null;

  function emit(val) {
    const hi = Number(val >> 32n);
    const lo = Number(val & MASK_32);
    if (hi === lastHi) {
      pushBucket(lastBucket, lo);
      return;
    }
    let b = buckets.get(hi);
    if (b === undefined) {
      b = createBucket();
      buckets.set(hi, b);
    }
    lastHi = hi;
    lastBucket = b;
    pushBucket(b, lo);
  }

  let inNumber = false;
  let isNegative = false;
  let overflow = false;
  let acc = 0n;

  for (let i = 0; i < len; i++) {
    const c = u8[i];
    if (c >= 48 && c <= 57) {
      const digit = BigInt(c - 48);
      if (!inNumber) {
        inNumber = true;
        acc = digit;
        overflow = false;
      } else if (!overflow) {
        acc = acc * 10n + digit;
        if (acc > MAX_U64) {
          overflow = true;
        }
      }
    } else {
      if (inNumber) {
        if (!isNegative && !overflow) {
          emit(acc);
        }
        inNumber = false;
        overflow = false;
      }
      isNegative = c === 45; // '-'
    }
  }

  if (inNumber && !isNegative && !overflow) {
    emit(acc);
  }

  if (buckets.size === 0) return { keys: [], chunks: [] };
  const keys = Array.from(buckets.keys()).sort((a, b) => a - b);
  const chunks = new Array(keys.length);
  for (let i = 0; i < keys.length; i++) {
    const b = buckets.get(keys[i]);
    const slice = b.len === b.data.length ? b.data : b.data.subarray(0, b.len);
    chunks[i] = new RoaringBitmap32(slice);
  }
  return { keys, chunks };
}

function tryParseFormat64(value) {
  if (value === true) return "portable";
  if (typeof value === "string") {
    return Object.prototype.hasOwnProperty.call(SerializationFormat64, value) ? SerializationFormat64[value] : null;
  }
  return null;
}

/**
 * Parses serialize args: `()`, `(format)`, `(outBuf)`, `(format, outBuf)`, `(outBuf, format)`.
 * Defaults to `"portable"` when format is omitted or `undefined`.
 */
function parseSerialize64Args(args) {
  const len = args.length;
  if (len === 0 || (len === 1 && args[0] === undefined)) {
    return { format: "portable", buffer: undefined };
  }
  if (len === 1) {
    const a0 = args[0];
    const f0 = tryParseFormat64(a0);
    if (f0 !== null) return { format: f0, buffer: undefined };
    if (isValidSerializeOutputBuffer(a0)) return { format: "portable", buffer: a0 };
    throw new Error("RoaringBitmap64 serialization format argument was invalid");
  }
  const a0 = args[0];
  const a1 = args[1];
  if (a0 === undefined && a1 === undefined) {
    return { format: "portable", buffer: undefined };
  }
  if (a0 === undefined) {
    const f1 = tryParseFormat64(a1);
    if (f1 !== null) return { format: f1, buffer: undefined };
    if (isValidSerializeOutputBuffer(a1)) return { format: "portable", buffer: a1 };
    throw new Error("RoaringBitmap64 serialization format argument was invalid");
  }
  if (a1 === undefined) {
    const f0 = tryParseFormat64(a0);
    if (f0 !== null) return { format: f0, buffer: undefined };
    if (isValidSerializeOutputBuffer(a0)) return { format: "portable", buffer: a0 };
    throw new Error("RoaringBitmap64 serialization format argument was invalid");
  }
  const f0 = tryParseFormat64(a0);
  if (f0 !== null) {
    return { format: f0, buffer: a1 };
  }
  const f1 = tryParseFormat64(a1);
  if (f1 !== null) {
    return { format: f1, buffer: a0 };
  }
  throw new Error("RoaringBitmap64 serialization format argument was invalid");
}

/**
 * Parses deserialize args: `(buf)`, `(buf, format)`, `(format, buf)`.
 * Defaults to `"portable"` when format is omitted or `undefined`.
 */
function parseDeserialize64Args(args) {
  const len = args.length;
  if (len === 0) {
    return { format: "portable", buffer: undefined };
  }
  if (len === 1 || args[1] === undefined) {
    const a0 = args[0];
    const f0 = tryParseFormat64(a0);
    if (f0 !== null) {
      return { format: f0, buffer: undefined };
    }
    return { format: "portable", buffer: a0 };
  }
  const a0 = args[0];
  const a1 = args[1];
  const f1 = tryParseFormat64(a1);
  if (f1 !== null) {
    return { format: f1, buffer: a0 };
  }
  const f0 = tryParseFormat64(a0);
  if (f0 !== null) {
    return { format: f0, buffer: a1 };
  }
  throw new Error("RoaringBitmap64 deserialization format argument was invalid");
}

function deserializeToParts64(args) {
  const { format, buffer } = parseDeserialize64Args(args);

  if (buffer === null || buffer === undefined) {
    return { keys: [], chunks: [] };
  }

  if (isTextFormat(format)) {
    return deserializeTextFormat64(buffer, format);
  }

  const u8 = toUint8Array(buffer);
  if (u8 === null) {
    throw new Error("RoaringBitmap64 deserialization buffer argument was invalid");
  }
  if (format === "biguint64_array") {
    if (u8.byteLength === 0) {
      return { keys: [], chunks: [] };
    }
    const u64 = deserializeBigUint64Array(u8);
    return groupBulkValues(u64, false);
  }

  // format === "portable" (CRoaring / Rust RoaringTreemap 64-bit portable spec)
  if (u8.byteLength < 8) {
    throw new Error("RoaringBitmap64 deserialization - truncated portable header");
  }
  const countLo = readU32LE(u8, 0);
  const countHi = readU32LE(u8, 4);
  if (countHi !== 0 || countLo * 12 > u8.byteLength - 8) {
    throw new Error("RoaringBitmap64 deserialization - invalid chunk count or truncated buffer");
  }

  const keys = [];
  const chunks = [];
  let pos = 8;
  let prevKey = -1;

  for (let i = 0; i < countLo; i++) {
    if (pos + 4 > u8.byteLength) {
      disposeChunks(chunks);
      throw new Error("RoaringBitmap64 deserialization - truncated high key");
    }
    const key = readU32LE(u8, pos);
    pos += 4;
    if (i > 0 && key <= prevKey) {
      disposeChunks(chunks);
      throw new Error("RoaringBitmap64 deserialization - high keys must be strictly ascending");
    }
    prevKey = key;

    let consumed;
    let chunk;
    try {
      consumed = measurePortable32(u8, pos);
      chunk = RoaringBitmap32.deserialize(u8.subarray(pos, pos + consumed), "portable");
    } catch (err) {
      disposeChunks(chunks);
      throw err;
    }
    pos += consumed;
    if (!chunk.isEmpty) {
      keys.push(key);
      chunks.push(chunk);
    }
  }

  return { keys, chunks };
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

// --- Main Constructor ---

function RoaringBitmap64(arg0, arg1) {
  if (!new.target) {
    return arguments.length < 1 ? new RoaringBitmap64() : new RoaringBitmap64(arg0);
  }

  // Live readonly view overload: `new RoaringBitmap64(src, "readonly")`
  if (arguments.length >= 2 && typeof arg1 === "string" && arg1 === "readonly") {
    if (!(arg0 instanceof RoaringBitmap64)) {
      throw new Error("Invalid RoaringBitmap64 object");
    }
    this[SYM_CELL] = arg0[SYM_CELL];
    this[SYM_FROZEN] = -2; // Hard-frozen live view
    this[SYM_VIEW] = null;
    defineOwnBitmapProps(this);
    // Intentionally does NOT increment _instancesCount (mirrors RoaringBitmap32)
    return;
  }

  this[SYM_CELL] = createCell([], [], 0n);
  this[SYM_FROZEN] = 0;
  this[SYM_VIEW] = null;
  defineOwnBitmapProps(this);
  registerInstance(this);

  if (arg0 === undefined || arg0 === null) {
    return;
  }

  // Number -> capacity hint (empty bitmap, mirrors RoaringBitmap32)
  if (typeof arg0 === "number") {
    return;
  }

  // Copy constructor
  if (arg0 instanceof RoaringBitmap64) {
    const src = arg0[SYM_CELL];
    const len = src.chunks.length;
    const keys = src.keys.slice();
    const chunks = new Array(len);
    for (let i = 0; i < len; i++) {
      chunks[i] = src.chunks[i].clone();
    }
    this[SYM_CELL].keys = keys;
    this[SYM_CELL].chunks = chunks;
    this[SYM_CELL].size = src.size;
    return;
  }

  if (typeof arg0 !== "object") {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }

  const built = groupBulkValues(arg0, true);
  this[SYM_CELL].keys = built.keys;
  this[SYM_CELL].chunks = built.chunks;
  this[SYM_CELL].size = -1n;
}

// --- Iterators ---

function createChunkReader64(bitmap, outChunk, reverse) {
  const cell = bitmap[SYM_CELL];
  const keys = cell.keys;
  const chunks = cell.chunks;
  const len = chunks.length;
  let ci = reverse ? len - 1 : 0;
  let subIter = null;
  let curHi = 0;
  let curHiBig = 0n;
  let closed = false;
  const outU32 = IS_LITTLE_ENDIAN ? new Uint32Array(outChunk.buffer, outChunk.byteOffset, outChunk.length * 2) : null;

  return {
    fill() {
      if (closed) return 0;
      const cap = outChunk.length;
      let written = 0;

      while (written < cap) {
        if (subIter === null) {
          if (reverse ? ci < 0 : ci >= len) {
            closed = true;
            break;
          }
          curHi = keys[ci];
          curHiBig = BigInt(curHi) << 32n;
          subIter = reverse ? chunks[ci].reverseIterator() : chunks[ci].iterator();
        }

        const step = subIter.next();
        if (step.done) {
          subIter.return();
          subIter = null;
          ci += reverse ? -1 : 1;
          continue;
        }

        if (outU32 !== null) {
          outU32[written * 2] = step.value;
          outU32[written * 2 + 1] = curHi;
        } else {
          outChunk[written] = curHiBig | BigInt(step.value);
        }
        written++;
      }

      return written;
    },
    close() {
      closed = true;
      if (subIter !== null) {
        subIter.return();
        subIter = null;
      }
    },
  };
}

const { RoaringBitmap64Iterator, RoaringBitmap64ReverseIterator } = createIterator64Classes({
  getRoaringBitmap64: () => RoaringBitmap64,
  createChunkReader: createChunkReader64,
});

// --- Prototype Properties ---

Object.defineProperty(RoaringBitmap64.prototype, "_version", {
  get() {
    return this[SYM_CELL].version;
  },
  enumerable: false,
  configurable: true,
});

// --- Internal Fill Helpers ---

RoaringBitmap64.prototype._fillRangeU64 = function _fillRangeU64(offset, limit, outView) {
  const maxWrite = limit < outView.length ? limit : outView.length;
  if (maxWrite <= 0) return 0;
  const cell = this[SYM_CELL];
  const keys = cell.keys;
  const chunks = cell.chunks;
  const len = chunks.length;
  if (len === 0) return 0;

  let remOffset = offset;
  let i = 0;
  while (i < len) {
    const csz = BigInt(chunks[i].size);
    if (remOffset < csz) break;
    remOffset -= csz;
    i++;
  }
  if (i >= len) return 0;

  const outU32 = IS_LITTLE_ENDIAN ? new Uint32Array(outView.buffer, outView.byteOffset, outView.length * 2) : null;
  const tmpCap = Math.min(maxWrite, 16384);
  const tmpU32 = new Uint32Array(tmpCap);

  let written = 0;
  let chunkOff = Number(remOffset);

  while (i < len && written < maxWrite) {
    const chunk = chunks[i];
    const csz = chunk.size;
    const hi = keys[i];
    const hiBig = IS_LITTLE_ENDIAN ? 0n : BigInt(hi) << 32n;

    while (chunkOff < csz && written < maxWrite) {
      const want = Math.min(maxWrite - written, tmpCap, csz - chunkOff);
      const got = chunk._fillRangeU32(chunkOff, want, tmpU32);
      if (got <= 0) break;
      if (outU32 !== null) {
        let dst = written * 2;
        for (let j = 0; j < got; j++) {
          outU32[dst] = tmpU32[j];
          outU32[dst + 1] = hi;
          dst += 2;
        }
      } else {
        for (let j = 0; j < got; j++) {
          outView[written + j] = hiBig | BigInt(tmpU32[j]);
        }
      }
      written += got;
      chunkOff += got;
    }

    chunkOff = 0;
    i++;
  }

  return written;
};

RoaringBitmap64.prototype._fillReversedU64 = function _fillReversedU64(skipFromEnd, limit, outView) {
  const maxWrite = limit < outView.length ? limit : outView.length;
  if (maxWrite <= 0) return 0;
  const cell = this[SYM_CELL];
  const keys = cell.keys;
  const chunks = cell.chunks;
  const len = chunks.length;
  if (len === 0) return 0;

  let remSkip = skipFromEnd;
  let i = len - 1;
  while (i >= 0) {
    const csz = BigInt(chunks[i].size);
    if (remSkip < csz) break;
    remSkip -= csz;
    i--;
  }
  if (i < 0) return 0;

  const outU32 = IS_LITTLE_ENDIAN ? new Uint32Array(outView.buffer, outView.byteOffset, outView.length * 2) : null;
  const tmpCap = Math.min(maxWrite, 16384);
  const tmpU32 = new Uint32Array(tmpCap);

  let written = 0;
  let chunkSkip = Number(remSkip);

  while (i >= 0 && written < maxWrite) {
    const chunk = chunks[i];
    const csz = chunk.size;
    const hi = keys[i];
    const hiBig = IS_LITTLE_ENDIAN ? 0n : BigInt(hi) << 32n;

    while (chunkSkip < csz && written < maxWrite) {
      const want = Math.min(maxWrite - written, tmpCap, csz - chunkSkip);
      const got = chunk._fillReversedU32(chunkSkip, want, tmpU32);
      if (got <= 0) break;
      if (outU32 !== null) {
        let dst = written * 2;
        for (let j = 0; j < got; j++) {
          outU32[dst] = tmpU32[j];
          outU32[dst + 1] = hi;
          dst += 2;
        }
      } else {
        for (let j = 0; j < got; j++) {
          outView[written + j] = hiBig | BigInt(tmpU32[j]);
        }
      }
      written += got;
      chunkSkip += got;
    }

    chunkSkip = 0;
    i--;
  }

  return written;
};

// --- Point Queries, Indexing, Rank & Select ---

function hasImpl(val) {
  if (!isStrictUint64(val)) return false;
  const cell = this[SYM_CELL];
  const idx = findKey(cell.keys, Number(val >> 32n));
  if (idx < 0) return false;
  return cell.chunks[idx].has(Number(val & MASK_32));
}

RoaringBitmap64.prototype.has = function has(val) {
  return hasImpl.call(this, val);
};
RoaringBitmap64.prototype.contains = function contains(val) {
  return hasImpl.call(this, val);
};
RoaringBitmap64.prototype.includes = function includes(val) {
  return hasImpl.call(this, val);
};

RoaringBitmap64.prototype.minimum = function minimum() {
  const cell = this[SYM_CELL];
  if (cell.chunks.length === 0) return MAX_U64;
  return (BigInt(cell.keys[0]) << 32n) | BigInt(cell.chunks[0].minimum());
};

RoaringBitmap64.prototype.maximum = function maximum() {
  const cell = this[SYM_CELL];
  const len = cell.chunks.length;
  if (len === 0) return 0n;
  return (BigInt(cell.keys[len - 1]) << 32n) | BigInt(cell.chunks[len - 1].maximum());
};

RoaringBitmap64.prototype.rank = function rank(val) {
  if (!isStrictUint64(val)) return 0n;
  const cell = this[SYM_CELL];
  const keys = cell.keys;
  const chunks = cell.chunks;
  const hi = Number(val >> 32n);
  const lo = Number(val & MASK_32);

  let total = 0n;
  const len = keys.length;
  for (let i = 0; i < len; i++) {
    const k = keys[i];
    if (k < hi) {
      total += BigInt(chunks[i].size);
    } else if (k === hi) {
      total += BigInt(chunks[i].rank(lo));
      break;
    } else {
      break;
    }
  }
  return total;
};

RoaringBitmap64.prototype.select = function select(rank) {
  if (!isStrictNonNegRank(rank)) return undefined;
  let rem = typeof rank === "bigint" ? rank : BigInt(rank);
  const cell = this[SYM_CELL];
  const keys = cell.keys;
  const chunks = cell.chunks;
  const len = chunks.length;
  for (let i = 0; i < len; i++) {
    const sz = BigInt(chunks[i].size);
    if (rem < sz) {
      const lo = chunks[i].select(Number(rem));
      if (lo === undefined) return undefined;
      return (BigInt(keys[i]) << 32n) | BigInt(lo);
    }
    rem -= sz;
  }
  return undefined;
};

RoaringBitmap64.prototype.at = function at(index) {
  if (arguments.length === 0 || index === null || index === undefined) return undefined;
  let idx;
  if (typeof index === "bigint") {
    idx = index;
  } else if (typeof index === "number") {
    if (!Number.isSafeInteger(index)) return undefined;
    idx = BigInt(index);
  } else {
    return undefined;
  }
  if (idx < 0n) {
    idx += cellSize(this[SYM_CELL]);
  }
  if (idx < 0n || idx > MAX_U64) return undefined;
  return this.select(idx);
};

function exactIndexOf(cell, value) {
  if (!isStrictUint64(value)) return -1n;
  const hi = Number(value >> 32n);
  const lo = Number(value & MASK_32);
  const keys = cell.keys;
  const chunks = cell.chunks;
  const idx = findKey(keys, hi);
  if (idx < 0) return -1n;
  const chunk = chunks[idx];
  if (!chunk.has(lo)) return -1n;
  let r = BigInt(chunk.rank(lo) - 1);
  for (let i = 0; i < idx; i++) {
    r += BigInt(chunks[i].size);
  }
  return r;
}

RoaringBitmap64.prototype.indexOf = function indexOf(value, fromIndex) {
  const cell = this[SYM_CELL];
  const r = exactIndexOf(cell, value);
  if (r < 0n) return -1n;
  if (arguments.length > 1) {
    const parsed = parseFromIndex(fromIndex);
    if (parsed.kind === "posInf") return -1n;
    if (parsed.kind === "finite") {
      let fi = parsed.value;
      if (fi < 0n) fi += cellSize(cell);
      if (r < fi) return -1n;
    }
  }
  return r;
};

RoaringBitmap64.prototype.lastIndexOf = function lastIndexOf(value, fromIndex) {
  const cell = this[SYM_CELL];
  const r = exactIndexOf(cell, value);
  if (r < 0n) return -1n;
  if (arguments.length > 1) {
    const parsed = parseFromIndex(fromIndex);
    if (parsed.kind === "negInf") return -1n;
    if (parsed.kind === "finite") {
      let fi = parsed.value;
      if (fi < 0n) fi += cellSize(cell);
      if (r > fi) return -1n;
    }
  }
  return r;
};

// --- Range Queries ---

function hasRangeImpl(min, max) {
  if (arguments.length < 2 || typeof min !== "bigint" || typeof max !== "bigint") {
    return false;
  }
  if (min < 0n || max > SPAN_U64 || min >= max) {
    return false;
  }
  const cell = this[SYM_CELL];
  const keys = cell.keys;
  const chunks = cell.chunks;
  if (keys.length === 0) return false;

  const startHi = Number(min >> 32n);
  const startLo = Number(min & MASK_32);
  const lastVal = max - 1n;
  const endHi = Number(lastVal >> 32n);
  const endLoExcl = Number(lastVal & MASK_32) + 1;

  if (startHi === endHi) {
    const idx = findKey(keys, startHi);
    if (idx < 0) return false;
    return chunks[idx].hasRange(startLo, endLoExcl);
  }

  const startIdx = findKey(keys, startHi);
  if (startIdx < 0) return false;
  const spanChunks = endHi - startHi + 1;
  const endIdx = startIdx + spanChunks - 1;
  if (endIdx >= keys.length || keys[endIdx] !== endHi) return false;

  if (!chunks[startIdx].hasRange(startLo, UINT32_SPAN)) return false;
  for (let i = startIdx + 1; i < endIdx; i++) {
    if (chunks[i].size !== UINT32_SPAN) return false;
  }
  return chunks[endIdx].hasRange(0, endLoExcl);
}

RoaringBitmap64.prototype.hasRange = function hasRange(min, max) {
  return arguments.length < 2 ? false : hasRangeImpl.call(this, min, max);
};
RoaringBitmap64.prototype.containsRange = function containsRange(min, max) {
  return arguments.length < 2 ? false : hasRangeImpl.call(this, min, max);
};

RoaringBitmap64.prototype.rangeCardinality = function rangeCardinality(min, max) {
  const params = parseRangeParams64(min, max);
  if (params === null) return 0n;
  const cell = this[SYM_CELL];
  const keys = cell.keys;
  const chunks = cell.chunks;
  if (keys.length === 0) return 0n;

  const startHi = Number(params[0] >> 32n);
  const startLo = Number(params[0] & MASK_32);
  const lastVal = params[1] - 1n;
  const endHi = Number(lastVal >> 32n);
  const endLoExcl = Number(lastVal & MASK_32) + 1;

  let total = 0n;
  let i = lowerBound(keys, startHi);
  const len = keys.length;
  while (i < len && keys[i] <= endHi) {
    const k = keys[i];
    if (k === startHi && k === endHi) {
      total += BigInt(chunks[i].rangeCardinality(startLo, endLoExcl));
    } else if (k === startHi) {
      total += BigInt(chunks[i].rangeCardinality(startLo, UINT32_SPAN));
    } else if (k === endHi) {
      total += BigInt(chunks[i].rangeCardinality(0, endLoExcl));
    } else {
      total += BigInt(chunks[i].size);
    }
    i++;
  }
  return total;
};

RoaringBitmap64.prototype.intersectsWithRange = function intersectsWithRange(min, max) {
  const params = parseRangeParams64(min, max);
  if (params === null) return false;
  const cell = this[SYM_CELL];
  const keys = cell.keys;
  const chunks = cell.chunks;
  if (keys.length === 0) return false;

  const startHi = Number(params[0] >> 32n);
  const startLo = Number(params[0] & MASK_32);
  const lastVal = params[1] - 1n;
  const endHi = Number(lastVal >> 32n);
  const endLoExcl = Number(lastVal & MASK_32) + 1;

  let i = lowerBound(keys, startHi);
  const len = keys.length;
  while (i < len && keys[i] <= endHi) {
    const k = keys[i];
    if (k === startHi && k === endHi) {
      if (chunks[i].rangeCardinality(startLo, endLoExcl) > 0) return true;
    } else if (k === startHi) {
      if (startLo === 0 || chunks[i].rangeCardinality(startLo, UINT32_SPAN) > 0) return true;
    } else if (k === endHi) {
      if (endLoExcl === UINT32_SPAN || chunks[i].rangeCardinality(0, endLoExcl) > 0) return true;
    } else {
      // Every stored chunk is non-empty, so any strictly interior chunk guarantees intersection!
      return true;
    }
    i++;
  }
  return false;
};

// --- Mutators ---

function insertOne(cell, v) {
  const hi = Number(v >> 32n);
  const lo = Number(v & MASK_32);
  const idx = findKey(cell.keys, hi);
  if (idx >= 0) {
    return cell.chunks[idx].tryAdd(lo);
  }
  const ins = ~idx;
  const chunk = new RoaringBitmap32();
  chunk.add(lo);
  cell.keys.splice(ins, 0, hi);
  cell.chunks.splice(ins, 0, chunk);
  return true;
}

function removeOne(cell, v) {
  const hi = Number(v >> 32n);
  const lo = Number(v & MASK_32);
  const idx = findKey(cell.keys, hi);
  if (idx < 0) return false;
  const chunk = cell.chunks[idx];
  if (!chunk.delete(lo)) return false;
  if (chunk.isEmpty) {
    chunk.dispose();
    cell.keys.splice(idx, 1);
    cell.chunks.splice(idx, 1);
  }
  return true;
}

RoaringBitmap64.prototype.add = function add() {
  checkNotFrozen(this);
  const len = arguments.length;
  if (len === 0) return this;
  const cell = this[SYM_CELL];
  let mutated = false;
  for (let i = 0; i < len; i++) {
    const v = arguments[i];
    if (isStrictUint64(v)) {
      if (insertOne(cell, v)) mutated = true;
    }
  }
  if (mutated) {
    cell.size = -1n;
    cell.version++;
  }
  return this;
};

RoaringBitmap64.prototype.tryAdd = function tryAdd() {
  checkNotFrozen(this);
  const len = arguments.length;
  if (len === 0) return false;
  const cell = this[SYM_CELL];
  let added = false;
  for (let i = 0; i < len; i++) {
    const v = arguments[i];
    if (isStrictUint64(v)) {
      if (insertOne(cell, v)) added = true;
    }
  }
  if (added) {
    cell.size = -1n;
    cell.version++;
  }
  return added;
};

function removeImpl(args) {
  checkNotFrozen(this);
  const len = args.length;
  if (len === 0) return false;
  const cell = this[SYM_CELL];
  let removed = false;
  for (let i = 0; i < len; i++) {
    const v = args[i];
    if (isStrictUint64(v)) {
      if (removeOne(cell, v)) removed = true;
    }
  }
  if (removed) {
    cell.size = -1n;
    cell.version++;
  }
  return removed;
}

RoaringBitmap64.prototype.delete = function del() {
  return removeImpl.call(this, arguments);
};
RoaringBitmap64.prototype.remove = function remove() {
  return removeImpl.call(this, arguments);
};

function orInPlaceParts(cell, otherKeys, otherChunks, cloneOtherChunks) {
  const keysA = cell.keys;
  const chunksA = cell.chunks;
  const lenA = keysA.length;
  const lenB = otherKeys.length;
  if (lenB === 0) return;

  const nextKeys = [];
  const nextChunks = [];
  let i = 0;
  let j = 0;

  while (i < lenA && j < lenB) {
    const ka = keysA[i];
    const kb = otherKeys[j];
    if (ka < kb) {
      nextKeys.push(ka);
      nextChunks.push(chunksA[i]);
      i++;
    } else if (kb < ka) {
      nextKeys.push(kb);
      nextChunks.push(cloneOtherChunks ? otherChunks[j].clone() : otherChunks[j]);
      j++;
    } else {
      chunksA[i].orInPlace(otherChunks[j]);
      if (!cloneOtherChunks && !otherChunks[j].isFrozen) {
        otherChunks[j].dispose();
      }
      nextKeys.push(ka);
      nextChunks.push(chunksA[i]);
      i++;
      j++;
    }
  }
  while (i < lenA) {
    nextKeys.push(keysA[i]);
    nextChunks.push(chunksA[i]);
    i++;
  }
  while (j < lenB) {
    nextKeys.push(otherKeys[j]);
    nextChunks.push(cloneOtherChunks ? otherChunks[j].clone() : otherChunks[j]);
    j++;
  }

  cell.keys = nextKeys;
  cell.chunks = nextChunks;
  cell.size = -1n;
  cell.version++;
}

function addManyImpl(values, argLen) {
  checkNotFrozen(this);
  if (argLen === 0) {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }
  if (values === null || values === undefined) return this;
  const cell = this[SYM_CELL];
  if (values instanceof RoaringBitmap64) {
    if (values[SYM_CELL] === cell) return this;
    orInPlaceParts(cell, values[SYM_CELL].keys, values[SYM_CELL].chunks, true);
    return this;
  }
  if (typeof values !== "object") {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }
  const built = groupBulkValues(values, true);
  if (built.keys.length > 0) {
    orInPlaceParts(cell, built.keys, built.chunks, false);
  }
  return this;
}

RoaringBitmap64.prototype.addMany = function addMany(values) {
  return addManyImpl.call(this, values, arguments.length);
};
RoaringBitmap64.prototype.orInPlace = function orInPlace(values) {
  return addManyImpl.call(this, values, arguments.length);
};

function andNotInPlaceParts(cell, otherKeys, otherChunks, disposeOther) {
  const keysA = cell.keys;
  const chunksA = cell.chunks;
  const lenA = keysA.length;
  const lenB = otherKeys.length;
  if (lenA === 0 || lenB === 0) {
    if (disposeOther) disposeChunks(otherChunks);
    return;
  }

  const nextKeys = [];
  const nextChunks = [];
  let i = 0;
  let j = 0;
  let touched = false;

  while (i < lenA && j < lenB) {
    const ka = keysA[i];
    const kb = otherKeys[j];
    if (ka < kb) {
      nextKeys.push(ka);
      nextChunks.push(chunksA[i]);
      i++;
    } else if (kb < ka) {
      if (disposeOther && !otherChunks[j].isFrozen) otherChunks[j].dispose();
      j++;
    } else {
      chunksA[i].andNotInPlace(otherChunks[j]);
      if (disposeOther && !otherChunks[j].isFrozen) otherChunks[j].dispose();
      touched = true;
      if (chunksA[i].isEmpty) {
        chunksA[i].dispose();
      } else {
        nextKeys.push(ka);
        nextChunks.push(chunksA[i]);
      }
      i++;
      j++;
    }
  }
  while (i < lenA) {
    nextKeys.push(keysA[i]);
    nextChunks.push(chunksA[i]);
    i++;
  }
  if (disposeOther) {
    while (j < lenB) {
      if (!otherChunks[j].isFrozen) otherChunks[j].dispose();
      j++;
    }
  }

  if (touched) {
    cell.keys = nextKeys;
    cell.chunks = nextChunks;
    cell.size = -1n;
    cell.version++;
  }
}

function removeManyImpl(values, argLen) {
  checkNotFrozen(this);
  if (argLen === 0) {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }
  if (values === null || values === undefined) return this;
  const cell = this[SYM_CELL];
  if (values instanceof RoaringBitmap64) {
    if (values[SYM_CELL] === cell) {
      this.clear();
      return this;
    }
    andNotInPlaceParts(cell, values[SYM_CELL].keys, values[SYM_CELL].chunks, false);
    return this;
  }
  if (typeof values !== "object") {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }
  if (cell.chunks.length === 0) return this;
  const keySet = new Set(cell.keys);
  const built = groupBulkValues(values, false, keySet);
  if (built.keys.length > 0) {
    andNotInPlaceParts(cell, built.keys, built.chunks, true);
  }
  return this;
}

RoaringBitmap64.prototype.removeMany = function removeMany(values) {
  return removeManyImpl.call(this, values, arguments.length);
};
RoaringBitmap64.prototype.andNotInPlace = function andNotInPlace(values) {
  return removeManyImpl.call(this, values, arguments.length);
};

function andInPlaceParts(cell, otherKeys, otherChunks, disposeOther) {
  const keysA = cell.keys;
  const chunksA = cell.chunks;
  const lenA = keysA.length;
  const lenB = otherKeys.length;
  if (lenA === 0) {
    if (disposeOther) disposeChunks(otherChunks);
    return;
  }

  const nextKeys = [];
  const nextChunks = [];
  let i = 0;
  let j = 0;

  while (i < lenA && j < lenB) {
    const ka = keysA[i];
    const kb = otherKeys[j];
    if (ka < kb) {
      chunksA[i].dispose();
      i++;
    } else if (kb < ka) {
      if (disposeOther && !otherChunks[j].isFrozen) otherChunks[j].dispose();
      j++;
    } else {
      chunksA[i].andInPlace(otherChunks[j]);
      if (disposeOther && !otherChunks[j].isFrozen) otherChunks[j].dispose();
      if (chunksA[i].isEmpty) {
        chunksA[i].dispose();
      } else {
        nextKeys.push(ka);
        nextChunks.push(chunksA[i]);
      }
      i++;
      j++;
    }
  }
  while (i < lenA) {
    chunksA[i].dispose();
    i++;
  }
  if (disposeOther) {
    while (j < lenB) {
      if (!otherChunks[j].isFrozen) otherChunks[j].dispose();
      j++;
    }
  }

  cell.keys = nextKeys;
  cell.chunks = nextChunks;
  cell.size = nextChunks.length === 0 ? 0n : -1n;
  cell.version++;
}

RoaringBitmap64.prototype.andInPlace = function andInPlace(values) {
  checkNotFrozen(this);
  if (arguments.length === 0) {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }
  const cell = this[SYM_CELL];
  if (values instanceof RoaringBitmap64) {
    if (values[SYM_CELL] === cell) return this;
    andInPlaceParts(cell, values[SYM_CELL].keys, values[SYM_CELL].chunks, false);
    return this;
  }
  if (values === null || values === undefined) {
    this.clear();
    return this;
  }
  if (typeof values !== "object") {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }
  if (cell.chunks.length === 0) return this;
  const keySet = new Set(cell.keys);
  const built = groupBulkValues(values, true, keySet);
  andInPlaceParts(cell, built.keys, built.chunks, true);
  return this;
};

function xorInPlaceParts(cell, otherKeys, otherChunks, cloneOtherChunks) {
  const keysA = cell.keys;
  const chunksA = cell.chunks;
  const lenA = keysA.length;
  const lenB = otherKeys.length;
  if (lenB === 0) return;

  const nextKeys = [];
  const nextChunks = [];
  let i = 0;
  let j = 0;

  while (i < lenA && j < lenB) {
    const ka = keysA[i];
    const kb = otherKeys[j];
    if (ka < kb) {
      nextKeys.push(ka);
      nextChunks.push(chunksA[i]);
      i++;
    } else if (kb < ka) {
      nextKeys.push(kb);
      nextChunks.push(cloneOtherChunks ? otherChunks[j].clone() : otherChunks[j]);
      j++;
    } else {
      chunksA[i].xorInPlace(otherChunks[j]);
      if (!cloneOtherChunks && !otherChunks[j].isFrozen) otherChunks[j].dispose();
      if (chunksA[i].isEmpty) {
        chunksA[i].dispose();
      } else {
        nextKeys.push(ka);
        nextChunks.push(chunksA[i]);
      }
      i++;
      j++;
    }
  }
  while (i < lenA) {
    nextKeys.push(keysA[i]);
    nextChunks.push(chunksA[i]);
    i++;
  }
  while (j < lenB) {
    nextKeys.push(otherKeys[j]);
    nextChunks.push(cloneOtherChunks ? otherChunks[j].clone() : otherChunks[j]);
    j++;
  }

  cell.keys = nextKeys;
  cell.chunks = nextChunks;
  cell.size = nextChunks.length === 0 ? 0n : -1n;
  cell.version++;
}

RoaringBitmap64.prototype.xorInPlace = function xorInPlace(values) {
  checkNotFrozen(this);
  if (arguments.length === 0) {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }
  const cell = this[SYM_CELL];
  if (values instanceof RoaringBitmap64) {
    if (values[SYM_CELL] === cell) {
      this.clear();
      return this;
    }
    xorInPlaceParts(cell, values[SYM_CELL].keys, values[SYM_CELL].chunks, true);
    return this;
  }
  if (values === null || values === undefined || typeof values !== "object") {
    return this;
  }
  const built = groupBulkValues(values, true);
  if (built.keys.length > 0) {
    xorInPlaceParts(cell, built.keys, built.chunks, false);
  }
  return this;
};

RoaringBitmap64.prototype.copyFrom = function copyFrom(values) {
  checkNotFrozen(this);
  if (arguments.length === 0) {
    throw new Error("RoaringBitmap64::copyFrom expects a RoaringBitmap64, a BigUint64Array or an Iterable");
  }
  const cell = this[SYM_CELL];
  if (values === null || values === undefined) {
    this.clear();
    return this;
  }
  if (values instanceof RoaringBitmap64) {
    if (values[SYM_CELL] === cell) return this;
    const src = values[SYM_CELL];
    const len = src.chunks.length;
    const keys = src.keys.slice();
    const chunks = new Array(len);
    for (let i = 0; i < len; i++) {
      chunks[i] = src.chunks[i].clone();
    }
    disposeChunks(cell.chunks);
    cell.keys = keys;
    cell.chunks = chunks;
    cell.size = src.size;
    cell.version++;
    return this;
  }
  if (typeof values !== "object") {
    throw new Error("RoaringBitmap64::copyFrom expects a RoaringBitmap64, a BigUint64Array or an Iterable");
  }
  const built = groupBulkValues(values, true);
  disposeChunks(cell.chunks);
  cell.keys = built.keys;
  cell.chunks = built.chunks;
  cell.size = built.chunks.length === 0 ? 0n : -1n;
  cell.version++;
  return this;
};

RoaringBitmap64.prototype.addRange = function addRange(min, max) {
  checkNotFrozen(this);
  const params = parseRangeParams64(min, max);
  if (params === null) return this;

  const startHi = Number(params[0] >> 32n);
  const startLo = Number(params[0] & MASK_32);
  const lastVal = params[1] - 1n;
  const endHi = Number(lastVal >> 32n);
  const endLoExcl = Number(lastVal & MASK_32) + 1;

  const numSpan = endHi - startHi + 1;
  if (numSpan > MAX_RANGE_CHUNKS) {
    throw new RangeError(`RoaringBitmap64::addRange spans ${numSpan} 32-bit chunks (exceeds limit ${MAX_RANGE_CHUNKS})`);
  }

  const cell = this[SYM_CELL];

  if (startHi === endHi) {
    const idx = findKey(cell.keys, startHi);
    if (idx >= 0) {
      cell.chunks[idx].addRange(startLo, endLoExcl);
    } else {
      const ins = ~idx;
      cell.keys.splice(ins, 0, startHi);
      cell.chunks.splice(ins, 0, RoaringBitmap32.fromRange(startLo, endLoExcl));
    }
    cell.size = -1n;
    cell.version++;
    return this;
  }

  // Multi-chunk merge
  let fullTemplate = null;
  function getFullChunk() {
    if (fullTemplate === null) {
      fullTemplate = RoaringBitmap32.fromRange(0, UINT32_SPAN);
    }
    return fullTemplate.clone();
  }

  const oldKeys = cell.keys;
  const oldChunks = cell.chunks;
  const oldLen = oldKeys.length;
  const nextKeys = [];
  const nextChunks = [];

  let i = 0;
  while (i < oldLen && oldKeys[i] < startHi) {
    nextKeys.push(oldKeys[i]);
    nextChunks.push(oldChunks[i]);
    i++;
  }

  // startHi chunk
  if (i < oldLen && oldKeys[i] === startHi) {
    oldChunks[i].addRange(startLo, UINT32_SPAN);
    nextKeys.push(startHi);
    nextChunks.push(oldChunks[i]);
    i++;
  } else {
    nextKeys.push(startHi);
    nextChunks.push(startLo === 0 ? getFullChunk() : RoaringBitmap32.fromRange(startLo, UINT32_SPAN));
  }

  // Strictly interior chunks: startHi + 1 .. endHi - 1
  for (let k = startHi + 1; k < endHi; k++) {
    if (i < oldLen && oldKeys[i] === k) {
      oldChunks[i].dispose();
      i++;
    }
    nextKeys.push(k);
    nextChunks.push(getFullChunk());
  }

  // endHi chunk
  if (i < oldLen && oldKeys[i] === endHi) {
    oldChunks[i].addRange(0, endLoExcl);
    nextKeys.push(endHi);
    nextChunks.push(oldChunks[i]);
    i++;
  } else {
    nextKeys.push(endHi);
    nextChunks.push(endLoExcl === UINT32_SPAN ? getFullChunk() : RoaringBitmap32.fromRange(0, endLoExcl));
  }

  while (i < oldLen) {
    nextKeys.push(oldKeys[i]);
    nextChunks.push(oldChunks[i]);
    i++;
  }

  if (fullTemplate !== null) fullTemplate.dispose();

  cell.keys = nextKeys;
  cell.chunks = nextChunks;
  cell.size = -1n;
  cell.version++;
  return this;
};

RoaringBitmap64.prototype.removeRange = function removeRange(min, max) {
  checkNotFrozen(this);
  const params = parseRangeParams64(min, max);
  if (params === null) return this;
  const cell = this[SYM_CELL];
  if (cell.chunks.length === 0) return this;

  const startHi = Number(params[0] >> 32n);
  const startLo = Number(params[0] & MASK_32);
  const lastVal = params[1] - 1n;
  const endHi = Number(lastVal >> 32n);
  const endLoExcl = Number(lastVal & MASK_32) + 1;

  const oldKeys = cell.keys;
  const oldChunks = cell.chunks;
  const oldLen = oldKeys.length;
  let first = lowerBound(oldKeys, startHi);
  if (first >= oldLen || oldKeys[first] > endHi) return this;

  const nextKeys = [];
  const nextChunks = [];
  for (let i = 0; i < first; i++) {
    nextKeys.push(oldKeys[i]);
    nextChunks.push(oldChunks[i]);
  }

  let i = first;
  while (i < oldLen && oldKeys[i] <= endHi) {
    const k = oldKeys[i];
    const chunk = oldChunks[i];
    if (k === startHi && k === endHi) {
      chunk.removeRange(startLo, endLoExcl);
      if (chunk.isEmpty) chunk.dispose();
      else {
        nextKeys.push(k);
        nextChunks.push(chunk);
      }
    } else if (k === startHi) {
      if (startLo === 0) {
        chunk.dispose();
      } else {
        chunk.removeRange(startLo, UINT32_SPAN);
        if (chunk.isEmpty) chunk.dispose();
        else {
          nextKeys.push(k);
          nextChunks.push(chunk);
        }
      }
    } else if (k === endHi) {
      if (endLoExcl === UINT32_SPAN) {
        chunk.dispose();
      } else {
        chunk.removeRange(0, endLoExcl);
        if (chunk.isEmpty) chunk.dispose();
        else {
          nextKeys.push(k);
          nextChunks.push(chunk);
        }
      }
    } else {
      chunk.dispose();
    }
    i++;
  }

  while (i < oldLen) {
    nextKeys.push(oldKeys[i]);
    nextChunks.push(oldChunks[i]);
    i++;
  }

  cell.keys = nextKeys;
  cell.chunks = nextChunks;
  cell.size = nextChunks.length === 0 ? 0n : -1n;
  cell.version++;
  return this;
};

RoaringBitmap64.prototype.flipRange = function flipRange(min, max) {
  checkNotFrozen(this);
  const params = parseRangeParams64(min, max);
  if (params === null) return this;

  const startHi = Number(params[0] >> 32n);
  const startLo = Number(params[0] & MASK_32);
  const lastVal = params[1] - 1n;
  const endHi = Number(lastVal >> 32n);
  const endLoExcl = Number(lastVal & MASK_32) + 1;

  const numSpan = endHi - startHi + 1;
  if (numSpan > MAX_RANGE_CHUNKS) {
    throw new RangeError(`RoaringBitmap64::flipRange spans ${numSpan} 32-bit chunks (exceeds limit ${MAX_RANGE_CHUNKS})`);
  }

  const cell = this[SYM_CELL];

  if (startHi === endHi) {
    const idx = findKey(cell.keys, startHi);
    if (idx >= 0) {
      const chunk = cell.chunks[idx];
      chunk.flipRange(startLo, endLoExcl);
      if (chunk.isEmpty) {
        chunk.dispose();
        cell.keys.splice(idx, 1);
        cell.chunks.splice(idx, 1);
      }
    } else {
      const ins = ~idx;
      cell.keys.splice(ins, 0, startHi);
      cell.chunks.splice(ins, 0, RoaringBitmap32.fromRange(startLo, endLoExcl));
    }
    cell.size = cell.chunks.length === 0 ? 0n : -1n;
    cell.version++;
    return this;
  }

  let fullTemplate = null;
  function getFullChunk() {
    if (fullTemplate === null) {
      fullTemplate = RoaringBitmap32.fromRange(0, UINT32_SPAN);
    }
    return fullTemplate.clone();
  }

  const oldKeys = cell.keys;
  const oldChunks = cell.chunks;
  const oldLen = oldKeys.length;
  const nextKeys = [];
  const nextChunks = [];

  let i = 0;
  while (i < oldLen && oldKeys[i] < startHi) {
    nextKeys.push(oldKeys[i]);
    nextChunks.push(oldChunks[i]);
    i++;
  }

  // startHi
  if (i < oldLen && oldKeys[i] === startHi) {
    oldChunks[i].flipRange(startLo, UINT32_SPAN);
    if (oldChunks[i].isEmpty) oldChunks[i].dispose();
    else {
      nextKeys.push(startHi);
      nextChunks.push(oldChunks[i]);
    }
    i++;
  } else {
    nextKeys.push(startHi);
    nextChunks.push(startLo === 0 ? getFullChunk() : RoaringBitmap32.fromRange(startLo, UINT32_SPAN));
  }

  // interior chunks
  for (let k = startHi + 1; k < endHi; k++) {
    if (i < oldLen && oldKeys[i] === k) {
      oldChunks[i].flipRange(0, UINT32_SPAN);
      if (oldChunks[i].isEmpty) oldChunks[i].dispose();
      else {
        nextKeys.push(k);
        nextChunks.push(oldChunks[i]);
      }
      i++;
    } else {
      nextKeys.push(k);
      nextChunks.push(getFullChunk());
    }
  }

  // endHi
  if (i < oldLen && oldKeys[i] === endHi) {
    oldChunks[i].flipRange(0, endLoExcl);
    if (oldChunks[i].isEmpty) oldChunks[i].dispose();
    else {
      nextKeys.push(endHi);
      nextChunks.push(oldChunks[i]);
    }
    i++;
  } else {
    nextKeys.push(endHi);
    nextChunks.push(endLoExcl === UINT32_SPAN ? getFullChunk() : RoaringBitmap32.fromRange(0, endLoExcl));
  }

  while (i < oldLen) {
    nextKeys.push(oldKeys[i]);
    nextChunks.push(oldChunks[i]);
    i++;
  }

  if (fullTemplate !== null) fullTemplate.dispose();

  cell.keys = nextKeys;
  cell.chunks = nextChunks;
  cell.size = nextChunks.length === 0 ? 0n : -1n;
  cell.version++;
  return this;
};

RoaringBitmap64.prototype.clear = function clear() {
  checkNotFrozen(this);
  const cell = this[SYM_CELL];
  const wasNonEmpty = cell.chunks.length > 0;
  if (wasNonEmpty) {
    disposeChunks(cell.chunks);
    cell.keys = [];
    cell.chunks = [];
    cell.size = 0n;
    cell.version++;
  }
  return wasNonEmpty;
};

RoaringBitmap64.prototype.dispose = function dispose() {
  this.clear();
};

if (typeof Symbol.dispose === "symbol") {
  RoaringBitmap64.prototype[Symbol.dispose] = RoaringBitmap64.prototype.dispose;
}

RoaringBitmap64.prototype.pop = function pop() {
  checkNotFrozen(this);
  const cell = this[SYM_CELL];
  const len = cell.chunks.length;
  if (len === 0) return undefined;
  const lastIdx = len - 1;
  const hi = cell.keys[lastIdx];
  const chunk = cell.chunks[lastIdx];
  const lo = chunk.pop();
  if (chunk.isEmpty) {
    chunk.dispose();
    cell.keys.pop();
    cell.chunks.pop();
  }
  if (cell.size > 0n) cell.size--;
  else cell.size = -1n;
  cell.version++;
  return (BigInt(hi) << 32n) | BigInt(lo);
};

RoaringBitmap64.prototype.shift = function shift() {
  checkNotFrozen(this);
  const cell = this[SYM_CELL];
  if (cell.chunks.length === 0) return undefined;
  const hi = cell.keys[0];
  const chunk = cell.chunks[0];
  const lo = chunk.shift();
  if (chunk.isEmpty) {
    chunk.dispose();
    cell.keys.shift();
    cell.chunks.shift();
  }
  if (cell.size > 0n) cell.size--;
  else cell.size = -1n;
  cell.version++;
  return (BigInt(hi) << 32n) | BigInt(lo);
};

// --- Optimization & Freeze ---

RoaringBitmap64.prototype.runOptimize = function runOptimize() {
  checkNotFrozenHard(this);
  const chunks = this[SYM_CELL].chunks;
  let anyRuns = false;
  for (let i = 0; i < chunks.length; i++) {
    if (chunks[i].runOptimize()) anyRuns = true;
  }
  return anyRuns;
};

RoaringBitmap64.prototype.removeRunCompression = function removeRunCompression() {
  checkNotFrozenHard(this);
  const chunks = this[SYM_CELL].chunks;
  let anyChanged = false;
  for (let i = 0; i < chunks.length; i++) {
    if (chunks[i].removeRunCompression()) anyChanged = true;
  }
  return anyChanged;
};

RoaringBitmap64.prototype.shrinkToFit = function shrinkToFit() {
  checkNotFrozenHard(this);
  const chunks = this[SYM_CELL].chunks;
  let saved = 0;
  for (let i = 0; i < chunks.length; i++) {
    saved += chunks[i].shrinkToFit();
  }
  return saved;
};

RoaringBitmap64.prototype.freeze = function freeze() {
  if (this[SYM_FROZEN] === 0) {
    this[SYM_FROZEN] = -1; // Soft-frozen
    // Note: keep child chunks soft-frozen too so they release any Wasm handles back to flat JS Uint8Arrays,
    // while still allowing runOptimize/removeRunCompression/shrinkToFit!
    const chunks = this[SYM_CELL].chunks;
    for (let i = 0; i < chunks.length; i++) {
      chunks[i].freeze();
    }
  }
  return this;
};

RoaringBitmap64.prototype.asReadonlyView = function asReadonlyView() {
  if (this[SYM_VIEW] !== null) {
    return this[SYM_VIEW];
  }
  if (this[SYM_FROZEN] < 0) {
    return this;
  }
  this[SYM_VIEW] = new RoaringBitmap64(this, "readonly");
  return this[SYM_VIEW];
};

RoaringBitmap64.prototype.clone = function clone() {
  const src = this[SYM_CELL];
  const len = src.chunks.length;
  const keys = src.keys.slice();
  const chunks = new Array(len);
  for (let i = 0; i < len; i++) {
    chunks[i] = src.chunks[i].clone();
  }
  return createFromParts(keys, chunks, src.size);
};

// --- Pairwise Comparisons, Cardinalities, Jaccard & Statistics ---

RoaringBitmap64.prototype.isEqual = function isEqual(other) {
  if (!(other instanceof RoaringBitmap64)) return false;
  const ca = this[SYM_CELL];
  const cb = other[SYM_CELL];
  if (ca === cb) return true;
  const len = ca.keys.length;
  if (len !== cb.keys.length) return false;
  if (cellSize(ca) !== cellSize(cb)) return false;
  for (let i = 0; i < len; i++) {
    if (ca.keys[i] !== cb.keys[i]) return false;
    if (!ca.chunks[i].isEqual(cb.chunks[i])) return false;
  }
  return true;
};

RoaringBitmap64.prototype.isSubset = function isSubset(other) {
  if (!(other instanceof RoaringBitmap64)) return false;
  const ca = this[SYM_CELL];
  const cb = other[SYM_CELL];
  if (ca === cb) return true;
  const lenA = ca.keys.length;
  if (lenA === 0) return true;
  const lenB = cb.keys.length;
  if (lenA > lenB) return false;
  if (cellSize(ca) > cellSize(cb)) return false;

  let i = 0;
  let j = 0;
  while (i < lenA && j < lenB) {
    const ka = ca.keys[i];
    const kb = cb.keys[j];
    if (ka < kb) return false;
    if (kb < ka) {
      j++;
    } else {
      if (!ca.chunks[i].isSubset(cb.chunks[j])) return false;
      i++;
      j++;
    }
  }
  return i === lenA;
};

RoaringBitmap64.prototype.isStrictSubset = function isStrictSubset(other) {
  if (!(other instanceof RoaringBitmap64)) return false;
  const ca = this[SYM_CELL];
  const cb = other[SYM_CELL];
  if (ca === cb) return false;
  if (cellSize(ca) >= cellSize(cb)) return false;
  return this.isSubset(other);
};

RoaringBitmap64.prototype.isSuperset = function isSuperset(other) {
  if (!(other instanceof RoaringBitmap64)) return false;
  return other.isSubset(this);
};

RoaringBitmap64.prototype.isStrictSuperset = function isStrictSuperset(other) {
  if (!(other instanceof RoaringBitmap64)) return false;
  return other.isStrictSubset(this);
};

RoaringBitmap64.prototype.intersects = function intersects(other) {
  if (!(other instanceof RoaringBitmap64)) return false;
  const ca = this[SYM_CELL];
  const cb = other[SYM_CELL];
  if (ca === cb) return ca.chunks.length > 0;
  const lenA = ca.keys.length;
  const lenB = cb.keys.length;
  if (lenA === 0 || lenB === 0) return false;

  let i = 0;
  let j = 0;
  while (i < lenA && j < lenB) {
    const ka = ca.keys[i];
    const kb = cb.keys[j];
    if (ka < kb) i++;
    else if (kb < ka) j++;
    else {
      if (ca.chunks[i].intersects(cb.chunks[j])) return true;
      i++;
      j++;
    }
  }
  return false;
};

RoaringBitmap64.prototype.andCardinality = function andCardinality(other) {
  if (!(other instanceof RoaringBitmap64)) return -1n;
  const ca = this[SYM_CELL];
  const cb = other[SYM_CELL];
  if (ca === cb) return cellSize(ca);
  const lenA = ca.keys.length;
  const lenB = cb.keys.length;
  let total = 0n;
  let i = 0;
  let j = 0;
  while (i < lenA && j < lenB) {
    const ka = ca.keys[i];
    const kb = cb.keys[j];
    if (ka < kb) i++;
    else if (kb < ka) j++;
    else {
      total += BigInt(ca.chunks[i].andCardinality(cb.chunks[j]));
      i++;
      j++;
    }
  }
  return total;
};

RoaringBitmap64.prototype.orCardinality = function orCardinality(other) {
  if (!(other instanceof RoaringBitmap64)) return -1n;
  const ca = this[SYM_CELL];
  const cb = other[SYM_CELL];
  if (ca === cb) return cellSize(ca);
  const lenA = ca.keys.length;
  const lenB = cb.keys.length;
  let total = 0n;
  let i = 0;
  let j = 0;
  while (i < lenA && j < lenB) {
    const ka = ca.keys[i];
    const kb = cb.keys[j];
    if (ka < kb) {
      total += BigInt(ca.chunks[i].size);
      i++;
    } else if (kb < ka) {
      total += BigInt(cb.chunks[j].size);
      j++;
    } else {
      total += BigInt(ca.chunks[i].orCardinality(cb.chunks[j]));
      i++;
      j++;
    }
  }
  while (i < lenA) {
    total += BigInt(ca.chunks[i].size);
    i++;
  }
  while (j < lenB) {
    total += BigInt(cb.chunks[j].size);
    j++;
  }
  return total;
};

RoaringBitmap64.prototype.andNotCardinality = function andNotCardinality(other) {
  if (!(other instanceof RoaringBitmap64)) return -1n;
  const ca = this[SYM_CELL];
  const cb = other[SYM_CELL];
  if (ca === cb) return 0n;
  const lenA = ca.keys.length;
  const lenB = cb.keys.length;
  let total = 0n;
  let i = 0;
  let j = 0;
  while (i < lenA && j < lenB) {
    const ka = ca.keys[i];
    const kb = cb.keys[j];
    if (ka < kb) {
      total += BigInt(ca.chunks[i].size);
      i++;
    } else if (kb < ka) {
      j++;
    } else {
      total += BigInt(ca.chunks[i].andNotCardinality(cb.chunks[j]));
      i++;
      j++;
    }
  }
  while (i < lenA) {
    total += BigInt(ca.chunks[i].size);
    i++;
  }
  return total;
};

RoaringBitmap64.prototype.xorCardinality = function xorCardinality(other) {
  if (!(other instanceof RoaringBitmap64)) return -1n;
  const ca = this[SYM_CELL];
  const cb = other[SYM_CELL];
  if (ca === cb) return 0n;
  const lenA = ca.keys.length;
  const lenB = cb.keys.length;
  let total = 0n;
  let i = 0;
  let j = 0;
  while (i < lenA && j < lenB) {
    const ka = ca.keys[i];
    const kb = cb.keys[j];
    if (ka < kb) {
      total += BigInt(ca.chunks[i].size);
      i++;
    } else if (kb < ka) {
      total += BigInt(cb.chunks[j].size);
      j++;
    } else {
      total += BigInt(ca.chunks[i].xorCardinality(cb.chunks[j]));
      i++;
      j++;
    }
  }
  while (i < lenA) {
    total += BigInt(ca.chunks[i].size);
    i++;
  }
  while (j < lenB) {
    total += BigInt(cb.chunks[j].size);
    j++;
  }
  return total;
};

RoaringBitmap64.prototype.jaccardIndex = function jaccardIndex(other) {
  if (!(other instanceof RoaringBitmap64)) return -1;
  const ca = this[SYM_CELL];
  const cb = other[SYM_CELL];
  if (ca === cb) {
    return ca.chunks.length === 0 ? NaN : 1;
  }
  const inter = this.andCardinality(other);
  const uni = this.orCardinality(other);
  if (uni === 0n) return NaN;
  return Number(inter) / Number(uni);
};

RoaringBitmap64.prototype.statistics = function statistics() {
  const cell = this[SYM_CELL];
  const chunks = cell.chunks;
  let containers = 0;
  let arrayContainers = 0;
  let runContainers = 0;
  let bitsetContainers = 0;
  let valuesInArrayContainers = 0n;
  let valuesInRunContainers = 0n;
  let valuesInBitsetContainers = 0n;
  let bytesInArrayContainers = 0;
  let bytesInRunContainers = 0;
  let bytesInBitsetContainers = 0;

  for (let i = 0; i < chunks.length; i++) {
    const s = chunks[i].statistics();
    containers += s.containers;
    arrayContainers += s.arrayContainers;
    runContainers += s.runContainers;
    bitsetContainers += s.bitsetContainers;
    valuesInArrayContainers += BigInt(s.valuesInArrayContainers);
    // Recover full 2^32 chunk count when valuesInRunContainers/valuesInBitsetContainers wrapped uint32
    if (s.size === UINT32_SPAN && s.runContainers === 65536) {
      valuesInRunContainers += BigInt(UINT32_SPAN);
    } else {
      valuesInRunContainers += BigInt(s.valuesInRunContainers);
    }
    if (s.size === UINT32_SPAN && s.bitsetContainers === 65536) {
      valuesInBitsetContainers += BigInt(UINT32_SPAN);
    } else {
      valuesInBitsetContainers += BigInt(s.valuesInBitsetContainers);
    }
    bytesInArrayContainers += s.bytesInArrayContainers;
    bytesInRunContainers += s.bytesInRunContainers;
    bytesInBitsetContainers += s.bytesInBitsetContainers;
  }

  return {
    highKeys: chunks.length,
    containers,
    arrayContainers,
    runContainers,
    bitsetContainers,
    valuesInArrayContainers,
    valuesInRunContainers,
    valuesInBitsetContainers,
    bytesInArrayContainers,
    bytesInRunContainers,
    bytesInBitsetContainers,
    minValue: this.minimum(),
    maxValue: this.maximum(),
    size: cellSize(cell),
    isFrozen: this[SYM_FROZEN] !== 0,
  };
};

// --- Extraction, Pagination & String Methods ---

RoaringBitmap64.prototype.toBigUint64Array = function toBigUint64Array(outputOrMaxSize) {
  const sz = cellSize(this[SYM_CELL]);
  if (arguments.length === 0 || outputOrMaxSize === undefined) {
    if (sz > BigInt(MAX_TYPED_ARRAY_U64_LEN)) {
      throw new RangeError("RoaringBitmap64::toBigUint64Array - bitmap size exceeds maximum TypedArray length");
    }
    const n = Number(sz);
    const out = new BigUint64Array(n);
    if (n > 0) this._fillRangeU64(0n, n, out);
    return out;
  }
  if (typeof outputOrMaxSize === "number" || typeof outputOrMaxSize === "bigint") {
    if (typeof outputOrMaxSize === "number" && Number.isNaN(outputOrMaxSize)) {
      throw new Error("RoaringBitmap64::toBigUint64Array - argument must be a valid integer number");
    }
    const maxN = clampNonNegSafeInt(outputOrMaxSize, 0);
    if (maxN <= 0 || sz === 0n) return new BigUint64Array(0);
    const n = sz < BigInt(maxN) ? Number(sz) : maxN;
    const out = new BigUint64Array(n);
    this._fillRangeU64(0n, n, out);
    return out;
  }
  const info = extractU64OutputBuffer(outputOrMaxSize, "toBigUint64Array");
  const limit = sz < BigInt(info.view.length) ? Number(sz) : info.view.length;
  const written = limit > 0 ? this._fillRangeU64(0n, limit, info.view) : 0;
  return finalizeU64Output(info, written);
};

RoaringBitmap64.prototype.rangeBigUint64Array = function rangeBigUint64Array(arg0, arg1, arg2) {
  if (arguments.length === 0) {
    throw new Error(
      "RoaringBitmap64::rangeBigUint64Array - output argument must be a BigUint64Array, BigInt64Array or ArrayBuffer",
    );
  }

  if (typeof arg0 === "number" || typeof arg0 === "bigint") {
    const offset = parseRangeU64Offset(arg0);
    if (arguments.length < 2) {
      throw new Error("RoaringBitmap64::rangeBigUint64Array - missing limit or output argument");
    }
    if (typeof arg1 === "number" || typeof arg1 === "bigint") {
      const limit = parseRangeU64Limit(arg1);
      if (arguments.length >= 3 && arg2 !== undefined) {
        // (offset, limit, output)
        const info = extractU64OutputBuffer(arg2, "rangeBigUint64Array");
        const effLimit = Math.min(limit, info.view.length);
        const written = effLimit > 0 ? this._fillRangeU64(offset, effLimit, info.view) : 0;
        return finalizeU64Output(info, written);
      }
      // (offset, limit)
      const sz = cellSize(this[SYM_CELL]);
      if (offset >= sz || limit <= 0) return new BigUint64Array(0);
      const rem = sz - offset;
      const avail = rem < BigInt(limit) ? Number(rem) : limit;
      const out = new BigUint64Array(avail);
      const written = this._fillRangeU64(offset, avail, out);
      return written === avail ? out : out.subarray(0, written);
    }
    // (offset, output)
    const info = extractU64OutputBuffer(arg1, "rangeBigUint64Array");
    const written = info.view.length > 0 ? this._fillRangeU64(offset, info.view.length, info.view) : 0;
    return finalizeU64Output(info, written);
  }

  // (output, offset?, limit?)
  const info = extractU64OutputBuffer(arg0, "rangeBigUint64Array");
  const offset = arguments.length >= 2 && arg1 !== undefined ? parseRangeU64Offset(arg1) : 0n;
  const limit =
    arguments.length >= 3 && arg2 !== undefined
      ? Math.min(parseRangeU64Limit(arg2), info.view.length)
      : info.view.length;
  const written = limit > 0 ? this._fillRangeU64(offset, limit, info.view) : 0;
  return finalizeU64Output(info, written);
};

RoaringBitmap64.prototype.toArray = function toArray(maxLengthOrOutput, maxLength, offset) {
  const sz = cellSize(this[SYM_CELL]);
  if (arguments.length === 0 || maxLengthOrOutput === undefined) {
    if (sz === 0n) return [];
    const u64 = this.toBigUint64Array();
    const arr = new Array(u64.length);
    for (let i = 0; i < u64.length; i++) arr[i] = u64[i];
    return arr;
  }
  if (typeof maxLengthOrOutput === "number" || typeof maxLengthOrOutput === "bigint") {
    const n = clampNonNegSafeInt(maxLengthOrOutput, 0);
    if (n <= 0 || sz === 0n) return [];
    const eff = sz < BigInt(n) ? Number(sz) : n;
    const u64 = this.toBigUint64Array(eff);
    const arr = new Array(u64.length);
    for (let i = 0; i < u64.length; i++) arr[i] = u64[i];
    return arr;
  }
  if (!Array.isArray(maxLengthOrOutput)) {
    throw new TypeError("RoaringBitmap64::toArray - argument must be an array");
  }
  const out = maxLengthOrOutput;
  let maxLen = sz > BigInt(MAX_TYPED_ARRAY_U64_LEN) ? MAX_TYPED_ARRAY_U64_LEN : Number(sz);
  if (arguments.length >= 2 && maxLength !== undefined) {
    if ((typeof maxLength !== "number" && typeof maxLength !== "bigint") || Number.isNaN(maxLength)) {
      throw new TypeError("RoaringBitmap64::toArray - maxLength argument must be a number");
    }
    const req = clampNonNegSafeInt(maxLength, 0);
    maxLen = sz < BigInt(req) ? Number(sz) : req;
  }
  let off = out.length;
  if (arguments.length >= 3 && offset !== undefined) {
    if (typeof offset !== "number" || Number.isNaN(offset) || offset < 0 || offset > UINT32_MAX) {
      throw new TypeError("RoaringBitmap64::toArray - offset argument must be a valid uint32");
    }
    off = Math.floor(offset);
  }
  if (maxLen > 0) {
    const u64 = this.toBigUint64Array(maxLen);
    for (let i = 0; i < u64.length; i++) {
      out[off + i] = u64[i];
    }
  }
  return out;
};

RoaringBitmap64.prototype.toReversed = function toReversed(arg0, arg1, arg2, arg3) {
  const sz = cellSize(this[SYM_CELL]);
  if (arguments.length === 0 || arg0 === undefined) {
    if (sz === 0n) return [];
    if (sz > BigInt(MAX_TYPED_ARRAY_U64_LEN)) {
      throw new RangeError("RoaringBitmap64::toReversed - bitmap size exceeds maximum array length");
    }
    const n = Number(sz);
    const u64 = new BigUint64Array(n);
    const got = this._fillReversedU64(0n, n, u64);
    const arr = new Array(got);
    for (let i = 0; i < got; i++) arr[i] = u64[i];
    return arr;
  }
  if (typeof arg0 === "number" || typeof arg0 === "bigint") {
    const limit = clampNonNegSafeInt(arg0, 0);
    const skip = arguments.length >= 2 ? clampNonNegBigInt(arg1, 0n) : 0n;
    if (skip >= sz || limit <= 0) return [];
    const rem = sz - skip;
    const avail = rem < BigInt(limit) ? Number(rem) : limit;
    const u64 = new BigUint64Array(avail);
    const got = this._fillReversedU64(skip, avail, u64);
    const arr = new Array(got);
    for (let i = 0; i < got; i++) arr[i] = u64[i];
    return arr;
  }
  if (!Array.isArray(arg0)) {
    throw new TypeError("RoaringBitmap64::toReversed - argument must be an array");
  }
  const out = arg0;
  const limit =
    arguments.length >= 2 && arg1 !== undefined
      ? clampNonNegSafeInt(arg1, 0)
      : sz > BigInt(MAX_TYPED_ARRAY_U64_LEN)
        ? MAX_TYPED_ARRAY_U64_LEN
        : Number(sz);
  const offset = arguments.length >= 3 && arg2 !== undefined ? clampNonNegSafeInt(arg2, 0) : out.length;
  const skip = arguments.length >= 4 && arg3 !== undefined ? clampNonNegBigInt(arg3, 0n) : 0n;
  if (skip < sz && limit > 0) {
    const rem = sz - skip;
    const avail = rem < BigInt(limit) ? Number(rem) : limit;
    const u64 = new BigUint64Array(avail);
    const got = this._fillReversedU64(skip, avail, u64);
    for (let i = 0; i < got; i++) {
      out[offset + i] = u64[i];
    }
  }
  return out;
};

RoaringBitmap64.prototype.toSet = function toSet(maxLengthOrOutput, maxLength) {
  const sz = cellSize(this[SYM_CELL]);
  if (arguments.length === 0 || maxLengthOrOutput === undefined) {
    const s = new Set();
    for (const v of this) s.add(v);
    return s;
  }
  if (typeof maxLengthOrOutput === "number" || typeof maxLengthOrOutput === "bigint") {
    const s = new Set();
    const limit =
      typeof maxLengthOrOutput === "number" && Number.isNaN(maxLengthOrOutput)
        ? sz
        : clampNonNegBigInt(maxLengthOrOutput, 0n);
    if (limit > 0n && sz > 0n) {
      let count = 0n;
      for (const v of this) {
        s.add(v);
        if (++count >= limit) break;
      }
    }
    return s;
  }
  if (!(maxLengthOrOutput instanceof Set)) {
    throw new Error("RoaringBitmap64::toSet - argument must be a Set");
  }
  const out = maxLengthOrOutput;
  let limit = sz;
  if (arguments.length >= 2 && maxLength !== undefined) {
    if (typeof maxLength !== "number" && typeof maxLength !== "bigint") {
      throw new TypeError("RoaringBitmap64::toSet - maxLength argument must be a number or bigint");
    }
    limit =
      typeof maxLength === "number" && Number.isNaN(maxLength) ? sz : clampNonNegBigInt(maxLength, 0n);
  }
  if (limit > 0n && sz > 0n) {
    let count = 0n;
    for (const v of this) {
      out.add(v);
      if (++count >= limit) break;
    }
  }
  return out;
};

RoaringBitmap64.prototype.toSorted = function toSorted(cmp) {
  if (cmp && typeof cmp !== "function") {
    throw new TypeError(`${cmp} is not a function`);
  }
  const result = this.toArray();
  return cmp ? result.sort(cmp) : result;
};

RoaringBitmap64.prototype.toJSON = function toJSON() {
  const out = [];
  for (const v of this) {
    out.push(v.toString());
  }
  return out;
};

RoaringBitmap64.prototype.toString = function toString() {
  return "RoaringBitmap64";
};

RoaringBitmap64.prototype.contentToString = function contentToString(maxLength) {
  if (this[SYM_CELL].chunks.length === 0) return "[]";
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
    str += (first ? "[" : ",") + v.toString();
    first = false;
  }
  return str + "]";
};

RoaringBitmap64.prototype.join = function join(separator) {
  if (this[SYM_CELL].chunks.length === 0) return "";
  const sep = typeof separator === "string" ? separator : ",";
  let str = "";
  let first = true;
  for (const v of this) {
    if (str.length >= MAX_STRING_LEN) break;
    if (first) {
      str = v.toString();
      first = false;
    } else {
      str += sep + v.toString();
    }
  }
  return str;
};

// --- Serialization & Deserialization (Instance) ---

RoaringBitmap64.prototype.getSerializationSizeInBytes = function getSerializationSizeInBytes(format) {
  const parsed = format === undefined ? "portable" : tryParseFormat64(format);
  if (parsed === null) {
    throw new Error("RoaringBitmap64::getSerializationSizeInBytes format argument was invalid");
  }
  if (parsed === "portable") {
    const chunks = this[SYM_CELL].chunks;
    let total = 8;
    for (let i = 0; i < chunks.length; i++) {
      total += 4 + chunks[i].getSerializationSizeInBytes("portable");
    }
    return total;
  }
  if (parsed === "biguint64_array") {
    const sz = cellSize(this[SYM_CELL]);
    return Number(sz * 8n);
  }
  // Text formats (ASCII)
  return serializeTextFormat64(this, parsed).length;
};

RoaringBitmap64.prototype.serialize = function serialize() {
  const { format, buffer } = parseSerialize64Args(arguments);

  if (buffer !== undefined && !isValidSerializeOutputBuffer(buffer)) {
    throw new Error("RoaringBitmap64 serialization buffer argument was invalid");
  }

  if (format === "biguint64_array") {
    return serializeBigUint64Array(this.toBigUint64Array(), buffer);
  }

  if (isTextFormat(format)) {
    const bytes = encodeAsciiBytes(serializeTextFormat64(this, format));
    const reqLen = bytes.byteLength;
    if (buffer !== undefined) {
      if (buffer.byteLength < reqLen) {
        throw new Error("RoaringBitmap64 serialization buffer is too small");
      }
      toUint8Array(buffer).set(bytes, 0);
      return wrapOutputSlice(buffer, reqLen);
    }
    if (hasBuffer) {
      return Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
    }
    return bytes;
  }

  // format === "portable"
  const cell = this[SYM_CELL];
  const keys = cell.keys;
  const chunks = cell.chunks;
  const count = chunks.length;

  const chunkSizes = new Array(count);
  let reqLen = 8;
  for (let i = 0; i < count; i++) {
    const cs = chunks[i].getSerializationSizeInBytes("portable");
    chunkSizes[i] = cs;
    reqLen += 4 + cs;
  }

  let result;
  let dest;
  if (buffer !== undefined) {
    if (buffer.byteLength < reqLen) {
      throw new Error("RoaringBitmap64 serialization buffer is too small");
    }
    dest = toUint8Array(buffer);
    result = wrapOutputSlice(buffer, reqLen);
  } else {
    result = allocOutputBuffer(reqLen, false);
    dest = toUint8Array(result);
  }

  const dv = new DataView(dest.buffer, dest.byteOffset, reqLen);
  dv.setUint32(0, count >>> 0, true);
  dv.setUint32(4, 0, true);

  let pos = 8;
  for (let i = 0; i < count; i++) {
    dv.setUint32(pos, keys[i] >>> 0, true);
    pos += 4;
    const cs = chunkSizes[i];
    chunks[i].serialize("portable", dest.subarray(pos, pos + cs));
    pos += cs;
  }

  return result;
};

RoaringBitmap64.prototype.deserialize = function deserialize() {
  checkNotFrozen(this);
  const parts = deserializeToParts64(arguments);
  const cell = this[SYM_CELL];
  disposeChunks(cell.chunks);
  cell.keys = parts.keys;
  cell.chunks = parts.chunks;
  cell.size = parts.chunks.length === 0 ? 0n : -1n;
  cell.version++;
  return this;
};

// --- Async & File Instance Methods ---

RoaringBitmap64.prototype.serializeAsync = function serializeAsync(arg1, arg2) {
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

RoaringBitmap64.prototype.serializeFileAsync = function serializeFileAsync(filePath, format = "portable") {
  const acquired = beginTempFreeze(this);
  return Promise.resolve()
    .then(async () => {
      if (typeof filePath !== "string" || filePath.length === 0) {
        throw new TypeError("RoaringBitmap64::serializeFileAsync expects a valid file path");
      }
      const parsed = tryParseFormat64(format);
      if (parsed === null) {
        throw new Error("RoaringBitmap64::serializeFileAsync format argument was invalid");
      }
      const fs = getNodeFs();
      if (isTextFormat(parsed)) {
        const content = serializeTextFormat64(this, parsed);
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

RoaringBitmap64.prototype.toBigUint64ArrayAsync = function toBigUint64ArrayAsync(outputOrMaxSize) {
  const argLen = arguments.length;
  const acquired = beginTempFreeze(this);
  return Promise.resolve()
    .then(() => (argLen === 0 ? this.toBigUint64Array() : this.toBigUint64Array(outputOrMaxSize)))
    .finally(() => {
      endTempFreeze(this, acquired);
    });
};

// --- Iteration Methods ---

function iteratorMethod() {
  return new RoaringBitmap64Iterator(this);
}

RoaringBitmap64.prototype[Symbol.iterator] = iteratorMethod;
RoaringBitmap64.prototype.iterator = iteratorMethod;
RoaringBitmap64.prototype.keys = iteratorMethod;
RoaringBitmap64.prototype.values = iteratorMethod;

RoaringBitmap64.prototype.reverseIterator = function reverseIterator() {
  return new RoaringBitmap64ReverseIterator(this);
};

RoaringBitmap64.prototype.entries = function* entries() {
  for (const v of this) {
    yield [v, v];
  }
};

// --- Higher-Order Collection Methods ---

RoaringBitmap64.prototype.forEach = function forEach(fn, thisArg) {
  if (typeof fn !== "function") {
    throw new TypeError(`${fn} is not a function`);
  }
  let idx = 0;
  for (const v of this) {
    fn.call(thisArg, v, idx++, this);
  }
  return this;
};

RoaringBitmap64.prototype.map = function map(fn, thisArg, output) {
  if (typeof fn !== "function") {
    throw new TypeError(`${fn} is not a function`);
  }
  if (!output) {
    const result = [];
    let idx = 0;
    for (const v of this) {
      result.push(fn.call(thisArg, v, idx++, this));
    }
    return result;
  }
  let idx = 0;
  for (const v of this) {
    output.push(fn.call(thisArg, v, idx++, this));
  }
  return output;
};

RoaringBitmap64.prototype.filter = function filter(fn, thisArg, output = []) {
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

RoaringBitmap64.prototype.every = function every(fn, thisArg) {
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

RoaringBitmap64.prototype.some = function some(fn, thisArg) {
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

RoaringBitmap64.prototype.find = function find(fn, thisArg) {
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

RoaringBitmap64.prototype.findIndex = function findIndex(fn, thisArg) {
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

RoaringBitmap64.prototype.reduce = function reduce(fn, initialValue = 0n) {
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

RoaringBitmap64.prototype.reduceRight = function reduceRight(fn, initialValue = 0n) {
  if (typeof fn !== "function") {
    throw new TypeError(`${fn} is not a function`);
  }
  let acc = initialValue;
  const sz = cellSize(this[SYM_CELL]);
  let idx = Number(sz) - 1;
  for (const v of this.reverseIterator()) {
    acc = fn(acc, v, idx--, this);
  }
  return acc;
};

// --- ES2025 Set Methods ---

RoaringBitmap64.prototype.union = function union(other) {
  if (other instanceof RoaringBitmap64) {
    return RoaringBitmap64.or(this, other);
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

RoaringBitmap64.prototype.intersection = function intersection(other) {
  if (other instanceof RoaringBitmap64) {
    return RoaringBitmap64.and(this, other);
  }
  const result = new Set();
  if (other) {
    const otherSz = typeof other.size === "bigint" ? other.size : typeof other.size === "number" && Number.isFinite(other.size) ? BigInt(Math.floor(other.size)) : null;
    if (otherSz !== null && cellSize(this[SYM_CELL]) <= otherSz) {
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

RoaringBitmap64.prototype.difference = function difference(other) {
  if (other instanceof RoaringBitmap64) {
    return RoaringBitmap64.andNot(this, other);
  }
  const result = new Set();
  for (const v of this) {
    if (!other || !other.has(v)) result.add(v);
  }
  return result;
};

RoaringBitmap64.prototype.symmetricDifference = function symmetricDifference(other) {
  if (other instanceof RoaringBitmap64) {
    return RoaringBitmap64.xor(this, other);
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

RoaringBitmap64.prototype.isSupersetOf = function isSupersetOf(other) {
  if (other instanceof RoaringBitmap64) {
    return this.isSuperset(other);
  }
  if (!other) return true;
  if (typeof other.size === "number" && Number.isFinite(other.size) && cellSize(this[SYM_CELL]) < BigInt(Math.floor(other.size))) {
    return false;
  }
  const iter = other.keys();
  let step;
  while (!(step = iter.next()).done) {
    if (!hasImpl.call(this, step.value)) return false;
  }
  return true;
};

RoaringBitmap64.prototype.isSubsetOf = function isSubsetOf(other) {
  if (other instanceof RoaringBitmap64) {
    return this.isSubset(other);
  }
  if (!other) return this[SYM_CELL].chunks.length === 0;
  if (typeof other.size === "number" && Number.isFinite(other.size) && cellSize(this[SYM_CELL]) > BigInt(Math.floor(other.size))) {
    return false;
  }
  for (const v of this) {
    if (!other.has(v)) return false;
  }
  return true;
};

RoaringBitmap64.prototype.isDisjointFrom = function isDisjointFrom(other) {
  if (other instanceof RoaringBitmap64) {
    return !this.intersects(other);
  }
  if (!other) return true;
  const otherSz = typeof other.size === "bigint" ? other.size : typeof other.size === "number" && Number.isFinite(other.size) ? BigInt(Math.floor(other.size)) : null;
  if (otherSz !== null && cellSize(this[SYM_CELL]) <= otherSz) {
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

RoaringBitmap64.from = RoaringBitmap64;

RoaringBitmap64.of = function of() {
  const len = arguments.length;
  if (len === 0) return new RoaringBitmap64();
  const arr = new Array(len);
  let n = 0;
  for (let i = 0; i < len; i++) {
    const v = arguments[i];
    if (isStrictUint64(v)) arr[n++] = v;
  }
  if (n === 0) return new RoaringBitmap64();
  arr.length = n;
  const built = groupBulkValues(arr, false);
  return createFromParts(built.keys, built.chunks);
};

RoaringBitmap64.fromRange = function fromRange(start, end, step) {
  const params = parseRangeParams64(start, end);
  if (params === null) return new RoaringBitmap64();
  const min = params[0];
  const max = params[1];

  let stepBig = 1n;
  if (typeof step === "bigint") {
    if (step > 0n) stepBig = step;
  } else if (typeof step === "number" && Number.isSafeInteger(step) && step > 0) {
    stepBig = BigInt(step);
  }

  if (stepBig === 1n) {
    const bm = new RoaringBitmap64();
    bm.addRange(min, max);
    return bm;
  }

  const startHi = Number(min >> 32n);
  const lastVal = max - 1n;
  const endHi = Number(lastVal >> 32n);

  if (stepBig < BigInt(UINT32_SPAN)) {
    const numSpan = endHi - startHi + 1;
    if (numSpan > MAX_RANGE_CHUNKS) {
      throw new RangeError(`RoaringBitmap64::fromRange spans ${numSpan} 32-bit chunks (exceeds limit ${MAX_RANGE_CHUNKS})`);
    }
    const stepU32 = Number(stepBig);
    const keys = [];
    const chunks = [];
    for (let hi = startHi; hi <= endHi; hi++) {
      const chunkBase = BigInt(hi) << 32n;
      const loBound = chunkBase > min ? chunkBase : min;
      const hiBound = chunkBase + BigInt(UINT32_SPAN) < max ? chunkBase + BigInt(UINT32_SPAN) : max;
      const rem = (loBound - min) % stepBig;
      const first = rem === 0n ? loBound : loBound + (stepBig - rem);
      if (first < hiBound) {
        const c = RoaringBitmap32.fromRange(Number(first - chunkBase), Number(hiBound - chunkBase), stepU32);
        if (!c.isEmpty) {
          keys.push(hi);
          chunks.push(c);
        }
      }
    }
    return createFromParts(keys, chunks);
  }

  // stepBig >= 2^32: at most one value per 32-bit chunk
  const count = (lastVal - min) / stepBig + 1n;
  if (count > BigInt(MAX_RANGE_CHUNKS)) {
    throw new RangeError(`RoaringBitmap64::fromRange produces ${count} chunks (exceeds limit ${MAX_RANGE_CHUNKS})`);
  }
  const keys = [];
  const chunks = [];
  for (let v = min; v < max; v += stepBig) {
    const hi = Number(v >> 32n);
    const lo = Number(v & MASK_32);
    const c = new RoaringBitmap32();
    c.add(lo);
    keys.push(hi);
    chunks.push(c);
  }
  return createFromParts(keys, chunks, count);
};

RoaringBitmap64.addOffset = function addOffset(bitmap, offset) {
  if (arguments.length < 2 || !(bitmap instanceof RoaringBitmap64) || typeof offset !== "bigint") {
    throw new TypeError("RoaringBitmap64::addOffset expects a RoaringBitmap64 and a bigint");
  }
  if (offset === 0n) return bitmap.clone();
  if (offset >= SPAN_U64 || offset <= -SPAN_U64) return new RoaringBitmap64();

  const src = bitmap[SYM_CELL];
  const srcKeys = src.keys;
  const srcChunks = src.chunks;
  const len = srcChunks.length;
  if (len === 0) return new RoaringBitmap64();

  // Euclidean split: offset === (hiShift << 32n) + BigInt(loShift), with 0 <= loShift < 2^32
  const loShift = Number(offset & MASK_32);
  const hiShift = offset >> 32n;
  const negLoShift = loShift - UINT32_SPAN; // in [-(2^32 - 1), -1] when loShift > 0

  const outKeys = [];
  const outChunks = [];

  function emitChunk(destHiBig, chunk) {
    if (destHiBig < 0n || destHiBig > 0xffffffffn || chunk.isEmpty) {
      if (!chunk.isFrozen) chunk.dispose();
      return;
    }
    const destHi = Number(destHiBig);
    const lastIdx = outKeys.length - 1;
    if (lastIdx >= 0 && outKeys[lastIdx] === destHi) {
      outChunks[lastIdx].orInPlace(chunk);
      if (!chunk.isFrozen) chunk.dispose();
    } else {
      outKeys.push(destHi);
      outChunks.push(chunk);
    }
  }

  for (let i = 0; i < len; i++) {
    const kBig = BigInt(srcKeys[i]);
    const srcChunk = srcChunks[i];
    const destHi0 = kBig + hiShift;

    if (loShift === 0) {
      if (destHi0 >= 0n && destHi0 <= 0xffffffffn) {
        emitChunk(destHi0, srcChunk.clone());
      }
    } else {
      if (destHi0 >= 0n && destHi0 <= 0xffffffffn) {
        emitChunk(destHi0, RoaringBitmap32.addOffset(srcChunk, loShift));
      }
      const destHi1 = destHi0 + 1n;
      if (destHi1 >= 0n && destHi1 <= 0xffffffffn) {
        emitChunk(destHi1, RoaringBitmap32.addOffset(srcChunk, negLoShift));
      }
    }
  }

  return createFromParts(outKeys, outChunks);
};

RoaringBitmap64.and = function and(a, b) {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap64) || !(b instanceof RoaringBitmap64)) {
    throw new TypeError("RoaringBitmap64::and expects two RoaringBitmap64 instances");
  }
  const ca = a[SYM_CELL];
  const cb = b[SYM_CELL];
  if (ca === cb) return a.clone();

  const keys = [];
  const chunks = [];
  let i = 0;
  let j = 0;
  const lenA = ca.keys.length;
  const lenB = cb.keys.length;
  while (i < lenA && j < lenB) {
    const ka = ca.keys[i];
    const kb = cb.keys[j];
    if (ka < kb) i++;
    else if (kb < ka) j++;
    else {
      const c = RoaringBitmap32.and(ca.chunks[i], cb.chunks[j]);
      if (!c.isEmpty) {
        keys.push(ka);
        chunks.push(c);
      }
      i++;
      j++;
    }
  }
  return createFromParts(keys, chunks);
};

RoaringBitmap64.or = function or(a, b) {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap64) || !(b instanceof RoaringBitmap64)) {
    throw new TypeError("RoaringBitmap64::or expects two RoaringBitmap64 instances");
  }
  const ca = a[SYM_CELL];
  const cb = b[SYM_CELL];
  if (ca === cb) return a.clone();

  const keys = [];
  const chunks = [];
  let i = 0;
  let j = 0;
  const lenA = ca.keys.length;
  const lenB = cb.keys.length;
  while (i < lenA && j < lenB) {
    const ka = ca.keys[i];
    const kb = cb.keys[j];
    if (ka < kb) {
      keys.push(ka);
      chunks.push(ca.chunks[i].clone());
      i++;
    } else if (kb < ka) {
      keys.push(kb);
      chunks.push(cb.chunks[j].clone());
      j++;
    } else {
      keys.push(ka);
      chunks.push(RoaringBitmap32.or(ca.chunks[i], cb.chunks[j]));
      i++;
      j++;
    }
  }
  while (i < lenA) {
    keys.push(ca.keys[i]);
    chunks.push(ca.chunks[i].clone());
    i++;
  }
  while (j < lenB) {
    keys.push(cb.keys[j]);
    chunks.push(cb.chunks[j].clone());
    j++;
  }
  return createFromParts(keys, chunks);
};

RoaringBitmap64.andNot = function andNot(a, b) {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap64) || !(b instanceof RoaringBitmap64)) {
    throw new TypeError("RoaringBitmap64::andnot expects two RoaringBitmap64 instances");
  }
  const ca = a[SYM_CELL];
  const cb = b[SYM_CELL];
  if (ca === cb) return new RoaringBitmap64();

  const keys = [];
  const chunks = [];
  let i = 0;
  let j = 0;
  const lenA = ca.keys.length;
  const lenB = cb.keys.length;
  while (i < lenA && j < lenB) {
    const ka = ca.keys[i];
    const kb = cb.keys[j];
    if (ka < kb) {
      keys.push(ka);
      chunks.push(ca.chunks[i].clone());
      i++;
    } else if (kb < ka) {
      j++;
    } else {
      const c = RoaringBitmap32.andNot(ca.chunks[i], cb.chunks[j]);
      if (!c.isEmpty) {
        keys.push(ka);
        chunks.push(c);
      }
      i++;
      j++;
    }
  }
  while (i < lenA) {
    keys.push(ca.keys[i]);
    chunks.push(ca.chunks[i].clone());
    i++;
  }
  return createFromParts(keys, chunks);
};

RoaringBitmap64.xor = function xor(a, b) {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap64) || !(b instanceof RoaringBitmap64)) {
    throw new TypeError("RoaringBitmap64::xor expects two RoaringBitmap64 instances");
  }
  const ca = a[SYM_CELL];
  const cb = b[SYM_CELL];
  if (ca === cb) return new RoaringBitmap64();

  const keys = [];
  const chunks = [];
  let i = 0;
  let j = 0;
  const lenA = ca.keys.length;
  const lenB = cb.keys.length;
  while (i < lenA && j < lenB) {
    const ka = ca.keys[i];
    const kb = cb.keys[j];
    if (ka < kb) {
      keys.push(ka);
      chunks.push(ca.chunks[i].clone());
      i++;
    } else if (kb < ka) {
      keys.push(kb);
      chunks.push(cb.chunks[j].clone());
      j++;
    } else {
      const c = RoaringBitmap32.xor(ca.chunks[i], cb.chunks[j]);
      if (!c.isEmpty) {
        keys.push(ka);
        chunks.push(c);
      }
      i++;
      j++;
    }
  }
  while (i < lenA) {
    keys.push(ca.keys[i]);
    chunks.push(ca.chunks[i].clone());
    i++;
  }
  while (j < lenB) {
    keys.push(cb.keys[j]);
    chunks.push(cb.chunks[j].clone());
    j++;
  }
  return createFromParts(keys, chunks);
};

function runMany64(isXor, args) {
  const list = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
  const count = list.length;
  if (count === 0) return new RoaringBitmap64();
  if (count === 1) return new RoaringBitmap64(list[0]);

  const errMsg = isXor
    ? "RoaringBitmap64::xorMany accepts only RoaringBitmap64 instances"
    : "RoaringBitmap64::orMany accepts only RoaringBitmap64 instances";

  const byKey = new Map();
  for (let i = 0; i < count; i++) {
    const bm = list[i];
    if (!(bm instanceof RoaringBitmap64)) {
      throw new TypeError(errMsg);
    }
    const cell = bm[SYM_CELL];
    const keys = cell.keys;
    const chunks = cell.chunks;
    for (let j = 0; j < keys.length; j++) {
      const k = keys[j];
      let arr = byKey.get(k);
      if (arr === undefined) {
        arr = [chunks[j]];
        byKey.set(k, arr);
      } else {
        arr.push(chunks[j]);
      }
    }
  }

  if (byKey.size === 0) return new RoaringBitmap64();

  const sortedKeys = Array.from(byKey.keys()).sort((a, b) => a - b);
  const outKeys = [];
  const outChunks = [];
  for (let i = 0; i < sortedKeys.length; i++) {
    const k = sortedKeys[i];
    const arr = byKey.get(k);
    const combined =
      arr.length === 1
        ? arr[0].clone()
        : isXor
          ? RoaringBitmap32.xorMany(arr)
          : RoaringBitmap32.orMany(arr);
    if (!combined.isEmpty) {
      outKeys.push(k);
      outChunks.push(combined);
    }
  }
  return createFromParts(outKeys, outChunks);
}

RoaringBitmap64.orMany = function orMany() {
  return runMany64(false, arguments);
};

RoaringBitmap64.xorMany = function xorMany() {
  return runMany64(true, arguments);
};

RoaringBitmap64.swap = function swap(a, b) {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap64) || !(b instanceof RoaringBitmap64)) {
    throw new TypeError("RoaringBitmap64::swap expects two RoaringBitmap64 instances");
  }
  if (a[SYM_FROZEN] !== 0 || b[SYM_FROZEN] !== 0) {
    throw new Error(FROZEN_ERROR_MSG);
  }
  if (a === b || a[SYM_CELL] === b[SYM_CELL]) return undefined;

  const ca = a[SYM_CELL];
  const cb = b[SYM_CELL];

  const tmpK = ca.keys;
  const tmpC = ca.chunks;
  const tmpS = ca.size;

  ca.keys = cb.keys;
  ca.chunks = cb.chunks;
  ca.size = cb.size;

  cb.keys = tmpK;
  cb.chunks = tmpC;
  cb.size = tmpS;

  ca.version++;
  cb.version++;
  return undefined;
};

RoaringBitmap64.deserialize = function deserialize() {
  const parts = deserializeToParts64(arguments);
  return createFromParts(parts.keys, parts.chunks, parts.chunks.length === 0 ? 0n : -1n);
};

RoaringBitmap64.deserializeAsync = function deserializeAsync(arg1, arg2, cb) {
  let callback;
  let dArgs;
  if (typeof cb === "function") {
    callback = cb;
    dArgs = [arg1, arg2];
  } else if (arguments.length === 2 && typeof arg2 === "function") {
    callback = arg2;
    dArgs = [arg1];
  } else {
    callback = undefined;
    dArgs = arguments.length === 0 ? [] : arguments.length === 1 ? [arg1] : [arg1, arg2];
  }
  return dispatchCallbackOrPromise(callback, () => RoaringBitmap64.deserialize.apply(null, dArgs));
};

RoaringBitmap64.deserializeFile = function deserializeFile(filePath, format = "portable") {
  if (typeof filePath !== "string" || filePath.length === 0) {
    throw new TypeError("RoaringBitmap64::deserializeFile expects a valid file path");
  }
  const parsed = tryParseFormat64(format);
  if (parsed === null) {
    throw new Error("RoaringBitmap64::deserializeFile format argument was invalid");
  }
  const fs = getNodeFs();
  const buf = fs.readFileSync(filePath);
  return RoaringBitmap64.deserialize(buf, parsed);
};

RoaringBitmap64.deserializeFileAsync = function deserializeFileAsync(filePath, format, cb) {
  let fmt = format;
  let callback = typeof cb === "function" ? cb : undefined;
  if (typeof format === "function") {
    callback = format;
    fmt = "portable";
  } else if (fmt === undefined) {
    fmt = "portable";
  }
  return dispatchCallbackOrPromise(callback, async () => {
    if (typeof filePath !== "string" || filePath.length === 0) {
      throw new TypeError("RoaringBitmap64::deserializeFileAsync expects a valid file path");
    }
    const parsed = tryParseFormat64(fmt);
    if (parsed === null) {
      throw new Error("RoaringBitmap64::deserializeFileAsync format argument was invalid");
    }
    const fs = getNodeFs();
    const buf = await fs.promises.readFile(filePath);
    return RoaringBitmap64.deserialize(buf, parsed);
  });
};

RoaringBitmap64.deserializeParallelAsync = function deserializeParallelAsync(buffers, format, cb) {
  let fmt = format;
  let callback = typeof cb === "function" ? cb : undefined;
  if (typeof format === "function") {
    callback = format;
    fmt = "portable";
  } else if (fmt === undefined) {
    fmt = "portable";
  }
  return dispatchCallbackOrPromise(callback, () => {
    if (!Array.isArray(buffers)) {
      throw new TypeError("RoaringBitmap64::deserializeParallelAsync expects an array of buffers");
    }
    if (buffers.length > 0x01ffffff) {
      throw new RangeError("RoaringBitmap64::deserializeParallelAsync array length exceeds maximum");
    }
    const parsed = tryParseFormat64(fmt);
    if (parsed === null) {
      throw new Error("RoaringBitmap64::deserializeParallelAsync format argument was invalid");
    }
    const len = buffers.length;
    const result = new Array(len);
    for (let i = 0; i < len; i++) {
      result[i] = RoaringBitmap64.deserialize(buffers[i], parsed);
    }
    return result;
  });
};

RoaringBitmap64.fromArrayAsync = function fromArrayAsync(values, cb) {
  if (values instanceof RoaringBitmap64) {
    throw new TypeError("RoaringBitmap64::fromArrayAsync cannot be called with a RoaringBitmap64 instance");
  }
  let input = values;
  let callback = typeof cb === "function" ? cb : undefined;
  if (typeof values === "function") {
    callback = values;
    input = undefined;
  }
  return dispatchCallbackOrPromise(callback, () => {
    const bm = new RoaringBitmap64(input);
    bm.runOptimize();
    bm.shrinkToFit();
    return bm;
  });
};

RoaringBitmap64.getInstancesCount = function getInstancesCount() {
  return _instancesCount;
};

// Mirror iterator & format metadata onto RoaringBitmap64 (matching RoaringBitmap32)
Object.defineProperty(RoaringBitmap64, "default", {
  value: RoaringBitmap64,
  enumerable: false,
  writable: false,
  configurable: false,
});
Object.defineProperty(RoaringBitmap64, "RoaringBitmap64", {
  value: RoaringBitmap64,
  enumerable: false,
  writable: false,
  configurable: false,
});
Object.defineProperty(RoaringBitmap64, "RoaringBitmap64Iterator", {
  value: RoaringBitmap64Iterator,
  enumerable: true,
  writable: false,
  configurable: false,
});
Object.defineProperty(RoaringBitmap64, "RoaringBitmap64ReverseIterator", {
  value: RoaringBitmap64ReverseIterator,
  enumerable: true,
  writable: false,
  configurable: false,
});
Object.defineProperty(RoaringBitmap64, "SerializationFormat", {
  value: SerializationFormat64,
  enumerable: true,
  writable: false,
  configurable: false,
});
Object.defineProperty(RoaringBitmap64, "DeserializationFormat", {
  value: DeserializationFormat64,
  enumerable: true,
  writable: false,
  configurable: false,
});

module.exports = {
  RoaringBitmap64,
  RoaringBitmap64Iterator,
  RoaringBitmap64ReverseIterator,
  SerializationFormat64,
  DeserializationFormat64,
  FileSerializationFormat64,
  FileDeserializationFormat64,
};
