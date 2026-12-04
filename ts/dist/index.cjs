var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __hasOwnProp = Object.prototype.hasOwnProperty;
function __accessProp(key) {
  return this[key];
}
var __toCommonJS = (from) => {
  var entry = (__moduleCache ??= new WeakMap).get(from), desc;
  if (entry)
    return entry;
  entry = __defProp({}, "__esModule", { value: true });
  if (from && typeof from === "object" || typeof from === "function") {
    for (var key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(entry, key))
        __defProp(entry, key, {
          get: __accessProp.bind(from, key),
          enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
        });
  }
  __moduleCache.set(from, entry);
  return entry;
};
var __moduleCache;
var __returnValue = (v) => v;
function __exportSetter(name, newValue) {
  this[name] = __returnValue.bind(null, newValue);
}
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, {
      get: all[name],
      enumerable: true,
      configurable: true,
      set: __exportSetter.bind(all, name)
    });
};

// ts/src/index.ts
var exports_src = {};
__export(exports_src, {
  CRoaringVersion: () => CRoaringVersion,
  DeserializationFormat: () => DeserializationFormat,
  DeserializationFormat64: () => DeserializationFormat64,
  FileDeserializationFormat: () => FileDeserializationFormat,
  FileDeserializationFormat64: () => FileDeserializationFormat64,
  FileSerializationFormat: () => FileSerializationFormat,
  FileSerializationFormat64: () => FileSerializationFormat64,
  FrozenViewFormat: () => FrozenViewFormat,
  PackageVersion: () => PackageVersion,
  RoaringBitmap32: () => RoaringBitmap32,
  RoaringBitmap32Iterator: () => RoaringBitmap32Iterator,
  RoaringBitmap32ReverseIterator: () => RoaringBitmap32ReverseIterator,
  RoaringBitmap64: () => RoaringBitmap64,
  RoaringBitmap64Iterator: () => RoaringBitmap64Iterator,
  RoaringBitmap64ReverseIterator: () => RoaringBitmap64ReverseIterator,
  SerializationFormat: () => SerializationFormat,
  SerializationFormat64: () => SerializationFormat64,
  asBuffer: () => asBuffer,
  bufferAlignedAlloc: () => bufferAlignedAlloc,
  bufferAlignedAllocShared: () => bufferAlignedAllocShared,
  bufferAlignedAllocSharedUnsafe: () => bufferAlignedAllocSharedUnsafe,
  bufferAlignedAllocUnsafe: () => bufferAlignedAllocUnsafe,
  default: () => src_default,
  ensureBufferAligned: () => ensureBufferAligned,
  getRoaringUsedMemory: () => getRoaringUsedMemory,
  init: () => init,
  isBufferAligned: () => isBufferAligned,
  isInitialized: () => isInitialized
});
module.exports = __toCommonJS(exports_src);

// ts/src/formats.ts
var SerializationFormat = Object.freeze({
  croaring: "croaring",
  portable: "portable",
  unsafe_frozen_croaring: "unsafe_frozen_croaring",
  uint32_array: "uint32_array"
});
var FileSerializationFormat = Object.freeze({
  croaring: "croaring",
  portable: "portable",
  unsafe_frozen_croaring: "unsafe_frozen_croaring",
  uint32_array: "uint32_array",
  comma_separated_values: "comma_separated_values",
  tab_separated_values: "tab_separated_values",
  newline_separated_values: "newline_separated_values",
  json_array: "json_array"
});
var DeserializationFormat = Object.freeze({
  croaring: "croaring",
  portable: "portable",
  unsafe_frozen_croaring: "unsafe_frozen_croaring",
  unsafe_frozen_portable: "unsafe_frozen_portable",
  uint32_array: "uint32_array",
  comma_separated_values: "comma_separated_values",
  tab_separated_values: "tab_separated_values",
  newline_separated_values: "newline_separated_values",
  json_array: "json_array"
});
var FileDeserializationFormat = Object.freeze({
  croaring: "croaring",
  portable: "portable",
  unsafe_frozen_croaring: "unsafe_frozen_croaring",
  unsafe_frozen_portable: "unsafe_frozen_portable",
  uint32_array: "uint32_array",
  comma_separated_values: "comma_separated_values",
  tab_separated_values: "tab_separated_values",
  newline_separated_values: "newline_separated_values",
  json_array: "json_array"
});
var FrozenViewFormat = Object.freeze({
  unsafe_frozen_croaring: "unsafe_frozen_croaring",
  unsafe_frozen_portable: "unsafe_frozen_portable"
});
var g = globalThis;
var NodeBuffer = g.Buffer !== undefined && typeof g.Buffer === "function" && typeof g.Buffer.from === "function" && typeof g.Buffer.isBuffer === "function" ? g.Buffer : null;
var hasSharedArrayBuffer = typeof g.SharedArrayBuffer === "function";
var IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
var MAX_ALLOC_BYTES = 2147483647;
function isArrayBuffer(v) {
  return v instanceof ArrayBuffer || typeof v === "object" && v !== null && Object.prototype.toString.call(v) === "[object ArrayBuffer]";
}
function isSharedArrayBuffer(v) {
  if (!hasSharedArrayBuffer)
    return false;
  return v instanceof SharedArrayBuffer || typeof v === "object" && v !== null && Object.prototype.toString.call(v) === "[object SharedArrayBuffer]";
}
function isArrayBufferView(v) {
  return ArrayBuffer.isView(v);
}
function isValidSerializeOutputBuffer(v) {
  return v instanceof Uint8Array || v instanceof Int8Array || v instanceof Uint8ClampedArray || isArrayBuffer(v) || isSharedArrayBuffer(v);
}
function toUint8Array(buf) {
  if (buf instanceof Uint8Array) {
    return buf;
  }
  if (isArrayBufferView(buf)) {
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  if (isArrayBuffer(buf) || isSharedArrayBuffer(buf)) {
    return new Uint8Array(buf);
  }
  return null;
}
function asBufferUnsafe(buffer) {
  if (NodeBuffer !== null) {
    if (NodeBuffer.isBuffer(buffer)) {
      return buffer;
    }
    if (isArrayBufferView(buffer)) {
      return NodeBuffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    }
    if (isArrayBuffer(buffer) || isSharedArrayBuffer(buffer)) {
      return NodeBuffer.from(buffer);
    }
    return buffer;
  }
  if (buffer instanceof Uint8Array) {
    return buffer;
  }
  if (isArrayBufferView(buffer)) {
    return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  }
  if (isArrayBuffer(buffer) || isSharedArrayBuffer(buffer)) {
    return new Uint8Array(buffer);
  }
  return buffer;
}
function asBuffer(buffer) {
  const result = asBufferUnsafe(buffer);
  if (NodeBuffer !== null) {
    return NodeBuffer.isBuffer(result) ? result : NodeBuffer.from(result);
  }
  if (result instanceof Uint8Array) {
    return result;
  }
  if (typeof result === "string") {
    if (typeof TextEncoder === "function") {
      return new TextEncoder().encode(result);
    }
    const out = new Uint8Array(result.length);
    for (let i = 0;i < result.length; i++) {
      out[i] = result.charCodeAt(i) & 255;
    }
    return out;
  }
  return Uint8Array.from(result);
}
function wrapOutputSlice(output, length) {
  if (NodeBuffer !== null) {
    if (NodeBuffer.isBuffer(output) && output.byteLength === length) {
      return output;
    }
    if (isArrayBufferView(output)) {
      return NodeBuffer.from(output.buffer, output.byteOffset, length);
    }
    return NodeBuffer.from(output, 0, length);
  }
  if (output instanceof Uint8Array && output.byteLength === length) {
    return output;
  }
  if (isArrayBufferView(output)) {
    return new Uint8Array(output.buffer, output.byteOffset, length);
  }
  return new Uint8Array(output, 0, length);
}
function allocUninitArrayBuffer(byteLength) {
  if (NodeBuffer !== null && byteLength > 4096) {
    const b = byteLength <= 131072 ? NodeBuffer.allocUnsafe(byteLength) : NodeBuffer.allocUnsafeSlow(byteLength);
    if (b.byteOffset === 0 && b.buffer.byteLength === byteLength) {
      return b.buffer;
    }
  }
  return new ArrayBuffer(byteLength);
}
function allocOutputBuffer(length, aligned = false) {
  if (aligned) {
    return bufferAlignedAllocUnsafe(length, 32);
  }
  if (NodeBuffer !== null) {
    return NodeBuffer.allocUnsafe(length);
  }
  return new Uint8Array(length);
}
function validateAlignedAllocArgs(size, alignment) {
  if (typeof size !== "number" || size < 0) {
    throw new TypeError("Buffer size must be a positive integer");
  }
  if (size > MAX_ALLOC_BYTES) {
    throw new TypeError("Buffer size is too large");
  }
  if (typeof alignment !== "number" || !Number.isFinite(alignment) || alignment <= 0) {
    throw new TypeError("Buffer alignment must be a positive integer");
  }
  if (alignment > 1024) {
    throw new TypeError("Buffer alignment is too large");
  }
  return Number.isNaN(size) ? 0 : Math.floor(size);
}
function bufferAlignedAlloc(size, alignment = 32) {
  const byteSize = validateAlignedAllocArgs(size, alignment);
  const ab = new ArrayBuffer(byteSize);
  return NodeBuffer !== null ? NodeBuffer.from(ab) : new Uint8Array(ab);
}
function bufferAlignedAllocUnsafe(size, alignment = 32) {
  const byteSize = validateAlignedAllocArgs(size, alignment);
  const ab = allocUninitArrayBuffer(byteSize);
  return NodeBuffer !== null ? NodeBuffer.from(ab, 0, byteSize) : new Uint8Array(ab, 0, byteSize);
}
function bufferAlignedAllocShared(size, alignment = 32) {
  const byteSize = validateAlignedAllocArgs(size, alignment);
  if (!hasSharedArrayBuffer) {
    throw new Error("SharedArrayBuffer is not supported in this environment");
  }
  const sab = new SharedArrayBuffer(byteSize);
  return NodeBuffer !== null ? NodeBuffer.from(sab) : new Uint8Array(sab);
}
function bufferAlignedAllocSharedUnsafe(size, alignment = 32) {
  const byteSize = validateAlignedAllocArgs(size, alignment);
  if (!hasSharedArrayBuffer) {
    throw new Error("SharedArrayBuffer is not supported in this environment");
  }
  const sab = new SharedArrayBuffer(byteSize);
  return NodeBuffer !== null ? NodeBuffer.from(sab) : new Uint8Array(sab);
}
function isBufferAligned(buffer, alignment = 32) {
  if (arguments.length === 0) {
    return false;
  }
  if (typeof alignment !== "number" || alignment < 0) {
    return false;
  }
  if (!Number.isFinite(alignment)) {
    return true;
  }
  const align = Math.floor(alignment);
  if (align === 0) {
    return true;
  }
  if (buffer === null || buffer === undefined) {
    return true;
  }
  if (isArrayBufferView(buffer)) {
    return buffer.byteOffset % align === 0;
  }
  if (isArrayBuffer(buffer) || isSharedArrayBuffer(buffer)) {
    return true;
  }
  return true;
}
function ensureBufferAligned(buffer, alignment = 32) {
  if (typeof alignment !== "number" || alignment < 0 || alignment > 1024 || !Number.isInteger(alignment)) {
    throw new TypeError("ensureBufferAligned alignment must be an integer number between 0 and 1024");
  }
  const buf = asBufferUnsafe(buffer);
  if (NodeBuffer !== null ? !NodeBuffer.isBuffer(buf) : !(buf instanceof Uint8Array)) {
    throw new TypeError("ensureBufferAligned expects a Buffer instance");
  }
  const typedBuf = buf;
  if (!isBufferAligned(typedBuf, alignment)) {
    const aligned = isSharedArrayBuffer(typedBuf.buffer) ? bufferAlignedAllocSharedUnsafe(typedBuf.length, alignment) : bufferAlignedAllocUnsafe(typedBuf.length, alignment);
    aligned.set(typedBuf);
    return aligned;
  }
  return typedBuf;
}
var TEXT_FORMATS = Object.freeze({
  comma_separated_values: true,
  tab_separated_values: true,
  newline_separated_values: true,
  json_array: true
});
function isTextFormat(format) {
  return typeof format === "string" && Object.prototype.hasOwnProperty.call(TEXT_FORMATS, format);
}
function tryParseFormat(value, validFormats, allowBoolean = true) {
  if (typeof value === "string") {
    return Object.prototype.hasOwnProperty.call(validFormats, value) ? validFormats[value] : null;
  }
  if (allowBoolean && typeof value === "boolean") {
    const key = value ? "portable" : "croaring";
    return Object.prototype.hasOwnProperty.call(validFormats, key) ? validFormats[key] : null;
  }
  return null;
}
function parseFormatAndBufferArgs(arg1, arg2, validFormats, options) {
  const allowBoolean = options && options.allowBoolean !== undefined ? options.allowBoolean : true;
  const errorMessage = options && options.errorMessage || "RoaringBitmap32 serialization format argument was invalid";
  const f1 = tryParseFormat(arg1, validFormats, allowBoolean);
  if (f1 !== null) {
    return { format: f1, buffer: arg2 };
  }
  const f2 = tryParseFormat(arg2, validFormats, allowBoolean);
  if (f2 !== null) {
    return { format: f2, buffer: arg1 };
  }
  throw new Error(errorMessage);
}

// ts/src/types.ts
var TYPE_ARRAY = 0;
var TYPE_BITSET = 1;
var TYPE_RUN = 2;
var MAX_ARRAY_CARD = 4096;
var BITSET_WORDS = 2048;
var BITSET_BYTES = 8192;
var SERIAL_COOKIE_NO_RUN = 12346;
var SERIAL_COOKIE = 12347;
var NO_OFFSET_THRESHOLD = 4;
var CROARING_SERIALIZATION_ARRAY_UINT32 = 1;
var CROARING_SERIALIZATION_CONTAINER = 2;
var MAX_SERIALIZATION_ARRAY_SIZE_IN_BYTES = 16777215;
var FROZEN_COOKIE = 13766;
var TYPECODE_BITSET = 1;
var TYPECODE_ARRAY = 2;
var TYPECODE_RUN = 3;
var UINT32_MAX = 4294967295;
var UINT32_RANGE = 4294967296;
var EMPTY_KEYS = new Uint16Array(0);
var EMPTY_TYPES = new Uint8Array(0);
var EMPTY_CARDS = new Int32Array(0);
var EMPTY_DATA = Object.freeze([]);
var EMPTY_BITMAP_DATA = {
  keys: EMPTY_KEYS,
  types: EMPTY_TYPES,
  cards: EMPTY_CARDS,
  data: EMPTY_DATA,
  len: 0,
  size: 0,
  k0: 0,
  t0: 0,
  c0: 0,
  d0: null,
  packed: null
};
function createEmptyBitmapData(cap = 0) {
  if (cap <= 1) {
    return {
      keys: EMPTY_KEYS,
      types: EMPTY_TYPES,
      cards: EMPTY_CARDS,
      data: EMPTY_DATA,
      len: 0,
      size: 0,
      k0: 0,
      t0: 0,
      c0: 0,
      d0: null,
      packed: null
    };
  }
  return {
    keys: new Uint16Array(cap),
    types: new Uint8Array(cap),
    cards: new Int32Array(cap),
    data: new Array(cap),
    len: 0,
    size: 0,
    k0: 0,
    t0: 0,
    c0: 0,
    d0: null,
    packed: null
  };
}
function createSingleContainerBitmapData(key, type, card, data) {
  return {
    keys: EMPTY_KEYS,
    types: EMPTY_TYPES,
    cards: EMPTY_CARDS,
    data: EMPTY_DATA,
    len: 1,
    size: card,
    k0: key,
    t0: type,
    c0: card,
    d0: data,
    packed: null
  };
}
function createPackedBitmapData(len, size, packed) {
  return {
    keys: EMPTY_KEYS,
    types: EMPTY_TYPES,
    cards: EMPTY_CARDS,
    data: EMPTY_DATA,
    len,
    size,
    k0: 0,
    t0: 0,
    c0: 0,
    d0: null,
    packed
  };
}
function isStrictUint32(val) {
  return typeof val === "number" && val >>> 0 === val && (val !== 0 || 1 / val === Infinity);
}

// ts/src/containers.ts
var EMPTY_U16 = new Uint16Array(0);
var SCRATCH_BS_I32 = new Int32Array(BITSET_WORDS);
var SCRATCH_ARR_U16 = new Uint16Array(MAX_ARRAY_CARD * 2);
var SCRATCH_RUNS_U16 = new Uint16Array(65536);
var SCRATCH_RUNS2_U16 = new Uint16Array(65536);
var SCRATCH_U32 = new Uint32Array(65536);
var BS_SLAB_CAP = 64;
var SCRATCH_BS_SLAB = new Int32Array(BS_SLAB_CAP * BITSET_WORDS);
var SCRATCH_BS_VIEWS = new Array(BS_SLAB_CAP);
for (let i = 0;i < BS_SLAB_CAP; i++) {
  SCRATCH_BS_VIEWS[i] = SCRATCH_BS_SLAB.subarray(i * BITSET_WORDS, (i + 1) * BITSET_WORDS);
}
var SLAB_OUT_IDX = new Int32Array(BS_SLAB_CAP);
var VIEW_KEYS_A = new Uint16Array(96);
var VIEW_TYPES_A = new Uint8Array(96);
var VIEW_CARDS_A = new Int32Array(96);
var VIEW_DATA_A = new Array(96).fill(EMPTY_U16);
var VIEW_KEYS_B = new Uint16Array(96);
var VIEW_TYPES_B = new Uint8Array(96);
var VIEW_CARDS_B = new Int32Array(96);
var VIEW_DATA_B = new Array(96).fill(EMPTY_U16);
function bindViewA(bm) {
  if (bm.d0 !== null) {
    VIEW_KEYS_A[0] = bm.k0;
    VIEW_TYPES_A[0] = bm.t0;
    VIEW_CARDS_A[0] = bm.c0;
    VIEW_DATA_A[0] = bm.d0;
    return;
  }
  const p = bm.packed;
  const nc = bm.len;
  if (VIEW_KEYS_A.length < nc) {
    VIEW_KEYS_A = new Uint16Array(nc);
    VIEW_TYPES_A = new Uint8Array(nc);
    VIEW_CARDS_A = new Int32Array(nc);
    VIEW_DATA_A = new Array(nc).fill(EMPTY_U16);
  }
  const endSentinel = p[nc << 2];
  for (let i = 0;i < nc; i++) {
    const h = i << 2;
    VIEW_KEYS_A[i] = p[h];
    VIEW_TYPES_A[i] = p[h + 1];
    VIEW_CARDS_A[i] = p[h + 2] + 1;
    const off = p[h + 3];
    const end = i + 1 < nc ? p[(i + 1 << 2) + 3] : endSentinel;
    VIEW_DATA_A[i] = p.subarray(off, end);
  }
}
function clearViewA(bm) {
  if (bm.d0 !== null) {
    VIEW_DATA_A[0] = EMPTY_U16;
  } else if (bm.packed !== null) {
    const nc = bm.len;
    for (let i = 0;i < nc; i++)
      VIEW_DATA_A[i] = EMPTY_U16;
  }
}
function bindViewB(bm) {
  if (bm.d0 !== null) {
    VIEW_KEYS_B[0] = bm.k0;
    VIEW_TYPES_B[0] = bm.t0;
    VIEW_CARDS_B[0] = bm.c0;
    VIEW_DATA_B[0] = bm.d0;
    return;
  }
  const p = bm.packed;
  const nc = bm.len;
  if (VIEW_KEYS_B.length < nc) {
    VIEW_KEYS_B = new Uint16Array(nc);
    VIEW_TYPES_B = new Uint8Array(nc);
    VIEW_CARDS_B = new Int32Array(nc);
    VIEW_DATA_B = new Array(nc).fill(EMPTY_U16);
  }
  const endSentinel = p[nc << 2];
  for (let i = 0;i < nc; i++) {
    const h = i << 2;
    VIEW_KEYS_B[i] = p[h];
    VIEW_TYPES_B[i] = p[h + 1];
    VIEW_CARDS_B[i] = p[h + 2] + 1;
    const off = p[h + 3];
    const end = i + 1 < nc ? p[(i + 1 << 2) + 3] : endSentinel;
    VIEW_DATA_B[i] = p.subarray(off, end);
  }
}
function clearViewB(bm) {
  if (bm.d0 !== null) {
    VIEW_DATA_B[0] = EMPTY_U16;
  } else if (bm.packed !== null) {
    const nc = bm.len;
    for (let i = 0;i < nc; i++)
      VIEW_DATA_B[i] = EMPTY_U16;
  }
}
var OR_INTERVALS_U32 = new Uint32Array(2048);
var SORT_STACK_I32 = new Int32Array(128);
function ensureOrIntervalsCap(n) {
  if (OR_INTERVALS_U32.length < n) {
    let cap = OR_INTERVALS_U32.length;
    while (cap < n)
      cap <<= 1;
    OR_INTERVALS_U32 = new Uint32Array(cap);
  }
}
function sortU32InPlace(arr, n) {
  if (n <= 1)
    return;
  if (n <= 24) {
    for (let i = 1;i < n; i++) {
      const v = arr[i];
      let j = i - 1;
      while (j >= 0 && arr[j] > v) {
        arr[j + 1] = arr[j];
        j--;
      }
      arr[j + 1] = v;
    }
    return;
  }
  const stack = SORT_STACK_I32;
  let sp = 0;
  stack[sp++] = 0;
  stack[sp++] = n - 1;
  while (sp > 0) {
    const hi = stack[--sp];
    const lo = stack[--sp];
    if (hi - lo <= 20) {
      for (let i = lo + 1;i <= hi; i++) {
        const v = arr[i];
        let j = i - 1;
        while (j >= lo && arr[j] > v) {
          arr[j + 1] = arr[j];
          j--;
        }
        arr[j + 1] = v;
      }
      continue;
    }
    const mid = lo + hi >>> 1;
    let a = arr[lo];
    let b = arr[mid];
    let c = arr[hi];
    if (a > b) {
      const t = a;
      a = b;
      b = t;
    }
    if (b > c) {
      const t = b;
      b = c;
      c = t;
      if (a > b) {
        const t2 = a;
        a = b;
        b = t2;
      }
    }
    arr[lo] = a;
    arr[mid] = b;
    arr[hi] = c;
    const pivot = b;
    let i = lo;
    let j = hi;
    for (;; ) {
      while (arr[i] < pivot)
        i++;
      while (arr[j] > pivot)
        j--;
      if (i >= j)
        break;
      const t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
      i++;
      j--;
    }
    if (j - lo > hi - (j + 1)) {
      if (lo < j) {
        stack[sp++] = lo;
        stack[sp++] = j;
      }
      if (j + 1 < hi) {
        stack[sp++] = j + 1;
        stack[sp++] = hi;
      }
    } else {
      if (j + 1 < hi) {
        stack[sp++] = j + 1;
        stack[sp++] = hi;
      }
      if (lo < j) {
        stack[sp++] = lo;
        stack[sp++] = j;
      }
    }
  }
}
var _runOutN = 0;
var _resType = 0;
var _resCard = 0;
var _resData = EMPTY_U16;
var SLOT_KEY = new Uint16Array(BS_SLAB_CAP);
var SLOT_COUNT = new Int32Array(BS_SLAB_CAP);
var SLOT_BM0 = new Int32Array(BS_SLAB_CAP);
var SLOT_CI0 = new Int32Array(BS_SLAB_CAP);
var SLOT_BM1 = new Int32Array(BS_SLAB_CAP);
var SLOT_CI1 = new Int32Array(BS_SLAB_CAP);
var SLOT_FLAGS = new Uint8Array(BS_SLAB_CAP);
var SLOT_NUM_ARR = new Int32Array(BS_SLAB_CAP);
var SLOT_ARR_CARD = new Int32Array(BS_SLAB_CAP);
var SLOT_ORDER = new Int32Array(BS_SLAB_CAP);
var SLOT_OUT_CARD = new Int32Array(BS_SLAB_CAP);
var SLOT_OUT_KIND = new Uint8Array(BS_SLAB_CAP);
var sumHeapSizes = new Int32Array(1024);
var sumHeapIds = new Int32Array(1024);
var sumSlotOff = new Int32Array(1024);
var sumSlotLen = new Int32Array(1024);
var sumArenaKeys = new Uint16Array(4096);
var sumArenaTypes = new Uint8Array(4096);
var sumArenaVals = new Int32Array(4096);
function ensureSumHeapCap(n) {
  if (sumHeapSizes.length < n) {
    let cap = sumHeapSizes.length;
    while (cap < n)
      cap <<= 1;
    sumHeapSizes = new Int32Array(cap);
    sumHeapIds = new Int32Array(cap);
    sumSlotOff = new Int32Array(cap);
    sumSlotLen = new Int32Array(cap);
  }
}
function ensureSumArenaCap(n) {
  if (sumArenaKeys.length < n) {
    let cap = sumArenaKeys.length;
    while (cap < n)
      cap <<= 1;
    const nk = new Uint16Array(cap);
    const nt = new Uint8Array(cap);
    const nv = new Int32Array(cap);
    nk.set(sumArenaKeys);
    nt.set(sumArenaTypes);
    nv.set(sumArenaVals);
    sumArenaKeys = nk;
    sumArenaTypes = nt;
    sumArenaVals = nv;
  }
}
var POP16 = new Uint8Array(65536);
for (let i = 1;i < 65536; i++) {
  POP16[i] = POP16[i >>> 1] + (i & 1);
}
var BUCKET_HEAD = new Int32Array(65536).fill(-1);
var BUCKET_COUNT = new Int32Array(65536);
var BUCKET_POS = new Int32Array(65536);
var BUCKET_START = new Int32Array(65536);
var TOUCHED_KEYS = new Uint16Array(65536);
var RADIX_C0 = new Int32Array(256);
var RADIX_C1 = new Int32Array(256);
var radixTmpA = new Uint32Array(65536);
var radixTmpB = new Uint32Array(65536);
var entryBm = new Int32Array(16384);
var entryCi = new Int32Array(16384);
var entryNext = new Int32Array(16384);
function ensureRadixTmp(n) {
  if (radixTmpA.length < n) {
    let cap = radixTmpA.length;
    while (cap < n)
      cap <<= 1;
    radixTmpA = new Uint32Array(cap);
    radixTmpB = new Uint32Array(cap);
  }
}
function ensureEntryCapacity(n) {
  if (entryBm.length < n) {
    let cap = entryBm.length;
    while (cap < n)
      cap <<= 1;
    entryBm = new Int32Array(cap);
    entryCi = new Int32Array(cap);
    entryNext = new Int32Array(cap);
  }
}
function pop32(v) {
  v = v - (v >>> 1 & 1431655765);
  v = (v & 858993459) + (v >>> 2 & 858993459);
  return Math.imul(v + (v >>> 4) & 252645135, 16843009) >>> 24;
}
function ctz32(v) {
  return 31 - Math.clz32(v & -v);
}
function bitsetPopcnt(a) {
  let total = 0;
  let ones = 0;
  let twos = 0;
  let fours = 0;
  let eights = 0;
  for (let i = 0;i < 2048; i += 16) {
    let u;
    let w0;
    let w1;
    w0 = a[i];
    w1 = a[i + 1];
    u = ones ^ w0;
    let twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w0 = a[i + 2];
    w1 = a[i + 3];
    u = ones ^ w0;
    let twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    let foursA = twos & twosA | u & twosB;
    twos = u ^ twosB;
    w0 = a[i + 4];
    w1 = a[i + 5];
    u = ones ^ w0;
    twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w0 = a[i + 6];
    w1 = a[i + 7];
    u = ones ^ w0;
    twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    let foursB = twos & twosA | u & twosB;
    twos = u ^ twosB;
    u = fours ^ foursA;
    const eightsA = fours & foursA | u & foursB;
    fours = u ^ foursB;
    w0 = a[i + 8];
    w1 = a[i + 9];
    u = ones ^ w0;
    twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w0 = a[i + 10];
    w1 = a[i + 11];
    u = ones ^ w0;
    twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    foursA = twos & twosA | u & twosB;
    twos = u ^ twosB;
    w0 = a[i + 12];
    w1 = a[i + 13];
    u = ones ^ w0;
    twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w0 = a[i + 14];
    w1 = a[i + 15];
    u = ones ^ w0;
    twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    foursB = twos & twosA | u & twosB;
    twos = u ^ twosB;
    u = fours ^ foursA;
    const eightsB = fours & foursA | u & foursB;
    fours = u ^ foursB;
    u = eights ^ eightsA;
    const sixteens = eights & eightsA | u & eightsB;
    eights = u ^ eightsB;
    total += pop32(sixteens);
  }
  return (total << 4) + (pop32(eights) << 3) + (pop32(fours) << 2) + (pop32(twos) << 1) + pop32(ones);
}
function bitsetAnd(a, b, out) {
  let total = 0;
  let ones = 0;
  let twos = 0;
  let fours = 0;
  let eights = 0;
  for (let i = 0;i < 2048; i += 16) {
    let u;
    let w0;
    let w1;
    w0 = a[i] & b[i];
    out[i] = w0;
    w1 = a[i + 1] & b[i + 1];
    out[i + 1] = w1;
    u = ones ^ w0;
    let twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w0 = a[i + 2] & b[i + 2];
    out[i + 2] = w0;
    w1 = a[i + 3] & b[i + 3];
    out[i + 3] = w1;
    u = ones ^ w0;
    let twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    let foursA = twos & twosA | u & twosB;
    twos = u ^ twosB;
    w0 = a[i + 4] & b[i + 4];
    out[i + 4] = w0;
    w1 = a[i + 5] & b[i + 5];
    out[i + 5] = w1;
    u = ones ^ w0;
    twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w0 = a[i + 6] & b[i + 6];
    out[i + 6] = w0;
    w1 = a[i + 7] & b[i + 7];
    out[i + 7] = w1;
    u = ones ^ w0;
    twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    let foursB = twos & twosA | u & twosB;
    twos = u ^ twosB;
    u = fours ^ foursA;
    const eightsA = fours & foursA | u & foursB;
    fours = u ^ foursB;
    w0 = a[i + 8] & b[i + 8];
    out[i + 8] = w0;
    w1 = a[i + 9] & b[i + 9];
    out[i + 9] = w1;
    u = ones ^ w0;
    twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w0 = a[i + 10] & b[i + 10];
    out[i + 10] = w0;
    w1 = a[i + 11] & b[i + 11];
    out[i + 11] = w1;
    u = ones ^ w0;
    twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    foursA = twos & twosA | u & twosB;
    twos = u ^ twosB;
    w0 = a[i + 12] & b[i + 12];
    out[i + 12] = w0;
    w1 = a[i + 13] & b[i + 13];
    out[i + 13] = w1;
    u = ones ^ w0;
    twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w0 = a[i + 14] & b[i + 14];
    out[i + 14] = w0;
    w1 = a[i + 15] & b[i + 15];
    out[i + 15] = w1;
    u = ones ^ w0;
    twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    foursB = twos & twosA | u & twosB;
    twos = u ^ twosB;
    u = fours ^ foursA;
    const eightsB = fours & foursA | u & foursB;
    fours = u ^ foursB;
    u = eights ^ eightsA;
    const sixteens = eights & eightsA | u & eightsB;
    eights = u ^ eightsB;
    total += pop32(sixteens);
  }
  return (total << 4) + (pop32(eights) << 3) + (pop32(fours) << 2) + (pop32(twos) << 1) + pop32(ones);
}
function bitsetOr(a, b, out) {
  let total = 0;
  let ones = 0;
  let twos = 0;
  let fours = 0;
  let eights = 0;
  for (let i = 0;i < 2048; i += 16) {
    let u;
    let w0;
    let w1;
    w0 = a[i] | b[i];
    out[i] = w0;
    w1 = a[i + 1] | b[i + 1];
    out[i + 1] = w1;
    u = ones ^ w0;
    let twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w0 = a[i + 2] | b[i + 2];
    out[i + 2] = w0;
    w1 = a[i + 3] | b[i + 3];
    out[i + 3] = w1;
    u = ones ^ w0;
    let twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    let foursA = twos & twosA | u & twosB;
    twos = u ^ twosB;
    w0 = a[i + 4] | b[i + 4];
    out[i + 4] = w0;
    w1 = a[i + 5] | b[i + 5];
    out[i + 5] = w1;
    u = ones ^ w0;
    twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w0 = a[i + 6] | b[i + 6];
    out[i + 6] = w0;
    w1 = a[i + 7] | b[i + 7];
    out[i + 7] = w1;
    u = ones ^ w0;
    twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    let foursB = twos & twosA | u & twosB;
    twos = u ^ twosB;
    u = fours ^ foursA;
    const eightsA = fours & foursA | u & foursB;
    fours = u ^ foursB;
    w0 = a[i + 8] | b[i + 8];
    out[i + 8] = w0;
    w1 = a[i + 9] | b[i + 9];
    out[i + 9] = w1;
    u = ones ^ w0;
    twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w0 = a[i + 10] | b[i + 10];
    out[i + 10] = w0;
    w1 = a[i + 11] | b[i + 11];
    out[i + 11] = w1;
    u = ones ^ w0;
    twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    foursA = twos & twosA | u & twosB;
    twos = u ^ twosB;
    w0 = a[i + 12] | b[i + 12];
    out[i + 12] = w0;
    w1 = a[i + 13] | b[i + 13];
    out[i + 13] = w1;
    u = ones ^ w0;
    twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w0 = a[i + 14] | b[i + 14];
    out[i + 14] = w0;
    w1 = a[i + 15] | b[i + 15];
    out[i + 15] = w1;
    u = ones ^ w0;
    twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    foursB = twos & twosA | u & twosB;
    twos = u ^ twosB;
    u = fours ^ foursA;
    const eightsB = fours & foursA | u & foursB;
    fours = u ^ foursB;
    u = eights ^ eightsA;
    const sixteens = eights & eightsA | u & eightsB;
    eights = u ^ eightsB;
    total += pop32(sixteens);
  }
  return (total << 4) + (pop32(eights) << 3) + (pop32(fours) << 2) + (pop32(twos) << 1) + pop32(ones);
}
function bitsetAndNot(a, b, out) {
  let total = 0;
  let ones = 0;
  let twos = 0;
  let fours = 0;
  let eights = 0;
  for (let i = 0;i < 2048; i += 16) {
    let u;
    let w0;
    let w1;
    w0 = a[i] & ~b[i];
    out[i] = w0;
    w1 = a[i + 1] & ~b[i + 1];
    out[i + 1] = w1;
    u = ones ^ w0;
    let twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w0 = a[i + 2] & ~b[i + 2];
    out[i + 2] = w0;
    w1 = a[i + 3] & ~b[i + 3];
    out[i + 3] = w1;
    u = ones ^ w0;
    let twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    let foursA = twos & twosA | u & twosB;
    twos = u ^ twosB;
    w0 = a[i + 4] & ~b[i + 4];
    out[i + 4] = w0;
    w1 = a[i + 5] & ~b[i + 5];
    out[i + 5] = w1;
    u = ones ^ w0;
    twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w0 = a[i + 6] & ~b[i + 6];
    out[i + 6] = w0;
    w1 = a[i + 7] & ~b[i + 7];
    out[i + 7] = w1;
    u = ones ^ w0;
    twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    let foursB = twos & twosA | u & twosB;
    twos = u ^ twosB;
    u = fours ^ foursA;
    const eightsA = fours & foursA | u & foursB;
    fours = u ^ foursB;
    w0 = a[i + 8] & ~b[i + 8];
    out[i + 8] = w0;
    w1 = a[i + 9] & ~b[i + 9];
    out[i + 9] = w1;
    u = ones ^ w0;
    twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w0 = a[i + 10] & ~b[i + 10];
    out[i + 10] = w0;
    w1 = a[i + 11] & ~b[i + 11];
    out[i + 11] = w1;
    u = ones ^ w0;
    twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    foursA = twos & twosA | u & twosB;
    twos = u ^ twosB;
    w0 = a[i + 12] & ~b[i + 12];
    out[i + 12] = w0;
    w1 = a[i + 13] & ~b[i + 13];
    out[i + 13] = w1;
    u = ones ^ w0;
    twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w0 = a[i + 14] & ~b[i + 14];
    out[i + 14] = w0;
    w1 = a[i + 15] & ~b[i + 15];
    out[i + 15] = w1;
    u = ones ^ w0;
    twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    foursB = twos & twosA | u & twosB;
    twos = u ^ twosB;
    u = fours ^ foursA;
    const eightsB = fours & foursA | u & foursB;
    fours = u ^ foursB;
    u = eights ^ eightsA;
    const sixteens = eights & eightsA | u & eightsB;
    eights = u ^ eightsB;
    total += pop32(sixteens);
  }
  return (total << 4) + (pop32(eights) << 3) + (pop32(fours) << 2) + (pop32(twos) << 1) + pop32(ones);
}
function bitsetXor(a, b, out) {
  let total = 0;
  let ones = 0;
  let twos = 0;
  let fours = 0;
  let eights = 0;
  for (let i = 0;i < 2048; i += 16) {
    let u;
    let w0;
    let w1;
    w0 = a[i] ^ b[i];
    out[i] = w0;
    w1 = a[i + 1] ^ b[i + 1];
    out[i + 1] = w1;
    u = ones ^ w0;
    let twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w0 = a[i + 2] ^ b[i + 2];
    out[i + 2] = w0;
    w1 = a[i + 3] ^ b[i + 3];
    out[i + 3] = w1;
    u = ones ^ w0;
    let twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    let foursA = twos & twosA | u & twosB;
    twos = u ^ twosB;
    w0 = a[i + 4] ^ b[i + 4];
    out[i + 4] = w0;
    w1 = a[i + 5] ^ b[i + 5];
    out[i + 5] = w1;
    u = ones ^ w0;
    twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w0 = a[i + 6] ^ b[i + 6];
    out[i + 6] = w0;
    w1 = a[i + 7] ^ b[i + 7];
    out[i + 7] = w1;
    u = ones ^ w0;
    twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    let foursB = twos & twosA | u & twosB;
    twos = u ^ twosB;
    u = fours ^ foursA;
    const eightsA = fours & foursA | u & foursB;
    fours = u ^ foursB;
    w0 = a[i + 8] ^ b[i + 8];
    out[i + 8] = w0;
    w1 = a[i + 9] ^ b[i + 9];
    out[i + 9] = w1;
    u = ones ^ w0;
    twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w0 = a[i + 10] ^ b[i + 10];
    out[i + 10] = w0;
    w1 = a[i + 11] ^ b[i + 11];
    out[i + 11] = w1;
    u = ones ^ w0;
    twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    foursA = twos & twosA | u & twosB;
    twos = u ^ twosB;
    w0 = a[i + 12] ^ b[i + 12];
    out[i + 12] = w0;
    w1 = a[i + 13] ^ b[i + 13];
    out[i + 13] = w1;
    u = ones ^ w0;
    twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w0 = a[i + 14] ^ b[i + 14];
    out[i + 14] = w0;
    w1 = a[i + 15] ^ b[i + 15];
    out[i + 15] = w1;
    u = ones ^ w0;
    twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    foursB = twos & twosA | u & twosB;
    twos = u ^ twosB;
    u = fours ^ foursA;
    const eightsB = fours & foursA | u & foursB;
    fours = u ^ foursB;
    u = eights ^ eightsA;
    const sixteens = eights & eightsA | u & eightsB;
    eights = u ^ eightsB;
    total += pop32(sixteens);
  }
  return (total << 4) + (pop32(eights) << 3) + (pop32(fours) << 2) + (pop32(twos) << 1) + pop32(ones);
}
function bitsetAndCard(a, b) {
  let total = 0;
  for (let i = 0;i < 2048; i += 4) {
    const w0 = a[i] & b[i];
    const w1 = a[i + 1] & b[i + 1];
    const w2 = a[i + 2] & b[i + 2];
    const w3 = a[i + 3] & b[i + 3];
    total += POP16[w0 & 65535] + POP16[w0 >>> 16] + POP16[w1 & 65535] + POP16[w1 >>> 16] + POP16[w2 & 65535] + POP16[w2 >>> 16] + POP16[w3 & 65535] + POP16[w3 >>> 16];
  }
  return total;
}
function bitsetOrInPlaceNoCard(dst, src) {
  for (let i = 0;i < 2048; i += 4) {
    dst[i] |= src[i];
    dst[i + 1] |= src[i + 1];
    dst[i + 2] |= src[i + 2];
    dst[i + 3] |= src[i + 3];
  }
}
function bitsetXorInPlaceNoCard(dst, src) {
  for (let i = 0;i < 2048; i += 4) {
    dst[i] ^= src[i];
    dst[i + 1] ^= src[i + 1];
    dst[i + 2] ^= src[i + 2];
    dst[i + 3] ^= src[i + 3];
  }
}
function bitsetIntersects(a, b) {
  for (let i = 0;i < 2048; i += 4) {
    if ((a[i] & b[i] | a[i + 1] & b[i + 1] | a[i + 2] & b[i + 2] | a[i + 3] & b[i + 3]) !== 0) {
      return true;
    }
  }
  return false;
}
function bitsetIsSubset(a, b) {
  for (let i = 0;i < 2048; i += 4) {
    if ((a[i] & ~b[i] | a[i + 1] & ~b[i + 1] | a[i + 2] & ~b[i + 2] | a[i + 3] & ~b[i + 3]) !== 0) {
      return false;
    }
  }
  return true;
}
function bitsetEquals(a, b) {
  for (let i = 0;i < 2048; i += 4) {
    if ((a[i] ^ b[i] | a[i + 1] ^ b[i + 1] | a[i + 2] ^ b[i + 2] | a[i + 3] ^ b[i + 3]) !== 0) {
      return false;
    }
  }
  return true;
}
function bitsetToArray(bs, card) {
  let pos = 0;
  for (let w = 0;w < 2048; w++) {
    let word = bs[w];
    const lowBit = word & -word;
    const rest = word ^ lowBit;
    const base = w << 5;
    SCRATCH_ARR_U16[pos] = base | 31 - Math.clz32(lowBit);
    pos += (word | -word) >>> 31;
    if (rest !== 0) {
      word = rest;
      do {
        const lb = word & -word;
        SCRATCH_ARR_U16[pos++] = base | 31 - Math.clz32(lb);
        word ^= lb;
      } while (word !== 0);
    }
  }
  return SCRATCH_ARR_U16.slice(0, card);
}
function bitsetCountRuns(bs) {
  let total = 0;
  let ones = 0;
  let twos = 0;
  let fours = 0;
  let eights = 0;
  let prevHi = 0;
  for (let i = 0;i < 2048; i += 16) {
    let u;
    let w;
    let w0;
    let w1;
    w = bs[i];
    w0 = w & ~(w << 1 | prevHi);
    prevHi = w >>> 31;
    w = bs[i + 1];
    w1 = w & ~(w << 1 | prevHi);
    prevHi = w >>> 31;
    u = ones ^ w0;
    let twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w = bs[i + 2];
    w0 = w & ~(w << 1 | prevHi);
    prevHi = w >>> 31;
    w = bs[i + 3];
    w1 = w & ~(w << 1 | prevHi);
    prevHi = w >>> 31;
    u = ones ^ w0;
    let twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    let foursA = twos & twosA | u & twosB;
    twos = u ^ twosB;
    w = bs[i + 4];
    w0 = w & ~(w << 1 | prevHi);
    prevHi = w >>> 31;
    w = bs[i + 5];
    w1 = w & ~(w << 1 | prevHi);
    prevHi = w >>> 31;
    u = ones ^ w0;
    twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w = bs[i + 6];
    w0 = w & ~(w << 1 | prevHi);
    prevHi = w >>> 31;
    w = bs[i + 7];
    w1 = w & ~(w << 1 | prevHi);
    prevHi = w >>> 31;
    u = ones ^ w0;
    twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    let foursB = twos & twosA | u & twosB;
    twos = u ^ twosB;
    u = fours ^ foursA;
    const eightsA = fours & foursA | u & foursB;
    fours = u ^ foursB;
    w = bs[i + 8];
    w0 = w & ~(w << 1 | prevHi);
    prevHi = w >>> 31;
    w = bs[i + 9];
    w1 = w & ~(w << 1 | prevHi);
    prevHi = w >>> 31;
    u = ones ^ w0;
    twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w = bs[i + 10];
    w0 = w & ~(w << 1 | prevHi);
    prevHi = w >>> 31;
    w = bs[i + 11];
    w1 = w & ~(w << 1 | prevHi);
    prevHi = w >>> 31;
    u = ones ^ w0;
    twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    foursA = twos & twosA | u & twosB;
    twos = u ^ twosB;
    w = bs[i + 12];
    w0 = w & ~(w << 1 | prevHi);
    prevHi = w >>> 31;
    w = bs[i + 13];
    w1 = w & ~(w << 1 | prevHi);
    prevHi = w >>> 31;
    u = ones ^ w0;
    twosA = ones & w0 | u & w1;
    ones = u ^ w1;
    w = bs[i + 14];
    w0 = w & ~(w << 1 | prevHi);
    prevHi = w >>> 31;
    w = bs[i + 15];
    w1 = w & ~(w << 1 | prevHi);
    prevHi = w >>> 31;
    u = ones ^ w0;
    twosB = ones & w0 | u & w1;
    ones = u ^ w1;
    u = twos ^ twosA;
    foursB = twos & twosA | u & twosB;
    twos = u ^ twosB;
    u = fours ^ foursA;
    const eightsB = fours & foursA | u & foursB;
    fours = u ^ foursB;
    u = eights ^ eightsA;
    const sixteens = eights & eightsA | u & eightsB;
    eights = u ^ eightsB;
    total += pop32(sixteens);
  }
  return (total << 4) + (pop32(eights) << 3) + (pop32(fours) << 2) + (pop32(twos) << 1) + pop32(ones);
}
function bitsetToRuns(bs) {
  let outLen = 0;
  let inRun = false;
  let runStart = 0;
  for (let wi = 0;wi < 2048; wi++) {
    const w = bs[wi];
    const base = wi << 5;
    if (w === 0) {
      if (inRun) {
        SCRATCH_RUNS_U16[outLen++] = runStart;
        SCRATCH_RUNS_U16[outLen++] = base - 1 - runStart;
        inRun = false;
      }
      continue;
    }
    if (w === -1) {
      if (!inRun) {
        runStart = base;
        inRun = true;
      }
      continue;
    }
    let bit = 0;
    let rem = w;
    while (bit < 32) {
      if (inRun) {
        const inv = ~rem;
        if (inv === 0) {
          bit = 32;
          break;
        }
        const ones = 31 - Math.clz32(inv & -inv);
        if (bit + ones >= 32) {
          bit = 32;
          break;
        }
        bit += ones;
        SCRATCH_RUNS_U16[outLen++] = runStart;
        SCRATCH_RUNS_U16[outLen++] = base + bit - 1 - runStart;
        inRun = false;
        rem >>>= ones;
      } else {
        if (rem === 0) {
          bit = 32;
          break;
        }
        const zeros = 31 - Math.clz32(rem & -rem);
        if (bit + zeros >= 32) {
          bit = 32;
          break;
        }
        bit += zeros;
        runStart = base + bit;
        inRun = true;
        rem >>>= zeros;
      }
    }
  }
  if (inRun) {
    SCRATCH_RUNS_U16[outLen++] = runStart;
    SCRATCH_RUNS_U16[outLen++] = 65535 - runStart;
  }
  return SCRATCH_RUNS_U16.slice(0, outLen);
}
function bitsetSetRange(bs, s, e) {
  const firstWord = s >>> 5;
  const lastWord = e >>> 5;
  const firstMask = -1 << (s & 31);
  const lastMask = -1 >>> 31 - (e & 31) | 0;
  if (firstWord === lastWord) {
    bs[firstWord] |= firstMask & lastMask;
  } else {
    bs[firstWord] |= firstMask;
    for (let wi = firstWord + 1;wi < lastWord; wi++) {
      bs[wi] = -1;
    }
    bs[lastWord] |= lastMask;
  }
}
function bitsetSetRangeCountAdded(bs, s, e) {
  const firstWord = s >>> 5;
  const lastWord = e >>> 5;
  const firstMask = -1 << (s & 31);
  const lastMask = -1 >>> 31 - (e & 31) | 0;
  if (firstWord === lastWord) {
    const m = firstMask & lastMask;
    const old = bs[firstWord];
    bs[firstWord] = old | m;
    const d = m & ~old;
    return POP16[d & 65535] + POP16[d >>> 16];
  }
  const oldF = bs[firstWord];
  const dF = firstMask & ~oldF;
  let added = POP16[dF & 65535] + POP16[dF >>> 16];
  bs[firstWord] = oldF | firstMask;
  let wi = firstWord + 1;
  const lim = lastWord - 3;
  for (;wi < lim; wi += 4) {
    const w0 = ~bs[wi];
    const w1 = ~bs[wi + 1];
    const w2 = ~bs[wi + 2];
    const w3 = ~bs[wi + 3];
    bs[wi] = -1;
    bs[wi + 1] = -1;
    bs[wi + 2] = -1;
    bs[wi + 3] = -1;
    added += POP16[w0 & 65535] + POP16[w0 >>> 16] + POP16[w1 & 65535] + POP16[w1 >>> 16] + POP16[w2 & 65535] + POP16[w2 >>> 16] + POP16[w3 & 65535] + POP16[w3 >>> 16];
  }
  for (;wi < lastWord; wi++) {
    const w = ~bs[wi];
    bs[wi] = -1;
    added += POP16[w & 65535] + POP16[w >>> 16];
  }
  const oldL = bs[lastWord];
  const dL = lastMask & ~oldL;
  added += POP16[dL & 65535] + POP16[dL >>> 16];
  bs[lastWord] = oldL | lastMask;
  return added;
}
function bitsetClearRangeCountRemoved(bs, s, e) {
  const firstWord = s >>> 5;
  const lastWord = e >>> 5;
  const firstMask = -1 << (s & 31);
  const lastMask = -1 >>> 31 - (e & 31) | 0;
  if (firstWord === lastWord) {
    const m = firstMask & lastMask;
    const old = bs[firstWord];
    bs[firstWord] = old & ~m;
    const d = old & m;
    return POP16[d & 65535] + POP16[d >>> 16];
  }
  const oldF = bs[firstWord];
  const dF = oldF & firstMask;
  let removed = POP16[dF & 65535] + POP16[dF >>> 16];
  bs[firstWord] = oldF & ~firstMask;
  let wi = firstWord + 1;
  const lim = lastWord - 3;
  for (;wi < lim; wi += 4) {
    const w0 = bs[wi];
    const w1 = bs[wi + 1];
    const w2 = bs[wi + 2];
    const w3 = bs[wi + 3];
    bs[wi] = 0;
    bs[wi + 1] = 0;
    bs[wi + 2] = 0;
    bs[wi + 3] = 0;
    removed += POP16[w0 & 65535] + POP16[w0 >>> 16] + POP16[w1 & 65535] + POP16[w1 >>> 16] + POP16[w2 & 65535] + POP16[w2 >>> 16] + POP16[w3 & 65535] + POP16[w3 >>> 16];
  }
  for (;wi < lastWord; wi++) {
    const w = bs[wi];
    if (w !== 0) {
      removed += POP16[w & 65535] + POP16[w >>> 16];
      bs[wi] = 0;
    }
  }
  const oldL = bs[lastWord];
  const dL = oldL & lastMask;
  removed += POP16[dL & 65535] + POP16[dL >>> 16];
  bs[lastWord] = oldL & ~lastMask;
  return removed;
}
function bitsetFlipRange(bs, s, e) {
  const firstWord = s >>> 5;
  const lastWord = e >>> 5;
  const firstMask = -1 << (s & 31);
  const lastMask = -1 >>> 31 - (e & 31) | 0;
  if (firstWord === lastWord) {
    bs[firstWord] ^= firstMask & lastMask;
  } else {
    bs[firstWord] ^= firstMask;
    for (let wi = firstWord + 1;wi < lastWord; wi++) {
      bs[wi] = ~bs[wi];
    }
    bs[lastWord] ^= lastMask;
  }
}
function bitsetFlipRangeDelta(bs, s, e) {
  const firstWord = s >>> 5;
  const lastWord = e >>> 5;
  const firstMask = -1 << (s & 31);
  const lastMask = -1 >>> 31 - (e & 31) | 0;
  if (firstWord === lastWord) {
    const m = firstMask & lastMask;
    const old = bs[firstWord];
    const nw = old ^ m;
    bs[firstWord] = nw;
    return pop32(nw & m) - pop32(old & m);
  }
  let delta = 0;
  const oldF = bs[firstWord];
  const newF = oldF ^ firstMask;
  bs[firstWord] = newF;
  delta += pop32(newF & firstMask) - pop32(oldF & firstMask);
  for (let wi = firstWord + 1;wi < lastWord; wi++) {
    const old = bs[wi];
    bs[wi] = ~old;
    delta += 32 - (pop32(old) << 1);
  }
  const oldL = bs[lastWord];
  const newL = oldL ^ lastMask;
  bs[lastWord] = newL;
  delta += pop32(newL & lastMask) - pop32(oldL & lastMask);
  return delta;
}
function bitsetHasRange(bs, s, e) {
  const firstWord = s >>> 5;
  const lastWord = e >>> 5;
  const firstMask = -1 << (s & 31);
  const lastMask = -1 >>> 31 - (e & 31) | 0;
  if (firstWord === lastWord) {
    const m = firstMask & lastMask;
    return (bs[firstWord] & m) === m;
  }
  if ((bs[firstWord] & firstMask) !== firstMask)
    return false;
  for (let wi = firstWord + 1;wi < lastWord; wi++) {
    if (bs[wi] !== -1)
      return false;
  }
  return (bs[lastWord] & lastMask) === lastMask;
}
function bitsetIntersectsRange(bs, s, e) {
  const firstWord = s >>> 5;
  const lastWord = e >>> 5;
  const firstMask = -1 << (s & 31);
  const lastMask = -1 >>> 31 - (e & 31) | 0;
  if (firstWord === lastWord) {
    return (bs[firstWord] & firstMask & lastMask) !== 0;
  }
  if ((bs[firstWord] & firstMask) !== 0)
    return true;
  for (let wi = firstWord + 1;wi < lastWord; wi++) {
    if (bs[wi] !== 0)
      return true;
  }
  return (bs[lastWord] & lastMask) !== 0;
}
function bitsetCountRange(bs, s, e) {
  const firstWord = s >>> 5;
  const lastWord = e >>> 5;
  const firstMask = -1 << (s & 31);
  const lastMask = -1 >>> 31 - (e & 31) | 0;
  if (firstWord === lastWord) {
    const w = bs[firstWord] & firstMask & lastMask;
    return POP16[w & 65535] + POP16[w >>> 16];
  }
  const wF = bs[firstWord] & firstMask;
  let cnt = POP16[wF & 65535] + POP16[wF >>> 16];
  let wi = firstWord + 1;
  const lim = lastWord - 3;
  for (;wi < lim; wi += 4) {
    const w0 = bs[wi];
    const w1 = bs[wi + 1];
    const w2 = bs[wi + 2];
    const w3 = bs[wi + 3];
    cnt += POP16[w0 & 65535] + POP16[w0 >>> 16] + POP16[w1 & 65535] + POP16[w1 >>> 16] + POP16[w2 & 65535] + POP16[w2 >>> 16] + POP16[w3 & 65535] + POP16[w3 >>> 16];
  }
  for (;wi < lastWord; wi++) {
    const w = bs[wi];
    cnt += POP16[w & 65535] + POP16[w >>> 16];
  }
  const wL = bs[lastWord] & lastMask;
  return cnt + POP16[wL & 65535] + POP16[wL >>> 16];
}
function bitsetCopyMaskedRange(src, dst, s, e, invertSrc) {
  const firstWord = s >>> 5;
  const lastWord = e >>> 5;
  const firstMask = -1 << (s & 31);
  const lastMask = -1 >>> 31 - (e & 31) | 0;
  if (firstWord === lastWord) {
    const m = firstMask & lastMask;
    const raw = invertSrc ? ~src[firstWord] : src[firstWord];
    const bits = raw & m;
    dst[firstWord] |= bits;
    return POP16[bits & 65535] + POP16[bits >>> 16];
  }
  const rawF = invertSrc ? ~src[firstWord] : src[firstWord];
  const bf = rawF & firstMask;
  dst[firstWord] |= bf;
  let cnt = POP16[bf & 65535] + POP16[bf >>> 16];
  let wi = firstWord + 1;
  const lim = lastWord - 3;
  if (invertSrc) {
    for (;wi < lim; wi += 4) {
      const b0 = ~src[wi];
      const b1 = ~src[wi + 1];
      const b2 = ~src[wi + 2];
      const b3 = ~src[wi + 3];
      dst[wi] = b0;
      dst[wi + 1] = b1;
      dst[wi + 2] = b2;
      dst[wi + 3] = b3;
      cnt += POP16[b0 & 65535] + POP16[b0 >>> 16] + POP16[b1 & 65535] + POP16[b1 >>> 16] + POP16[b2 & 65535] + POP16[b2 >>> 16] + POP16[b3 & 65535] + POP16[b3 >>> 16];
    }
    for (;wi < lastWord; wi++) {
      const b = ~src[wi];
      dst[wi] = b;
      cnt += POP16[b & 65535] + POP16[b >>> 16];
    }
  } else {
    for (;wi < lim; wi += 4) {
      const b0 = src[wi];
      const b1 = src[wi + 1];
      const b2 = src[wi + 2];
      const b3 = src[wi + 3];
      dst[wi] = b0;
      dst[wi + 1] = b1;
      dst[wi + 2] = b2;
      dst[wi + 3] = b3;
      cnt += POP16[b0 & 65535] + POP16[b0 >>> 16] + POP16[b1 & 65535] + POP16[b1 >>> 16] + POP16[b2 & 65535] + POP16[b2 >>> 16] + POP16[b3 & 65535] + POP16[b3 >>> 16];
    }
    for (;wi < lastWord; wi++) {
      const b = src[wi];
      dst[wi] = b;
      cnt += POP16[b & 65535] + POP16[b >>> 16];
    }
  }
  const rawL = invertSrc ? ~src[lastWord] : src[lastWord];
  const bl = rawL & lastMask;
  dst[lastWord] |= bl;
  return cnt + POP16[bl & 65535] + POP16[bl >>> 16];
}
function bitsetRank(bs, lo, card) {
  const fullWords = lo >>> 5;
  if (card !== undefined && fullWords >= 1024) {
    const bit = lo & 31;
    let above = 0;
    if (bit < 31) {
      const hiMask = -1 << bit + 1;
      const mw = bs[fullWords] & hiMask;
      above += POP16[mw & 65535] + POP16[mw >>> 16];
    }
    let w = fullWords + 1;
    const lim = 2045;
    for (;w < lim; w += 4) {
      const w0 = bs[w];
      const w1 = bs[w + 1];
      const w2 = bs[w + 2];
      const w3 = bs[w + 3];
      above += POP16[w0 & 65535] + POP16[w0 >>> 16] + POP16[w1 & 65535] + POP16[w1 >>> 16] + POP16[w2 & 65535] + POP16[w2 >>> 16] + POP16[w3 & 65535] + POP16[w3 >>> 16];
    }
    for (;w < 2048; w++) {
      const v = bs[w];
      above += POP16[v & 65535] + POP16[v >>> 16];
    }
    return card - above;
  }
  let total = 0;
  let w = 0;
  const lim = fullWords - 3;
  for (;w < lim; w += 4) {
    const w0 = bs[w];
    const w1 = bs[w + 1];
    const w2 = bs[w + 2];
    const w3 = bs[w + 3];
    total += POP16[w0 & 65535] + POP16[w0 >>> 16] + POP16[w1 & 65535] + POP16[w1 >>> 16] + POP16[w2 & 65535] + POP16[w2 >>> 16] + POP16[w3 & 65535] + POP16[w3 >>> 16];
  }
  for (;w < fullWords; w++) {
    const v = bs[w];
    total += POP16[v & 65535] + POP16[v >>> 16];
  }
  const mask = -1 >>> 31 - (lo & 31) | 0;
  const last = bs[fullWords] & mask;
  return total + POP16[last & 65535] + POP16[last >>> 16];
}
function bitsetSelect(bs, k, card) {
  if (card !== undefined && k > card >>> 1) {
    let rem = card - 1 - k;
    for (let w = 2047;w >= 0; w--) {
      let word = bs[w];
      if (word === 0)
        continue;
      const hiCnt = POP16[word >>> 16];
      const cnt = hiCnt + POP16[word & 65535];
      if (rem < cnt) {
        let base = w << 5;
        if (rem < hiCnt) {
          word >>>= 16;
          base += 16;
        } else {
          rem -= hiCnt;
          word &= 65535;
        }
        while (rem > 0) {
          const bit = 31 - Math.clz32(word);
          word ^= 1 << bit;
          rem--;
        }
        return base + (31 - Math.clz32(word));
      }
      rem -= cnt;
    }
    return 0;
  }
  let rem = k;
  for (let w = 0;w < 2048; w++) {
    let word = bs[w];
    if (word === 0)
      continue;
    const loCnt = POP16[word & 65535];
    const cnt = loCnt + POP16[word >>> 16];
    if (rem < cnt) {
      let base = w << 5;
      if (rem >= loCnt) {
        rem -= loCnt;
        word >>>= 16;
        base += 16;
      }
      while (rem > 0) {
        word &= word - 1;
        rem--;
      }
      return base + ctz32(word);
    }
    rem -= cnt;
  }
  return 0;
}
function bitsetMin(bs) {
  for (let w = 0;w < 2048; w++) {
    const word = bs[w];
    if (word !== 0) {
      return (w << 5) + ctz32(word);
    }
  }
  return 0;
}
function bitsetMax(bs) {
  for (let w = 2047;w >= 0; w--) {
    const word = bs[w];
    if (word !== 0) {
      return (w << 5) + (31 - Math.clz32(word));
    }
  }
  return 0;
}
function gallopU16(arr, len, pos, target) {
  if (pos >= len || arr[pos] >= target)
    return pos;
  let step = 1;
  while (pos + step < len && arr[pos + step] < target) {
    pos += step;
    step <<= 1;
  }
  let hi = pos + step + 1;
  if (hi > len)
    hi = len;
  let lo = pos + 1;
  while (lo < hi) {
    const mid = lo + hi >>> 1;
    if (arr[mid] < target)
      lo = mid + 1;
    else
      hi = mid;
  }
  return lo;
}
function arrayHas(a, len, lo) {
  let l = 0;
  let r = len;
  while (l < r) {
    const mid = l + r >>> 1;
    const v = a[mid];
    if (v < lo)
      l = mid + 1;
    else if (v > lo)
      r = mid;
    else
      return true;
  }
  return false;
}
function arrayRank(a, len, lo) {
  let l = 0;
  let r = len;
  while (l < r) {
    const mid = l + r >>> 1;
    if (a[mid] <= lo)
      l = mid + 1;
    else
      r = mid;
  }
  return l;
}
function arrayRangeCardinality(a, len, loStart, loEnd) {
  let l = 0;
  let r = len;
  while (l < r) {
    const mid = l + r >>> 1;
    if (a[mid] < loStart)
      l = mid + 1;
    else
      r = mid;
  }
  const startIdx = l;
  let l2 = startIdx;
  let r2 = len;
  while (l2 < r2) {
    const mid = l2 + r2 >>> 1;
    if (a[mid] <= loEnd)
      l2 = mid + 1;
    else
      r2 = mid;
  }
  return l2 - startIdx;
}
function arrayHasRange(a, len, loStart, loEnd) {
  const needed = loEnd - loStart + 1;
  if (len < needed)
    return false;
  let l = 0;
  let r = len;
  while (l < r) {
    const mid = l + r >>> 1;
    if (a[mid] < loStart)
      l = mid + 1;
    else
      r = mid;
  }
  const endIdx = l + (loEnd - loStart);
  return endIdx < len && a[l] === loStart && a[endIdx] === loEnd;
}
function arrayIntersectsRange(a, len, loStart, loEnd) {
  let l = 0;
  let r = len;
  while (l < r) {
    const mid = l + r >>> 1;
    if (a[mid] < loStart)
      l = mid + 1;
    else
      r = mid;
  }
  return l < len && a[l] <= loEnd;
}
function arrayCountRuns(a, len) {
  if (len === 0)
    return 0;
  let prev = a[0];
  let runs = 1;
  for (let i = 1;i < len; i++) {
    const cur = a[i];
    if (cur !== prev + 1)
      runs++;
    prev = cur;
  }
  return runs;
}
function arrayToRuns(a, len) {
  if (len === 0)
    return EMPTY_U16;
  let outLen = 0;
  let start = a[0];
  let prev = start;
  for (let i = 1;i < len; i++) {
    const cur = a[i];
    if (cur === prev + 1) {
      prev = cur;
    } else {
      SCRATCH_RUNS_U16[outLen++] = start;
      SCRATCH_RUNS_U16[outLen++] = prev - start;
      start = cur;
      prev = cur;
    }
  }
  SCRATCH_RUNS_U16[outLen++] = start;
  SCRATCH_RUNS_U16[outLen++] = prev - start;
  return SCRATCH_RUNS_U16.slice(0, outLen);
}
function arrayEquals(a, lenA, b, lenB) {
  if (lenA !== lenB)
    return false;
  for (let i = 0;i < lenA; i++) {
    if (a[i] !== b[i])
      return false;
  }
  return true;
}
function arrayIsSubset(a, lenA, b, lenB) {
  if (lenA > lenB)
    return false;
  if (lenA === 0)
    return true;
  if (a[0] < b[0] || a[lenA - 1] > b[lenB - 1])
    return false;
  let ib = 0;
  for (let ia = 0;ia < lenA; ia++) {
    const v = a[ia];
    ib = gallopU16(b, lenB, ib, v);
    if (ib >= lenB || b[ib] !== v)
      return false;
    ib++;
  }
  return true;
}
function arrayIntersects(a, lenA, b, lenB) {
  if (lenA === 0 || lenB === 0)
    return false;
  if (a[lenA - 1] < b[0] || b[lenB - 1] < a[0])
    return false;
  if (lenB >= lenA << 4) {
    let pos = 0;
    for (let i = 0;i < lenA; i++) {
      const v = a[i];
      pos = gallopU16(b, lenB, pos, v);
      if (pos >= lenB)
        return false;
      if (b[pos] === v)
        return true;
    }
    return false;
  }
  if (lenA >= lenB << 4) {
    let pos = 0;
    for (let i = 0;i < lenB; i++) {
      const v = b[i];
      pos = gallopU16(a, lenA, pos, v);
      if (pos >= lenA)
        return false;
      if (a[pos] === v)
        return true;
    }
    return false;
  }
  let ia = 0;
  let ib = 0;
  while (ia < lenA && ib < lenB) {
    const va = a[ia];
    const vb = b[ib];
    if (va < vb)
      ia++;
    else if (vb < va)
      ib++;
    else
      return true;
  }
  return false;
}
function arrayAndCard(a, lenA, b, lenB) {
  if (lenA === 0 || lenB === 0)
    return 0;
  if (a[lenA - 1] < b[0] || b[lenB - 1] < a[0])
    return 0;
  if (lenB >= lenA << 4) {
    let pos = 0;
    let cnt = 0;
    for (let i = 0;i < lenA; i++) {
      const v = a[i];
      pos = gallopU16(b, lenB, pos, v);
      if (pos >= lenB)
        break;
      if (b[pos] === v) {
        cnt++;
        pos++;
      }
    }
    return cnt;
  }
  if (lenA >= lenB << 4) {
    let pos = 0;
    let cnt = 0;
    for (let i = 0;i < lenB; i++) {
      const v = b[i];
      pos = gallopU16(a, lenA, pos, v);
      if (pos >= lenA)
        break;
      if (a[pos] === v) {
        cnt++;
        pos++;
      }
    }
    return cnt;
  }
  let ia = 0;
  let ib = 0;
  let cnt = 0;
  while (ia < lenA && ib < lenB) {
    const va = a[ia];
    const vb = b[ib];
    if (va < vb)
      ia++;
    else if (vb < va)
      ib++;
    else {
      cnt++;
      ia++;
      ib++;
    }
  }
  return cnt;
}
function arrayAnd(a, lenA, b, lenB) {
  if (lenA === 0 || lenB === 0)
    return EMPTY_U16;
  if (a[lenA - 1] < b[0] || b[lenB - 1] < a[0])
    return EMPTY_U16;
  let outLen = 0;
  if (lenB >= lenA << 4) {
    let pos = 0;
    for (let i = 0;i < lenA; i++) {
      const v = a[i];
      pos = gallopU16(b, lenB, pos, v);
      if (pos >= lenB)
        break;
      if (b[pos] === v) {
        SCRATCH_ARR_U16[outLen++] = v;
        pos++;
      }
    }
  } else if (lenA >= lenB << 4) {
    let pos = 0;
    for (let i = 0;i < lenB; i++) {
      const v = b[i];
      pos = gallopU16(a, lenA, pos, v);
      if (pos >= lenA)
        break;
      if (a[pos] === v) {
        SCRATCH_ARR_U16[outLen++] = v;
        pos++;
      }
    }
  } else {
    let ia = 0;
    let ib = 0;
    let va = a[0];
    let vb = b[0];
    for (;; ) {
      if (va < vb) {
        if (++ia === lenA)
          break;
        va = a[ia];
      } else if (vb < va) {
        if (++ib === lenB)
          break;
        vb = b[ib];
      } else {
        SCRATCH_ARR_U16[outLen++] = va;
        ia++;
        ib++;
        if (ia === lenA || ib === lenB)
          break;
        va = a[ia];
        vb = b[ib];
      }
    }
  }
  return outLen === 0 ? EMPTY_U16 : SCRATCH_ARR_U16.slice(0, outLen);
}
function arrayOrSmall(a, lenA, b, lenB) {
  if (lenA === 0)
    return b.slice(0, lenB);
  if (lenB === 0)
    return a.slice(0, lenA);
  if (a[lenA - 1] < b[0]) {
    const out = new Uint16Array(lenA + lenB);
    out.set(lenA === a.length ? a : a.subarray(0, lenA), 0);
    out.set(lenB === b.length ? b : b.subarray(0, lenB), lenA);
    return out;
  }
  if (b[lenB - 1] < a[0]) {
    const out = new Uint16Array(lenA + lenB);
    out.set(lenB === b.length ? b : b.subarray(0, lenB), 0);
    out.set(lenA === a.length ? a : a.subarray(0, lenA), lenB);
    return out;
  }
  const maxLen = lenA + lenB;
  const out = maxLen >= 64 ? new Uint16Array(maxLen) : SCRATCH_ARR_U16;
  let ia = 0;
  let ib = 0;
  let outLen = 0;
  let va = a[0];
  let vb = b[0];
  for (;; ) {
    if (va < vb) {
      out[outLen++] = va;
      if (++ia === lenA)
        break;
      va = a[ia];
    } else if (vb < va) {
      out[outLen++] = vb;
      if (++ib === lenB)
        break;
      vb = b[ib];
    } else {
      out[outLen++] = va;
      ia++;
      ib++;
      if (ia === lenA || ib === lenB)
        break;
      va = a[ia];
      vb = b[ib];
    }
  }
  while (ia < lenA)
    out[outLen++] = a[ia++];
  while (ib < lenB)
    out[outLen++] = b[ib++];
  if (maxLen >= 64) {
    return outLen === maxLen ? out : outLen >= maxLen * 3 >>> 2 ? out.subarray(0, outLen) : out.slice(0, outLen);
  }
  return SCRATCH_ARR_U16.slice(0, outLen);
}
function arrayAndNot(a, lenA, b, lenB) {
  if (lenA === 0)
    return EMPTY_U16;
  if (lenB === 0 || a[lenA - 1] < b[0] || b[lenB - 1] < a[0]) {
    return a.slice(0, lenA);
  }
  let outLen = 0;
  if (lenB >= lenA << 4) {
    let pos = 0;
    for (let i = 0;i < lenA; i++) {
      const v = a[i];
      pos = gallopU16(b, lenB, pos, v);
      if (pos >= lenB) {
        for (let k = i;k < lenA; k++)
          SCRATCH_ARR_U16[outLen++] = a[k];
        break;
      }
      if (b[pos] !== v) {
        SCRATCH_ARR_U16[outLen++] = v;
      } else {
        pos++;
      }
    }
  } else {
    let ia = 0;
    let ib = 0;
    let va = a[0];
    let vb = b[0];
    for (;; ) {
      if (va < vb) {
        SCRATCH_ARR_U16[outLen++] = va;
        if (++ia === lenA)
          break;
        va = a[ia];
      } else if (vb < va) {
        if (++ib === lenB)
          break;
        vb = b[ib];
      } else {
        ia++;
        ib++;
        if (ia === lenA || ib === lenB)
          break;
        va = a[ia];
        vb = b[ib];
      }
    }
    while (ia < lenA)
      SCRATCH_ARR_U16[outLen++] = a[ia++];
  }
  return outLen === 0 ? EMPTY_U16 : SCRATCH_ARR_U16.slice(0, outLen);
}
function arrayAndNotInPlace(a, lenA, b, lenB) {
  if (lenA === 0 || lenB === 0 || a[lenA - 1] < b[0] || b[lenB - 1] < a[0]) {
    return lenA;
  }
  if (lenB << 3 < lenA) {
    let ia = 0;
    let ib = 0;
    while (ib < lenB) {
      const vb = b[ib];
      ia = gallopU16(a, lenA, ia, vb);
      if (ia >= lenA)
        return lenA;
      if (a[ia] === vb)
        break;
      ib++;
    }
    if (ib >= lenB)
      return lenA;
    let w = ia;
    ia++;
    ib++;
    while (ia < lenA && ib < lenB) {
      const vb = b[ib];
      const nextMatch = gallopU16(a, lenA, ia, vb);
      const copyLen = nextMatch - ia;
      if (copyLen > 0) {
        for (let k = 0;k < copyLen; k++)
          a[w++] = a[ia + k];
        ia = nextMatch;
      }
      if (ia >= lenA)
        return w;
      if (a[ia] === vb)
        ia++;
      ib++;
    }
    while (ia < lenA)
      a[w++] = a[ia++];
    return w;
  }
  if (lenB >= lenA << 4) {
    let pos = 0;
    let w = 0;
    for (let i = 0;i < lenA; i++) {
      const v = a[i];
      pos = gallopU16(b, lenB, pos, v);
      if (pos >= lenB) {
        if (w === i)
          return lenA;
        for (let k = i;k < lenA; k++)
          a[w++] = a[k];
        return w;
      }
      if (b[pos] !== v) {
        a[w++] = v;
      } else {
        pos++;
      }
    }
    return w;
  }
  let ia = 0;
  let ib = 0;
  let w = 0;
  let va = a[0];
  let vb = b[0];
  for (;; ) {
    if (va < vb) {
      a[w++] = va;
      if (++ia === lenA)
        break;
      va = a[ia];
    } else if (vb < va) {
      if (++ib === lenB)
        break;
      vb = b[ib];
    } else {
      ia++;
      ib++;
      if (ia === lenA || ib === lenB)
        break;
      va = a[ia];
      vb = b[ib];
    }
  }
  if (w === ia)
    return lenA;
  while (ia < lenA)
    a[w++] = a[ia++];
  return w;
}
function arrayXor(a, lenA, b, lenB) {
  if (lenA === 0) {
    return lenB === 0 ? null : { type: TYPE_ARRAY, card: lenB, data: b.slice(0, lenB) };
  }
  if (lenB === 0) {
    return { type: TYPE_ARRAY, card: lenA, data: a.slice(0, lenA) };
  }
  if (lenA + lenB > MAX_ARRAY_CARD) {
    SCRATCH_BS_I32.fill(0);
    for (let i = 0;i < lenA; i++) {
      const v = a[i];
      SCRATCH_BS_I32[v >>> 5] |= 1 << (v & 31);
    }
    for (let i = 0;i < lenB; i++) {
      const v = b[i];
      SCRATCH_BS_I32[v >>> 5] ^= 1 << (v & 31);
    }
    const card = bitsetPopcnt(SCRATCH_BS_I32);
    if (card === 0)
      return null;
    if (card <= MAX_ARRAY_CARD) {
      return { type: TYPE_ARRAY, card, data: bitsetToArray(SCRATCH_BS_I32, card) };
    }
    const bs = new Int32Array(BITSET_WORDS);
    bs.set(SCRATCH_BS_I32);
    return { type: TYPE_BITSET, card, data: bs };
  }
  let ia = 0;
  let ib = 0;
  let outLen = 0;
  let va = a[0];
  let vb = b[0];
  for (;; ) {
    if (va < vb) {
      SCRATCH_ARR_U16[outLen++] = va;
      if (++ia === lenA)
        break;
      va = a[ia];
    } else if (vb < va) {
      SCRATCH_ARR_U16[outLen++] = vb;
      if (++ib === lenB)
        break;
      vb = b[ib];
    } else {
      ia++;
      ib++;
      if (ia === lenA || ib === lenB)
        break;
      va = a[ia];
      vb = b[ib];
    }
  }
  while (ia < lenA)
    SCRATCH_ARR_U16[outLen++] = a[ia++];
  while (ib < lenB)
    SCRATCH_ARR_U16[outLen++] = b[ib++];
  if (outLen === 0)
    return null;
  return { type: TYPE_ARRAY, card: outLen, data: SCRATCH_ARR_U16.slice(0, outLen) };
}
function arrayAndBitset(arr, len, bs) {
  const out = SCRATCH_ARR_U16;
  let n = 0;
  let i = 0;
  const lim = len - 3;
  for (;i < lim; i += 4) {
    const v0 = arr[i];
    const v1 = arr[i + 1];
    const v2 = arr[i + 2];
    const v3 = arr[i + 3];
    out[n] = v0;
    n += bs[v0 >>> 5] >>> (v0 & 31) & 1;
    out[n] = v1;
    n += bs[v1 >>> 5] >>> (v1 & 31) & 1;
    out[n] = v2;
    n += bs[v2 >>> 5] >>> (v2 & 31) & 1;
    out[n] = v3;
    n += bs[v3 >>> 5] >>> (v3 & 31) & 1;
  }
  for (;i < len; i++) {
    const v = arr[i];
    out[n] = v;
    n += bs[v >>> 5] >>> (v & 31) & 1;
  }
  return n === 0 ? EMPTY_U16 : out.slice(0, n);
}
function arrayAndBitsetCard(arr, len, bs) {
  let cnt = 0;
  let i = 0;
  const lim = len - 3;
  for (;i < lim; i += 4) {
    const v0 = arr[i];
    const v1 = arr[i + 1];
    const v2 = arr[i + 2];
    const v3 = arr[i + 3];
    cnt += (bs[v0 >>> 5] >>> (v0 & 31) & 1) + (bs[v1 >>> 5] >>> (v1 & 31) & 1) + (bs[v2 >>> 5] >>> (v2 & 31) & 1) + (bs[v3 >>> 5] >>> (v3 & 31) & 1);
  }
  for (;i < len; i++) {
    const v = arr[i];
    cnt += bs[v >>> 5] >>> (v & 31) & 1;
  }
  return cnt;
}
function arrayIntersectsBitset(arr, len, bs) {
  for (let i = 0;i < len; i++) {
    const v = arr[i];
    if ((bs[v >>> 5] >>> (v & 31) & 1) !== 0)
      return true;
  }
  return false;
}
function arrayIsSubsetBitset(arr, len, bs) {
  for (let i = 0;i < len; i++) {
    const v = arr[i];
    if ((bs[v >>> 5] >>> (v & 31) & 1) === 0)
      return false;
  }
  return true;
}
function arrayAndNotBitset(arr, len, bs) {
  const out = SCRATCH_ARR_U16;
  let n = 0;
  let i = 0;
  const lim = len - 3;
  for (;i < lim; i += 4) {
    const v0 = arr[i];
    const v1 = arr[i + 1];
    const v2 = arr[i + 2];
    const v3 = arr[i + 3];
    out[n] = v0;
    n += bs[v0 >>> 5] >>> (v0 & 31) & 1 ^ 1;
    out[n] = v1;
    n += bs[v1 >>> 5] >>> (v1 & 31) & 1 ^ 1;
    out[n] = v2;
    n += bs[v2 >>> 5] >>> (v2 & 31) & 1 ^ 1;
    out[n] = v3;
    n += bs[v3 >>> 5] >>> (v3 & 31) & 1 ^ 1;
  }
  for (;i < len; i++) {
    const v = arr[i];
    out[n] = v;
    n += bs[v >>> 5] >>> (v & 31) & 1 ^ 1;
  }
  return n === 0 ? EMPTY_U16 : out.slice(0, n);
}
function arrayAndNotBitsetInPlace(arr, len, bs) {
  let n = 0;
  let i = 0;
  const lim = len - 3;
  for (;i < lim; i += 4) {
    const v0 = arr[i];
    const v1 = arr[i + 1];
    const v2 = arr[i + 2];
    const v3 = arr[i + 3];
    arr[n] = v0;
    n += bs[v0 >>> 5] >>> (v0 & 31) & 1 ^ 1;
    arr[n] = v1;
    n += bs[v1 >>> 5] >>> (v1 & 31) & 1 ^ 1;
    arr[n] = v2;
    n += bs[v2 >>> 5] >>> (v2 & 31) & 1 ^ 1;
    arr[n] = v3;
    n += bs[v3 >>> 5] >>> (v3 & 31) & 1 ^ 1;
  }
  for (;i < len; i++) {
    const v = arr[i];
    arr[n] = v;
    n += bs[v >>> 5] >>> (v & 31) & 1 ^ 1;
  }
  return n;
}
function bitsetOrArrayInPlace(bs, bsCard, arr, len) {
  let card = bsCard;
  for (let i = 0;i < len; i++) {
    const v = arr[i];
    const wi = v >>> 5;
    const mask = 1 << (v & 31);
    const old = bs[wi];
    if ((old & mask) === 0) {
      bs[wi] = old | mask;
      card++;
    }
  }
  return card;
}
function bitsetAndNotArrayInPlace(bs, bsCard, arr, len) {
  let card = bsCard;
  for (let i = 0;i < len; i++) {
    const v = arr[i];
    const wi = v >>> 5;
    const mask = 1 << (v & 31);
    const old = bs[wi];
    if ((old & mask) !== 0) {
      bs[wi] = old & ~mask;
      card--;
    }
  }
  return card;
}
function bitsetXorArrayInPlace(bs, bsCard, arr, len) {
  let card = bsCard;
  for (let i = 0;i < len; i++) {
    const v = arr[i];
    const wi = v >>> 5;
    const mask = 1 << (v & 31);
    const old = bs[wi];
    card += (old & mask) === 0 ? 1 : -1;
    bs[wi] = old ^ mask;
  }
  return card;
}
function pushRunMerged(buf, len, s, e) {
  if (len > 0) {
    const lastS = buf[len - 2];
    const lastE = lastS + buf[len - 1];
    if (s <= lastE + 1) {
      if (e > lastE) {
        buf[len - 1] = e - lastS;
      }
      return len;
    }
  }
  buf[len] = s;
  buf[len + 1] = e - s;
  return len + 2;
}
function runHas(runs, lo) {
  let l = 0;
  let r = runs.length >>> 1;
  while (l < r) {
    const mid = l + r >>> 1;
    const s = runs[mid << 1];
    const e = s + runs[(mid << 1) + 1];
    if (lo < s)
      r = mid;
    else if (lo > e)
      l = mid + 1;
    else
      return true;
  }
  return false;
}
function runRank(runs, lo) {
  const nRuns = runs.length >>> 1;
  let total = 0;
  for (let r = 0;r < nRuns; r++) {
    const s = runs[r << 1];
    const e = s + runs[(r << 1) + 1];
    if (e <= lo) {
      total += e - s + 1;
    } else if (s <= lo) {
      total += lo - s + 1;
      break;
    } else {
      break;
    }
  }
  return total;
}
function runSelect(runs, k) {
  const nRuns = runs.length >>> 1;
  let rem = k;
  for (let r = 0;r < nRuns; r++) {
    const s = runs[r << 1];
    const rlen = runs[(r << 1) + 1] + 1;
    if (rem < rlen)
      return s + rem;
    rem -= rlen;
  }
  return 0;
}
function runHasRange(runs, loStart, loEnd) {
  let l = 0;
  let r = runs.length >>> 1;
  while (l < r) {
    const mid = l + r >>> 1;
    const s = runs[mid << 1];
    const e = s + runs[(mid << 1) + 1];
    if (loStart < s)
      r = mid;
    else if (loStart > e)
      l = mid + 1;
    else
      return e >= loEnd;
  }
  return false;
}
function runIntersectsRange(runs, loStart, loEnd) {
  const nRuns = runs.length >>> 1;
  let l = 0;
  let r = nRuns;
  while (l < r) {
    const mid = l + r >>> 1;
    const e = runs[mid << 1] + runs[(mid << 1) + 1];
    if (e < loStart)
      l = mid + 1;
    else
      r = mid;
  }
  return l < nRuns && runs[l << 1] <= loEnd;
}
function runRangeCardinality(runs, loStart, loEnd) {
  const nRuns = runs.length >>> 1;
  let cnt = 0;
  for (let r = 0;r < nRuns; r++) {
    const s = runs[r << 1];
    const e = s + runs[(r << 1) + 1];
    if (e < loStart)
      continue;
    if (s > loEnd)
      break;
    const lo = s > loStart ? s : loStart;
    const hi = e < loEnd ? e : loEnd;
    cnt += hi - lo + 1;
  }
  return cnt;
}
function runEquals(a, b) {
  if (a.length !== b.length)
    return false;
  for (let i = 0;i < a.length; i++) {
    if (a[i] !== b[i])
      return false;
  }
  return true;
}
function runToArray(runs, nRuns, card) {
  const out = new Uint16Array(card);
  let pos = 0;
  for (let r = 0;r < nRuns; r++) {
    const s = runs[r << 1];
    const e = s + runs[(r << 1) + 1];
    for (let v = s;v <= e; v++) {
      out[pos++] = v;
    }
  }
  return out;
}
function runToBitset(runs, nRuns, out) {
  out.fill(0);
  for (let r = 0;r < nRuns; r++) {
    const s = runs[r << 1];
    bitsetSetRange(out, s, s + runs[(r << 1) + 1]);
  }
}
function runToEfficientReg(runs, nRuns, card) {
  if (card === 0)
    return false;
  const runBytes = 2 + (nRuns << 2);
  _resCard = card;
  if (card <= MAX_ARRAY_CARD) {
    if (card << 1 < runBytes) {
      _resType = TYPE_ARRAY;
      _resData = runToArray(runs, nRuns, card);
      return true;
    }
  } else if (BITSET_BYTES <= runBytes) {
    const bs = new Int32Array(allocUninitArrayBuffer(BITSET_BYTES));
    runToBitset(runs, nRuns, bs);
    _resType = TYPE_BITSET;
    _resData = bs;
    return true;
  }
  _resType = TYPE_RUN;
  _resData = runs.slice(0, nRuns << 1);
  return true;
}
function runToArrayOrBitsetReg(runs, nRuns, card) {
  if (card === 0)
    return false;
  _resCard = card;
  if (card <= MAX_ARRAY_CARD) {
    _resType = TYPE_ARRAY;
    _resData = runToArray(runs, nRuns, card);
    return true;
  }
  const bs = new Int32Array(allocUninitArrayBuffer(BITSET_BYTES));
  runToBitset(runs, nRuns, bs);
  _resType = TYPE_BITSET;
  _resData = bs;
  return true;
}
function runAndRun(a, b) {
  const na = a.length >>> 1;
  const nb = b.length >>> 1;
  let ia = 0;
  let ib = 0;
  let outLen = 0;
  let card = 0;
  while (ia < na && ib < nb) {
    const sa = a[ia << 1];
    const ea = sa + a[(ia << 1) + 1];
    const sb = b[ib << 1];
    const eb = sb + b[(ib << 1) + 1];
    if (ea < sb)
      ia++;
    else if (eb < sa)
      ib++;
    else {
      const s = sa > sb ? sa : sb;
      const e = ea < eb ? ea : eb;
      SCRATCH_RUNS_U16[outLen++] = s;
      SCRATCH_RUNS_U16[outLen++] = e - s;
      card += e - s + 1;
      if (ea <= eb)
        ia++;
      if (eb <= ea)
        ib++;
    }
  }
  _runOutN = outLen >>> 1;
  return card;
}
function runAndRunCard(a, b) {
  const na = a.length >>> 1;
  const nb = b.length >>> 1;
  let ia = 0;
  let ib = 0;
  let card = 0;
  while (ia < na && ib < nb) {
    const sa = a[ia << 1];
    const ea = sa + a[(ia << 1) + 1];
    const sb = b[ib << 1];
    const eb = sb + b[(ib << 1) + 1];
    if (ea < sb)
      ia++;
    else if (eb < sa)
      ib++;
    else {
      const s = sa > sb ? sa : sb;
      const e = ea < eb ? ea : eb;
      card += e - s + 1;
      if (ea <= eb)
        ia++;
      if (eb <= ea)
        ib++;
    }
  }
  return card;
}
function runIntersectsRun(a, b) {
  const na = a.length >>> 1;
  const nb = b.length >>> 1;
  let ia = 0;
  let ib = 0;
  while (ia < na && ib < nb) {
    const sa = a[ia << 1];
    const ea = sa + a[(ia << 1) + 1];
    const sb = b[ib << 1];
    const eb = sb + b[(ib << 1) + 1];
    if (ea < sb)
      ia++;
    else if (eb < sa)
      ib++;
    else
      return true;
  }
  return false;
}
function runIsSubsetRun(a, b) {
  const na = a.length >>> 1;
  const nb = b.length >>> 1;
  let ib = 0;
  for (let ia = 0;ia < na; ia++) {
    const sa = a[ia << 1];
    const ea = sa + a[(ia << 1) + 1];
    while (ib < nb && b[ib << 1] + b[(ib << 1) + 1] < sa)
      ib++;
    if (ib >= nb)
      return false;
    const sb = b[ib << 1];
    const eb = sb + b[(ib << 1) + 1];
    if (sa < sb || ea > eb)
      return false;
  }
  return true;
}
function runOrRun(a, b) {
  const na = a.length >>> 1;
  const nb = b.length >>> 1;
  let ia = 0;
  let ib = 0;
  let outLen = 0;
  while (ia < na && ib < nb) {
    const sa = a[ia << 1];
    const sb = b[ib << 1];
    if (sa <= sb) {
      outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, sa, sa + a[(ia << 1) + 1]);
      ia++;
    } else {
      outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, sb, sb + b[(ib << 1) + 1]);
      ib++;
    }
  }
  while (ia < na) {
    const sa = a[ia << 1];
    outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, sa, sa + a[(ia << 1) + 1]);
    ia++;
  }
  while (ib < nb) {
    const sb = b[ib << 1];
    outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, sb, sb + b[(ib << 1) + 1]);
    ib++;
  }
  let card = 0;
  for (let i = 1;i < outLen; i += 2)
    card += SCRATCH_RUNS_U16[i] + 1;
  _runOutN = outLen >>> 1;
  return card;
}
function runAndNotRun(a, b) {
  const na = a.length >>> 1;
  const nb = b.length >>> 1;
  let ia = 0;
  let ib = 0;
  let outLen = 0;
  let card = 0;
  while (ia < na) {
    let sa = a[ia << 1];
    const ea = sa + a[(ia << 1) + 1];
    ia++;
    while (ib < nb) {
      const sb = b[ib << 1];
      const eb = sb + b[(ib << 1) + 1];
      if (eb < sa) {
        ib++;
        continue;
      }
      if (sb > ea)
        break;
      if (sb > sa) {
        const end = sb - 1;
        SCRATCH_RUNS_U16[outLen++] = sa;
        SCRATCH_RUNS_U16[outLen++] = end - sa;
        card += end - sa + 1;
      }
      if (eb >= ea) {
        sa = ea + 1;
        break;
      } else {
        sa = eb + 1;
        ib++;
      }
    }
    if (sa <= ea) {
      SCRATCH_RUNS_U16[outLen++] = sa;
      SCRATCH_RUNS_U16[outLen++] = ea - sa;
      card += ea - sa + 1;
    }
  }
  _runOutN = outLen >>> 1;
  return card;
}
function runXorRun(a, b) {
  const na = a.length >>> 1;
  const nb = b.length >>> 1;
  let ia = 0;
  let ib = 0;
  let sa = na > 0 ? a[0] : 65537;
  let ea = na > 0 ? sa + a[1] : 65537;
  let sb = nb > 0 ? b[0] : 65537;
  let eb = nb > 0 ? sb + b[1] : 65537;
  let outLen = 0;
  while (ia < na || ib < nb) {
    if (ia >= na) {
      outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, sb, eb);
      ib++;
      if (ib < nb) {
        sb = b[ib << 1];
        eb = sb + b[(ib << 1) + 1];
      }
      continue;
    }
    if (ib >= nb) {
      outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, sa, ea);
      ia++;
      if (ia < na) {
        sa = a[ia << 1];
        ea = sa + a[(ia << 1) + 1];
      }
      continue;
    }
    if (ea < sb) {
      outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, sa, ea);
      ia++;
      if (ia < na) {
        sa = a[ia << 1];
        ea = sa + a[(ia << 1) + 1];
      }
    } else if (eb < sa) {
      outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, sb, eb);
      ib++;
      if (ib < nb) {
        sb = b[ib << 1];
        eb = sb + b[(ib << 1) + 1];
      }
    } else {
      if (sa < sb)
        outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, sa, sb - 1);
      else if (sb < sa)
        outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, sb, sa - 1);
      if (ea < eb) {
        sb = ea + 1;
        ia++;
        if (ia < na) {
          sa = a[ia << 1];
          ea = sa + a[(ia << 1) + 1];
        }
      } else if (eb < ea) {
        sa = eb + 1;
        ib++;
        if (ib < nb) {
          sb = b[ib << 1];
          eb = sb + b[(ib << 1) + 1];
        }
      } else {
        ia++;
        ib++;
        if (ia < na) {
          sa = a[ia << 1];
          ea = sa + a[(ia << 1) + 1];
        }
        if (ib < nb) {
          sb = b[ib << 1];
          eb = sb + b[(ib << 1) + 1];
        }
      }
    }
  }
  let card = 0;
  for (let i = 1;i < outLen; i += 2)
    card += SCRATCH_RUNS_U16[i] + 1;
  _runOutN = outLen >>> 1;
  return card;
}
function arrayAndRun(arr, la, run) {
  const nr = run.length >>> 1;
  if (la === 0 || nr === 0)
    return EMPTY_U16;
  let ia = 0;
  let ir = 0;
  let outLen = 0;
  if (la < nr << 3) {
    let sr = run[0];
    let er = sr + run[1];
    let v = arr[0];
    for (;; ) {
      if (v < sr) {
        if (++ia === la)
          break;
        v = arr[ia];
      } else if (v > er) {
        if (++ir === nr)
          break;
        sr = run[ir << 1];
        er = sr + run[(ir << 1) + 1];
      } else {
        SCRATCH_ARR_U16[outLen++] = v;
        if (++ia === la)
          break;
        v = arr[ia];
      }
    }
  } else {
    while (ia < la && ir < nr) {
      const sr = run[ir << 1];
      const er = sr + run[(ir << 1) + 1];
      const v = arr[ia];
      if (v < sr) {
        ia = gallopU16(arr, la, ia + 1, sr);
      } else if (v > er) {
        ir++;
      } else {
        SCRATCH_ARR_U16[outLen++] = v;
        ia++;
      }
    }
  }
  return outLen === 0 ? EMPTY_U16 : SCRATCH_ARR_U16.slice(0, outLen);
}
function arrayAndRunCard(arr, la, run) {
  const nr = run.length >>> 1;
  if (la === 0 || nr === 0)
    return 0;
  let ia = 0;
  let ir = 0;
  let cnt = 0;
  if (la < nr << 3) {
    let sr = run[0];
    let er = sr + run[1];
    let v = arr[0];
    for (;; ) {
      if (v < sr) {
        if (++ia === la)
          break;
        v = arr[ia];
      } else if (v > er) {
        if (++ir === nr)
          break;
        sr = run[ir << 1];
        er = sr + run[(ir << 1) + 1];
      } else {
        cnt++;
        if (++ia === la)
          break;
        v = arr[ia];
      }
    }
  } else {
    while (ia < la && ir < nr) {
      const sr = run[ir << 1];
      const er = sr + run[(ir << 1) + 1];
      const v = arr[ia];
      if (v < sr) {
        ia = gallopU16(arr, la, ia + 1, sr);
      } else if (v > er) {
        ir++;
      } else {
        cnt++;
        ia++;
      }
    }
  }
  return cnt;
}
function arrayIntersectsRun(arr, la, run) {
  const nr = run.length >>> 1;
  let ia = 0;
  let ir = 0;
  while (ia < la && ir < nr) {
    const sr = run[ir << 1];
    const er = sr + run[(ir << 1) + 1];
    const v = arr[ia];
    if (v < sr) {
      ia = gallopU16(arr, la, ia + 1, sr);
    } else if (v > er) {
      ir++;
    } else {
      return true;
    }
  }
  return false;
}
function arrayIsSubsetRun(arr, la, run) {
  const nr = run.length >>> 1;
  let ir = 0;
  for (let ia = 0;ia < la; ia++) {
    const v = arr[ia];
    while (ir < nr) {
      const sr = run[ir << 1];
      const er = sr + run[(ir << 1) + 1];
      if (v < sr)
        return false;
      if (v <= er)
        break;
      ir++;
    }
    if (ir >= nr)
      return false;
  }
  return true;
}
function arrayAndNotRun(arr, la, run) {
  const nr = run.length >>> 1;
  let ia = 0;
  let ir = 0;
  let outLen = 0;
  while (ia < la && ir < nr) {
    const sr = run[ir << 1];
    const er = sr + run[(ir << 1) + 1];
    const v = arr[ia];
    if (v < sr) {
      SCRATCH_ARR_U16[outLen++] = v;
      ia++;
    } else if (v > er) {
      ir++;
    } else {
      ia++;
    }
  }
  while (ia < la)
    SCRATCH_ARR_U16[outLen++] = arr[ia++];
  return outLen === 0 ? EMPTY_U16 : SCRATCH_ARR_U16.slice(0, outLen);
}
function arrayAndNotRunInPlace(arr, la, run) {
  const nr = run.length >>> 1;
  if (la === 0 || nr === 0)
    return la;
  if (arr[la - 1] < run[0] || arr[0] > run[nr - 1 << 1] + run[(nr - 1 << 1) + 1]) {
    return la;
  }
  let ia = 0;
  let ir = 0;
  let w = 0;
  while (ia < la && ir < nr) {
    const sr = run[ir << 1];
    const er = sr + run[(ir << 1) + 1];
    const v = arr[ia];
    if (v < sr) {
      arr[w++] = v;
      ia++;
    } else if (v > er) {
      ir++;
    } else {
      ia++;
    }
  }
  if (w === ia)
    return la;
  while (ia < la)
    arr[w++] = arr[ia++];
  return w;
}
function runOrArray(run, arr, la) {
  const nr = run.length >>> 1;
  let ir = 0;
  let ia = 0;
  let outLen = 0;
  while (ir < nr && ia < la) {
    const sr = run[ir << 1];
    const v = arr[ia];
    if (sr <= v) {
      outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, sr, sr + run[(ir << 1) + 1]);
      ir++;
    } else {
      outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, v, v);
      ia++;
    }
  }
  while (ir < nr) {
    const sr = run[ir << 1];
    outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, sr, sr + run[(ir << 1) + 1]);
    ir++;
  }
  while (ia < la) {
    const v = arr[ia++];
    outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, v, v);
  }
  let card = 0;
  for (let i = 1;i < outLen; i += 2)
    card += SCRATCH_RUNS_U16[i] + 1;
  _runOutN = outLen >>> 1;
  return card;
}
function runAndNotArray(run, arr, la) {
  const nr = run.length >>> 1;
  let ia = 0;
  let outLen = 0;
  let card = 0;
  for (let ir = 0;ir < nr; ir++) {
    let sr = run[ir << 1];
    const er = sr + run[(ir << 1) + 1];
    while (ia < la) {
      const v = arr[ia];
      if (v < sr) {
        ia++;
        continue;
      }
      if (v > er)
        break;
      if (v > sr) {
        const end = v - 1;
        SCRATCH_RUNS_U16[outLen++] = sr;
        SCRATCH_RUNS_U16[outLen++] = end - sr;
        card += end - sr + 1;
      }
      sr = v + 1;
      ia++;
      if (sr > er)
        break;
    }
    if (sr <= er) {
      SCRATCH_RUNS_U16[outLen++] = sr;
      SCRATCH_RUNS_U16[outLen++] = er - sr;
      card += er - sr + 1;
    }
  }
  _runOutN = outLen >>> 1;
  return card;
}
function runXorArray(run, arr, la) {
  const nr = run.length >>> 1;
  let ia = 0;
  let outLen = 0;
  for (let ir = 0;ir < nr; ir++) {
    let sr = run[ir << 1];
    const er = sr + run[(ir << 1) + 1];
    while (ia < la) {
      const v = arr[ia];
      if (v < sr) {
        outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, v, v);
        ia++;
      } else if (v <= er) {
        if (v > sr)
          outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, sr, v - 1);
        sr = v + 1;
        ia++;
        if (sr > er)
          break;
      } else {
        break;
      }
    }
    if (sr <= er)
      outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, sr, er);
  }
  while (ia < la) {
    const v = arr[ia++];
    outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, v, v);
  }
  let card = 0;
  for (let i = 1;i < outLen; i += 2)
    card += SCRATCH_RUNS_U16[i] + 1;
  _runOutN = outLen >>> 1;
  return card;
}
function runAndBitsetToArray(run, nr, bs, out) {
  let pos = 0;
  for (let ir = 0;ir < nr; ir++) {
    const s = run[ir << 1];
    const lm1 = run[(ir << 1) + 1];
    if (lm1 === 0) {
      if ((bs[s >>> 5] >>> (s & 31) & 1) !== 0) {
        out[pos++] = s;
      }
      continue;
    }
    const e = s + lm1;
    const w0 = s >>> 5;
    const w1 = e >>> 5;
    const firstMask = -1 << (s & 31);
    const lastMask = -1 >>> 31 - (e & 31) | 0;
    if (w0 === w1) {
      let w = bs[w0] & firstMask & lastMask;
      const base = w0 << 5;
      while (w !== 0) {
        const t = w & -w;
        out[pos++] = base | 31 - Math.clz32(t);
        w ^= t;
      }
    } else {
      let w = bs[w0] & firstMask;
      let base = w0 << 5;
      while (w !== 0) {
        const t = w & -w;
        out[pos++] = base | 31 - Math.clz32(t);
        w ^= t;
      }
      for (let wi = w0 + 1;wi < w1; wi++) {
        w = bs[wi];
        if (w !== 0) {
          base = wi << 5;
          while (w !== 0) {
            const t = w & -w;
            out[pos++] = base | 31 - Math.clz32(t);
            w ^= t;
          }
        }
      }
      w = bs[w1] & lastMask;
      base = w1 << 5;
      while (w !== 0) {
        const t = w & -w;
        out[pos++] = base | 31 - Math.clz32(t);
        w ^= t;
      }
    }
  }
  return pos;
}
function runAndNotBitsetToArray(run, nr, bs, out) {
  let pos = 0;
  for (let ir = 0;ir < nr; ir++) {
    const s = run[ir << 1];
    const lm1 = run[(ir << 1) + 1];
    if (lm1 === 0) {
      if ((bs[s >>> 5] >>> (s & 31) & 1) === 0) {
        out[pos++] = s;
      }
      continue;
    }
    const e = s + lm1;
    const w0 = s >>> 5;
    const w1 = e >>> 5;
    const firstMask = -1 << (s & 31);
    const lastMask = -1 >>> 31 - (e & 31) | 0;
    if (w0 === w1) {
      let w = ~bs[w0] & firstMask & lastMask;
      const base = w0 << 5;
      while (w !== 0) {
        const t = w & -w;
        out[pos++] = base | 31 - Math.clz32(t);
        w ^= t;
      }
    } else {
      let w = ~bs[w0] & firstMask;
      let base = w0 << 5;
      while (w !== 0) {
        const t = w & -w;
        out[pos++] = base | 31 - Math.clz32(t);
        w ^= t;
      }
      for (let wi = w0 + 1;wi < w1; wi++) {
        w = ~bs[wi];
        if (w !== 0) {
          base = wi << 5;
          while (w !== 0) {
            const t = w & -w;
            out[pos++] = base | 31 - Math.clz32(t);
            w ^= t;
          }
        }
      }
      w = ~bs[w1] & lastMask;
      base = w1 << 5;
      while (w !== 0) {
        const t = w & -w;
        out[pos++] = base | 31 - Math.clz32(t);
        w ^= t;
      }
    }
  }
  return pos;
}
function bitsetAndRunCard(bs, run) {
  const nr = run.length >>> 1;
  let card = 0;
  for (let ir = 0;ir < nr; ir++) {
    const s = run[ir << 1];
    card += bitsetCountRange(bs, s, s + run[(ir << 1) + 1]);
  }
  return card;
}
function bitsetIntersectsRun(bs, run) {
  const nr = run.length >>> 1;
  for (let ir = 0;ir < nr; ir++) {
    const s = run[ir << 1];
    if (bitsetIntersectsRange(bs, s, s + run[(ir << 1) + 1]))
      return true;
  }
  return false;
}
function runIsSubsetBitset(run, bs) {
  const nr = run.length >>> 1;
  for (let ir = 0;ir < nr; ir++) {
    const s = run[ir << 1];
    if (!bitsetHasRange(bs, s, s + run[(ir << 1) + 1]))
      return false;
  }
  return true;
}
function bitsetAndRun(bs, run, dst) {
  dst.fill(0);
  const nr = run.length >>> 1;
  let card = 0;
  for (let ir = 0;ir < nr; ir++) {
    const s = run[ir << 1];
    card += bitsetCopyMaskedRange(bs, dst, s, s + run[(ir << 1) + 1], false);
  }
  return card;
}
function runAndNotBitset(run, bs, dst) {
  dst.fill(0);
  const nr = run.length >>> 1;
  let card = 0;
  for (let ir = 0;ir < nr; ir++) {
    const s = run[ir << 1];
    card += bitsetCopyMaskedRange(bs, dst, s, s + run[(ir << 1) + 1], true);
  }
  return card;
}
function bitsetOrRunInPlace(bs, bsCard, run) {
  const nr = run.length >>> 1;
  let card = bsCard;
  for (let ir = 0;ir < nr; ir++) {
    const s = run[ir << 1];
    card += bitsetSetRangeCountAdded(bs, s, s + run[(ir << 1) + 1]);
  }
  return card;
}
function bitsetAndNotRunInPlace(bs, bsCard, run) {
  const nr = run.length >>> 1;
  let card = bsCard;
  for (let ir = 0;ir < nr; ir++) {
    const s = run[ir << 1];
    card -= bitsetClearRangeCountRemoved(bs, s, s + run[(ir << 1) + 1]);
  }
  return card;
}
function bitsetXorRunInPlace(bs, bsCard, run) {
  const nr = run.length >>> 1;
  let card = bsCard;
  for (let ir = 0;ir < nr; ir++) {
    const s = run[ir << 1];
    card += bitsetFlipRangeDelta(bs, s, s + run[(ir << 1) + 1]);
  }
  return card;
}
function cloneContainerData(type, data, card) {
  if (type === TYPE_BITSET) {
    const out = new Int32Array(BITSET_WORDS);
    out.set(data);
    return out;
  }
  if (type === TYPE_ARRAY) {
    const a = data;
    return a.slice(0, card);
  }
  return data.slice();
}
function makeFullRun() {
  const out = new Uint16Array(2);
  out[0] = 0;
  out[1] = 65535;
  return out;
}
function promoteInlineToArrays(bm, minCap = 4) {
  if (bm.d0 === null)
    return;
  const cap = minCap < 4 ? 4 : minCap;
  const nk = new Uint16Array(cap);
  const nt = new Uint8Array(cap);
  const nc = new Int32Array(cap);
  const nd = new Array(cap);
  nk[0] = bm.k0;
  nt[0] = bm.t0;
  nc[0] = bm.c0;
  nd[0] = bm.d0;
  bm.keys = nk;
  bm.types = nt;
  bm.cards = nc;
  bm.data = nd;
  bm.d0 = null;
}
function unpackBitmapData(bm) {
  const packed = bm.packed;
  if (packed === null)
    return;
  const nc = bm.len;
  const keys = new Uint16Array(nc);
  const types = new Uint8Array(nc);
  const cards = new Int32Array(nc);
  const data = new Array(nc);
  const endSentinel = packed[nc << 2];
  for (let i = 0;i < nc; i++) {
    const h = i << 2;
    keys[i] = packed[h];
    types[i] = packed[h + 1];
    cards[i] = packed[h + 2] + 1;
    const off = packed[h + 3];
    const end = i + 1 < nc ? packed[(i + 1 << 2) + 3] : endSentinel;
    data[i] = packed.slice(off, end);
  }
  bm.keys = keys;
  bm.types = types;
  bm.cards = cards;
  bm.data = data;
  bm.packed = null;
}
function resetBitmapToEmpty(bm) {
  bm.keys = EMPTY_KEYS;
  bm.types = EMPTY_TYPES;
  bm.cards = EMPTY_CARDS;
  bm.data = EMPTY_DATA;
  bm.len = 0;
  bm.size = 0;
  bm.k0 = 0;
  bm.t0 = 0;
  bm.c0 = 0;
  bm.d0 = null;
  bm.packed = null;
}
function ensureBitmapCapacity(bm, needed) {
  if (bm.d0 !== null) {
    if (needed <= 1)
      return;
    let cap = 4;
    while (cap < needed)
      cap <<= 1;
    promoteInlineToArrays(bm, cap);
    return;
  }
  if (bm.keys.length >= needed)
    return;
  let cap = bm.keys.length < 4 ? 4 : bm.keys.length;
  while (cap < needed)
    cap <<= 1;
  const nk = new Uint16Array(cap);
  const nt = new Uint8Array(cap);
  const nc = new Int32Array(cap);
  const nd = new Array(cap);
  const len = bm.len;
  if (len > 0) {
    nk.set(bm.keys.subarray(0, len));
    nt.set(bm.types.subarray(0, len));
    nc.set(bm.cards.subarray(0, len));
    for (let i = 0;i < len; i++)
      nd[i] = bm.data[i];
  }
  bm.keys = nk;
  bm.types = nt;
  bm.cards = nc;
  bm.data = nd;
}
function pushContainer(bm, key, type, card, data) {
  const idx = bm.len;
  if (idx === 0 && bm.keys.length === 0) {
    bm.k0 = key;
    bm.t0 = type;
    bm.c0 = card;
    bm.d0 = data;
    bm.len = 1;
    bm.size = card;
    return;
  }
  if (bm.d0 !== null) {
    promoteInlineToArrays(bm, 4);
  } else if (idx >= bm.keys.length) {
    ensureBitmapCapacity(bm, idx + 1);
  }
  bm.keys[idx] = key;
  bm.types[idx] = type;
  bm.cards[idx] = card;
  bm.data[idx] = data;
  bm.len = idx + 1;
  bm.size += card;
}
function insertContainerAt(bm, idx, key, type, card, data) {
  const len = bm.len;
  if (len === 0 && bm.keys.length === 0) {
    bm.data = EMPTY_DATA;
    bm.k0 = key;
    bm.t0 = type;
    bm.c0 = card;
    bm.d0 = data;
    bm.len = 1;
    bm.size = card;
    return;
  }
  ensureBitmapCapacity(bm, len + 1);
  for (let i = len;i > idx; i--) {
    bm.keys[i] = bm.keys[i - 1];
    bm.types[i] = bm.types[i - 1];
    bm.cards[i] = bm.cards[i - 1];
    bm.data[i] = bm.data[i - 1];
  }
  bm.keys[idx] = key;
  bm.types[idx] = type;
  bm.cards[idx] = card;
  bm.data[idx] = data;
  bm.len = len + 1;
  bm.size += card;
}
function removeContainerAt(bm, idx) {
  if (bm.d0 !== null) {
    const prev = bm.d0;
    const prevType = bm.t0;
    bm.len = 0;
    bm.size = 0;
    bm.d0 = null;
    if (prevType === TYPE_ARRAY && prev.byteLength <= 512) {
      bm.data = [prev];
    }
    return;
  }
  const last = bm.len - 1;
  for (let i = idx;i < last; i++) {
    bm.keys[i] = bm.keys[i + 1];
    bm.types[i] = bm.types[i + 1];
    bm.cards[i] = bm.cards[i + 1];
    bm.data[i] = bm.data[i + 1];
  }
  bm.data[last] = EMPTY_U16;
  bm.len = last;
}
function findKey(bm, key) {
  if (bm.d0 !== null) {
    const k = bm.k0;
    return k === key ? 0 : k < key ? ~1 : ~0;
  }
  if (bm.packed !== null) {
    const p = bm.packed;
    const nc = bm.len;
    if (key < nc && p[key << 2] === key)
      return key;
    if (nc <= 8) {
      for (let i = 0;i < nc; i++) {
        const k = p[i << 2];
        if (k === key)
          return i;
        if (k > key)
          return ~i;
      }
      return ~nc;
    }
    let l = 0;
    let r = nc;
    while (l < r) {
      const mid = l + r >>> 1;
      const k = p[mid << 2];
      if (k < key)
        l = mid + 1;
      else if (k > key)
        r = mid;
      else
        return mid;
    }
    return ~l;
  }
  const keys = bm.keys;
  const r0 = bm.len;
  if (key < r0 && keys[key] === key)
    return key;
  let l = 0;
  let r = r0;
  while (l < r) {
    const mid = l + r >>> 1;
    const k = keys[mid];
    if (k < key)
      l = mid + 1;
    else if (k > key)
      r = mid;
    else
      return mid;
  }
  return ~l;
}
function lowerBoundKey(bm, key) {
  if (bm.d0 !== null) {
    return bm.k0 < key ? 1 : 0;
  }
  if (bm.packed !== null) {
    const p = bm.packed;
    const nc = bm.len;
    if (key < nc && p[key << 2] === key)
      return key;
    let l = 0;
    let r = nc;
    while (l < r) {
      const mid = l + r >>> 1;
      if (p[mid << 2] < key)
        l = mid + 1;
      else
        r = mid;
    }
    return l;
  }
  const keys = bm.keys;
  const r0 = bm.len;
  if (key < r0 && keys[key] === key)
    return key;
  let l = 0;
  let r = r0;
  while (l < r) {
    const mid = l + r >>> 1;
    if (keys[mid] < key)
      l = mid + 1;
    else
      r = mid;
  }
  return l;
}
function bitmapGetSize(bm) {
  if (bm.size >= 0)
    return bm.size;
  if (bm.d0 !== null) {
    bm.size = bm.c0;
    return bm.c0;
  }
  if (bm.packed !== null) {
    const p = bm.packed;
    const len = bm.len;
    let total = 0;
    for (let i = 0;i < len; i++)
      total += p[(i << 2) + 2] + 1;
    bm.size = total;
    return total;
  }
  let total = 0;
  const cards = bm.cards;
  const len = bm.len;
  for (let i = 0;i < len; i++)
    total += cards[i];
  bm.size = total;
  return total;
}
function bitmapClone(bm) {
  const len = bm.len;
  if (len === 0)
    return createEmptyBitmapData(0);
  if (bm.d0 !== null) {
    return createSingleContainerBitmapData(bm.k0, bm.t0, bm.c0, cloneContainerData(bm.t0, bm.d0, bm.c0));
  }
  if (bm.packed !== null) {
    return createPackedBitmapData(len, bitmapGetSize(bm), bm.packed.slice());
  }
  if (len === 1) {
    return createSingleContainerBitmapData(bm.keys[0], bm.types[0], bm.cards[0], cloneContainerData(bm.types[0], bm.data[0], bm.cards[0]));
  }
  const out = createEmptyBitmapData(len);
  out.keys.set(bm.keys.subarray(0, len));
  out.types.set(bm.types.subarray(0, len));
  out.cards.set(bm.cards.subarray(0, len));
  let nBitsets = 0;
  for (let i = 0;i < len; i++) {
    if (bm.types[i] === TYPE_BITSET)
      nBitsets++;
  }
  if (nBitsets > 0) {
    const slab = allocUninitArrayBuffer(nBitsets * BITSET_BYTES);
    let bsOff = 0;
    for (let i = 0;i < len; i++) {
      const t = bm.types[i];
      if (t === TYPE_BITSET) {
        const dst = new Int32Array(slab, bsOff, BITSET_WORDS);
        dst.set(bm.data[i]);
        out.data[i] = dst;
        bsOff += BITSET_BYTES;
      } else {
        out.data[i] = cloneContainerData(t, bm.data[i], bm.cards[i]);
      }
    }
  } else {
    for (let i = 0;i < len; i++) {
      out.data[i] = cloneContainerData(bm.types[i], bm.data[i], bm.cards[i]);
    }
  }
  out.len = len;
  out.size = bitmapGetSize(bm);
  return out;
}
function opContainerAndCard(ta, ca, da, tb, _cb, db) {
  if (ta === TYPE_BITSET) {
    if (tb === TYPE_BITSET)
      return bitsetAndCard(da, db);
    if (tb === TYPE_ARRAY)
      return arrayAndBitsetCard(db, _cb, da);
    return bitsetAndRunCard(da, db);
  }
  if (ta === TYPE_ARRAY) {
    if (tb === TYPE_ARRAY)
      return arrayAndCard(da, ca, db, _cb);
    if (tb === TYPE_BITSET)
      return arrayAndBitsetCard(da, ca, db);
    return arrayAndRunCard(da, ca, db);
  }
  if (tb === TYPE_RUN)
    return runAndRunCard(da, db);
  if (tb === TYPE_ARRAY)
    return arrayAndRunCard(db, _cb, da);
  return bitsetAndRunCard(db, da);
}
function opContainerIntersects(ta, ca, da, tb, cb, db) {
  if (ta === TYPE_BITSET) {
    if (tb === TYPE_BITSET)
      return bitsetIntersects(da, db);
    if (tb === TYPE_ARRAY)
      return arrayIntersectsBitset(db, cb, da);
    return bitsetIntersectsRun(da, db);
  }
  if (ta === TYPE_ARRAY) {
    if (tb === TYPE_ARRAY)
      return arrayIntersects(da, ca, db, cb);
    if (tb === TYPE_BITSET)
      return arrayIntersectsBitset(da, ca, db);
    return arrayIntersectsRun(da, ca, db);
  }
  if (tb === TYPE_RUN)
    return runIntersectsRun(da, db);
  if (tb === TYPE_ARRAY)
    return arrayIntersectsRun(db, cb, da);
  return bitsetIntersectsRun(db, da);
}
function opContainerEquals(ta, ca, da, tb, cb, db) {
  if (ca !== cb)
    return false;
  if (ta === tb) {
    if (ta === TYPE_ARRAY)
      return arrayEquals(da, ca, db, cb);
    if (ta === TYPE_BITSET)
      return bitsetEquals(da, db);
    return runEquals(da, db);
  }
  return opContainerAndCard(ta, ca, da, tb, cb, db) === ca;
}
function opContainerIsSubset(ta, ca, da, tb, cb, db) {
  if (ca > cb)
    return false;
  if (cb === 65536)
    return true;
  if (ta === TYPE_BITSET) {
    if (tb === TYPE_BITSET)
      return bitsetIsSubset(da, db);
    if (tb === TYPE_ARRAY)
      return false;
    return opContainerAndCard(ta, ca, da, tb, cb, db) === ca;
  }
  if (ta === TYPE_ARRAY) {
    if (tb === TYPE_BITSET)
      return arrayIsSubsetBitset(da, ca, db);
    if (tb === TYPE_ARRAY)
      return arrayIsSubset(da, ca, db, cb);
    return arrayIsSubsetRun(da, ca, db);
  }
  if (tb === TYPE_RUN)
    return runIsSubsetRun(da, db);
  if (tb === TYPE_BITSET)
    return runIsSubsetBitset(da, db);
  return opContainerAndCard(ta, ca, da, tb, cb, db) === ca;
}
function createBitsetPool(directMax = 0) {
  if (directMax > 0 && directMax <= 16) {
    return {
      count: 0,
      directSlab: allocUninitArrayBuffer(directMax * BITSET_BYTES),
      directUsed: 0,
      directMax,
      directView: null
    };
  }
  return { count: 0, directSlab: null, directUsed: 0, directMax: 0, directView: null };
}
function flushBitsetPool(out, pool) {
  const n = pool.count;
  if (n === 0)
    return;
  pool.count = 0;
  const slab = allocUninitArrayBuffer(n * BITSET_BYTES);
  const totalWords = n * BITSET_WORDS;
  new Int32Array(slab, 0, totalWords).set(SCRATCH_BS_SLAB.subarray(0, totalWords));
  if (out.d0 !== null) {
    out.d0 = new Int32Array(slab, 0, BITSET_WORDS);
    return;
  }
  const data = out.data;
  for (let i = 0;i < n; i++) {
    data[SLAB_OUT_IDX[i]] = new Int32Array(slab, i * BITSET_BYTES, BITSET_WORDS);
  }
}
function takeBitset(pool) {
  if (pool.directSlab !== null && pool.directUsed < pool.directMax) {
    let view = pool.directView;
    if (view === null) {
      view = new Int32Array(pool.directSlab, pool.directUsed * BITSET_BYTES, BITSET_WORDS);
      pool.directView = view;
    }
    return view;
  }
  return SCRATCH_BS_VIEWS[pool.count];
}
function commitPooledBitset(out, key, card, pool) {
  if (card === 0)
    return;
  if (pool.directSlab !== null && pool.directUsed < pool.directMax) {
    const bs = pool.directView;
    if (card <= MAX_ARRAY_CARD) {
      pushContainer(out, key, TYPE_ARRAY, card, bitsetToArray(bs, card));
      return;
    }
    pushContainer(out, key, TYPE_BITSET, card, bs);
    pool.directUsed++;
    pool.directView = null;
    return;
  }
  const slot = pool.count;
  const bs = SCRATCH_BS_VIEWS[slot];
  if (card <= MAX_ARRAY_CARD) {
    pushContainer(out, key, TYPE_ARRAY, card, bitsetToArray(bs, card));
    return;
  }
  SLAB_OUT_IDX[slot] = out.len;
  pushContainer(out, key, TYPE_BITSET, card, EMPTY_U16);
  const next = slot + 1;
  pool.count = next;
  if (next === BS_SLAB_CAP) {
    flushBitsetPool(out, pool);
  }
}
function commitOrBitset(out, key, dst, card, pool) {
  if (pool !== null) {
    commitPooledBitset(out, key, card, pool);
  } else if (card <= MAX_ARRAY_CARD) {
    pushContainer(out, key, TYPE_ARRAY, card, bitsetToArray(dst, card));
  } else {
    const copy = new Int32Array(allocUninitArrayBuffer(BITSET_BYTES));
    copy.set(dst);
    pushContainer(out, key, TYPE_BITSET, card, copy);
  }
}
function pushClonedContainer(out, key, type, card, data, pool) {
  if (type === TYPE_BITSET) {
    const dst = takeBitset(pool);
    dst.set(data);
    commitPooledBitset(out, key, card, pool);
  } else {
    pushContainer(out, key, type, card, cloneContainerData(type, data, card));
  }
}
function emitContainerAnd(out, key, ta, ca, da, tb, cb, db, pool) {
  if (ta === TYPE_BITSET && tb === TYPE_BITSET) {
    const dst = takeBitset(pool);
    const card = bitsetAnd(da, db, dst);
    commitPooledBitset(out, key, card, pool);
    return;
  }
  if (ta === TYPE_ARRAY && tb === TYPE_ARRAY) {
    const res = arrayAnd(da, ca, db, cb);
    if (res.length > 0)
      pushContainer(out, key, TYPE_ARRAY, res.length, res);
    return;
  }
  if (ta === TYPE_ARRAY && tb === TYPE_BITSET) {
    const res = arrayAndBitset(da, ca, db);
    if (res.length > 0)
      pushContainer(out, key, TYPE_ARRAY, res.length, res);
    return;
  }
  if (ta === TYPE_BITSET && tb === TYPE_ARRAY) {
    const res = arrayAndBitset(db, cb, da);
    if (res.length > 0)
      pushContainer(out, key, TYPE_ARRAY, res.length, res);
    return;
  }
  if (ta === TYPE_RUN && tb === TYPE_RUN) {
    const card = runAndRun(da, db);
    if (card > 0 && runToEfficientReg(SCRATCH_RUNS_U16, _runOutN, card)) {
      pushContainer(out, key, _resType, _resCard, _resData);
      _resData = EMPTY_U16;
    }
    return;
  }
  if (ta === TYPE_ARRAY && tb === TYPE_RUN) {
    const res = arrayAndRun(da, ca, db);
    if (res.length > 0)
      pushContainer(out, key, TYPE_ARRAY, res.length, res);
    return;
  }
  if (ta === TYPE_RUN && tb === TYPE_ARRAY) {
    const res = arrayAndRun(db, cb, da);
    if (res.length > 0)
      pushContainer(out, key, TYPE_ARRAY, res.length, res);
    return;
  }
  const bs = ta === TYPE_BITSET ? da : db;
  const run = ta === TYPE_RUN ? da : db;
  const runCard = ta === TYPE_RUN ? ca : cb;
  if (runCard <= MAX_ARRAY_CARD) {
    const outLen = runAndBitsetToArray(run, run.length >>> 1, bs, SCRATCH_ARR_U16);
    if (outLen > 0)
      pushContainer(out, key, TYPE_ARRAY, outLen, SCRATCH_ARR_U16.slice(0, outLen));
    return;
  }
  const dst = takeBitset(pool);
  const card = bitsetAndRun(bs, run, dst);
  commitPooledBitset(out, key, card, pool);
}
function emitContainerOr(out, key, ta, ca, da, tb, cb, db, pool) {
  if (ta === TYPE_BITSET && tb === TYPE_BITSET) {
    const dst = pool !== null ? takeBitset(pool) : SCRATCH_BS_I32;
    const card = bitsetOr(da, db, dst);
    commitOrBitset(out, key, dst, card, pool);
    return;
  }
  if (ta === TYPE_ARRAY && tb === TYPE_ARRAY) {
    if (ca + cb > MAX_ARRAY_CARD) {
      const dst = pool !== null ? takeBitset(pool) : SCRATCH_BS_I32;
      dst.fill(0);
      const a = da;
      const b = db;
      for (let i = 0;i < ca; i++) {
        const v = a[i];
        dst[v >>> 5] |= 1 << (v & 31);
      }
      for (let i = 0;i < cb; i++) {
        const v = b[i];
        dst[v >>> 5] |= 1 << (v & 31);
      }
      commitOrBitset(out, key, dst, bitsetPopcnt(dst), pool);
    } else {
      const arr = arrayOrSmall(da, ca, db, cb);
      pushContainer(out, key, TYPE_ARRAY, arr.length, arr);
    }
    return;
  }
  if (ta === TYPE_BITSET && tb === TYPE_ARRAY || ta === TYPE_ARRAY && tb === TYPE_BITSET) {
    const bs = ta === TYPE_BITSET ? da : db;
    const bsCard = ta === TYPE_BITSET ? ca : cb;
    const arr = ta === TYPE_ARRAY ? da : db;
    const arrLen = ta === TYPE_ARRAY ? ca : cb;
    const dst = pool !== null ? takeBitset(pool) : SCRATCH_BS_I32;
    dst.set(bs);
    commitOrBitset(out, key, dst, bitsetOrArrayInPlace(dst, bsCard, arr, arrLen), pool);
    return;
  }
  if (ta === TYPE_RUN && tb === TYPE_RUN) {
    const card = runOrRun(da, db);
    if (card === 65536) {
      pushContainer(out, key, TYPE_RUN, 65536, makeFullRun());
    } else if (runToEfficientReg(SCRATCH_RUNS_U16, _runOutN, card)) {
      pushContainer(out, key, _resType, _resCard, _resData);
      _resData = EMPTY_U16;
    }
    return;
  }
  if (ta === TYPE_RUN && tb === TYPE_ARRAY || ta === TYPE_ARRAY && tb === TYPE_RUN) {
    const run = ta === TYPE_RUN ? da : db;
    const arr = ta === TYPE_ARRAY ? da : db;
    const arrLen = ta === TYPE_ARRAY ? ca : cb;
    const card = runOrArray(run, arr, arrLen);
    if (card === 65536) {
      pushContainer(out, key, TYPE_RUN, 65536, makeFullRun());
    } else if (runToEfficientReg(SCRATCH_RUNS_U16, _runOutN, card)) {
      pushContainer(out, key, _resType, _resCard, _resData);
      _resData = EMPTY_U16;
    }
    return;
  }
  const bs = ta === TYPE_BITSET ? da : db;
  const bsCard = ta === TYPE_BITSET ? ca : cb;
  const run = ta === TYPE_RUN ? da : db;
  const dst = pool !== null ? takeBitset(pool) : SCRATCH_BS_I32;
  dst.set(bs);
  const card = bitsetOrRunInPlace(dst, bsCard, run);
  if (card === 65536) {
    pushContainer(out, key, TYPE_RUN, 65536, makeFullRun());
  } else {
    commitOrBitset(out, key, dst, card, pool);
  }
}
function emitContainerAndNot(out, key, ta, ca, da, tb, cb, db, pool) {
  if (ta === TYPE_BITSET && tb === TYPE_BITSET) {
    const dst = takeBitset(pool);
    const card = bitsetAndNot(da, db, dst);
    commitPooledBitset(out, key, card, pool);
    return;
  }
  if (ta === TYPE_ARRAY && tb === TYPE_ARRAY) {
    const res = arrayAndNot(da, ca, db, cb);
    if (res.length > 0)
      pushContainer(out, key, TYPE_ARRAY, res.length, res);
    return;
  }
  if (ta === TYPE_ARRAY && tb === TYPE_BITSET) {
    const res = arrayAndNotBitset(da, ca, db);
    if (res.length > 0)
      pushContainer(out, key, TYPE_ARRAY, res.length, res);
    return;
  }
  if (ta === TYPE_BITSET && tb === TYPE_ARRAY) {
    const dst = takeBitset(pool);
    dst.set(da);
    const card = bitsetAndNotArrayInPlace(dst, ca, db, cb);
    commitPooledBitset(out, key, card, pool);
    return;
  }
  if (ta === TYPE_RUN && tb === TYPE_RUN) {
    const card = runAndNotRun(da, db);
    if (card > 0 && runToEfficientReg(SCRATCH_RUNS_U16, _runOutN, card)) {
      pushContainer(out, key, _resType, _resCard, _resData);
      _resData = EMPTY_U16;
    }
    return;
  }
  if (ta === TYPE_ARRAY && tb === TYPE_RUN) {
    const res = arrayAndNotRun(da, ca, db);
    if (res.length > 0)
      pushContainer(out, key, TYPE_ARRAY, res.length, res);
    return;
  }
  if (ta === TYPE_RUN && tb === TYPE_ARRAY) {
    const card = runAndNotArray(da, db, cb);
    if (card > 0) {
      const ok = ca <= 32 ? runToEfficientReg(SCRATCH_RUNS_U16, _runOutN, card) : runToArrayOrBitsetReg(SCRATCH_RUNS_U16, _runOutN, card);
      if (ok) {
        pushContainer(out, key, _resType, _resCard, _resData);
        _resData = EMPTY_U16;
      }
    }
    return;
  }
  if (ta === TYPE_BITSET && tb === TYPE_RUN) {
    const dst = takeBitset(pool);
    dst.set(da);
    const card = bitsetAndNotRunInPlace(dst, ca, db);
    commitPooledBitset(out, key, card, pool);
    return;
  }
  if (ca <= MAX_ARRAY_CARD) {
    const run = da;
    const outLen = runAndNotBitsetToArray(run, run.length >>> 1, db, SCRATCH_ARR_U16);
    if (outLen > 0)
      pushContainer(out, key, TYPE_ARRAY, outLen, SCRATCH_ARR_U16.slice(0, outLen));
    return;
  }
  const dst = takeBitset(pool);
  const card = runAndNotBitset(da, db, dst);
  commitPooledBitset(out, key, card, pool);
}
function emitContainerXor(out, key, ta, ca, da, tb, cb, db, pool, isLazyRunArray = false) {
  if (ta === TYPE_BITSET && tb === TYPE_BITSET) {
    const dst = takeBitset(pool);
    const card = bitsetXor(da, db, dst);
    commitPooledBitset(out, key, card, pool);
    return;
  }
  if (ta === TYPE_ARRAY && tb === TYPE_ARRAY) {
    const r = arrayXor(da, ca, db, cb);
    if (r !== null)
      pushContainer(out, key, r.type, r.card, r.data);
    return;
  }
  if (ta === TYPE_BITSET && tb === TYPE_ARRAY || ta === TYPE_ARRAY && tb === TYPE_BITSET) {
    const bs = ta === TYPE_BITSET ? da : db;
    const bsCard = ta === TYPE_BITSET ? ca : cb;
    const arr = ta === TYPE_ARRAY ? da : db;
    const arrLen = ta === TYPE_ARRAY ? ca : cb;
    const dst = takeBitset(pool);
    dst.set(bs);
    const card = bitsetXorArrayInPlace(dst, bsCard, arr, arrLen);
    commitPooledBitset(out, key, card, pool);
    return;
  }
  if (ta === TYPE_RUN && tb === TYPE_RUN) {
    const card = runXorRun(da, db);
    if (card > 0 && runToEfficientReg(SCRATCH_RUNS_U16, _runOutN, card)) {
      pushContainer(out, key, _resType, _resCard, _resData);
      _resData = EMPTY_U16;
    }
    return;
  }
  if (ta === TYPE_RUN && tb === TYPE_ARRAY || ta === TYPE_ARRAY && tb === TYPE_RUN) {
    const run = ta === TYPE_RUN ? da : db;
    const arr = ta === TYPE_ARRAY ? da : db;
    const arrLen = ta === TYPE_ARRAY ? ca : cb;
    const card = runXorArray(run, arr, arrLen);
    if (card > 0) {
      const ok = isLazyRunArray || arrLen < 32 ? runToEfficientReg(SCRATCH_RUNS_U16, _runOutN, card) : runToArrayOrBitsetReg(SCRATCH_RUNS_U16, _runOutN, card);
      if (ok) {
        pushContainer(out, key, _resType, _resCard, _resData);
        _resData = EMPTY_U16;
      }
    }
    return;
  }
  const bs = ta === TYPE_BITSET ? da : db;
  const bsCard = ta === TYPE_BITSET ? ca : cb;
  const run = ta === TYPE_RUN ? da : db;
  const dst = takeBitset(pool);
  dst.set(bs);
  const card = bitsetXorRunInPlace(dst, bsCard, run);
  commitPooledBitset(out, key, card, pool);
}
function bitmapAnd(a, b) {
  const na = a.len;
  const nb = b.len;
  if (na === 0 || nb === 0)
    return createEmptyBitmapData(0);
  let { keys: kaArr, types: taArr, cards: caArr, data: daArr } = a;
  if (a.d0 !== null || a.packed !== null) {
    bindViewA(a);
    kaArr = VIEW_KEYS_A;
    taArr = VIEW_TYPES_A;
    caArr = VIEW_CARDS_A;
    daArr = VIEW_DATA_A;
  }
  let { keys: kbArr, types: tbArr, cards: cbArr, data: dbArr } = b;
  if (b.d0 !== null || b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B;
    tbArr = VIEW_TYPES_B;
    cbArr = VIEW_CARDS_B;
    dbArr = VIEW_DATA_B;
  }
  let directMax = 0;
  if (na <= 16 && nb <= 16) {
    let pa = 0;
    let pb = 0;
    while (pa < na && pb < nb) {
      const ka = kaArr[pa];
      const kb = kbArr[pb];
      if (ka < kb)
        pa++;
      else if (kb < ka)
        pb++;
      else {
        const ca = caArr[pa];
        const cb = cbArr[pb];
        if (ca > MAX_ARRAY_CARD && cb > MAX_ARRAY_CARD && !(taArr[pa] === TYPE_RUN && tbArr[pb] === TYPE_RUN)) {
          directMax++;
        }
        pa++;
        pb++;
      }
    }
  }
  const out = createEmptyBitmapData(na < nb ? na : nb);
  const pool = createBitsetPool(directMax);
  let ia = 0;
  let ib = 0;
  while (ia < na && ib < nb) {
    const ka = kaArr[ia];
    const kb = kbArr[ib];
    if (ka < kb)
      ia++;
    else if (kb < ka)
      ib++;
    else {
      emitContainerAnd(out, ka, taArr[ia], caArr[ia], daArr[ia], tbArr[ib], cbArr[ib], dbArr[ib], pool);
      ia++;
      ib++;
    }
  }
  flushBitsetPool(out, pool);
  clearViewA(a);
  clearViewB(b);
  return out;
}
function bitmapOr(a, b) {
  const na = a.len;
  const nb = b.len;
  if (na === 0)
    return bitmapClone(b);
  if (nb === 0)
    return bitmapClone(a);
  let { keys: kaArr, types: taArr, cards: caArr, data: daArr } = a;
  if (a.d0 !== null || a.packed !== null) {
    bindViewA(a);
    kaArr = VIEW_KEYS_A;
    taArr = VIEW_TYPES_A;
    caArr = VIEW_CARDS_A;
    daArr = VIEW_DATA_A;
  }
  let { keys: kbArr, types: tbArr, cards: cbArr, data: dbArr } = b;
  if (b.d0 !== null || b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B;
    tbArr = VIEW_TYPES_B;
    cbArr = VIEW_CARDS_B;
    dbArr = VIEW_DATA_B;
  }
  let directMax = 0;
  if (na <= 16 && nb <= 16) {
    let pa = 0;
    let pb = 0;
    while (pa < na && pb < nb) {
      const ka = kaArr[pa];
      const kb = kbArr[pb];
      if (ka < kb) {
        if (taArr[pa] === TYPE_BITSET)
          directMax++;
        pa++;
      } else if (kb < ka) {
        if (tbArr[pb] === TYPE_BITSET)
          directMax++;
        pb++;
      } else {
        if (taArr[pa] === TYPE_BITSET || tbArr[pb] === TYPE_BITSET)
          directMax++;
        pa++;
        pb++;
      }
    }
    while (pa < na) {
      if (taArr[pa++] === TYPE_BITSET)
        directMax++;
    }
    while (pb < nb) {
      if (tbArr[pb++] === TYPE_BITSET)
        directMax++;
    }
  }
  const out = createEmptyBitmapData(na + nb);
  const pool = createBitsetPool(directMax);
  let ia = 0;
  let ib = 0;
  while (ia < na && ib < nb) {
    const ka = kaArr[ia];
    const kb = kbArr[ib];
    if (ka < kb) {
      pushClonedContainer(out, ka, taArr[ia], caArr[ia], daArr[ia], pool);
      ia++;
    } else if (kb < ka) {
      pushClonedContainer(out, kb, tbArr[ib], cbArr[ib], dbArr[ib], pool);
      ib++;
    } else {
      emitContainerOr(out, ka, taArr[ia], caArr[ia], daArr[ia], tbArr[ib], cbArr[ib], dbArr[ib], pool);
      ia++;
      ib++;
    }
  }
  while (ia < na) {
    pushClonedContainer(out, kaArr[ia], taArr[ia], caArr[ia], daArr[ia], pool);
    ia++;
  }
  while (ib < nb) {
    pushClonedContainer(out, kbArr[ib], tbArr[ib], cbArr[ib], dbArr[ib], pool);
    ib++;
  }
  flushBitsetPool(out, pool);
  clearViewA(a);
  clearViewB(b);
  return out;
}
function bitmapAndNot(a, b) {
  const na = a.len;
  const nb = b.len;
  if (na === 0)
    return createEmptyBitmapData(0);
  if (nb === 0)
    return bitmapClone(a);
  if (nb << 2 < na) {
    const out = bitmapClone(a);
    bitmapAndNotInPlace(out, b);
    return out;
  }
  let { keys: kaArr, types: taArr, cards: caArr, data: daArr } = a;
  if (a.d0 !== null || a.packed !== null) {
    bindViewA(a);
    kaArr = VIEW_KEYS_A;
    taArr = VIEW_TYPES_A;
    caArr = VIEW_CARDS_A;
    daArr = VIEW_DATA_A;
  }
  let { keys: kbArr, types: tbArr, cards: cbArr, data: dbArr } = b;
  if (b.d0 !== null || b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B;
    tbArr = VIEW_TYPES_B;
    cbArr = VIEW_CARDS_B;
    dbArr = VIEW_DATA_B;
  }
  let directMax = 0;
  if (na <= 16) {
    for (let i = 0;i < na; i++) {
      if (taArr[i] === TYPE_BITSET)
        directMax++;
    }
  }
  const out = createEmptyBitmapData(na);
  const pool = createBitsetPool(directMax);
  let ia = 0;
  let ib = 0;
  while (ia < na && ib < nb) {
    const ka = kaArr[ia];
    const kb = kbArr[ib];
    if (ka < kb) {
      pushClonedContainer(out, ka, taArr[ia], caArr[ia], daArr[ia], pool);
      ia++;
    } else if (kb < ka) {
      ib++;
    } else {
      emitContainerAndNot(out, ka, taArr[ia], caArr[ia], daArr[ia], tbArr[ib], cbArr[ib], dbArr[ib], pool);
      ia++;
      ib++;
    }
  }
  while (ia < na) {
    pushClonedContainer(out, kaArr[ia], taArr[ia], caArr[ia], daArr[ia], pool);
    ia++;
  }
  flushBitsetPool(out, pool);
  clearViewA(a);
  clearViewB(b);
  return out;
}
function bitmapXor(a, b) {
  const na = a.len;
  const nb = b.len;
  if (na === 0)
    return bitmapClone(b);
  if (nb === 0)
    return bitmapClone(a);
  let { keys: kaArr, types: taArr, cards: caArr, data: daArr } = a;
  if (a.d0 !== null || a.packed !== null) {
    bindViewA(a);
    kaArr = VIEW_KEYS_A;
    taArr = VIEW_TYPES_A;
    caArr = VIEW_CARDS_A;
    daArr = VIEW_DATA_A;
  }
  let { keys: kbArr, types: tbArr, cards: cbArr, data: dbArr } = b;
  if (b.d0 !== null || b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B;
    tbArr = VIEW_TYPES_B;
    cbArr = VIEW_CARDS_B;
    dbArr = VIEW_DATA_B;
  }
  const out = createEmptyBitmapData(na + nb);
  const pool = createBitsetPool(0);
  let ia = 0;
  let ib = 0;
  while (ia < na && ib < nb) {
    const ka = kaArr[ia];
    const kb = kbArr[ib];
    if (ka < kb) {
      pushClonedContainer(out, ka, taArr[ia], caArr[ia], daArr[ia], pool);
      ia++;
    } else if (kb < ka) {
      pushClonedContainer(out, kb, tbArr[ib], cbArr[ib], dbArr[ib], pool);
      ib++;
    } else {
      emitContainerXor(out, ka, taArr[ia], caArr[ia], daArr[ia], tbArr[ib], cbArr[ib], dbArr[ib], pool);
      ia++;
      ib++;
    }
  }
  while (ia < na) {
    pushClonedContainer(out, kaArr[ia], taArr[ia], caArr[ia], daArr[ia], pool);
    ia++;
  }
  while (ib < nb) {
    pushClonedContainer(out, kbArr[ib], tbArr[ib], cbArr[ib], dbArr[ib], pool);
    ib++;
  }
  flushBitsetPool(out, pool);
  clearViewA(a);
  clearViewB(b);
  return out;
}
function replaceBitmapData(dst, src) {
  dst.keys = src.keys;
  dst.types = src.types;
  dst.cards = src.cards;
  dst.data = src.data;
  dst.len = src.len;
  dst.size = src.size;
  dst.k0 = src.k0;
  dst.t0 = src.t0;
  dst.c0 = src.c0;
  dst.d0 = src.d0;
  dst.packed = src.packed;
}
function bitmapAndInPlace(a, b) {
  if (a === b)
    return;
  const na = a.len;
  const nb = b.len;
  if (na === 0)
    return;
  if (nb === 0) {
    resetBitmapToEmpty(a);
    return;
  }
  if (a.packed !== null)
    unpackBitmapData(a);
  if (a.d0 !== null) {
    const ib = findKey(b, a.k0);
    if (ib < 0) {
      resetBitmapToEmpty(a);
      return;
    }
    let tb;
    let cb;
    let db;
    if (b.d0 !== null) {
      tb = b.t0;
      cb = b.c0;
      db = b.d0;
    } else if (b.packed !== null) {
      const p = b.packed;
      const h = ib << 2;
      tb = p[h + 1];
      cb = p[h + 2] + 1;
      const off = p[h + 3];
      const end = ib + 1 < nb ? p[(ib + 1 << 2) + 3] : p[nb << 2];
      db = p.subarray(off, end);
    } else {
      tb = b.types[ib];
      cb = b.cards[ib];
      db = b.data[ib];
    }
    const out = createEmptyBitmapData(1);
    const pool = createBitsetPool(0);
    emitContainerAnd(out, a.k0, a.t0, a.c0, a.d0, tb, cb, db, pool);
    flushBitsetPool(out, pool);
    replaceBitmapData(a, out);
    return;
  }
  let { keys: kbArr, types: tbArr, cards: cbArr, data: dbArr } = b;
  if (b.d0 !== null || b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B;
    tbArr = VIEW_TYPES_B;
    cbArr = VIEW_CARDS_B;
    dbArr = VIEW_DATA_B;
  }
  const kaArr = a.keys;
  const taArr = a.types;
  const caArr = a.cards;
  const daArr = a.data;
  let ia = 0;
  let ib = 0;
  let w = 0;
  let totalSize = 0;
  while (ia < na && ib < nb) {
    const ka = kaArr[ia];
    const kb = kbArr[ib];
    if (ka < kb) {
      ia++;
    } else if (kb < ka) {
      ib++;
    } else {
      const ta = taArr[ia];
      const tb = tbArr[ib];
      const ca = caArr[ia];
      const cb = cbArr[ib];
      const da = daArr[ia];
      const db = dbArr[ib];
      ia++;
      ib++;
      if (ta === TYPE_BITSET && tb === TYPE_BITSET) {
        const bs = da;
        const card = bitsetAnd(bs, db, bs);
        if (card > MAX_ARRAY_CARD) {
          kaArr[w] = ka;
          taArr[w] = TYPE_BITSET;
          caArr[w] = card;
          daArr[w] = bs;
          w++;
          totalSize += card;
        } else if (card > 0) {
          kaArr[w] = ka;
          taArr[w] = TYPE_ARRAY;
          caArr[w] = card;
          daArr[w] = bitsetToArray(bs, card);
          w++;
          totalSize += card;
        }
      } else if (ta === TYPE_ARRAY && tb === TYPE_ARRAY) {
        const res = arrayAnd(da, ca, db, cb);
        if (res.length > 0) {
          kaArr[w] = ka;
          taArr[w] = TYPE_ARRAY;
          caArr[w] = res.length;
          daArr[w] = res;
          w++;
          totalSize += res.length;
        }
      } else if (ta === TYPE_ARRAY && tb === TYPE_BITSET) {
        const res = arrayAndBitset(da, ca, db);
        if (res.length > 0) {
          kaArr[w] = ka;
          taArr[w] = TYPE_ARRAY;
          caArr[w] = res.length;
          daArr[w] = res;
          w++;
          totalSize += res.length;
        }
      } else if (ta === TYPE_BITSET && tb === TYPE_ARRAY) {
        const res = arrayAndBitset(db, cb, da);
        if (res.length > 0) {
          kaArr[w] = ka;
          taArr[w] = TYPE_ARRAY;
          caArr[w] = res.length;
          daArr[w] = res;
          w++;
          totalSize += res.length;
        }
      } else if (ta === TYPE_RUN && tb === TYPE_RUN) {
        const card = runAndRun(da, db);
        if (card > 0 && runToEfficientReg(SCRATCH_RUNS_U16, _runOutN, card)) {
          kaArr[w] = ka;
          taArr[w] = _resType;
          caArr[w] = _resCard;
          daArr[w] = _resData;
          _resData = EMPTY_U16;
          w++;
          totalSize += _resCard;
        }
      } else if (ta === TYPE_ARRAY && tb === TYPE_RUN) {
        const res = arrayAndRun(da, ca, db);
        if (res.length > 0) {
          kaArr[w] = ka;
          taArr[w] = TYPE_ARRAY;
          caArr[w] = res.length;
          daArr[w] = res;
          w++;
          totalSize += res.length;
        }
      } else if (ta === TYPE_RUN && tb === TYPE_ARRAY) {
        const res = arrayAndRun(db, cb, da);
        if (res.length > 0) {
          kaArr[w] = ka;
          taArr[w] = TYPE_ARRAY;
          caArr[w] = res.length;
          daArr[w] = res;
          w++;
          totalSize += res.length;
        }
      } else {
        const bs = ta === TYPE_BITSET ? da : db;
        const run = ta === TYPE_RUN ? da : db;
        const runCard = ta === TYPE_RUN ? ca : cb;
        if (runCard <= MAX_ARRAY_CARD) {
          const outLen = runAndBitsetToArray(run, run.length >>> 1, bs, SCRATCH_ARR_U16);
          if (outLen > 0) {
            kaArr[w] = ka;
            taArr[w] = TYPE_ARRAY;
            caArr[w] = outLen;
            daArr[w] = SCRATCH_ARR_U16.slice(0, outLen);
            w++;
            totalSize += outLen;
          }
        } else {
          const card = bitsetAndRun(bs, run, SCRATCH_BS_I32);
          if (card > MAX_ARRAY_CARD) {
            const dst = ta === TYPE_BITSET ? bs : new Int32Array(allocUninitArrayBuffer(BITSET_BYTES));
            dst.set(SCRATCH_BS_I32);
            kaArr[w] = ka;
            taArr[w] = TYPE_BITSET;
            caArr[w] = card;
            daArr[w] = dst;
            w++;
            totalSize += card;
          } else if (card > 0) {
            kaArr[w] = ka;
            taArr[w] = TYPE_ARRAY;
            caArr[w] = card;
            daArr[w] = bitsetToArray(SCRATCH_BS_I32, card);
            w++;
            totalSize += card;
          }
        }
      }
    }
  }
  clearViewB(b);
  if (w === 0) {
    resetBitmapToEmpty(a);
  } else {
    for (let i = w;i < na; i++)
      daArr[i] = EMPTY_U16;
    a.len = w;
    a.size = totalSize;
  }
}
var _ipType = 0;
var _ipCard = 0;
var _ipData = EMPTY_U16;
function andNotBitsetPackedInPlace(bs, bsCard, p, tb, off, end) {
  let card = bsCard;
  if (tb === TYPE_ARRAY) {
    for (let j = off;j < end; j++) {
      const v = p[j];
      const wi = v >>> 5;
      const mask = 1 << (v & 31);
      const old = bs[wi];
      if ((old & mask) !== 0) {
        bs[wi] = old & ~mask;
        card--;
      }
    }
  } else {
    for (let j = off;j < end; j += 2) {
      const s = p[j];
      card -= bitsetClearRangeCountRemoved(bs, s, s + p[j + 1]);
    }
  }
  return card;
}
function andNotContainerInPlace(ta, ca, da, tb, cb, db, keepRun) {
  if (ta === TYPE_BITSET) {
    const bs = da;
    let card;
    if (tb === TYPE_ARRAY) {
      card = bitsetAndNotArrayInPlace(bs, ca, db, cb);
    } else if (tb === TYPE_RUN) {
      card = bitsetAndNotRunInPlace(bs, ca, db);
    } else {
      card = bitsetAndNot(bs, db, bs);
    }
    if (card > MAX_ARRAY_CARD) {
      _ipType = TYPE_BITSET;
      _ipCard = card;
      _ipData = bs;
    } else if (card > 0) {
      _ipType = TYPE_ARRAY;
      _ipCard = card;
      _ipData = bitsetToArray(bs, card);
    } else {
      _ipCard = 0;
    }
    return;
  }
  if (ta === TYPE_ARRAY) {
    const arr = da;
    let newLen;
    if (tb === TYPE_ARRAY) {
      newLen = arrayAndNotInPlace(arr, ca, db, cb);
    } else if (tb === TYPE_RUN) {
      newLen = arrayAndNotRunInPlace(arr, ca, db);
    } else {
      newLen = arrayAndNotBitsetInPlace(arr, ca, db);
    }
    _ipType = TYPE_ARRAY;
    _ipCard = newLen;
    _ipData = arr;
    return;
  }
  if (tb === TYPE_RUN) {
    const card = runAndNotRun(da, db);
    if (card > 0 && runToEfficientReg(SCRATCH_RUNS_U16, _runOutN, card)) {
      _ipType = _resType;
      _ipCard = _resCard;
      _ipData = _resData;
      _resData = EMPTY_U16;
      return;
    }
    _ipCard = 0;
    return;
  }
  if (tb === TYPE_ARRAY) {
    const card = runAndNotArray(da, db, cb);
    if (card > 0) {
      if (keepRun) {
        _ipType = TYPE_RUN;
        _ipCard = card;
        _ipData = SCRATCH_RUNS_U16.slice(0, _runOutN << 1);
        return;
      }
      const ok = ca <= 32 ? runToEfficientReg(SCRATCH_RUNS_U16, _runOutN, card) : runToArrayOrBitsetReg(SCRATCH_RUNS_U16, _runOutN, card);
      if (ok) {
        _ipType = _resType;
        _ipCard = _resCard;
        _ipData = _resData;
        _resData = EMPTY_U16;
        return;
      }
    }
    _ipCard = 0;
    return;
  }
  if (!keepRun && ca <= MAX_ARRAY_CARD) {
    const run = da;
    const outLen = runAndNotBitsetToArray(run, run.length >>> 1, db, SCRATCH_ARR_U16);
    if (outLen === 0) {
      _ipCard = 0;
    } else {
      _ipType = TYPE_ARRAY;
      _ipCard = outLen;
      _ipData = SCRATCH_ARR_U16.slice(0, outLen);
    }
    return;
  }
  const card = runAndNotBitset(da, db, SCRATCH_BS_I32);
  if (card === 0) {
    _ipCard = 0;
  } else if (keepRun) {
    _ipType = TYPE_RUN;
    _ipCard = card;
    _ipData = bitsetToRuns(SCRATCH_BS_I32);
  } else if (card > MAX_ARRAY_CARD) {
    const dst = new Int32Array(allocUninitArrayBuffer(BITSET_BYTES));
    dst.set(SCRATCH_BS_I32);
    _ipType = TYPE_BITSET;
    _ipCard = card;
    _ipData = dst;
  } else {
    _ipType = TYPE_ARRAY;
    _ipCard = card;
    _ipData = bitsetToArray(SCRATCH_BS_I32, card);
  }
}
function bitmapAndNotInPlace(a, b, keepRun = false) {
  if (a === b) {
    resetBitmapToEmpty(a);
    return;
  }
  const na = a.len;
  const nb = b.len;
  if (na === 0 || nb === 0)
    return;
  if (a.packed !== null)
    unpackBitmapData(a);
  if (a.d0 !== null) {
    const ib = findKey(b, a.k0);
    if (ib < 0)
      return;
    if (b.packed !== null) {
      const bp = b.packed;
      const h = ib << 2;
      const tb = bp[h + 1];
      const cb = bp[h + 2] + 1;
      const off = bp[h + 3];
      const end = ib + 1 < nb ? bp[(ib + 1 << 2) + 3] : bp[nb << 2];
      if (a.t0 === TYPE_BITSET) {
        const bs = a.d0;
        const nc = andNotBitsetPackedInPlace(bs, a.c0, bp, tb, off, end);
        if (nc === 0) {
          resetBitmapToEmpty(a);
        } else if (nc > MAX_ARRAY_CARD) {
          a.c0 = nc;
          a.size = nc;
        } else {
          a.t0 = TYPE_ARRAY;
          a.c0 = nc;
          a.d0 = bitsetToArray(bs, nc);
          a.size = nc;
        }
        return;
      }
      andNotContainerInPlace(a.t0, a.c0, a.d0, tb, cb, bp.subarray(off, end), keepRun);
    } else {
      const tb = b.d0 !== null ? b.t0 : b.types[ib];
      const cb = b.d0 !== null ? b.c0 : b.cards[ib];
      const db = b.d0 !== null ? b.d0 : b.data[ib];
      andNotContainerInPlace(a.t0, a.c0, a.d0, tb, cb, db, keepRun);
    }
    if (_ipCard === 0) {
      resetBitmapToEmpty(a);
    } else {
      a.t0 = _ipType;
      a.c0 = _ipCard;
      a.d0 = _ipData;
      a.size = _ipCard;
    }
    _ipData = EMPTY_U16;
    return;
  }
  const kaArr = a.keys;
  const taArr = a.types;
  const caArr = a.cards;
  const daArr = a.data;
  if (b.packed !== null) {
    const bp = b.packed;
    const endSentinel = bp[nb << 2];
    let ia = 0;
    let ib = 0;
    let w = 0;
    let totalSize = 0;
    while (ia < na && ib < nb) {
      const ka = kaArr[ia];
      const h = ib << 2;
      const kb = bp[h];
      if (ka < kb) {
        if (w !== ia) {
          kaArr[w] = ka;
          taArr[w] = taArr[ia];
          caArr[w] = caArr[ia];
          daArr[w] = daArr[ia];
        }
        totalSize += caArr[ia];
        w++;
        ia++;
      } else if (kb < ka) {
        ib++;
      } else {
        const ta = taArr[ia];
        const ca = caArr[ia];
        const da = daArr[ia];
        const tb = bp[h + 1];
        const off = bp[h + 3];
        const end = ib + 1 < nb ? bp[(ib + 1 << 2) + 3] : endSentinel;
        ia++;
        ib++;
        if (ta === TYPE_BITSET) {
          const bs = da;
          const nc = andNotBitsetPackedInPlace(bs, ca, bp, tb, off, end);
          if (nc > MAX_ARRAY_CARD) {
            kaArr[w] = ka;
            taArr[w] = TYPE_BITSET;
            caArr[w] = nc;
            daArr[w] = bs;
            w++;
            totalSize += nc;
          } else if (nc > 0) {
            kaArr[w] = ka;
            taArr[w] = TYPE_ARRAY;
            caArr[w] = nc;
            daArr[w] = bitsetToArray(bs, nc);
            w++;
            totalSize += nc;
          }
        } else {
          andNotContainerInPlace(ta, ca, da, tb, bp[h + 2] + 1, bp.subarray(off, end), keepRun);
          if (_ipCard > 0) {
            kaArr[w] = ka;
            taArr[w] = _ipType;
            caArr[w] = _ipCard;
            daArr[w] = _ipData;
            w++;
            totalSize += _ipCard;
          }
        }
      }
    }
    while (ia < na) {
      if (w !== ia) {
        kaArr[w] = kaArr[ia];
        taArr[w] = taArr[ia];
        caArr[w] = caArr[ia];
        daArr[w] = daArr[ia];
      }
      totalSize += caArr[ia];
      w++;
      ia++;
    }
    _ipData = EMPTY_U16;
    if (w === 0) {
      resetBitmapToEmpty(a);
    } else {
      for (let i = w;i < na; i++)
        daArr[i] = EMPTY_U16;
      a.len = w;
      a.size = totalSize;
    }
    return;
  }
  if (nb << 3 < na) {
    let { keys: kbArr, types: tbArr, cards: cbArr, data: dbArr } = b;
    if (b.d0 !== null) {
      bindViewB(b);
      kbArr = VIEW_KEYS_B;
      tbArr = VIEW_TYPES_B;
      cbArr = VIEW_CARDS_B;
      dbArr = VIEW_DATA_B;
    }
    let loIdx = 0;
    let totalDelta = 0;
    let anyEmpty = false;
    for (let ib = 0;ib < nb; ib++) {
      const kb = kbArr[ib];
      if (loIdx >= na || kb > kaArr[na - 1])
        break;
      let l = loIdx;
      let r = na;
      while (l < r) {
        const mid = l + r >>> 1;
        const k = kaArr[mid];
        if (k < kb)
          l = mid + 1;
        else if (k > kb)
          r = mid;
        else {
          l = mid;
          break;
        }
      }
      loIdx = l;
      if (l >= na || kaArr[l] !== kb)
        continue;
      const ca = caArr[l];
      andNotContainerInPlace(taArr[l], ca, daArr[l], tbArr[ib], cbArr[ib], dbArr[ib], keepRun);
      const nc = _ipCard;
      totalDelta += nc - ca;
      if (nc === 0) {
        caArr[l] = 0;
        daArr[l] = EMPTY_U16;
        anyEmpty = true;
      } else {
        taArr[l] = _ipType;
        caArr[l] = nc;
        daArr[l] = _ipData;
      }
      loIdx = l + 1;
    }
    clearViewB(b);
    _ipData = EMPTY_U16;
    if (a.size >= 0)
      a.size += totalDelta;
    if (anyEmpty) {
      let w = 0;
      for (let i = 0;i < na; i++) {
        if (caArr[i] > 0) {
          if (w !== i) {
            kaArr[w] = kaArr[i];
            taArr[w] = taArr[i];
            caArr[w] = caArr[i];
            daArr[w] = daArr[i];
          }
          w++;
        }
      }
      if (w === 0) {
        resetBitmapToEmpty(a);
      } else {
        for (let i = w;i < na; i++)
          daArr[i] = EMPTY_U16;
        a.len = w;
      }
    }
    return;
  }
  let { keys: kbArr, types: tbArr, cards: cbArr, data: dbArr } = b;
  if (b.d0 !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B;
    tbArr = VIEW_TYPES_B;
    cbArr = VIEW_CARDS_B;
    dbArr = VIEW_DATA_B;
  }
  let ia = 0;
  let ib = 0;
  let w = 0;
  let totalSize = 0;
  while (ia < na && ib < nb) {
    const ka = kaArr[ia];
    const kb = kbArr[ib];
    if (ka < kb) {
      if (w !== ia) {
        kaArr[w] = ka;
        taArr[w] = taArr[ia];
        caArr[w] = caArr[ia];
        daArr[w] = daArr[ia];
      }
      totalSize += caArr[ia];
      w++;
      ia++;
    } else if (kb < ka) {
      ib++;
    } else {
      andNotContainerInPlace(taArr[ia], caArr[ia], daArr[ia], tbArr[ib], cbArr[ib], dbArr[ib], keepRun);
      ia++;
      ib++;
      if (_ipCard > 0) {
        kaArr[w] = ka;
        taArr[w] = _ipType;
        caArr[w] = _ipCard;
        daArr[w] = _ipData;
        w++;
        totalSize += _ipCard;
      }
    }
  }
  while (ia < na) {
    if (w !== ia) {
      kaArr[w] = kaArr[ia];
      taArr[w] = taArr[ia];
      caArr[w] = caArr[ia];
      daArr[w] = daArr[ia];
    }
    totalSize += caArr[ia];
    w++;
    ia++;
  }
  clearViewB(b);
  _ipData = EMPTY_U16;
  if (w === 0) {
    resetBitmapToEmpty(a);
  } else {
    for (let i = w;i < na; i++)
      daArr[i] = EMPTY_U16;
    a.len = w;
    a.size = totalSize;
  }
}
function bitmapOrInPlace(a, b, keepRunForAddMany = false) {
  if (a === b || b.len === 0)
    return;
  if (a.len === 0) {
    replaceBitmapData(a, bitmapClone(b));
    return;
  }
  if (a.packed !== null)
    unpackBitmapData(a);
  const na = a.len;
  const nb = b.len;
  let { keys: kaArr, types: taArr, cards: caArr, data: daArr } = a;
  if (a.d0 !== null) {
    bindViewA(a);
    kaArr = VIEW_KEYS_A;
    taArr = VIEW_TYPES_A;
    caArr = VIEW_CARDS_A;
    daArr = VIEW_DATA_A;
  }
  let { keys: kbArr, types: tbArr, cards: cbArr, data: dbArr } = b;
  if (b.d0 !== null || b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B;
    tbArr = VIEW_TYPES_B;
    cbArr = VIEW_CARDS_B;
    dbArr = VIEW_DATA_B;
  }
  const out = createEmptyBitmapData(na + nb);
  const pool = createBitsetPool(0);
  let ia = 0;
  let ib = 0;
  while (ia < na && ib < nb) {
    const ka = kaArr[ia];
    const kb = kbArr[ib];
    if (ka < kb) {
      pushContainer(out, ka, taArr[ia], caArr[ia], daArr[ia]);
      ia++;
    } else if (kb < ka) {
      pushClonedContainer(out, kb, tbArr[ib], cbArr[ib], dbArr[ib], pool);
      ib++;
    } else {
      const ta = taArr[ia];
      const tb = tbArr[ib];
      const ca = caArr[ia];
      const cb = cbArr[ib];
      const da = daArr[ia];
      const db = dbArr[ib];
      ia++;
      ib++;
      if (ta === TYPE_BITSET && tb === TYPE_BITSET) {
        const bs = da;
        const card = bitsetOr(bs, db, bs);
        pushContainer(out, ka, TYPE_BITSET, card, bs);
      } else if (ta === TYPE_BITSET && tb === TYPE_ARRAY) {
        const bs = da;
        const card = bitsetOrArrayInPlace(bs, ca, db, cb);
        pushContainer(out, ka, TYPE_BITSET, card, bs);
      } else if (ta === TYPE_BITSET && tb === TYPE_RUN) {
        const bs = da;
        const card = bitsetOrRunInPlace(bs, ca, db);
        if (card === 65536)
          pushContainer(out, ka, TYPE_RUN, 65536, makeFullRun());
        else
          pushContainer(out, ka, TYPE_BITSET, card, bs);
      } else if (keepRunForAddMany && ta === TYPE_RUN && tb === TYPE_ARRAY) {
        const card = runOrArray(da, db, cb);
        if (card === 65536) {
          pushContainer(out, ka, TYPE_RUN, 65536, makeFullRun());
        } else if (_runOutN <= 2048) {
          pushContainer(out, ka, TYPE_RUN, card, SCRATCH_RUNS_U16.slice(0, _runOutN << 1));
        } else if (runToArrayOrBitsetReg(SCRATCH_RUNS_U16, _runOutN, card)) {
          pushContainer(out, ka, _resType, _resCard, _resData);
          _resData = EMPTY_U16;
        }
      } else {
        emitContainerOr(out, ka, ta, ca, da, tb, cb, db, pool);
      }
    }
  }
  while (ia < na) {
    pushContainer(out, kaArr[ia], taArr[ia], caArr[ia], daArr[ia]);
    ia++;
  }
  while (ib < nb) {
    pushClonedContainer(out, kbArr[ib], tbArr[ib], cbArr[ib], dbArr[ib], pool);
    ib++;
  }
  flushBitsetPool(out, pool);
  clearViewA(a);
  clearViewB(b);
  replaceBitmapData(a, out);
}
function bitmapXorInPlace(a, b) {
  if (b.len === 0)
    return;
  if (a === b) {
    resetBitmapToEmpty(a);
    return;
  }
  if (a.len === 0) {
    replaceBitmapData(a, bitmapClone(b));
    return;
  }
  if (a.packed !== null)
    unpackBitmapData(a);
  const na = a.len;
  const nb = b.len;
  let { keys: kaArr, types: taArr, cards: caArr, data: daArr } = a;
  if (a.d0 !== null) {
    bindViewA(a);
    kaArr = VIEW_KEYS_A;
    taArr = VIEW_TYPES_A;
    caArr = VIEW_CARDS_A;
    daArr = VIEW_DATA_A;
  }
  let { keys: kbArr, types: tbArr, cards: cbArr, data: dbArr } = b;
  if (b.d0 !== null || b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B;
    tbArr = VIEW_TYPES_B;
    cbArr = VIEW_CARDS_B;
    dbArr = VIEW_DATA_B;
  }
  const out = createEmptyBitmapData(na + nb);
  const pool = createBitsetPool(0);
  let ia = 0;
  let ib = 0;
  while (ia < na && ib < nb) {
    const ka = kaArr[ia];
    const kb = kbArr[ib];
    if (ka < kb) {
      pushContainer(out, ka, taArr[ia], caArr[ia], daArr[ia]);
      ia++;
    } else if (kb < ka) {
      pushClonedContainer(out, kb, tbArr[ib], cbArr[ib], dbArr[ib], pool);
      ib++;
    } else {
      const ta = taArr[ia];
      const tb = tbArr[ib];
      const ca = caArr[ia];
      const cb = cbArr[ib];
      const da = daArr[ia];
      const db = dbArr[ib];
      ia++;
      ib++;
      if (ta === TYPE_BITSET && tb === TYPE_BITSET) {
        const bs = da;
        const card = bitsetXor(bs, db, bs);
        if (card > MAX_ARRAY_CARD)
          pushContainer(out, ka, TYPE_BITSET, card, bs);
        else if (card > 0)
          pushContainer(out, ka, TYPE_ARRAY, card, bitsetToArray(bs, card));
      } else if (ta === TYPE_BITSET && tb === TYPE_ARRAY) {
        const bs = da;
        const card = bitsetXorArrayInPlace(bs, ca, db, cb);
        if (card > MAX_ARRAY_CARD)
          pushContainer(out, ka, TYPE_BITSET, card, bs);
        else if (card > 0)
          pushContainer(out, ka, TYPE_ARRAY, card, bitsetToArray(bs, card));
      } else if (ta === TYPE_BITSET && tb === TYPE_RUN) {
        const bs = da;
        const card = bitsetXorRunInPlace(bs, ca, db);
        if (card > MAX_ARRAY_CARD)
          pushContainer(out, ka, TYPE_BITSET, card, bs);
        else if (card > 0)
          pushContainer(out, ka, TYPE_ARRAY, card, bitsetToArray(bs, card));
      } else {
        emitContainerXor(out, ka, ta, ca, da, tb, cb, db, pool);
      }
    }
  }
  while (ia < na) {
    pushContainer(out, kaArr[ia], taArr[ia], caArr[ia], daArr[ia]);
    ia++;
  }
  while (ib < nb) {
    pushClonedContainer(out, kbArr[ib], tbArr[ib], cbArr[ib], dbArr[ib], pool);
    ib++;
  }
  flushBitsetPool(out, pool);
  clearViewA(a);
  clearViewB(b);
  replaceBitmapData(a, out);
}
function computeLazyPortableSize(types, vals, off, nc) {
  if (nc === 0)
    return 8;
  let hasRun = false;
  let payload = 0;
  const end = off + nc;
  for (let i = off;i < end; i++) {
    const t = types[i];
    if (t === 1)
      payload += vals[i] << 1;
    else if (t === 2) {
      hasRun = true;
      payload += 2 + vals[i];
    } else {
      payload += BITSET_BYTES;
    }
  }
  const hdr = hasRun ? 4 + (nc + 7 >> 3) + (nc << 2) + (nc >= 4 ? nc << 2 : 0) : 8 + (nc << 3);
  return hdr + payload;
}
function heapPushFlat(heapSizes, heapIds, heapLen, sz, id) {
  let idx = heapLen;
  while (idx > 0) {
    const parent = idx - 1 >>> 1;
    const ps = heapSizes[parent];
    const pi = heapIds[parent];
    if (sz < ps || sz === ps && id < pi) {
      heapSizes[idx] = ps;
      heapIds[idx] = pi;
      idx = parent;
    } else {
      break;
    }
  }
  heapSizes[idx] = sz;
  heapIds[idx] = id;
  return heapLen + 1;
}
function heapPopFlat(heapSizes, heapIds, newLen) {
  const topId = heapIds[0];
  if (newLen > 0) {
    const lastSz = heapSizes[newLen];
    const lastId = heapIds[newLen];
    let idx = 0;
    for (;; ) {
      const left = (idx << 1) + 1;
      if (left >= newLen)
        break;
      const right = left + 1;
      let smallest = left;
      if (right < newLen && (heapSizes[right] < heapSizes[left] || heapSizes[right] === heapSizes[left] && heapIds[right] < heapIds[left])) {
        smallest = right;
      }
      const ss = heapSizes[smallest];
      const si = heapIds[smallest];
      if (ss < lastSz || ss === lastSz && si < lastId) {
        heapSizes[idx] = ss;
        heapIds[idx] = si;
        idx = smallest;
      } else {
        break;
      }
    }
    heapSizes[idx] = lastSz;
    heapIds[idx] = lastId;
  }
  return topId;
}
function orManyHeapRunKeys(list, nKeys) {
  const n = list.length;
  let nonEmpty = 0;
  let totalEntries = 0;
  for (let bi = 0;bi < n; bi++) {
    const nc = list[bi].len;
    if (nc > 0) {
      nonEmpty++;
      totalEntries += nc;
    }
  }
  const runKeys = new Set;
  if (nonEmpty === 0)
    return runKeys;
  ensureSumHeapCap(nonEmpty);
  const heapSizes = sumHeapSizes;
  const heapIds = sumHeapIds;
  let heapLen = 0;
  if (nKeys === 1) {
    ensureSumArenaCap(nonEmpty);
    const slotTypes = sumArenaTypes;
    const slotVals = sumArenaVals;
    let sharedKey = 0;
    let id = 0;
    for (let bi = 0;bi < n; bi++) {
      const bm = list[bi];
      if (bm.len === 0)
        continue;
      const inline = bm.d0 !== null;
      sharedKey = inline ? bm.k0 : bm.keys[0];
      const t = inline ? bm.t0 : bm.types[0];
      let sz;
      if (t === TYPE_ARRAY) {
        const card = inline ? bm.c0 : bm.cards[0];
        slotTypes[id] = 1;
        slotVals[id] = card;
        sz = 16 + (card << 1);
      } else if (t === TYPE_RUN) {
        const bytes = (inline ? bm.d0 : bm.data[0]).length << 1;
        slotTypes[id] = 2;
        slotVals[id] = bytes;
        sz = 11 + bytes;
      } else {
        slotTypes[id] = 3;
        slotVals[id] = BITSET_BYTES;
        sz = 16 + BITSET_BYTES;
      }
      heapLen = heapPushFlat(heapSizes, heapIds, heapLen, sz, id);
      id++;
    }
    while (heapLen > 1) {
      const id1 = heapPopFlat(heapSizes, heapIds, --heapLen);
      const id2 = heapPopFlat(heapSizes, heapIds, --heapLen);
      const ta = slotTypes[id1];
      const tb = slotTypes[id2];
      let nt;
      let nv;
      let nsz;
      if (ta === 3 || tb === 3) {
        nt = 3;
        nv = BITSET_BYTES;
        nsz = 16 + BITSET_BYTES;
      } else if (ta === 2 && tb === 2) {
        nt = 2;
        const va = slotVals[id1];
        const vb = slotVals[id2];
        nv = va > vb ? va : vb;
        nsz = 11 + nv;
      } else if (ta === 2) {
        nt = 2;
        nv = slotVals[id1];
        nsz = 11 + nv;
      } else if (tb === 2) {
        nt = 2;
        nv = slotVals[id2];
        nsz = 11 + nv;
      } else {
        const sum = slotVals[id1] + slotVals[id2];
        if (sum > 1024) {
          nt = 3;
          nv = BITSET_BYTES;
          nsz = 16 + BITSET_BYTES;
        } else {
          nt = 1;
          nv = sum;
          nsz = 16 + (sum << 1);
        }
      }
      slotTypes[id1] = nt;
      slotVals[id1] = nv;
      heapLen = heapPushFlat(heapSizes, heapIds, heapLen, nsz, id1);
    }
    if (heapLen === 1 && slotTypes[heapIds[0]] === 2) {
      runKeys.add(sharedKey);
    }
    return runKeys;
  }
  ensureSumArenaCap(totalEntries);
  const slotOff = sumSlotOff;
  const slotLen = sumSlotLen;
  let arenaPos = 0;
  let id = 0;
  for (let bi = 0;bi < n; bi++) {
    const bm = list[bi];
    const nc = bm.len;
    if (nc === 0)
      continue;
    const base = arenaPos;
    slotOff[id] = base;
    slotLen[id] = nc;
    if (bm.d0 !== null) {
      sumArenaKeys[base] = bm.k0;
      const t = bm.t0;
      if (t === TYPE_ARRAY) {
        sumArenaTypes[base] = 1;
        sumArenaVals[base] = bm.c0;
      } else if (t === TYPE_RUN) {
        sumArenaTypes[base] = 2;
        sumArenaVals[base] = bm.d0.length << 1;
      } else {
        sumArenaTypes[base] = 3;
        sumArenaVals[base] = BITSET_BYTES;
      }
    } else if (bm.packed !== null) {
      const bp = bm.packed;
      const endSentinel = bp[nc << 2];
      for (let ci = 0;ci < nc; ci++) {
        const p = base + ci;
        const h = ci << 2;
        sumArenaKeys[p] = bp[h];
        const t = bp[h + 1];
        if (t === TYPE_ARRAY) {
          sumArenaTypes[p] = 1;
          sumArenaVals[p] = bp[h + 2] + 1;
        } else {
          const off = bp[h + 3];
          const end = ci + 1 < nc ? bp[(ci + 1 << 2) + 3] : endSentinel;
          sumArenaTypes[p] = 2;
          sumArenaVals[p] = end - off << 1;
        }
      }
    } else {
      const bmKeys = bm.keys;
      const bmTypes = bm.types;
      const bmCards = bm.cards;
      const bmData = bm.data;
      for (let ci = 0;ci < nc; ci++) {
        const p = base + ci;
        sumArenaKeys[p] = bmKeys[ci];
        const t = bmTypes[ci];
        if (t === TYPE_ARRAY) {
          sumArenaTypes[p] = 1;
          sumArenaVals[p] = bmCards[ci];
        } else if (t === TYPE_RUN) {
          sumArenaTypes[p] = 2;
          sumArenaVals[p] = bmData[ci].length << 1;
        } else {
          sumArenaTypes[p] = 3;
          sumArenaVals[p] = BITSET_BYTES;
        }
      }
    }
    arenaPos += nc;
    heapLen = heapPushFlat(heapSizes, heapIds, heapLen, computeLazyPortableSize(sumArenaTypes, sumArenaVals, base, nc), id);
    id++;
  }
  while (heapLen > 1) {
    const id1 = heapPopFlat(heapSizes, heapIds, --heapLen);
    const id2 = heapPopFlat(heapSizes, heapIds, --heapLen);
    const offA = slotOff[id1];
    const la = slotLen[id1];
    const offB = slotOff[id2];
    const lb = slotLen[id2];
    let mergedOff = offA;
    let mergedLen = la;
    let hasRun = false;
    let payload = 0;
    let sameKeys = la === lb;
    if (sameKeys) {
      for (let i = 0;i < la; i++) {
        if (sumArenaKeys[offA + i] !== sumArenaKeys[offB + i]) {
          sameKeys = false;
          break;
        }
      }
    }
    if (sameKeys) {
      for (let i = 0;i < la; i++) {
        const pa = offA + i;
        const pb = offB + i;
        const ta = sumArenaTypes[pa];
        const tb = sumArenaTypes[pb];
        if (ta === 3 || tb === 3) {
          sumArenaTypes[pa] = 3;
          sumArenaVals[pa] = BITSET_BYTES;
          payload += BITSET_BYTES;
        } else if (ta === 2 && tb === 2) {
          const va = sumArenaVals[pa];
          const vb = sumArenaVals[pb];
          const nv = vb > va ? vb : va;
          sumArenaVals[pa] = nv;
          hasRun = true;
          payload += 2 + nv;
        } else if (ta === 2) {
          hasRun = true;
          payload += 2 + sumArenaVals[pa];
        } else if (tb === 2) {
          const nv = sumArenaVals[pb];
          sumArenaTypes[pa] = 2;
          sumArenaVals[pa] = nv;
          hasRun = true;
          payload += 2 + nv;
        } else {
          const sum = sumArenaVals[pa] + sumArenaVals[pb];
          if (sum > 1024) {
            sumArenaTypes[pa] = 3;
            sumArenaVals[pa] = BITSET_BYTES;
            payload += BITSET_BYTES;
          } else {
            sumArenaVals[pa] = sum;
            payload += sum << 1;
          }
        }
      }
    } else {
      const maxOut = la + lb;
      if (arenaPos + maxOut > sumArenaKeys.length) {
        ensureSumArenaCap(arenaPos + maxOut);
      }
      const aKeys = sumArenaKeys;
      const aTypes = sumArenaTypes;
      const aVals = sumArenaVals;
      mergedOff = arenaPos;
      let w = arenaPos;
      let pa = offA;
      const endA = offA + la;
      let pb = offB;
      const endB = offB + lb;
      while (pa < endA && pb < endB) {
        const ka = aKeys[pa];
        const kb = aKeys[pb];
        if (ka < kb) {
          const t = aTypes[pa];
          const v = aVals[pa];
          aKeys[w] = ka;
          aTypes[w] = t;
          aVals[w] = v;
          if (t === 1)
            payload += v << 1;
          else if (t === 2) {
            hasRun = true;
            payload += 2 + v;
          } else
            payload += BITSET_BYTES;
          w++;
          pa++;
        } else if (kb < ka) {
          const t = aTypes[pb];
          const v = aVals[pb];
          aKeys[w] = kb;
          aTypes[w] = t;
          aVals[w] = v;
          if (t === 1)
            payload += v << 1;
          else if (t === 2) {
            hasRun = true;
            payload += 2 + v;
          } else
            payload += BITSET_BYTES;
          w++;
          pb++;
        } else {
          const ta = aTypes[pa];
          const tb = aTypes[pb];
          const va = aVals[pa];
          const vb = aVals[pb];
          aKeys[w] = ka;
          if (ta === 3 || tb === 3) {
            aTypes[w] = 3;
            aVals[w] = BITSET_BYTES;
            payload += BITSET_BYTES;
          } else if (ta === 2 && tb === 2) {
            const nv = va > vb ? va : vb;
            aTypes[w] = 2;
            aVals[w] = nv;
            hasRun = true;
            payload += 2 + nv;
          } else if (ta === 2) {
            aTypes[w] = 2;
            aVals[w] = va;
            hasRun = true;
            payload += 2 + va;
          } else if (tb === 2) {
            aTypes[w] = 2;
            aVals[w] = vb;
            hasRun = true;
            payload += 2 + vb;
          } else {
            const sum = va + vb;
            if (sum > 1024) {
              aTypes[w] = 3;
              aVals[w] = BITSET_BYTES;
              payload += BITSET_BYTES;
            } else {
              aTypes[w] = 1;
              aVals[w] = sum;
              payload += sum << 1;
            }
          }
          w++;
          pa++;
          pb++;
        }
      }
      while (pa < endA) {
        const t = aTypes[pa];
        const v = aVals[pa];
        aKeys[w] = aKeys[pa];
        aTypes[w] = t;
        aVals[w] = v;
        if (t === 1)
          payload += v << 1;
        else if (t === 2) {
          hasRun = true;
          payload += 2 + v;
        } else
          payload += BITSET_BYTES;
        w++;
        pa++;
      }
      while (pb < endB) {
        const t = aTypes[pb];
        const v = aVals[pb];
        aKeys[w] = aKeys[pb];
        aTypes[w] = t;
        aVals[w] = v;
        if (t === 1)
          payload += v << 1;
        else if (t === 2) {
          hasRun = true;
          payload += 2 + v;
        } else
          payload += BITSET_BYTES;
        w++;
        pb++;
      }
      mergedLen = w - mergedOff;
      arenaPos = w;
      slotOff[id1] = mergedOff;
      slotLen[id1] = mergedLen;
    }
    const hdr = hasRun ? 4 + (mergedLen + 7 >> 3) + (mergedLen << 2) + (mergedLen >= 4 ? mergedLen << 2 : 0) : 8 + (mergedLen << 3);
    heapLen = heapPushFlat(heapSizes, heapIds, heapLen, hdr + payload, id1);
  }
  if (heapLen === 1) {
    const lastId = heapIds[0];
    const off = slotOff[lastId];
    const end = off + slotLen[lastId];
    for (let i = off;i < end; i++) {
      if (sumArenaTypes[i] === 2)
        runKeys.add(sumArenaKeys[i]);
    }
  }
  return runKeys;
}
function sortKeysInPlace(arr, n) {
  if (n <= 1)
    return;
  if (n <= 32) {
    for (let i = 1;i < n; i++) {
      const v = arr[i];
      let j = i - 1;
      while (j >= 0 && arr[j] > v) {
        arr[j + 1] = arr[j];
        j--;
      }
      arr[j + 1] = v;
    }
    return;
  }
  arr.subarray(0, n).sort();
}
function scatterContainerIntoSlot(slot, t, card, d) {
  let flags = SLOT_FLAGS[slot];
  if ((flags & 1) !== 0)
    return;
  if (card === 65536) {
    SLOT_FLAGS[slot] = flags | 1;
    return;
  }
  const dst = SCRATCH_BS_VIEWS[slot];
  const init = (flags & 8) !== 0;
  if (t === TYPE_BITSET) {
    flags |= 4 | 8;
    if (!init)
      dst.set(d);
    else
      bitsetOrInPlaceNoCard(dst, d);
  } else if (t === TYPE_ARRAY) {
    SLOT_NUM_ARR[slot]++;
    SLOT_ARR_CARD[slot] += card;
    if (!init) {
      dst.fill(0);
      flags |= 8;
    }
    const arr = d;
    for (let j = 0;j < card; j++) {
      const v = arr[j];
      dst[v >>> 5] |= 1 << (v & 31);
    }
  } else {
    flags |= 2;
    if (!init) {
      dst.fill(0);
      flags |= 8;
    }
    const runs = d;
    const nr = runs.length >>> 1;
    for (let r = 0;r < nr; r++) {
      const s = runs[r << 1];
      bitsetSetRange(dst, s, s + runs[(r << 1) + 1]);
    }
  }
  SLOT_FLAGS[slot] = flags;
}
function scatterPackedIntoSlot(slot, bp, t, card, off, end) {
  let flags = SLOT_FLAGS[slot];
  if ((flags & 1) !== 0)
    return;
  if (card === 65536) {
    SLOT_FLAGS[slot] = flags | 1;
    return;
  }
  const dst = SCRATCH_BS_VIEWS[slot];
  if ((flags & 8) === 0) {
    dst.fill(0);
    flags |= 8;
  }
  if (t === TYPE_ARRAY) {
    SLOT_NUM_ARR[slot]++;
    SLOT_ARR_CARD[slot] += card;
    for (let j = off;j < end; j++) {
      const v = bp[j];
      dst[v >>> 5] |= 1 << (v & 31);
    }
  } else {
    flags |= 2;
    for (let j = off;j < end; j += 2) {
      const s = bp[j];
      bitsetSetRange(dst, s, s + bp[j + 1]);
    }
  }
  SLOT_FLAGS[slot] = flags;
}
function scatterBmEntryIntoSlot(slot, bm, ci) {
  if (bm.d0 !== null) {
    scatterContainerIntoSlot(slot, bm.t0, bm.c0, bm.d0);
  } else if (bm.packed !== null) {
    const bp = bm.packed;
    const h = ci << 2;
    const off = bp[h + 3];
    const end = ci + 1 < bm.len ? bp[(ci + 1 << 2) + 3] : bp[bm.len << 2];
    scatterPackedIntoSlot(slot, bp, bp[h + 1], bp[h + 2] + 1, off, end);
  } else {
    scatterContainerIntoSlot(slot, bm.types[ci], bm.cards[ci], bm.data[ci]);
  }
}
function isRunSmaller(dst, card) {
  if (card === 65536)
    return true;
  const nRuns = bitsetCountRuns(dst);
  return card <= MAX_ARRAY_CARD ? 2 + (nRuns << 2) <= card << 1 : 2 + (nRuns << 2) < BITSET_BYTES;
}
function addDirectOrEntry(list, bi, ci, k, t, card, d, directNKeys) {
  let slot = BUCKET_HEAD[k];
  if (slot === -1) {
    if (directNKeys === BS_SLAB_CAP)
      return -1;
    slot = directNKeys;
    BUCKET_HEAD[k] = slot;
    SLOT_KEY[slot] = k;
    SLOT_COUNT[slot] = 1;
    SLOT_BM0[slot] = bi;
    SLOT_CI0[slot] = ci;
    SLOT_FLAGS[slot] = 0;
    SLOT_NUM_ARR[slot] = 0;
    SLOT_ARR_CARD[slot] = 0;
    return directNKeys + 1;
  }
  const cnt = SLOT_COUNT[slot];
  if (cnt === 1) {
    SLOT_BM1[slot] = bi;
    SLOT_CI1[slot] = ci;
    SLOT_COUNT[slot] = 2;
  } else {
    if (cnt === 2) {
      scatterBmEntryIntoSlot(slot, list[SLOT_BM0[slot]], SLOT_CI0[slot]);
      scatterBmEntryIntoSlot(slot, list[SLOT_BM1[slot]], SLOT_CI1[slot]);
      SLOT_COUNT[slot] = 3;
    }
    scatterContainerIntoSlot(slot, t, card, d);
  }
  return directNKeys;
}
function addDirectOrPackedEntry(list, bi, ci, k, bp, t, card, off, end, directNKeys) {
  let slot = BUCKET_HEAD[k];
  if (slot === -1) {
    if (directNKeys === BS_SLAB_CAP)
      return -1;
    slot = directNKeys;
    BUCKET_HEAD[k] = slot;
    SLOT_KEY[slot] = k;
    SLOT_COUNT[slot] = 1;
    SLOT_BM0[slot] = bi;
    SLOT_CI0[slot] = ci;
    SLOT_FLAGS[slot] = 0;
    SLOT_NUM_ARR[slot] = 0;
    SLOT_ARR_CARD[slot] = 0;
    return directNKeys + 1;
  }
  const cnt = SLOT_COUNT[slot];
  if (cnt === 1) {
    SLOT_BM1[slot] = bi;
    SLOT_CI1[slot] = ci;
    SLOT_COUNT[slot] = 2;
  } else {
    if (cnt === 2) {
      scatterBmEntryIntoSlot(slot, list[SLOT_BM0[slot]], SLOT_CI0[slot]);
      scatterBmEntryIntoSlot(slot, list[SLOT_BM1[slot]], SLOT_CI1[slot]);
      SLOT_COUNT[slot] = 3;
    }
    scatterPackedIntoSlot(slot, bp, t, card, off, end);
  }
  return directNKeys;
}
function getBmContainerView(bm, ci) {
  if (bm.d0 !== null)
    return bm.d0;
  if (bm.packed !== null) {
    const bp = bm.packed;
    const off = bp[(ci << 2) + 3];
    const end = ci + 1 < bm.len ? bp[(ci + 1 << 2) + 3] : bp[bm.len << 2];
    return bp.subarray(off, end);
  }
  return bm.data[ci];
}
function coalesceSortedIntervals(nInt) {
  const first = OR_INTERVALS_U32[0];
  let curS = first >>> 16;
  let curE = first & 65535;
  let outLen = 0;
  let card = 0;
  for (let i = 1;i < nInt; i++) {
    const iv = OR_INTERVALS_U32[i];
    const s = iv >>> 16;
    const e = iv & 65535;
    if (s <= curE + 1) {
      if (e > curE)
        curE = e;
    } else {
      SCRATCH_RUNS_U16[outLen++] = curS;
      SCRATCH_RUNS_U16[outLen++] = curE - curS;
      card += curE - curS + 1;
      curS = s;
      curE = e;
    }
  }
  SCRATCH_RUNS_U16[outLen++] = curS;
  SCRATCH_RUNS_U16[outLen++] = curE - curS;
  card += curE - curS + 1;
  _runOutN = outLen >>> 1;
  return card;
}
function bitmapOrMany(list) {
  const n = list.length;
  if (n === 0)
    return createEmptyBitmapData(0);
  let nonEmptyCount = 0;
  let lastNonEmptyIdx = -1;
  let totalEntries = 0;
  let singleKey = -1;
  let allSameSingleKey = true;
  for (let bi = 0;bi < n; bi++) {
    const bm = list[bi];
    const nc = bm.len;
    if (nc > 0) {
      nonEmptyCount++;
      lastNonEmptyIdx = bi;
      totalEntries += nc;
      if (allSameSingleKey) {
        if (nc !== 1) {
          allSameSingleKey = false;
        } else {
          const k = bm.d0 !== null ? bm.k0 : bm.keys[0];
          if (singleKey === -1)
            singleKey = k;
          else if (k !== singleKey)
            allSameSingleKey = false;
        }
      }
    }
  }
  if (nonEmptyCount === 0)
    return createEmptyBitmapData(0);
  if (nonEmptyCount === 1)
    return bitmapClone(list[lastNonEmptyIdx]);
  if (nonEmptyCount === 2) {
    let firstIdx = -1;
    for (let bi = 0;bi < n; bi++) {
      if (list[bi].len > 0) {
        firstIdx = bi;
        break;
      }
    }
    return bitmapOr(list[firstIdx], list[lastNonEmptyIdx]);
  }
  if (allSameSingleKey) {
    const key = singleKey;
    if (nonEmptyCount <= 256) {
      let anyFull = false;
      let anyRun = false;
      let anyBitset = false;
      let numArrays = 0;
      let totalArrayCard = 0;
      let minRunBytes = 2147483647;
      let minArrayCard = 2147483647;
      let sumCard = 0;
      let sumIntervals = 0;
      for (let bi = 0;bi < n; bi++) {
        const bm = list[bi];
        if (bm.len === 0)
          continue;
        const inline = bm.d0 !== null;
        const card = inline ? bm.c0 : bm.cards[0];
        if (card === 65536) {
          anyFull = true;
          break;
        }
        const t = inline ? bm.t0 : bm.types[0];
        if (t === TYPE_BITSET) {
          anyBitset = true;
          break;
        }
        sumCard += card;
        if (t === TYPE_ARRAY) {
          numArrays++;
          totalArrayCard += card;
          if (card < minArrayCard)
            minArrayCard = card;
          sumIntervals += card;
        } else {
          anyRun = true;
          const u16Len = (inline ? bm.d0 : bm.data[0]).length;
          const rBytes = u16Len << 1;
          if (rBytes < minRunBytes)
            minRunBytes = rBytes;
          sumIntervals += u16Len >>> 1;
        }
      }
      if (anyFull) {
        return createSingleContainerBitmapData(key, TYPE_RUN, 65536, makeFullRun());
      }
      if (!anyBitset && (sumCard <= 2048 || sumIntervals <= 1024)) {
        ensureOrIntervalsCap(sumIntervals);
        const ivs = OR_INTERVALS_U32;
        let nInt = 0;
        for (let bi = 0;bi < n; bi++) {
          const bm = list[bi];
          if (bm.len === 0)
            continue;
          const inline = bm.d0 !== null;
          const t = inline ? bm.t0 : bm.types[0];
          const d = inline ? bm.d0 : bm.data[0];
          if (t === TYPE_ARRAY) {
            const card = inline ? bm.c0 : bm.cards[0];
            for (let j = 0;j < card; j++) {
              const v = d[j];
              ivs[nInt++] = (v << 16 | v) >>> 0;
            }
          } else {
            const nr = d.length >>> 1;
            for (let r = 0;r < nr; r++) {
              const s = d[r << 1];
              ivs[nInt++] = (s << 16 | s + d[(r << 1) + 1]) >>> 0;
            }
          }
        }
        sortU32InPlace(ivs, nInt);
        const card = coalesceSortedIntervals(nInt);
        const nrOut = _runOutN;
        if (anyRun) {
          const runIsSmaller = card === 65536 || (card <= MAX_ARRAY_CARD ? 2 + (nrOut << 2) <= card << 1 : 2 + (nrOut << 2) < BITSET_BYTES);
          if (runIsSmaller) {
            const staysRun = numArrays < 2 || totalArrayCard <= 1024 || 11 + minRunBytes < 16 + (minArrayCard << 1) || orManyHeapRunKeys(list, 1).has(key);
            if (staysRun) {
              return createSingleContainerBitmapData(key, TYPE_RUN, card, card === 65536 ? makeFullRun() : SCRATCH_RUNS_U16.slice(0, nrOut << 1));
            }
          }
        }
        if (card <= MAX_ARRAY_CARD) {
          return createSingleContainerBitmapData(key, TYPE_ARRAY, card, runToArray(SCRATCH_RUNS_U16, nrOut, card));
        }
        const outBs = new Int32Array(allocUninitArrayBuffer(BITSET_BYTES));
        runToBitset(SCRATCH_RUNS_U16, nrOut, outBs);
        return createSingleContainerBitmapData(key, TYPE_BITSET, card, outBs);
      }
    }
    const dst = SCRATCH_BS_I32;
    let dstInit = false;
    let anyFull = false;
    let anyRun = false;
    let anyBitset = false;
    let numArrays = 0;
    let totalArrayCard = 0;
    let minRunBytes = 2147483647;
    let minArrayCard = 2147483647;
    for (let bi = 0;bi < n; bi++) {
      const bm = list[bi];
      if (bm.len === 0)
        continue;
      const inline = bm.d0 !== null;
      const card = inline ? bm.c0 : bm.cards[0];
      if (card === 65536) {
        anyFull = true;
        break;
      }
      const t = inline ? bm.t0 : bm.types[0];
      const d = inline ? bm.d0 : bm.data[0];
      if (t === TYPE_BITSET) {
        anyBitset = true;
        if (!dstInit) {
          dst.set(d);
          dstInit = true;
        } else {
          bitsetOrInPlaceNoCard(dst, d);
        }
      } else if (t === TYPE_ARRAY) {
        numArrays++;
        totalArrayCard += card;
        if (card < minArrayCard)
          minArrayCard = card;
        if (!dstInit) {
          dst.fill(0);
          dstInit = true;
        }
        const arr = d;
        for (let j = 0;j < card; j++) {
          const v = arr[j];
          dst[v >>> 5] |= 1 << (v & 31);
        }
      } else {
        anyRun = true;
        const runs = d;
        const rBytes = runs.length << 1;
        if (rBytes < minRunBytes)
          minRunBytes = rBytes;
        if (!dstInit) {
          dst.fill(0);
          dstInit = true;
        }
        const nr = runs.length >>> 1;
        for (let r = 0;r < nr; r++) {
          const s = runs[r << 1];
          bitsetSetRange(dst, s, s + runs[(r << 1) + 1]);
        }
      }
    }
    if (anyFull) {
      return createSingleContainerBitmapData(key, TYPE_RUN, 65536, makeFullRun());
    }
    const card = bitsetPopcnt(dst);
    if (anyRun && !anyBitset && isRunSmaller(dst, card)) {
      const staysRun = numArrays < 2 || totalArrayCard <= 1024 || 11 + minRunBytes < 16 + (minArrayCard << 1) || orManyHeapRunKeys(list, 1).has(key);
      if (staysRun) {
        return createSingleContainerBitmapData(key, TYPE_RUN, card, card === 65536 ? makeFullRun() : bitsetToRuns(dst));
      }
    }
    if (card <= MAX_ARRAY_CARD) {
      return createSingleContainerBitmapData(key, TYPE_ARRAY, card, bitsetToArray(dst, card));
    }
    const outBs = new Int32Array(allocUninitArrayBuffer(BITSET_BYTES));
    outBs.set(dst);
    return createSingleContainerBitmapData(key, TYPE_BITSET, card, outBs);
  }
  if (totalEntries > 256) {
    let directNKeys = 0;
    let directOverflow = false;
    for (let bi = 0;bi < n; bi++) {
      const bm = list[bi];
      const nc = bm.len;
      if (nc === 0)
        continue;
      if (bm.d0 !== null) {
        const nextN = addDirectOrEntry(list, bi, 0, bm.k0, bm.t0, bm.c0, bm.d0, directNKeys);
        if (nextN < 0) {
          directOverflow = true;
          break;
        }
        directNKeys = nextN;
        continue;
      }
      if (bm.packed !== null) {
        const bp = bm.packed;
        const endSentinel = bp[nc << 2];
        for (let ci = 0;ci < nc; ci++) {
          const h = ci << 2;
          const off = bp[h + 3];
          const end = ci + 1 < nc ? bp[(ci + 1 << 2) + 3] : endSentinel;
          const nextN = addDirectOrPackedEntry(list, bi, ci, bp[h], bp, bp[h + 1], bp[h + 2] + 1, off, end, directNKeys);
          if (nextN < 0) {
            directOverflow = true;
            break;
          }
          directNKeys = nextN;
        }
        if (directOverflow)
          break;
        continue;
      }
      const keys = bm.keys;
      const types = bm.types;
      const cards = bm.cards;
      const data = bm.data;
      for (let ci = 0;ci < nc; ci++) {
        const nextN = addDirectOrEntry(list, bi, ci, keys[ci], types[ci], cards[ci], data[ci], directNKeys);
        if (nextN < 0) {
          directOverflow = true;
          break;
        }
        directNKeys = nextN;
      }
      if (directOverflow)
        break;
    }
    for (let s = 0;s < directNKeys; s++) {
      BUCKET_HEAD[SLOT_KEY[s]] = -1;
    }
    if (!directOverflow) {
      for (let s = 0;s < directNKeys; s++) {
        const k = SLOT_KEY[s];
        let j = s - 1;
        while (j >= 0 && SLOT_KEY[SLOT_ORDER[j]] > k) {
          SLOT_ORDER[j + 1] = SLOT_ORDER[j];
          j--;
        }
        SLOT_ORDER[j + 1] = s;
      }
      let heapRunKeys = null;
      let nOutBitsets = 0;
      for (let ki = 0;ki < directNKeys; ki++) {
        const slot = SLOT_ORDER[ki];
        if (SLOT_COUNT[slot] < 3) {
          SLOT_OUT_KIND[slot] = 0;
          continue;
        }
        const flags = SLOT_FLAGS[slot];
        if ((flags & 1) !== 0) {
          SLOT_OUT_KIND[slot] = 4;
          continue;
        }
        const dst = SCRATCH_BS_VIEWS[slot];
        const card = bitsetPopcnt(dst);
        SLOT_OUT_CARD[slot] = card;
        if ((flags & 2) !== 0 && (flags & 4) === 0 && isRunSmaller(dst, card)) {
          const staysRun = SLOT_NUM_ARR[slot] < 2 || SLOT_ARR_CARD[slot] <= 1024 || (heapRunKeys ?? (heapRunKeys = orManyHeapRunKeys(list, directNKeys))).has(SLOT_KEY[slot]);
          if (staysRun) {
            SLOT_OUT_KIND[slot] = 3;
            continue;
          }
        }
        if (card <= MAX_ARRAY_CARD) {
          SLOT_OUT_KIND[slot] = 2;
        } else {
          SLOT_OUT_KIND[slot] = 1;
          nOutBitsets++;
        }
      }
      const out = createEmptyBitmapData(directNKeys);
      const outSlab = nOutBitsets > 0 ? allocUninitArrayBuffer(nOutBitsets * BITSET_BYTES) : null;
      let bsOff = 0;
      for (let ki = 0;ki < directNKeys; ki++) {
        const slot = SLOT_ORDER[ki];
        const key = SLOT_KEY[slot];
        const cnt = SLOT_COUNT[slot];
        if (cnt === 1) {
          const bm = list[SLOT_BM0[slot]];
          const ci = SLOT_CI0[slot];
          let t;
          let c;
          let d;
          if (bm.d0 !== null) {
            t = bm.t0;
            c = bm.c0;
            d = bm.d0;
          } else if (bm.packed !== null) {
            const bp = bm.packed;
            const h = ci << 2;
            t = bp[h + 1];
            c = bp[h + 2] + 1;
            const off = bp[h + 3];
            const end = ci + 1 < bm.len ? bp[(ci + 1 << 2) + 3] : bp[bm.len << 2];
            d = bp.subarray(off, end);
          } else {
            t = bm.types[ci];
            c = bm.cards[ci];
            d = bm.data[ci];
          }
          if (t === TYPE_RUN) {
            const runs = d;
            if (runToEfficientReg(runs, runs.length >>> 1, c)) {
              pushContainer(out, key, _resType, _resCard, _resData);
              _resData = EMPTY_U16;
            }
          } else {
            pushContainer(out, key, t, c, cloneContainerData(t, d, c));
          }
          continue;
        }
        if (cnt === 2) {
          const bm0 = list[SLOT_BM0[slot]];
          const ci0 = SLOT_CI0[slot];
          const t0 = bm0.d0 !== null ? bm0.t0 : bm0.packed !== null ? bm0.packed[(ci0 << 2) + 1] : bm0.types[ci0];
          const c0 = bm0.d0 !== null ? bm0.c0 : bm0.packed !== null ? bm0.packed[(ci0 << 2) + 2] + 1 : bm0.cards[ci0];
          const d0 = getBmContainerView(bm0, ci0);
          const bm1 = list[SLOT_BM1[slot]];
          const ci1 = SLOT_CI1[slot];
          const t1 = bm1.d0 !== null ? bm1.t0 : bm1.packed !== null ? bm1.packed[(ci1 << 2) + 1] : bm1.types[ci1];
          const c1 = bm1.d0 !== null ? bm1.c0 : bm1.packed !== null ? bm1.packed[(ci1 << 2) + 2] + 1 : bm1.cards[ci1];
          const d1 = getBmContainerView(bm1, ci1);
          emitContainerOr(out, key, t0, c0, d0, t1, c1, d1, null);
          continue;
        }
        const kind = SLOT_OUT_KIND[slot];
        if (kind === 4) {
          pushContainer(out, key, TYPE_RUN, 65536, makeFullRun());
        } else if (kind === 3) {
          const card = SLOT_OUT_CARD[slot];
          pushContainer(out, key, TYPE_RUN, card, card === 65536 ? makeFullRun() : bitsetToRuns(SCRATCH_BS_VIEWS[slot]));
        } else if (kind === 2) {
          const card = SLOT_OUT_CARD[slot];
          pushContainer(out, key, TYPE_ARRAY, card, bitsetToArray(SCRATCH_BS_VIEWS[slot], card));
        } else {
          const card = SLOT_OUT_CARD[slot];
          const dst = new Int32Array(outSlab, bsOff, BITSET_WORDS);
          dst.set(SCRATCH_BS_VIEWS[slot]);
          bsOff += BITSET_BYTES;
          pushContainer(out, key, TYPE_BITSET, card, dst);
        }
      }
      return out;
    }
  }
  ensureEntryCapacity(totalEntries);
  let nKeys = 0;
  for (let bi = 0;bi < n; bi++) {
    const bm = list[bi];
    const nc = bm.len;
    if (nc === 0)
      continue;
    if (bm.d0 !== null) {
      const k = bm.k0;
      const c = BUCKET_COUNT[k];
      if (c === 0)
        TOUCHED_KEYS[nKeys++] = k;
      BUCKET_COUNT[k] = c + 1;
    } else if (bm.packed !== null) {
      const bp = bm.packed;
      for (let ci = 0;ci < nc; ci++) {
        const k = bp[ci << 2];
        const c = BUCKET_COUNT[k];
        if (c === 0)
          TOUCHED_KEYS[nKeys++] = k;
        BUCKET_COUNT[k] = c + 1;
      }
    } else {
      const keys = bm.keys;
      for (let ci = 0;ci < nc; ci++) {
        const k = keys[ci];
        const c = BUCKET_COUNT[k];
        if (c === 0)
          TOUCHED_KEYS[nKeys++] = k;
        BUCKET_COUNT[k] = c + 1;
      }
    }
  }
  sortKeysInPlace(TOUCHED_KEYS, nKeys);
  let prefix = 0;
  for (let ki = 0;ki < nKeys; ki++) {
    const k = TOUCHED_KEYS[ki];
    BUCKET_START[k] = prefix;
    BUCKET_POS[k] = prefix;
    prefix += BUCKET_COUNT[k];
    BUCKET_COUNT[k] = 0;
  }
  for (let bi = 0;bi < n; bi++) {
    const bm = list[bi];
    const nc = bm.len;
    if (nc === 0)
      continue;
    if (bm.d0 !== null) {
      const k = bm.k0;
      const p = BUCKET_POS[k]++;
      entryBm[p] = bi;
      entryCi[p] = 0;
    } else if (bm.packed !== null) {
      const bp = bm.packed;
      for (let ci = 0;ci < nc; ci++) {
        const k = bp[ci << 2];
        const p = BUCKET_POS[k]++;
        entryBm[p] = bi;
        entryCi[p] = ci;
      }
    } else {
      const keys = bm.keys;
      for (let ci = 0;ci < nc; ci++) {
        const k = keys[ci];
        const p = BUCKET_POS[k]++;
        entryBm[p] = bi;
        entryCi[p] = ci;
      }
    }
  }
  const out = createEmptyBitmapData(nKeys);
  const pool = createBitsetPool(0);
  let heapRunKeys = null;
  for (let ki = 0;ki < nKeys; ki++) {
    const key = TOUCHED_KEYS[ki];
    const start = BUCKET_START[key];
    const end = BUCKET_POS[key];
    const cnt = end - start;
    if (cnt === 1) {
      const bm = list[entryBm[start]];
      const ci = entryCi[start];
      const t = bm.d0 !== null ? bm.t0 : bm.packed !== null ? bm.packed[(ci << 2) + 1] : bm.types[ci];
      const c = bm.d0 !== null ? bm.c0 : bm.packed !== null ? bm.packed[(ci << 2) + 2] + 1 : bm.cards[ci];
      const d = getBmContainerView(bm, ci);
      if (t === TYPE_RUN) {
        const runs = d;
        if (runToEfficientReg(runs, runs.length >>> 1, c)) {
          pushContainer(out, key, _resType, _resCard, _resData);
          _resData = EMPTY_U16;
        }
      } else {
        pushClonedContainer(out, key, t, c, d, pool);
      }
      continue;
    }
    if (cnt === 2) {
      const bm0 = list[entryBm[start]];
      const ci0 = entryCi[start];
      const t0 = bm0.d0 !== null ? bm0.t0 : bm0.packed !== null ? bm0.packed[(ci0 << 2) + 1] : bm0.types[ci0];
      const c0 = bm0.d0 !== null ? bm0.c0 : bm0.packed !== null ? bm0.packed[(ci0 << 2) + 2] + 1 : bm0.cards[ci0];
      const d0 = getBmContainerView(bm0, ci0);
      const bm1 = list[entryBm[start + 1]];
      const ci1 = entryCi[start + 1];
      const t1 = bm1.d0 !== null ? bm1.t0 : bm1.packed !== null ? bm1.packed[(ci1 << 2) + 1] : bm1.types[ci1];
      const c1 = bm1.d0 !== null ? bm1.c0 : bm1.packed !== null ? bm1.packed[(ci1 << 2) + 2] + 1 : bm1.cards[ci1];
      const d1 = getBmContainerView(bm1, ci1);
      emitContainerOr(out, key, t0, c0, d0, t1, c1, d1, pool);
      continue;
    }
    let anyFull = false;
    let anyRun = false;
    let anyBitset = false;
    let numArrays = 0;
    let totalArrayCard = 0;
    let sumCard = 0;
    let sumIntervals = 0;
    for (let e = start;e < end; e++) {
      const bm = list[entryBm[e]];
      const ci = entryCi[e];
      let t;
      let card;
      let nr = 0;
      if (bm.d0 !== null) {
        t = bm.t0;
        card = bm.c0;
        if (t === TYPE_RUN)
          nr = bm.d0.length >>> 1;
      } else if (bm.packed !== null) {
        const bp = bm.packed;
        const h = ci << 2;
        t = bp[h + 1];
        card = bp[h + 2] + 1;
        if (t === TYPE_RUN) {
          const off = bp[h + 3];
          const pEnd = ci + 1 < bm.len ? bp[(ci + 1 << 2) + 3] : bp[bm.len << 2];
          nr = pEnd - off >>> 1;
        }
      } else {
        t = bm.types[ci];
        card = bm.cards[ci];
        if (t === TYPE_RUN)
          nr = bm.data[ci].length >>> 1;
      }
      if (card === 65536) {
        anyFull = true;
        break;
      }
      if (t === TYPE_BITSET) {
        anyBitset = true;
        break;
      }
      sumCard += card;
      if (t === TYPE_ARRAY) {
        numArrays++;
        totalArrayCard += card;
        sumIntervals += card;
      } else {
        anyRun = true;
        sumIntervals += nr;
      }
    }
    if (anyFull) {
      pushContainer(out, key, TYPE_RUN, 65536, makeFullRun());
      continue;
    }
    if (!anyBitset && (sumCard <= 2048 || sumIntervals <= 1024)) {
      ensureOrIntervalsCap(sumIntervals);
      const ivs = OR_INTERVALS_U32;
      let nInt = 0;
      for (let e = start;e < end; e++) {
        const bm = list[entryBm[e]];
        const ci = entryCi[e];
        if (bm.packed !== null) {
          const bp = bm.packed;
          const h = ci << 2;
          const t = bp[h + 1];
          const off = bp[h + 3];
          const pEnd = ci + 1 < bm.len ? bp[(ci + 1 << 2) + 3] : bp[bm.len << 2];
          if (t === TYPE_ARRAY) {
            for (let j = off;j < pEnd; j++) {
              const v = bp[j];
              ivs[nInt++] = (v << 16 | v) >>> 0;
            }
          } else {
            for (let j = off;j < pEnd; j += 2) {
              const s = bp[j];
              ivs[nInt++] = (s << 16 | s + bp[j + 1]) >>> 0;
            }
          }
        } else {
          const inl = bm.d0 !== null;
          const t = inl ? bm.t0 : bm.types[ci];
          const d = inl ? bm.d0 : bm.data[ci];
          if (t === TYPE_ARRAY) {
            const card = inl ? bm.c0 : bm.cards[ci];
            for (let j = 0;j < card; j++) {
              const v = d[j];
              ivs[nInt++] = (v << 16 | v) >>> 0;
            }
          } else {
            const nr = d.length >>> 1;
            for (let r = 0;r < nr; r++) {
              const s = d[r << 1];
              ivs[nInt++] = (s << 16 | s + d[(r << 1) + 1]) >>> 0;
            }
          }
        }
      }
      sortU32InPlace(ivs, nInt);
      const card = coalesceSortedIntervals(nInt);
      const nrOut = _runOutN;
      if (anyRun) {
        const runIsSmaller = card === 65536 || (card <= MAX_ARRAY_CARD ? 2 + (nrOut << 2) <= card << 1 : 2 + (nrOut << 2) < BITSET_BYTES);
        if (runIsSmaller) {
          let staysRun;
          if (numArrays < 2 || totalArrayCard <= 1024) {
            staysRun = true;
          } else {
            if (heapRunKeys === null)
              heapRunKeys = orManyHeapRunKeys(list, nKeys);
            staysRun = heapRunKeys.has(key);
          }
          if (staysRun) {
            pushContainer(out, key, TYPE_RUN, card, card === 65536 ? makeFullRun() : SCRATCH_RUNS_U16.slice(0, nrOut << 1));
            continue;
          }
        }
      }
      if (card <= MAX_ARRAY_CARD) {
        pushContainer(out, key, TYPE_ARRAY, card, runToArray(SCRATCH_RUNS_U16, nrOut, card));
      } else {
        const dst = takeBitset(pool);
        runToBitset(SCRATCH_RUNS_U16, nrOut, dst);
        commitPooledBitset(out, key, card, pool);
      }
      continue;
    }
    const dst = takeBitset(pool);
    let dstInit = false;
    anyFull = false;
    anyRun = false;
    anyBitset = false;
    numArrays = 0;
    totalArrayCard = 0;
    for (let e = start;e < end; e++) {
      const bm = list[entryBm[e]];
      const ci = entryCi[e];
      if (bm.packed !== null) {
        const bp = bm.packed;
        const h = ci << 2;
        const card = bp[h + 2] + 1;
        if (card === 65536) {
          anyFull = true;
          break;
        }
        const t = bp[h + 1];
        const off = bp[h + 3];
        const pEnd = ci + 1 < bm.len ? bp[(ci + 1 << 2) + 3] : bp[bm.len << 2];
        if (!dstInit) {
          dst.fill(0);
          dstInit = true;
        }
        if (t === TYPE_ARRAY) {
          numArrays++;
          totalArrayCard += card;
          for (let j = off;j < pEnd; j++) {
            const v = bp[j];
            dst[v >>> 5] |= 1 << (v & 31);
          }
        } else {
          anyRun = true;
          for (let j = off;j < pEnd; j += 2) {
            const s = bp[j];
            bitsetSetRange(dst, s, s + bp[j + 1]);
          }
        }
        continue;
      }
      const inl = bm.d0 !== null;
      const card = inl ? bm.c0 : bm.cards[ci];
      if (card === 65536) {
        anyFull = true;
        break;
      }
      const t = inl ? bm.t0 : bm.types[ci];
      const d = inl ? bm.d0 : bm.data[ci];
      if (t === TYPE_BITSET) {
        anyBitset = true;
        if (!dstInit) {
          dst.set(d);
          dstInit = true;
        } else {
          bitsetOrInPlaceNoCard(dst, d);
        }
      } else if (t === TYPE_ARRAY) {
        numArrays++;
        totalArrayCard += card;
        if (!dstInit) {
          dst.fill(0);
          dstInit = true;
        }
        const arr = d;
        for (let j = 0;j < card; j++) {
          const v = arr[j];
          dst[v >>> 5] |= 1 << (v & 31);
        }
      } else {
        anyRun = true;
        if (!dstInit) {
          dst.fill(0);
          dstInit = true;
        }
        const runs = d;
        const nr = runs.length >>> 1;
        for (let r = 0;r < nr; r++) {
          const s = runs[r << 1];
          bitsetSetRange(dst, s, s + runs[(r << 1) + 1]);
        }
      }
    }
    if (anyFull) {
      pushContainer(out, key, TYPE_RUN, 65536, makeFullRun());
      continue;
    }
    const card = bitsetPopcnt(dst);
    if (anyRun && !anyBitset && isRunSmaller(dst, card)) {
      let staysRun;
      if (numArrays < 2 || totalArrayCard <= 1024) {
        staysRun = true;
      } else {
        if (heapRunKeys === null)
          heapRunKeys = orManyHeapRunKeys(list, nKeys);
        staysRun = heapRunKeys.has(key);
      }
      if (staysRun) {
        if (card === 65536) {
          pushContainer(out, key, TYPE_RUN, 65536, makeFullRun());
        } else {
          pushContainer(out, key, TYPE_RUN, card, bitsetToRuns(dst));
        }
        continue;
      }
    }
    commitPooledBitset(out, key, card, pool);
  }
  flushBitsetPool(out, pool);
  return out;
}
function bitmapXorMany(list) {
  const n = list.length;
  if (n === 0)
    return createEmptyBitmapData(0);
  if (n === 1)
    return bitmapClone(list[0]);
  let totalEntries = 0;
  for (let bi = 0;bi < n; bi++)
    totalEntries += list[bi].len;
  if (totalEntries === 0)
    return createEmptyBitmapData(0);
  ensureEntryCapacity(totalEntries);
  let nKeys = 0;
  let eIdx = 0;
  for (let bi = n - 1;bi >= 0; bi--) {
    const bm = list[bi];
    const nc = bm.len;
    if (nc === 0)
      continue;
    if (bm.d0 !== null) {
      const k = bm.k0;
      const head = BUCKET_HEAD[k];
      if (head === -1)
        TOUCHED_KEYS[nKeys++] = k;
      entryBm[eIdx] = bi;
      entryCi[eIdx] = 0;
      entryNext[eIdx] = head;
      BUCKET_HEAD[k] = eIdx++;
    } else if (bm.packed !== null) {
      const bp = bm.packed;
      for (let ci = 0;ci < nc; ci++) {
        const k = bp[ci << 2];
        const head = BUCKET_HEAD[k];
        if (head === -1)
          TOUCHED_KEYS[nKeys++] = k;
        entryBm[eIdx] = bi;
        entryCi[eIdx] = ci;
        entryNext[eIdx] = head;
        BUCKET_HEAD[k] = eIdx++;
      }
    } else {
      const keys = bm.keys;
      for (let ci = 0;ci < nc; ci++) {
        const k = keys[ci];
        const head = BUCKET_HEAD[k];
        if (head === -1) {
          TOUCHED_KEYS[nKeys++] = k;
        }
        entryBm[eIdx] = bi;
        entryCi[eIdx] = ci;
        entryNext[eIdx] = head;
        BUCKET_HEAD[k] = eIdx++;
      }
    }
  }
  sortKeysInPlace(TOUCHED_KEYS, nKeys);
  const out = createEmptyBitmapData(nKeys);
  const pool = createBitsetPool(0);
  for (let ki = 0;ki < nKeys; ki++) {
    const key = TOUCHED_KEYS[ki];
    const head = BUCKET_HEAD[key];
    BUCKET_HEAD[key] = -1;
    const next1 = entryNext[head];
    if (next1 === -1) {
      const bm = list[entryBm[head]];
      const ci = entryCi[head];
      const t = bm.d0 !== null ? bm.t0 : bm.packed !== null ? bm.packed[(ci << 2) + 1] : bm.types[ci];
      const c = bm.d0 !== null ? bm.c0 : bm.packed !== null ? bm.packed[(ci << 2) + 2] + 1 : bm.cards[ci];
      const d = getBmContainerView(bm, ci);
      if (t === TYPE_RUN) {
        const runs = d;
        if (runToEfficientReg(runs, runs.length >>> 1, c)) {
          pushContainer(out, key, _resType, _resCard, _resData);
          _resData = EMPTY_U16;
        }
      } else {
        pushContainer(out, key, t, c, cloneContainerData(t, d, c));
      }
      continue;
    }
    const next2 = entryNext[next1];
    if (next2 === -1) {
      const b0 = entryBm[head];
      const b1 = entryBm[next1];
      const bm0 = list[b0];
      const ci0 = entryCi[head];
      const t0 = bm0.d0 !== null ? bm0.t0 : bm0.packed !== null ? bm0.packed[(ci0 << 2) + 1] : bm0.types[ci0];
      const c0 = bm0.d0 !== null ? bm0.c0 : bm0.packed !== null ? bm0.packed[(ci0 << 2) + 2] + 1 : bm0.cards[ci0];
      const d0 = getBmContainerView(bm0, ci0);
      const bm1 = list[b1];
      const ci1 = entryCi[next1];
      const t1 = bm1.d0 !== null ? bm1.t0 : bm1.packed !== null ? bm1.packed[(ci1 << 2) + 1] : bm1.types[ci1];
      const c1 = bm1.d0 !== null ? bm1.c0 : bm1.packed !== null ? bm1.packed[(ci1 << 2) + 2] + 1 : bm1.cards[ci1];
      const d1 = getBmContainerView(bm1, ci1);
      emitContainerXor(out, key, t0, c0, d0, t1, c1, d1, pool, b0 === 0 && b1 === 1);
      continue;
    }
    let anyRun = false;
    let anyBitset = false;
    let firstBsEntry = -1;
    for (let e = head;e !== -1; e = entryNext[e]) {
      const bm = list[entryBm[e]];
      const ci = entryCi[e];
      const t = bm.d0 !== null ? bm.t0 : bm.packed !== null ? bm.packed[(ci << 2) + 1] : bm.types[ci];
      if (t === TYPE_RUN)
        anyRun = true;
      else if (t === TYPE_BITSET) {
        if (!anyBitset)
          firstBsEntry = e;
        anyBitset = true;
      }
    }
    if (firstBsEntry !== -1) {
      const bm = list[entryBm[firstBsEntry]];
      SCRATCH_BS_I32.set(bm.d0 !== null ? bm.d0 : bm.data[entryCi[firstBsEntry]]);
    } else {
      SCRATCH_BS_I32.fill(0);
    }
    for (let e = head;e !== -1; e = entryNext[e]) {
      if (e === firstBsEntry)
        continue;
      const bm = list[entryBm[e]];
      const ci = entryCi[e];
      if (bm.packed !== null) {
        const bp = bm.packed;
        const h = ci << 2;
        const t = bp[h + 1];
        const off = bp[h + 3];
        const pEnd = ci + 1 < bm.len ? bp[(ci + 1 << 2) + 3] : bp[bm.len << 2];
        if (t === TYPE_ARRAY) {
          for (let j = off;j < pEnd; j++) {
            const v = bp[j];
            SCRATCH_BS_I32[v >>> 5] ^= 1 << (v & 31);
          }
        } else {
          for (let j = off;j < pEnd; j += 2) {
            const s = bp[j];
            bitsetFlipRange(SCRATCH_BS_I32, s, s + bp[j + 1]);
          }
        }
        continue;
      }
      const inl = bm.d0 !== null;
      const t = inl ? bm.t0 : bm.types[ci];
      const d = inl ? bm.d0 : bm.data[ci];
      if (t === TYPE_BITSET) {
        bitsetXorInPlaceNoCard(SCRATCH_BS_I32, d);
      } else if (t === TYPE_ARRAY) {
        const arr = d;
        const card = inl ? bm.c0 : bm.cards[ci];
        for (let j = 0;j < card; j++) {
          const v = arr[j];
          SCRATCH_BS_I32[v >>> 5] ^= 1 << (v & 31);
        }
      } else {
        const runs = d;
        const nr = runs.length >>> 1;
        for (let r = 0;r < nr; r++) {
          const s = runs[r << 1];
          bitsetFlipRange(SCRATCH_BS_I32, s, s + runs[(r << 1) + 1]);
        }
      }
    }
    const card = bitsetPopcnt(SCRATCH_BS_I32);
    if (card === 0)
      continue;
    if (anyRun && !anyBitset) {
      const runIsSmaller = isRunSmaller(SCRATCH_BS_I32, card);
      if (runIsSmaller) {
        const bFirst = entryBm[head];
        const bmFirst = list[bFirst];
        const ciFirst = entryCi[head];
        const tFirst = bmFirst.d0 !== null ? bmFirst.t0 : bmFirst.packed !== null ? bmFirst.packed[(ciFirst << 2) + 1] : bmFirst.types[ciFirst];
        let curType = 0;
        let curArrLen = 0;
        let curArr = EMPTY_U16;
        if (tFirst === TYPE_ARRAY) {
          curType = 0;
          curArrLen = bmFirst.d0 !== null ? bmFirst.c0 : bmFirst.packed !== null ? bmFirst.packed[(ciFirst << 2) + 2] + 1 : bmFirst.cards[ciFirst];
          curArr = getBmContainerView(bmFirst, ciFirst).slice(0, curArrLen);
        } else {
          curType = 1;
        }
        let step = 0;
        for (let e = entryNext[head];e !== -1; e = entryNext[e]) {
          step++;
          const bk = entryBm[e];
          const bmk = list[bk];
          const ck = entryCi[e];
          const tk = bmk.d0 !== null ? bmk.t0 : bmk.packed !== null ? bmk.packed[(ck << 2) + 1] : bmk.types[ck];
          const cK = bmk.d0 !== null ? bmk.c0 : bmk.packed !== null ? bmk.packed[(ck << 2) + 2] + 1 : bmk.cards[ck];
          const dK = getBmContainerView(bmk, ck);
          const isLazyPair = step === 1 && bFirst === 0 && bk === 1;
          if (curType === 3) {
            if (tk === TYPE_ARRAY) {
              curType = 0;
              curArrLen = cK;
              curArr = dK.slice(0, curArrLen);
            } else {
              curType = 1;
            }
          } else if (curType === 0) {
            if (tk === TYPE_ARRAY) {
              const r = arrayXor(curArr, curArrLen, dK, cK);
              if (r === null) {
                curType = 3;
                curArrLen = 0;
              } else if (r.type === TYPE_BITSET) {
                curType = 2;
                break;
              } else {
                curArr = r.data;
                curArrLen = r.card;
              }
            } else {
              if (isLazyPair || curArrLen < 32)
                curType = 1;
              else {
                curType = 2;
                break;
              }
            }
          } else if (curType === 1) {
            if (tk === TYPE_ARRAY) {
              if (!isLazyPair && cK >= 32) {
                curType = 2;
                break;
              }
            }
          }
        }
        if (curType === 1) {
          if (card === 65536)
            pushContainer(out, key, TYPE_RUN, 65536, makeFullRun());
          else
            pushContainer(out, key, TYPE_RUN, card, bitsetToRuns(SCRATCH_BS_I32));
          continue;
        }
      }
    }
    if (card <= MAX_ARRAY_CARD) {
      pushContainer(out, key, TYPE_ARRAY, card, bitsetToArray(SCRATCH_BS_I32, card));
    } else {
      const dst = takeBitset(pool);
      dst.set(SCRATCH_BS_I32);
      commitPooledBitset(out, key, card, pool);
    }
  }
  flushBitsetPool(out, pool);
  return out;
}
function emitSortedU32(arr, len) {
  if (len === 0)
    return createEmptyBitmapData(0);
  const out = createEmptyBitmapData(0);
  let i = 0;
  while (i < len) {
    const first = arr[i] >>> 0;
    const hi = first >>> 16;
    let count = 0;
    let prevLo = -1;
    let bs = null;
    while (i < len) {
      const v = arr[i] >>> 0;
      if (v >>> 16 !== hi)
        break;
      i++;
      const lo = v & 65535;
      if (lo === prevLo)
        continue;
      prevLo = lo;
      if (bs === null) {
        if (count < MAX_ARRAY_CARD) {
          SCRATCH_ARR_U16[count++] = lo;
        } else {
          bs = new Int32Array(BITSET_WORDS);
          for (let j = 0;j < MAX_ARRAY_CARD; j++) {
            const x = SCRATCH_ARR_U16[j];
            bs[x >>> 5] |= 1 << (x & 31);
          }
          bs[lo >>> 5] |= 1 << (lo & 31);
          count++;
        }
      } else {
        bs[lo >>> 5] |= 1 << (lo & 31);
        count++;
      }
    }
    if (bs === null) {
      pushContainer(out, hi, TYPE_ARRAY, count, SCRATCH_ARR_U16.slice(0, count));
    } else {
      pushContainer(out, hi, TYPE_BITSET, count, bs);
    }
  }
  return out;
}
function bitmapFromUnsortedU32(arr, len = arr.length) {
  if (len <= 0)
    return createEmptyBitmapData(0);
  if (len <= 64) {
    for (let i = 0;i < len; i++)
      SCRATCH_U32[i] = arr[i] >>> 0;
    for (let i = 1;i < len; i++) {
      const v = SCRATCH_U32[i];
      let j = i - 1;
      while (j >= 0 && SCRATCH_U32[j] > v) {
        SCRATCH_U32[j + 1] = SCRATCH_U32[j];
        j--;
      }
      SCRATCH_U32[j + 1] = v;
    }
    return emitSortedU32(SCRATCH_U32, len);
  }
  RADIX_C0.fill(0);
  RADIX_C1.fill(0);
  let nKeys = 0;
  let sorted = true;
  let prev = arr[0] >>> 0;
  for (let i = 0;i < len; i++) {
    const v = arr[i] >>> 0;
    if (v < prev)
      sorted = false;
    prev = v;
    RADIX_C0[v & 255]++;
    RADIX_C1[v >>> 8 & 255]++;
    const hi = v >>> 16;
    const c = BUCKET_COUNT[hi];
    if (c === 0)
      TOUCHED_KEYS[nKeys++] = hi;
    BUCKET_COUNT[hi] = c + 1;
  }
  if (sorted) {
    for (let i = 0;i < nKeys; i++)
      BUCKET_COUNT[TOUCHED_KEYS[i]] = 0;
    return emitSortedU32(arr, len);
  }
  let s0 = 0;
  let s1 = 0;
  for (let b = 0;b < 256; b++) {
    const c0 = RADIX_C0[b];
    RADIX_C0[b] = s0;
    s0 += c0;
    const c1 = RADIX_C1[b];
    RADIX_C1[b] = s1;
    s1 += c1;
  }
  ensureRadixTmp(len);
  const tmpA = radixTmpA;
  const tmpB = radixTmpB;
  for (let i = 0;i < len; i++) {
    const v = arr[i] >>> 0;
    const b = v & 255;
    const idx = RADIX_C0[b];
    RADIX_C0[b] = idx + 1;
    tmpA[idx] = v;
  }
  for (let i = 0;i < len; i++) {
    const v = tmpA[i];
    const b = v >>> 8 & 255;
    const idx = RADIX_C1[b];
    RADIX_C1[b] = idx + 1;
    tmpB[idx] = v;
  }
  sortKeysInPlace(TOUCHED_KEYS, nKeys);
  const denseBitsets = [];
  let sparseTotal = 0;
  for (let ki = 0;ki < nKeys; ki++) {
    const k = TOUCHED_KEYS[ki];
    const c = BUCKET_COUNT[k];
    if (c > MAX_ARRAY_CARD) {
      const bsIdx = denseBitsets.length;
      denseBitsets.push(new Int32Array(BITSET_WORDS));
      BUCKET_POS[k] = -(bsIdx + 1);
    } else {
      BUCKET_START[k] = sparseTotal;
      BUCKET_POS[k] = sparseTotal;
      sparseTotal += c;
    }
  }
  const sparseSlab = sparseTotal > 0 ? new Uint16Array(sparseTotal) : EMPTY_U16;
  for (let i = 0;i < len; i++) {
    const v = tmpB[i];
    const hi = v >>> 16;
    const lo = v & 65535;
    const p = BUCKET_POS[hi];
    if (p < 0) {
      const bs = denseBitsets[-p - 1];
      bs[lo >>> 5] |= 1 << (lo & 31);
    } else if (p === BUCKET_START[hi] || sparseSlab[p - 1] !== lo) {
      sparseSlab[p] = lo;
      BUCKET_POS[hi] = p + 1;
    }
  }
  if (nKeys === 1) {
    const k = TOUCHED_KEYS[0];
    const p = BUCKET_POS[k];
    BUCKET_COUNT[k] = 0;
    BUCKET_POS[k] = 0;
    if (p < 0) {
      const bs = denseBitsets[-p - 1];
      const card = bitsetPopcnt(bs);
      if (card <= MAX_ARRAY_CARD) {
        return createSingleContainerBitmapData(k, TYPE_ARRAY, card, bitsetToArray(bs, card));
      }
      return createSingleContainerBitmapData(k, TYPE_BITSET, card, bs);
    }
    const start = BUCKET_START[k];
    const uniq = p - start;
    const arr = uniq === sparseSlab.length && start === 0 ? sparseSlab : sparseSlab.slice(start, p);
    return createSingleContainerBitmapData(k, TYPE_ARRAY, uniq, arr);
  }
  const out = createEmptyBitmapData(nKeys);
  const outKeys = out.keys;
  const outTypes = out.types;
  const outCards = out.cards;
  const outData = out.data;
  let totalSize = 0;
  for (let ki = 0;ki < nKeys; ki++) {
    const k = TOUCHED_KEYS[ki];
    const p = BUCKET_POS[k];
    BUCKET_COUNT[k] = 0;
    BUCKET_POS[k] = 0;
    outKeys[ki] = k;
    if (p < 0) {
      const bs = denseBitsets[-p - 1];
      const card = bitsetPopcnt(bs);
      outCards[ki] = card;
      totalSize += card;
      if (card <= MAX_ARRAY_CARD) {
        outTypes[ki] = TYPE_ARRAY;
        outData[ki] = bitsetToArray(bs, card);
      } else {
        outTypes[ki] = TYPE_BITSET;
        outData[ki] = bs;
      }
    } else {
      const start = BUCKET_START[k];
      const uniq = p - start;
      outTypes[ki] = TYPE_ARRAY;
      outCards[ki] = uniq;
      outData[ki] = sparseSlab.subarray(start, p);
      totalSize += uniq;
    }
  }
  out.len = nKeys;
  out.size = totalSize;
  return out;
}
function bitmapFromRange(start, end, step = 1) {
  if (start >= end || start >= UINT32_RANGE)
    return createEmptyBitmapData(0);
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e)
    return createEmptyBitmapData(0);
  const st = step <= 0 ? 1 : step;
  if (st === 1) {
    const last = e - 1;
    const firstHi = s >>> 16;
    const lastHi = last >>> 16;
    const out = createEmptyBitmapData(lastHi - firstHi + 1);
    for (let hi = firstHi;hi <= lastHi; hi++) {
      const loS = hi === firstHi ? s & 65535 : 0;
      const loE = hi === lastHi ? last & 65535 : 65535;
      if (loS === loE) {
        const a = new Uint16Array(1);
        a[0] = loS;
        pushContainer(out, hi, TYPE_ARRAY, 1, a);
      } else {
        const run = new Uint16Array(2);
        run[0] = loS;
        run[1] = loE - loS;
        pushContainer(out, hi, TYPE_RUN, loE - loS + 1, run);
      }
    }
    return out;
  }
  const out = createEmptyBitmapData(16);
  let cur = s;
  while (cur < e) {
    const hi = cur >>> 16;
    const nextHiStart = (hi + 1) * 65536;
    const hiLimit = nextHiStart < e ? nextHiStart : e;
    const count = Math.floor((hiLimit - 1 - cur) / st) + 1;
    if (count <= MAX_ARRAY_CARD) {
      const arr = new Uint16Array(count);
      let pos = 0;
      while (cur < hiLimit) {
        arr[pos++] = cur & 65535;
        cur += st;
      }
      pushContainer(out, hi, TYPE_ARRAY, pos, pos === count ? arr : arr.subarray(0, pos));
    } else {
      const bs = new Int32Array(BITSET_WORDS);
      let written = 0;
      while (cur < hiLimit) {
        const lo = cur & 65535;
        bs[lo >>> 5] |= 1 << (lo & 31);
        written++;
        cur += st;
      }
      pushContainer(out, hi, TYPE_BITSET, written, bs);
    }
  }
  return out;
}
var EMPTY_PART = { type: -1, card: 0, data: EMPTY_U16 };
function splitShiftContainer(type, card, data, loShift) {
  const split = 65536 - loShift;
  if (type === TYPE_ARRAY) {
    const arr = data;
    let l = 0;
    let r = card;
    while (l < r) {
      const mid = l + r >>> 1;
      if (arr[mid] < split)
        l = mid + 1;
      else
        r = mid;
    }
    let low = EMPTY_PART;
    if (l > 0) {
      const out = new Uint16Array(l);
      for (let i = 0;i < l; i++)
        out[i] = arr[i] + loShift;
      low = { type: TYPE_ARRAY, card: l, data: out };
    }
    let high = EMPTY_PART;
    if (l < card) {
      const hLen = card - l;
      const out = new Uint16Array(hLen);
      for (let i = 0;i < hLen; i++)
        out[i] = arr[l + i] - split;
      high = { type: TYPE_ARRAY, card: hLen, data: out };
    }
    return [low, high];
  }
  if (type === TYPE_RUN) {
    const runs = data;
    const nr = runs.length >>> 1;
    let loLen = 0;
    let loCard = 0;
    let hiLen = 0;
    let hiCard = 0;
    for (let i = 0;i < nr; i++) {
      const s = runs[i << 1];
      const lm1 = runs[(i << 1) + 1];
      const e = s + lm1;
      if (e < split) {
        SCRATCH_RUNS_U16[loLen++] = s + loShift;
        SCRATCH_RUNS_U16[loLen++] = lm1;
        loCard += lm1 + 1;
      } else if (s >= split) {
        SCRATCH_RUNS2_U16[hiLen++] = s - split;
        SCRATCH_RUNS2_U16[hiLen++] = lm1;
        hiCard += lm1 + 1;
      } else {
        const nsL = s + loShift;
        const lm1L = 65535 - nsL;
        SCRATCH_RUNS_U16[loLen++] = nsL;
        SCRATCH_RUNS_U16[loLen++] = lm1L;
        loCard += lm1L + 1;
        const lm1H = e - split;
        SCRATCH_RUNS2_U16[hiLen++] = 0;
        SCRATCH_RUNS2_U16[hiLen++] = lm1H;
        hiCard += lm1H + 1;
      }
    }
    const low = loCard === 0 ? EMPTY_PART : { type: TYPE_RUN, card: loCard, data: SCRATCH_RUNS_U16.slice(0, loLen) };
    const high = hiCard === 0 ? EMPTY_PART : { type: TYPE_RUN, card: hiCard, data: SCRATCH_RUNS2_U16.slice(0, hiLen) };
    return [low, high];
  }
  const bs = data;
  const lowBs = new Int32Array(BITSET_WORDS);
  const highBs = new Int32Array(BITSET_WORDS);
  const wordShift = loShift >>> 5;
  const bitShift = loShift & 31;
  if (bitShift === 0) {
    const splitW = BITSET_WORDS - wordShift;
    for (let w = 0;w < splitW; w++)
      lowBs[w + wordShift] = bs[w];
    for (let w = splitW;w < BITSET_WORDS; w++)
      highBs[w - splitW] = bs[w];
  } else {
    const rshift = 32 - bitShift;
    for (let w = 0;w < BITSET_WORDS; w++) {
      const v = bs[w];
      if (v === 0)
        continue;
      const loBits = v << bitShift;
      const hiBits = v >>> rshift;
      const dstLo = w + wordShift;
      if (dstLo < BITSET_WORDS)
        lowBs[dstLo] |= loBits;
      else
        highBs[dstLo - BITSET_WORDS] |= loBits;
      const dstHi = dstLo + 1;
      if (dstHi < BITSET_WORDS)
        lowBs[dstHi] |= hiBits;
      else
        highBs[dstHi - BITSET_WORDS] |= hiBits;
    }
  }
  const makeBsPart = (b) => {
    const c = bitsetPopcnt(b);
    if (c === 0)
      return EMPTY_PART;
    if (c <= MAX_ARRAY_CARD)
      return { type: TYPE_ARRAY, card: c, data: bitsetToArray(b, c) };
    return { type: TYPE_BITSET, card: c, data: b };
  };
  return [makeBsPart(lowBs), makeBsPart(highBs)];
}
function bitmapAddOffset(bm, offset) {
  const nc = bm.len;
  if (nc === 0 || offset >= UINT32_RANGE || offset <= -UINT32_RANGE) {
    return createEmptyBitmapData(0);
  }
  if (offset === 0)
    return bitmapClone(bm);
  let { keys: bmKeys, types: bmTypes, cards: bmCards, data: bmData } = bm;
  if (bm.d0 !== null || bm.packed !== null) {
    bindViewA(bm);
    bmKeys = VIEW_KEYS_A;
    bmTypes = VIEW_TYPES_A;
    bmCards = VIEW_CARDS_A;
    bmData = VIEW_DATA_A;
  }
  const keyShift = Math.floor(offset / 65536);
  const loShift = offset - keyShift * 65536;
  if (loShift === 0) {
    const out = createEmptyBitmapData(nc);
    for (let i = 0;i < nc; i++) {
      const k = bmKeys[i] + keyShift;
      if (k >= 0 && k <= 65535) {
        pushContainer(out, k, bmTypes[i], bmCards[i], cloneContainerData(bmTypes[i], bmData[i], bmCards[i]));
      }
    }
    clearViewA(bm);
    return out;
  }
  const out = createEmptyBitmapData(nc + 1);
  const pool = createBitsetPool(0);
  let carryKey = -1;
  let carryPart = EMPTY_PART;
  const emitShifted = (k, part) => {
    if (part.type === -1)
      return;
    if (part.type === TYPE_RUN) {
      const runs = part.data;
      if (runToEfficientReg(runs, runs.length >>> 1, part.card)) {
        pushContainer(out, k, _resType, _resCard, _resData);
        _resData = EMPTY_U16;
      }
    } else {
      pushContainer(out, k, part.type, part.card, part.data);
    }
  };
  for (let i = 0;i < nc; i++) {
    const k0 = bmKeys[i] + keyShift;
    const k1 = k0 + 1;
    if (k1 < 0)
      continue;
    if (k0 > 65535)
      break;
    if (carryKey !== -1 && carryKey < k0) {
      emitShifted(carryKey, carryPart);
      carryKey = -1;
      carryPart = EMPTY_PART;
    }
    const [lowPart, highPart] = splitShiftContainer(bmTypes[i], bmCards[i], bmData[i], loShift);
    if (k0 >= 0 && k0 <= 65535) {
      if (carryKey !== -1) {
        const cp = carryPart;
        carryKey = -1;
        carryPart = EMPTY_PART;
        if (cp.type !== -1 && lowPart.type !== -1) {
          emitContainerOr(out, k0, cp.type, cp.card, cp.data, lowPart.type, lowPart.card, lowPart.data, pool);
        } else if (cp.type !== -1) {
          emitShifted(k0, cp);
        } else if (lowPart.type !== -1) {
          emitShifted(k0, lowPart);
        }
      } else {
        emitShifted(k0, lowPart);
      }
    }
    if (k1 >= 0 && k1 <= 65535 && highPart.type !== -1) {
      carryKey = k1;
      carryPart = highPart;
    }
  }
  if (carryKey !== -1)
    emitShifted(carryKey, carryPart);
  flushBitsetPool(out, pool);
  clearViewA(bm);
  return out;
}
function bitmapAdd(bm, val) {
  if (bm.packed !== null)
    unpackBitmapData(bm);
  const hi = val >>> 16;
  const lo = val & 65535;
  const idx = findKey(bm, hi);
  if (idx < 0) {
    const arr = new Uint16Array(1);
    arr[0] = lo;
    insertContainerAt(bm, ~idx, hi, TYPE_ARRAY, 1, arr);
    return true;
  }
  const inline = bm.d0 !== null;
  const t = inline ? bm.t0 : bm.types[idx];
  const card = inline ? bm.c0 : bm.cards[idx];
  const d = inline ? bm.d0 : bm.data[idx];
  if (t === TYPE_BITSET) {
    const bs = d;
    const wi = lo >>> 5;
    const mask = 1 << (lo & 31);
    if ((bs[wi] & mask) !== 0)
      return false;
    bs[wi] |= mask;
    if (inline)
      bm.c0 = card + 1;
    else
      bm.cards[idx] = card + 1;
    if (bm.size >= 0)
      bm.size++;
    return true;
  }
  if (t === TYPE_ARRAY) {
    const arr = d;
    let l = 0;
    let r = card;
    while (l < r) {
      const mid = l + r >>> 1;
      const v = arr[mid];
      if (v < lo)
        l = mid + 1;
      else if (v > lo)
        r = mid;
      else
        return false;
    }
    if (card < MAX_ARRAY_CARD) {
      if (arr.length > card) {
        arr.copyWithin(l + 1, l, card);
        arr[l] = lo;
      } else {
        const nextCap = card < 4 ? 4 : Math.min(MAX_ARRAY_CARD, card << 1);
        const next = new Uint16Array(nextCap);
        next.set(arr.subarray(0, l), 0);
        next[l] = lo;
        next.set(arr.subarray(l, card), l + 1);
        if (inline)
          bm.d0 = next;
        else
          bm.data[idx] = next;
      }
      if (inline)
        bm.c0 = card + 1;
      else
        bm.cards[idx] = card + 1;
    } else {
      const bs = new Int32Array(BITSET_WORDS);
      for (let i = 0;i < MAX_ARRAY_CARD; i++) {
        const x = arr[i];
        bs[x >>> 5] |= 1 << (x & 31);
      }
      bs[lo >>> 5] |= 1 << (lo & 31);
      if (inline) {
        bm.t0 = TYPE_BITSET;
        bm.c0 = MAX_ARRAY_CARD + 1;
        bm.d0 = bs;
      } else {
        bm.types[idx] = TYPE_BITSET;
        bm.cards[idx] = MAX_ARRAY_CARD + 1;
        bm.data[idx] = bs;
      }
    }
    if (bm.size >= 0)
      bm.size++;
    return true;
  }
  const runs = d;
  const nr = runs.length >>> 1;
  let l = 0;
  let r = nr;
  while (l < r) {
    const mid = l + r >>> 1;
    if (runs[mid << 1] <= lo)
      l = mid + 1;
    else
      r = mid;
  }
  if (l > 0) {
    const prevS = runs[l - 1 << 1];
    const prevE = prevS + runs[(l - 1 << 1) + 1];
    if (lo <= prevE)
      return false;
    if (lo === prevE + 1) {
      if (l < nr && runs[l << 1] === lo + 1) {
        const nextE = runs[l << 1] + runs[(l << 1) + 1];
        const next = new Uint16Array(nr - 1 << 1);
        next.set(runs.subarray(0, l << 1), 0);
        next[(l - 1 << 1) + 1] = nextE - prevS;
        next.set(runs.subarray(l + 1 << 1), l << 1);
        if (inline)
          bm.d0 = next;
        else
          bm.data[idx] = next;
      } else {
        runs[(l - 1 << 1) + 1]++;
      }
      if (inline)
        bm.c0 = card + 1;
      else
        bm.cards[idx] = card + 1;
      if (bm.size >= 0)
        bm.size++;
      return true;
    }
  }
  if (l < nr && runs[l << 1] === lo + 1) {
    runs[l << 1]--;
    runs[(l << 1) + 1]++;
    if (inline)
      bm.c0 = card + 1;
    else
      bm.cards[idx] = card + 1;
    if (bm.size >= 0)
      bm.size++;
    return true;
  }
  const next = new Uint16Array(nr + 1 << 1);
  next.set(runs.subarray(0, l << 1), 0);
  next[l << 1] = lo;
  next[(l << 1) + 1] = 0;
  next.set(runs.subarray(l << 1), l + 1 << 1);
  if (inline) {
    bm.d0 = next;
    bm.c0 = card + 1;
  } else {
    bm.data[idx] = next;
    bm.cards[idx] = card + 1;
  }
  if (bm.size >= 0)
    bm.size++;
  return true;
}
function bitmapRemove(bm, val) {
  if (bm.packed !== null)
    unpackBitmapData(bm);
  const hi = val >>> 16;
  const lo = val & 65535;
  const idx = findKey(bm, hi);
  if (idx < 0)
    return false;
  const inline = bm.d0 !== null;
  const t = inline ? bm.t0 : bm.types[idx];
  const card = inline ? bm.c0 : bm.cards[idx];
  const d = inline ? bm.d0 : bm.data[idx];
  if (t === TYPE_BITSET) {
    const bs = d;
    const wi = lo >>> 5;
    const mask = 1 << (lo & 31);
    if ((bs[wi] & mask) === 0)
      return false;
    bs[wi] &= ~mask;
    const newCard = card - 1;
    if (newCard <= MAX_ARRAY_CARD) {
      const arr = bitsetToArray(bs, newCard);
      if (inline) {
        bm.t0 = TYPE_ARRAY;
        bm.c0 = newCard;
        bm.d0 = arr;
      } else {
        bm.types[idx] = TYPE_ARRAY;
        bm.cards[idx] = newCard;
        bm.data[idx] = arr;
      }
    } else {
      if (inline)
        bm.c0 = newCard;
      else
        bm.cards[idx] = newCard;
    }
    if (bm.size >= 0)
      bm.size--;
    return true;
  }
  if (t === TYPE_ARRAY) {
    const arr = d;
    let l = 0;
    let r = card;
    while (l < r) {
      const mid = l + r >>> 1;
      const v = arr[mid];
      if (v < lo)
        l = mid + 1;
      else if (v > lo)
        r = mid;
      else {
        const newCard = card - 1;
        if (newCard === 0) {
          removeContainerAt(bm, idx);
        } else {
          arr.copyWithin(mid, mid + 1, card);
          if (inline)
            bm.c0 = newCard;
          else
            bm.cards[idx] = newCard;
        }
        if (bm.size >= 0)
          bm.size--;
        return true;
      }
    }
    return false;
  }
  const runs = d;
  const nr = runs.length >>> 1;
  let l = 0;
  let r = nr;
  while (l < r) {
    const mid = l + r >>> 1;
    const s = runs[mid << 1];
    const e = s + runs[(mid << 1) + 1];
    if (lo < s)
      r = mid;
    else if (lo > e)
      l = mid + 1;
    else {
      const newCard = card - 1;
      if (newCard === 0) {
        removeContainerAt(bm, idx);
      } else if (s === e) {
        const next = new Uint16Array(nr - 1 << 1);
        next.set(runs.subarray(0, mid << 1), 0);
        next.set(runs.subarray(mid + 1 << 1), mid << 1);
        if (inline) {
          bm.d0 = next;
          bm.c0 = newCard;
        } else {
          bm.data[idx] = next;
          bm.cards[idx] = newCard;
        }
      } else if (lo === s) {
        runs[mid << 1] = s + 1;
        runs[(mid << 1) + 1]--;
        if (inline)
          bm.c0 = newCard;
        else
          bm.cards[idx] = newCard;
      } else if (lo === e) {
        runs[(mid << 1) + 1]--;
        if (inline)
          bm.c0 = newCard;
        else
          bm.cards[idx] = newCard;
      } else {
        const next = new Uint16Array(nr + 1 << 1);
        next.set(runs.subarray(0, mid + 1 << 1), 0);
        next[(mid << 1) + 1] = lo - 1 - s;
        next[mid + 1 << 1] = lo + 1;
        next[(mid + 1 << 1) + 1] = e - (lo + 1);
        next.set(runs.subarray(mid + 1 << 1), mid + 2 << 1);
        if (inline) {
          bm.d0 = next;
          bm.c0 = newCard;
        } else {
          bm.data[idx] = next;
          bm.cards[idx] = newCard;
        }
      }
      if (bm.size >= 0)
        bm.size--;
      return true;
    }
  }
  return false;
}
function bitmapAddMany(bm, arr, len = arr.length) {
  if (len <= 0)
    return;
  if (bm.len === 0) {
    replaceBitmapData(bm, bitmapFromUnsortedU32(arr, len));
    return;
  }
  if (len <= 16) {
    for (let i = 0;i < len; i++)
      bitmapAdd(bm, arr[i] >>> 0);
    return;
  }
  const tmp = bitmapFromUnsortedU32(arr, len);
  bitmapOrInPlace(bm, tmp, true);
}
function bitmapRemoveMany(bm, arr, len = arr.length) {
  if (len <= 0 || bm.len === 0)
    return;
  if (len <= 16) {
    for (let i = 0;i < len; i++)
      bitmapRemove(bm, arr[i] >>> 0);
    return;
  }
  const tmp = bitmapFromUnsortedU32(arr, len);
  bitmapAndNotInPlace(bm, tmp, true);
}
function bitmapPop(bm) {
  if (bm.len === 0)
    return;
  if (bm.packed !== null)
    unpackBitmapData(bm);
  const inline = bm.d0 !== null;
  const lastIdx = bm.len - 1;
  const hi = (inline ? bm.k0 : bm.keys[lastIdx]) << 16;
  const t = inline ? bm.t0 : bm.types[lastIdx];
  const card = inline ? bm.c0 : bm.cards[lastIdx];
  const d = inline ? bm.d0 : bm.data[lastIdx];
  let lo;
  if (t === TYPE_ARRAY) {
    const arr = d;
    lo = arr[card - 1];
    if (card === 1)
      removeContainerAt(bm, lastIdx);
    else if (inline)
      bm.c0 = card - 1;
    else
      bm.cards[lastIdx] = card - 1;
  } else if (t === TYPE_BITSET) {
    const bs = d;
    lo = bitsetMax(bs);
    bs[lo >>> 5] &= ~(1 << (lo & 31));
    const newCard = card - 1;
    if (newCard <= MAX_ARRAY_CARD) {
      const arr = bitsetToArray(bs, newCard);
      if (inline) {
        bm.t0 = TYPE_ARRAY;
        bm.c0 = newCard;
        bm.d0 = arr;
      } else {
        bm.types[lastIdx] = TYPE_ARRAY;
        bm.cards[lastIdx] = newCard;
        bm.data[lastIdx] = arr;
      }
    } else if (inline) {
      bm.c0 = newCard;
    } else {
      bm.cards[lastIdx] = newCard;
    }
  } else {
    const runs = d;
    const nr = runs.length >>> 1;
    const lastR = nr - 1 << 1;
    lo = runs[lastR] + runs[lastR + 1];
    const newCard = card - 1;
    if (newCard === 0) {
      removeContainerAt(bm, lastIdx);
    } else if (runs[lastR + 1] === 0) {
      const next = runs.slice(0, lastR);
      if (inline) {
        bm.d0 = next;
        bm.c0 = newCard;
      } else {
        bm.data[lastIdx] = next;
        bm.cards[lastIdx] = newCard;
      }
    } else {
      runs[lastR + 1]--;
      if (inline)
        bm.c0 = newCard;
      else
        bm.cards[lastIdx] = newCard;
    }
  }
  if (bm.size >= 0)
    bm.size--;
  return (hi | lo) >>> 0;
}
function bitmapShift(bm) {
  if (bm.len === 0)
    return;
  if (bm.packed !== null)
    unpackBitmapData(bm);
  const inline = bm.d0 !== null;
  const hi = (inline ? bm.k0 : bm.keys[0]) << 16;
  const t = inline ? bm.t0 : bm.types[0];
  const card = inline ? bm.c0 : bm.cards[0];
  const d = inline ? bm.d0 : bm.data[0];
  let lo;
  if (t === TYPE_ARRAY) {
    const arr = d;
    lo = arr[0];
    if (card === 1)
      removeContainerAt(bm, 0);
    else {
      arr.copyWithin(0, 1, card);
      if (inline)
        bm.c0 = card - 1;
      else
        bm.cards[0] = card - 1;
    }
  } else if (t === TYPE_BITSET) {
    const bs = d;
    lo = bitsetMin(bs);
    bs[lo >>> 5] &= ~(1 << (lo & 31));
    const newCard = card - 1;
    if (newCard <= MAX_ARRAY_CARD) {
      const arr = bitsetToArray(bs, newCard);
      if (inline) {
        bm.t0 = TYPE_ARRAY;
        bm.c0 = newCard;
        bm.d0 = arr;
      } else {
        bm.types[0] = TYPE_ARRAY;
        bm.cards[0] = newCard;
        bm.data[0] = arr;
      }
    } else if (inline) {
      bm.c0 = newCard;
    } else {
      bm.cards[0] = newCard;
    }
  } else {
    const runs = d;
    lo = runs[0];
    const newCard = card - 1;
    if (newCard === 0) {
      removeContainerAt(bm, 0);
    } else if (runs[1] === 0) {
      const next = runs.slice(2);
      if (inline) {
        bm.d0 = next;
        bm.c0 = newCard;
      } else {
        bm.data[0] = next;
        bm.cards[0] = newCard;
      }
    } else {
      runs[0]++;
      runs[1]--;
      if (inline)
        bm.c0 = newCard;
      else
        bm.cards[0] = newCard;
    }
  }
  if (bm.size >= 0)
    bm.size--;
  return (hi | lo) >>> 0;
}
var SINGLE_RUN = new Uint16Array(2);
function addRangeOnExisting(out, hi, t, card, data, loS, loE) {
  if (loS === 0 && loE === 65535) {
    pushContainer(out, hi, TYPE_RUN, 65536, makeFullRun());
    return;
  }
  SINGLE_RUN[0] = loS;
  SINGLE_RUN[1] = loE - loS;
  if (t === TYPE_ARRAY) {
    const nc = runOrArray(SINGLE_RUN, data, card);
    if (nc === 65536) {
      pushContainer(out, hi, TYPE_RUN, 65536, makeFullRun());
    } else if (runToArrayOrBitsetReg(SCRATCH_RUNS_U16, _runOutN, nc)) {
      pushContainer(out, hi, _resType, _resCard, _resData);
      _resData = EMPTY_U16;
    }
  } else if (t === TYPE_BITSET) {
    const bs = data;
    const nc = card + bitsetSetRangeCountAdded(bs, loS, loE);
    if (nc === 65536)
      pushContainer(out, hi, TYPE_RUN, 65536, makeFullRun());
    else
      pushContainer(out, hi, TYPE_BITSET, nc, bs);
  } else {
    const nc = runOrRun(data, SINGLE_RUN);
    if (nc === 65536)
      pushContainer(out, hi, TYPE_RUN, 65536, makeFullRun());
    else
      pushContainer(out, hi, TYPE_RUN, nc, SCRATCH_RUNS_U16.slice(0, _runOutN << 1));
  }
}
function bitmapAddRange(bm, start, end) {
  if (start >= end || start >= UINT32_RANGE)
    return;
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e)
    return;
  if (bm.packed !== null)
    unpackBitmapData(bm);
  const last = e - 1;
  const firstHi = s >>> 16;
  const lastHi = last >>> 16;
  if (firstHi === lastHi) {
    const loS = s & 65535;
    const loE = last & 65535;
    const rangeCard = loE - loS + 1;
    const idx = findKey(bm, firstHi);
    if (idx < 0) {
      if (loS === loE) {
        const a = new Uint16Array(1);
        a[0] = loS;
        insertContainerAt(bm, ~idx, firstHi, TYPE_ARRAY, 1, a);
      } else {
        const run = new Uint16Array(2);
        run[0] = loS;
        run[1] = loE - loS;
        insertContainerAt(bm, ~idx, firstHi, TYPE_RUN, rangeCard, run);
      }
    } else {
      const inline = bm.d0 !== null;
      const oldCard = inline ? bm.c0 : bm.cards[idx];
      const tmp = createEmptyBitmapData(1);
      addRangeOnExisting(tmp, firstHi, inline ? bm.t0 : bm.types[idx], oldCard, inline ? bm.d0 : bm.data[idx], loS, loE);
      if (inline) {
        bm.t0 = tmp.t0;
        bm.c0 = tmp.c0;
        bm.d0 = tmp.d0;
      } else {
        bm.types[idx] = tmp.t0;
        bm.cards[idx] = tmp.c0;
        bm.data[idx] = tmp.d0;
      }
      if (bm.size >= 0)
        bm.size += tmp.c0 - oldCard;
    }
    return;
  }
  const nc = bm.len;
  let { keys: bmKeys, types: bmTypes, cards: bmCards, data: bmData } = bm;
  if (bm.d0 !== null) {
    bindViewA(bm);
    bmKeys = VIEW_KEYS_A;
    bmTypes = VIEW_TYPES_A;
    bmCards = VIEW_CARDS_A;
    bmData = VIEW_DATA_A;
  }
  const out = createEmptyBitmapData(nc + (lastHi - firstHi + 1));
  let i = 0;
  while (i < nc && bmKeys[i] < firstHi) {
    pushContainer(out, bmKeys[i], bmTypes[i], bmCards[i], bmData[i]);
    i++;
  }
  for (let hi = firstHi;hi <= lastHi; hi++) {
    const loS = hi === firstHi ? s & 65535 : 0;
    const loE = hi === lastHi ? last & 65535 : 65535;
    if (i < nc && bmKeys[i] === hi) {
      addRangeOnExisting(out, hi, bmTypes[i], bmCards[i], bmData[i], loS, loE);
      i++;
    } else if (loS === loE) {
      const a = new Uint16Array(1);
      a[0] = loS;
      pushContainer(out, hi, TYPE_ARRAY, 1, a);
    } else {
      const run = new Uint16Array(2);
      run[0] = loS;
      run[1] = loE - loS;
      pushContainer(out, hi, TYPE_RUN, loE - loS + 1, run);
    }
  }
  while (i < nc) {
    pushContainer(out, bmKeys[i], bmTypes[i], bmCards[i], bmData[i]);
    i++;
  }
  clearViewA(bm);
  replaceBitmapData(bm, out);
}
function bitmapRemoveRange(bm, start, end) {
  const nc = bm.len;
  if (nc === 0 || start >= end || start >= UINT32_RANGE)
    return;
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e)
    return;
  if (bm.packed !== null)
    unpackBitmapData(bm);
  const last = e - 1;
  const firstHi = s >>> 16;
  const lastHi = last >>> 16;
  const startIdx = lowerBoundKey(bm, firstHi);
  const startKey = bm.d0 !== null ? bm.k0 : bm.keys[startIdx];
  if (startIdx >= nc || startKey > lastHi)
    return;
  let { keys: bmKeys, types: bmTypes, cards: bmCards, data: bmData } = bm;
  if (bm.d0 !== null) {
    bindViewA(bm);
    bmKeys = VIEW_KEYS_A;
    bmTypes = VIEW_TYPES_A;
    bmCards = VIEW_CARDS_A;
    bmData = VIEW_DATA_A;
  }
  const out = createEmptyBitmapData(nc);
  const pool = createBitsetPool(0);
  for (let i = 0;i < nc; i++) {
    const k = bmKeys[i];
    if (k < firstHi || k > lastHi) {
      pushContainer(out, k, bmTypes[i], bmCards[i], bmData[i]);
      continue;
    }
    const loS = k === firstHi ? s & 65535 : 0;
    const loE = k === lastHi ? last & 65535 : 65535;
    if (loS === 0 && loE === 65535)
      continue;
    SINGLE_RUN[0] = loS;
    SINGLE_RUN[1] = loE - loS;
    const t = bmTypes[i];
    if (t === TYPE_BITSET) {
      const bs = bmData[i];
      const newCard = bmCards[i] - bitsetClearRangeCountRemoved(bs, loS, loE);
      if (newCard > MAX_ARRAY_CARD)
        pushContainer(out, k, TYPE_BITSET, newCard, bs);
      else if (newCard > 0)
        pushContainer(out, k, TYPE_ARRAY, newCard, bitsetToArray(bs, newCard));
    } else {
      emitContainerAndNot(out, k, t, bmCards[i], bmData[i], TYPE_RUN, loE - loS + 1, SINGLE_RUN, pool);
    }
  }
  flushBitsetPool(out, pool);
  clearViewA(bm);
  replaceBitmapData(bm, out);
}
function bitmapFlipRange(bm, start, end) {
  if (start >= end || start >= UINT32_RANGE)
    return;
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e)
    return;
  if (bm.packed !== null)
    unpackBitmapData(bm);
  const last = e - 1;
  const firstHi = s >>> 16;
  const lastHi = last >>> 16;
  const nc = bm.len;
  let { keys: bmKeys, types: bmTypes, cards: bmCards, data: bmData } = bm;
  if (bm.d0 !== null) {
    bindViewA(bm);
    bmKeys = VIEW_KEYS_A;
    bmTypes = VIEW_TYPES_A;
    bmCards = VIEW_CARDS_A;
    bmData = VIEW_DATA_A;
  }
  const out = createEmptyBitmapData(nc + (lastHi - firstHi + 1));
  let i = 0;
  while (i < nc && bmKeys[i] < firstHi) {
    pushContainer(out, bmKeys[i], bmTypes[i], bmCards[i], bmData[i]);
    i++;
  }
  for (let hi = firstHi;hi <= lastHi; hi++) {
    const loS = hi === firstHi ? s & 65535 : 0;
    const loE = hi === lastHi ? last & 65535 : 65535;
    if (i < nc && bmKeys[i] === hi) {
      const t = bmTypes[i];
      const card = bmCards[i];
      const d = bmData[i];
      i++;
      SINGLE_RUN[0] = loS;
      SINGLE_RUN[1] = loE - loS;
      if (t === TYPE_ARRAY) {
        const newCard = runXorArray(SINGLE_RUN, d, card);
        if (newCard > 0 && runToArrayOrBitsetReg(SCRATCH_RUNS_U16, _runOutN, newCard)) {
          pushContainer(out, hi, _resType, _resCard, _resData);
          _resData = EMPTY_U16;
        }
      } else if (t === TYPE_BITSET) {
        const bs = d;
        const newCard = card + bitsetFlipRangeDelta(bs, loS, loE);
        if (newCard > MAX_ARRAY_CARD)
          pushContainer(out, hi, TYPE_BITSET, newCard, bs);
        else if (newCard > 0)
          pushContainer(out, hi, TYPE_ARRAY, newCard, bitsetToArray(bs, newCard));
      } else {
        const newCard = runXorRun(d, SINGLE_RUN);
        if (newCard > 0) {
          pushContainer(out, hi, TYPE_RUN, newCard, SCRATCH_RUNS_U16.slice(0, _runOutN << 1));
        }
      }
    } else if (loS === loE) {
      const a = new Uint16Array(1);
      a[0] = loS;
      pushContainer(out, hi, TYPE_ARRAY, 1, a);
    } else {
      const run = new Uint16Array(2);
      run[0] = loS;
      run[1] = loE - loS;
      pushContainer(out, hi, TYPE_RUN, loE - loS + 1, run);
    }
  }
  while (i < nc) {
    pushContainer(out, bmKeys[i], bmTypes[i], bmCards[i], bmData[i]);
    i++;
  }
  clearViewA(bm);
  replaceBitmapData(bm, out);
}
function optimizeContainerInPlace(t, card, d) {
  if (t === TYPE_ARRAY) {
    const arr = d;
    const nRuns = arrayCountRuns(arr, card);
    if (2 + (nRuns << 2) < card << 1) {
      _ipType = TYPE_RUN;
      _ipData = arrayToRuns(arr, card);
      return true;
    }
    _ipType = t;
    _ipData = d;
    return false;
  }
  if (t === TYPE_BITSET) {
    const bs = d;
    const nRuns = bitsetCountRuns(bs);
    if (2 + (nRuns << 2) < BITSET_BYTES) {
      _ipType = TYPE_RUN;
      _ipData = bitsetToRuns(bs);
      return true;
    }
    _ipType = t;
    _ipData = d;
    return false;
  }
  const runs = d;
  const nRuns = runs.length >>> 1;
  const bestNonRun = card <= MAX_ARRAY_CARD ? card << 1 : BITSET_BYTES;
  if (2 + (nRuns << 2) > bestNonRun) {
    if (card <= MAX_ARRAY_CARD) {
      _ipType = TYPE_ARRAY;
      _ipData = runToArray(runs, nRuns, card);
    } else {
      const bs = new Int32Array(BITSET_WORDS);
      runToBitset(runs, nRuns, bs);
      _ipType = TYPE_BITSET;
      _ipData = bs;
    }
    return false;
  }
  _ipType = t;
  _ipData = d;
  return true;
}
function bitmapRunOptimize(bm) {
  const len = bm.len;
  if (len === 0)
    return false;
  if (bm.packed !== null)
    unpackBitmapData(bm);
  if (bm.d0 !== null) {
    const hasRun = optimizeContainerInPlace(bm.t0, bm.c0, bm.d0);
    bm.t0 = _ipType;
    bm.d0 = _ipData;
    _ipData = EMPTY_U16;
    return hasRun;
  }
  let hasRun = false;
  for (let i = 0;i < len; i++) {
    if (optimizeContainerInPlace(bm.types[i], bm.cards[i], bm.data[i]))
      hasRun = true;
    bm.types[i] = _ipType;
    bm.data[i] = _ipData;
  }
  _ipData = EMPTY_U16;
  return hasRun;
}
function bitmapRemoveRunCompression(bm) {
  const len = bm.len;
  if (len === 0)
    return false;
  if (bm.packed !== null)
    unpackBitmapData(bm);
  const uncompress = (runs, card) => {
    const nRuns = runs.length >>> 1;
    if (card <= MAX_ARRAY_CARD)
      return [TYPE_ARRAY, runToArray(runs, nRuns, card)];
    const bs = new Int32Array(allocUninitArrayBuffer(BITSET_BYTES));
    runToBitset(runs, nRuns, bs);
    return [TYPE_BITSET, bs];
  };
  if (bm.d0 !== null) {
    if (bm.t0 !== TYPE_RUN)
      return false;
    const [nt, nd] = uncompress(bm.d0, bm.c0);
    bm.t0 = nt;
    bm.d0 = nd;
    return true;
  }
  let converted = false;
  for (let i = 0;i < len; i++) {
    if (bm.types[i] === TYPE_RUN) {
      const [nt, nd] = uncompress(bm.data[i], bm.cards[i]);
      bm.types[i] = nt;
      bm.data[i] = nd;
      converted = true;
    }
  }
  return converted;
}
function bitmapShrinkToFit(bm) {
  if (bm.packed !== null)
    return 0;
  let saved = 0;
  const len = bm.len;
  if (bm.d0 !== null) {
    if (bm.t0 === TYPE_ARRAY) {
      const arr = bm.d0;
      if (arr.length > bm.c0) {
        saved += (arr.length - bm.c0) * 2;
        bm.d0 = arr.slice(0, bm.c0);
      }
    }
    return saved;
  }
  if (len === 0 && bm.keys.length === 0 && bm.data.length > 0) {
    for (let i = 0;i < bm.data.length; i++) {
      saved += bm.data[i].byteLength;
    }
    bm.data = EMPTY_DATA;
    return saved;
  }
  if (bm.keys.length > len) {
    saved += (bm.keys.length - len) * 7;
    if (len === 0) {
      resetBitmapToEmpty(bm);
      return saved;
    }
    if (len === 1) {
      const k = bm.keys[0];
      const t = bm.types[0];
      const c = bm.cards[0];
      let d = bm.data[0];
      if (t === TYPE_ARRAY && d.length > c) {
        saved += (d.length - c) * 2;
        d = d.slice(0, c);
      }
      bm.keys = EMPTY_KEYS;
      bm.types = EMPTY_TYPES;
      bm.cards = EMPTY_CARDS;
      bm.data = EMPTY_DATA;
      bm.k0 = k;
      bm.t0 = t;
      bm.c0 = c;
      bm.d0 = d;
      return saved;
    }
    bm.keys = bm.keys.slice(0, len);
    bm.types = bm.types.slice(0, len);
    bm.cards = bm.cards.slice(0, len);
    bm.data.length = len;
  }
  for (let i = 0;i < len; i++) {
    if (bm.types[i] === TYPE_ARRAY) {
      const arr = bm.data[i];
      const card = bm.cards[i];
      if (arr.length > card) {
        saved += (arr.length - card) * 2;
        bm.data[i] = arr.slice(0, card);
      }
    }
  }
  return saved;
}
function bitmapHas(bm, val) {
  if (bm.len === 0)
    return false;
  const hi = val >>> 16;
  const lo = val & 65535;
  if (bm.d0 !== null) {
    if (bm.k0 !== hi)
      return false;
    const t = bm.t0;
    if (t === TYPE_BITSET)
      return (bm.d0[lo >>> 5] >>> (lo & 31) & 1) !== 0;
    if (t === TYPE_ARRAY)
      return arrayHas(bm.d0, bm.c0, lo);
    return runHas(bm.d0, lo);
  }
  if (bm.packed !== null) {
    const idx = findKey(bm, hi);
    if (idx < 0)
      return false;
    const bp = bm.packed;
    const h = idx << 2;
    const t = bp[h + 1];
    const off = bp[h + 3];
    const end = idx + 1 < bm.len ? bp[(idx + 1 << 2) + 3] : bp[bm.len << 2];
    if (t === TYPE_ARRAY) {
      let l = off;
      let r = end;
      while (l < r) {
        const mid = l + r >>> 1;
        const v = bp[mid];
        if (v < lo)
          l = mid + 1;
        else if (v > lo)
          r = mid;
        else
          return true;
      }
      return false;
    }
    let l = 0;
    let r = end - off >>> 1;
    while (l < r) {
      const mid = l + r >>> 1;
      const p = off + (mid << 1);
      const s = bp[p];
      const e = s + bp[p + 1];
      if (lo < s)
        r = mid;
      else if (lo > e)
        l = mid + 1;
      else
        return true;
    }
    return false;
  }
  const idx = findKey(bm, hi);
  if (idx < 0)
    return false;
  const t = bm.types[idx];
  if (t === TYPE_BITSET) {
    const bs = bm.data[idx];
    return (bs[lo >>> 5] >>> (lo & 31) & 1) !== 0;
  }
  if (t === TYPE_ARRAY) {
    return arrayHas(bm.data[idx], bm.cards[idx], lo);
  }
  return runHas(bm.data[idx], lo);
}
function bitmapMinimum(bm) {
  if (bm.len === 0)
    return UINT32_MAX;
  if (bm.d0 !== null) {
    const hi = bm.k0 << 16;
    const t = bm.t0;
    if (t === TYPE_ARRAY || t === TYPE_RUN)
      return (hi | bm.d0[0]) >>> 0;
    return (hi | bitsetMin(bm.d0)) >>> 0;
  }
  if (bm.packed !== null) {
    const bp = bm.packed;
    return (bp[0] << 16 | bp[bp[3]]) >>> 0;
  }
  const hi = bm.keys[0] << 16;
  const t = bm.types[0];
  const d = bm.data[0];
  if (t === TYPE_ARRAY || t === TYPE_RUN)
    return (hi | d[0]) >>> 0;
  return (hi | bitsetMin(d)) >>> 0;
}
function bitmapMaximum(bm) {
  const len = bm.len;
  if (len === 0)
    return 0;
  if (bm.d0 !== null) {
    const hi = bm.k0 << 16;
    const t = bm.t0;
    if (t === TYPE_ARRAY)
      return (hi | bm.d0[bm.c0 - 1]) >>> 0;
    if (t === TYPE_RUN) {
      const runs = bm.d0;
      const base = runs.length - 2;
      return (hi | runs[base] + runs[base + 1]) >>> 0;
    }
    return (hi | bitsetMax(bm.d0)) >>> 0;
  }
  const last = len - 1;
  if (bm.packed !== null) {
    const bp = bm.packed;
    const h = last << 2;
    const hi = bp[h] << 16;
    const end = bp[len << 2];
    if (bp[h + 1] === TYPE_ARRAY)
      return (hi | bp[end - 1]) >>> 0;
    return (hi | bp[end - 2] + bp[end - 1]) >>> 0;
  }
  const hi = bm.keys[last] << 16;
  const t = bm.types[last];
  const d = bm.data[last];
  if (t === TYPE_ARRAY)
    return (hi | d[bm.cards[last] - 1]) >>> 0;
  if (t === TYPE_RUN) {
    const runs = d;
    const base = runs.length - 2;
    return (hi | runs[base] + runs[base + 1]) >>> 0;
  }
  return (hi | bitsetMax(d)) >>> 0;
}
function bitmapRank(bm, val) {
  if (bm.len === 0)
    return 0;
  const hi = val >>> 16;
  const lo = val & 65535;
  if (bm.d0 !== null) {
    const k = bm.k0;
    if (k < hi)
      return bm.c0;
    if (k > hi)
      return 0;
    if (lo === 65535)
      return bm.c0;
    const t = bm.t0;
    if (t === TYPE_ARRAY)
      return arrayRank(bm.d0, bm.c0, lo);
    if (t === TYPE_BITSET)
      return bitsetRank(bm.d0, lo, bm.c0);
    return runRank(bm.d0, lo);
  }
  const len = bm.len;
  if (bm.packed !== null) {
    const bp = bm.packed;
    const endSentinel = bp[len << 2];
    let total = 0;
    for (let i = 0;i < len; i++) {
      const h = i << 2;
      const k = bp[h];
      const card = bp[h + 2] + 1;
      if (k < hi) {
        total += card;
      } else if (k === hi) {
        if (lo === 65535) {
          total += card;
        } else {
          const off = bp[h + 3];
          const end = i + 1 < len ? bp[(i + 1 << 2) + 3] : endSentinel;
          if (bp[h + 1] === TYPE_ARRAY) {
            let l = off;
            let r = end;
            while (l < r) {
              const mid = l + r >>> 1;
              if (bp[mid] <= lo)
                l = mid + 1;
              else
                r = mid;
            }
            total += l - off;
          } else {
            for (let p = off;p < end; p += 2) {
              const s = bp[p];
              const e = s + bp[p + 1];
              if (e <= lo)
                total += e - s + 1;
              else if (s <= lo) {
                total += lo - s + 1;
                break;
              } else
                break;
            }
          }
        }
        break;
      } else {
        break;
      }
    }
    return total;
  }
  const keys = bm.keys;
  const cards = bm.cards;
  let total = 0;
  for (let i = 0;i < len; i++) {
    const k = keys[i];
    if (k < hi) {
      total += cards[i];
    } else if (k === hi) {
      if (lo === 65535) {
        total += cards[i];
      } else {
        const t = bm.types[i];
        if (t === TYPE_ARRAY)
          total += arrayRank(bm.data[i], cards[i], lo);
        else if (t === TYPE_BITSET)
          total += bitsetRank(bm.data[i], lo, cards[i]);
        else
          total += runRank(bm.data[i], lo);
      }
      break;
    } else {
      break;
    }
  }
  return total;
}
function bitmapSelect(bm, rank) {
  if (bm.len === 0)
    return;
  if (bm.d0 !== null) {
    if (rank >= bm.c0)
      return;
    const hi = bm.k0 << 16;
    const t = bm.t0;
    const lo = t === TYPE_ARRAY ? bm.d0[rank] : t === TYPE_BITSET ? bitsetSelect(bm.d0, rank, bm.c0) : runSelect(bm.d0, rank);
    return (hi | lo) >>> 0;
  }
  let rem = rank;
  const len = bm.len;
  if (bm.packed !== null) {
    const bp = bm.packed;
    const endSentinel = bp[len << 2];
    for (let i = 0;i < len; i++) {
      const h = i << 2;
      const card = bp[h + 2] + 1;
      if (rem < card) {
        const hi = bp[h] << 16;
        const off = bp[h + 3];
        if (bp[h + 1] === TYPE_ARRAY)
          return (hi | bp[off + rem]) >>> 0;
        const end = i + 1 < len ? bp[(i + 1 << 2) + 3] : endSentinel;
        for (let p = off;p < end; p += 2) {
          const rlen = bp[p + 1] + 1;
          if (rem < rlen)
            return (hi | bp[p] + rem) >>> 0;
          rem -= rlen;
        }
        return;
      }
      rem -= card;
    }
    return;
  }
  const keys = bm.keys;
  const cards = bm.cards;
  for (let i = 0;i < len; i++) {
    const card = cards[i];
    if (rem < card) {
      const hi = keys[i] << 16;
      const t = bm.types[i];
      let lo;
      if (t === TYPE_ARRAY)
        lo = bm.data[i][rem];
      else if (t === TYPE_BITSET)
        lo = bitsetSelect(bm.data[i], rem, card);
      else
        lo = runSelect(bm.data[i], rem);
      return (hi | lo) >>> 0;
    }
    rem -= card;
  }
  return;
}
function bitmapHasRange(bm, start, end) {
  if (!(start >= 0 && end <= UINT32_RANGE && start < end) || bm.len === 0)
    return false;
  const last = end - 1;
  const firstHi = start >>> 16;
  const lastHi = last >>> 16;
  let idx = findKey(bm, firstHi);
  if (idx < 0)
    return false;
  const nc = bm.len;
  let { keys: bmKeys, types: bmTypes, cards: bmCards, data: bmData } = bm;
  if (bm.d0 !== null || bm.packed !== null) {
    bindViewA(bm);
    bmKeys = VIEW_KEYS_A;
    bmTypes = VIEW_TYPES_A;
    bmCards = VIEW_CARDS_A;
    bmData = VIEW_DATA_A;
  }
  let ok = true;
  for (let hi = firstHi;hi <= lastHi; hi++) {
    if (idx >= nc || bmKeys[idx] !== hi) {
      ok = false;
      break;
    }
    const loS = hi === firstHi ? start & 65535 : 0;
    const loE = hi === lastHi ? last & 65535 : 65535;
    const card = bmCards[idx];
    if (loS === 0 && loE === 65535) {
      if (card !== 65536) {
        ok = false;
        break;
      }
    } else if (card < loE - loS + 1) {
      ok = false;
      break;
    } else if (card < 65536) {
      const t = bmTypes[idx];
      if (t === TYPE_ARRAY) {
        if (!arrayHasRange(bmData[idx], card, loS, loE)) {
          ok = false;
          break;
        }
      } else if (t === TYPE_BITSET) {
        if (!bitsetHasRange(bmData[idx], loS, loE)) {
          ok = false;
          break;
        }
      } else {
        if (!runHasRange(bmData[idx], loS, loE)) {
          ok = false;
          break;
        }
      }
    }
    idx++;
  }
  clearViewA(bm);
  return ok;
}
function bitmapIntersectsWithRange(bm, start, end) {
  if (!(start < end && end > 0 && start < UINT32_RANGE) || bm.len === 0)
    return false;
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e)
    return false;
  const last = e - 1;
  const firstHi = s >>> 16;
  const lastHi = last >>> 16;
  const nc = bm.len;
  const startIdx = lowerBoundKey(bm, firstHi);
  let { keys: bmKeys, types: bmTypes, cards: bmCards, data: bmData } = bm;
  if (bm.d0 !== null || bm.packed !== null) {
    bindViewA(bm);
    bmKeys = VIEW_KEYS_A;
    bmTypes = VIEW_TYPES_A;
    bmCards = VIEW_CARDS_A;
    bmData = VIEW_DATA_A;
  }
  let hit = false;
  for (let idx = startIdx;idx < nc; idx++) {
    const hi = bmKeys[idx];
    if (hi > lastHi)
      break;
    if (hi > firstHi && hi < lastHi) {
      hit = true;
      break;
    }
    const loS = hi === firstHi ? s & 65535 : 0;
    const loE = hi === lastHi ? last & 65535 : 65535;
    if (loS === 0 && loE === 65535) {
      hit = true;
      break;
    }
    const t = bmTypes[idx];
    if (t === TYPE_ARRAY) {
      if (arrayIntersectsRange(bmData[idx], bmCards[idx], loS, loE)) {
        hit = true;
        break;
      }
    } else if (t === TYPE_BITSET) {
      if (bitsetIntersectsRange(bmData[idx], loS, loE)) {
        hit = true;
        break;
      }
    } else {
      if (runIntersectsRange(bmData[idx], loS, loE)) {
        hit = true;
        break;
      }
    }
  }
  clearViewA(bm);
  return hit;
}
function bitmapRangeCardinality(bm, start, end) {
  if (!(start < end && end > 0 && start < UINT32_RANGE) || bm.len === 0)
    return 0;
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e)
    return 0;
  const last = e - 1;
  const firstHi = s >>> 16;
  const lastHi = last >>> 16;
  const nc = bm.len;
  const startIdx = lowerBoundKey(bm, firstHi);
  let { keys: bmKeys, types: bmTypes, cards: bmCards, data: bmData } = bm;
  if (bm.d0 !== null || bm.packed !== null) {
    bindViewA(bm);
    bmKeys = VIEW_KEYS_A;
    bmTypes = VIEW_TYPES_A;
    bmCards = VIEW_CARDS_A;
    bmData = VIEW_DATA_A;
  }
  let total = 0;
  for (let idx = startIdx;idx < nc; idx++) {
    const hi = bmKeys[idx];
    if (hi > lastHi)
      break;
    const loS = hi === firstHi ? s & 65535 : 0;
    const loE = hi === lastHi ? last & 65535 : 65535;
    if (loS === 0 && loE === 65535) {
      total += bmCards[idx];
    } else {
      const t = bmTypes[idx];
      if (t === TYPE_ARRAY) {
        total += arrayRangeCardinality(bmData[idx], bmCards[idx], loS, loE);
      } else if (t === TYPE_BITSET) {
        total += bitsetCountRange(bmData[idx], loS, loE);
      } else {
        total += runRangeCardinality(bmData[idx], loS, loE);
      }
    }
  }
  clearViewA(bm);
  return total;
}
function bitmapIntersects(a, b) {
  const na = a.len;
  const nb = b.len;
  if (na === 0 || nb === 0)
    return false;
  let { keys: kaArr, types: taArr, cards: caArr, data: daArr } = a;
  if (a.d0 !== null || a.packed !== null) {
    bindViewA(a);
    kaArr = VIEW_KEYS_A;
    taArr = VIEW_TYPES_A;
    caArr = VIEW_CARDS_A;
    daArr = VIEW_DATA_A;
  }
  let { keys: kbArr, types: tbArr, cards: cbArr, data: dbArr } = b;
  if (b.d0 !== null || b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B;
    tbArr = VIEW_TYPES_B;
    cbArr = VIEW_CARDS_B;
    dbArr = VIEW_DATA_B;
  }
  let ia = 0;
  let ib = 0;
  let hit = false;
  while (ia < na && ib < nb) {
    const ka = kaArr[ia];
    const kb = kbArr[ib];
    if (ka < kb)
      ia++;
    else if (kb < ka)
      ib++;
    else {
      if (opContainerIntersects(taArr[ia], caArr[ia], daArr[ia], tbArr[ib], cbArr[ib], dbArr[ib])) {
        hit = true;
        break;
      }
      ia++;
      ib++;
    }
  }
  clearViewA(a);
  clearViewB(b);
  return hit;
}
function bitmapIsEqual(a, b) {
  if (a === b)
    return true;
  const na = a.len;
  if (na !== b.len)
    return false;
  if (na === 0)
    return true;
  if (a.size >= 0 && b.size >= 0 && a.size !== b.size)
    return false;
  if (na === 1) {
    const ka = a.d0 !== null ? a.k0 : a.keys[0];
    const kb = b.d0 !== null ? b.k0 : b.keys[0];
    if (ka !== kb)
      return false;
    const ca = a.d0 !== null ? a.c0 : a.cards[0];
    const cb = b.d0 !== null ? b.c0 : b.cards[0];
    if (ca !== cb)
      return false;
    return opContainerEquals(a.d0 !== null ? a.t0 : a.types[0], ca, a.d0 !== null ? a.d0 : a.data[0], b.d0 !== null ? b.t0 : b.types[0], cb, b.d0 !== null ? b.d0 : b.data[0]);
  }
  let { keys: kaArr, types: taArr, cards: caArr, data: daArr } = a;
  if (a.packed !== null) {
    bindViewA(a);
    kaArr = VIEW_KEYS_A;
    taArr = VIEW_TYPES_A;
    caArr = VIEW_CARDS_A;
    daArr = VIEW_DATA_A;
  }
  let { keys: kbArr, types: tbArr, cards: cbArr, data: dbArr } = b;
  if (b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B;
    tbArr = VIEW_TYPES_B;
    cbArr = VIEW_CARDS_B;
    dbArr = VIEW_DATA_B;
  }
  let eq = true;
  for (let i = 0;i < na; i++) {
    if (kaArr[i] !== kbArr[i] || caArr[i] !== cbArr[i]) {
      eq = false;
      break;
    }
  }
  if (eq) {
    for (let i = 0;i < na; i++) {
      if (!opContainerEquals(taArr[i], caArr[i], daArr[i], tbArr[i], cbArr[i], dbArr[i])) {
        eq = false;
        break;
      }
    }
  }
  clearViewA(a);
  clearViewB(b);
  return eq;
}
function bitmapIsSubset(a, b) {
  if (a === b)
    return true;
  const na = a.len;
  const nb = b.len;
  if (na > nb)
    return false;
  if (na === 0)
    return true;
  if (a.size >= 0 && b.size >= 0 && a.size > b.size)
    return false;
  let { keys: kaArr, types: taArr, cards: caArr, data: daArr } = a;
  if (a.d0 !== null || a.packed !== null) {
    bindViewA(a);
    kaArr = VIEW_KEYS_A;
    taArr = VIEW_TYPES_A;
    caArr = VIEW_CARDS_A;
    daArr = VIEW_DATA_A;
  }
  let { keys: kbArr, types: tbArr, cards: cbArr, data: dbArr } = b;
  if (b.d0 !== null || b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B;
    tbArr = VIEW_TYPES_B;
    cbArr = VIEW_CARDS_B;
    dbArr = VIEW_DATA_B;
  }
  let ia = 0;
  let ib = 0;
  let ok = true;
  while (ia < na) {
    if (ib >= nb) {
      ok = false;
      break;
    }
    const ka = kaArr[ia];
    const kb = kbArr[ib];
    if (ka < kb) {
      ok = false;
      break;
    }
    if (kb < ka) {
      ib++;
    } else {
      if (!opContainerIsSubset(taArr[ia], caArr[ia], daArr[ia], tbArr[ib], cbArr[ib], dbArr[ib])) {
        ok = false;
        break;
      }
      ia++;
      ib++;
    }
  }
  clearViewA(a);
  clearViewB(b);
  return ok;
}
function bitmapAndCard(a, b) {
  const na = a.len;
  const nb = b.len;
  if (na === 0 || nb === 0)
    return 0;
  let { keys: kaArr, types: taArr, cards: caArr, data: daArr } = a;
  if (a.d0 !== null || a.packed !== null) {
    bindViewA(a);
    kaArr = VIEW_KEYS_A;
    taArr = VIEW_TYPES_A;
    caArr = VIEW_CARDS_A;
    daArr = VIEW_DATA_A;
  }
  let { keys: kbArr, types: tbArr, cards: cbArr, data: dbArr } = b;
  if (b.d0 !== null || b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B;
    tbArr = VIEW_TYPES_B;
    cbArr = VIEW_CARDS_B;
    dbArr = VIEW_DATA_B;
  }
  let ia = 0;
  let ib = 0;
  let total = 0;
  while (ia < na && ib < nb) {
    const ka = kaArr[ia];
    const kb = kbArr[ib];
    if (ka < kb)
      ia++;
    else if (kb < ka)
      ib++;
    else {
      total += opContainerAndCard(taArr[ia], caArr[ia], daArr[ia], tbArr[ib], cbArr[ib], dbArr[ib]);
      ia++;
      ib++;
    }
  }
  clearViewA(a);
  clearViewB(b);
  return total;
}
function bitmapOrCard(a, b) {
  return bitmapGetSize(a) + bitmapGetSize(b) - bitmapAndCard(a, b);
}
function bitmapAndNotCard(a, b) {
  return bitmapGetSize(a) - bitmapAndCard(a, b);
}
function bitmapXorCard(a, b) {
  return bitmapGetSize(a) + bitmapGetSize(b) - 2 * bitmapAndCard(a, b);
}
function bitmapJaccardIndex(a, b) {
  const sa = bitmapGetSize(a);
  const sb = bitmapGetSize(b);
  if (sa === 0 && sb === 0)
    return Number.NaN;
  const inter = bitmapAndCard(a, b);
  return inter / (sa + sb - inter);
}
function bitmapStatistics(bm, isFrozen = false) {
  const nc = bm.len;
  let arrayContainers = 0;
  let runContainers = 0;
  let bitsetContainers = 0;
  let valuesInArrayContainers = 0;
  let valuesInRunContainers = 0;
  let valuesInBitsetContainers = 0;
  let bytesInArrayContainers = 0;
  let bytesInRunContainers = 0;
  let bytesInBitsetContainers = 0;
  let totalSize = 0;
  if (bm.packed !== null) {
    const bp = bm.packed;
    const endSentinel = bp[nc << 2];
    for (let i = 0;i < nc; i++) {
      const h = i << 2;
      const t = bp[h + 1];
      const card = bp[h + 2] + 1;
      totalSize += card;
      if (t === TYPE_ARRAY) {
        arrayContainers++;
        valuesInArrayContainers += card;
        bytesInArrayContainers += card * 2;
      } else {
        const off = bp[h + 3];
        const end = i + 1 < nc ? bp[(i + 1 << 2) + 3] : endSentinel;
        const nRuns = end - off >>> 1;
        runContainers++;
        valuesInRunContainers += card;
        bytesInRunContainers += 2 + nRuns * 4;
      }
    }
  } else {
    let { types: bmTypes, cards: bmCards, data: bmData } = bm;
    if (bm.d0 !== null) {
      bindViewA(bm);
      bmTypes = VIEW_TYPES_A;
      bmCards = VIEW_CARDS_A;
      bmData = VIEW_DATA_A;
    }
    for (let i = 0;i < nc; i++) {
      const t = bmTypes[i];
      const card = bmCards[i];
      totalSize += card;
      if (t === TYPE_ARRAY) {
        arrayContainers++;
        valuesInArrayContainers += card;
        bytesInArrayContainers += card * 2;
      } else if (t === TYPE_BITSET) {
        bitsetContainers++;
        valuesInBitsetContainers += card;
        bytesInBitsetContainers += BITSET_BYTES;
      } else {
        const nRuns = bmData[i].length >>> 1;
        runContainers++;
        valuesInRunContainers += card;
        bytesInRunContainers += 2 + nRuns * 4;
      }
    }
    clearViewA(bm);
  }
  return {
    containers: nc,
    arrayContainers,
    runContainers,
    bitsetContainers,
    valuesInArrayContainers: valuesInArrayContainers >>> 0,
    valuesInRunContainers: valuesInRunContainers >>> 0,
    valuesInBitsetContainers: valuesInBitsetContainers >>> 0,
    bytesInArrayContainers,
    bytesInRunContainers,
    bytesInBitsetContainers,
    maxValue: bitmapMaximum(bm),
    minValue: bitmapMinimum(bm),
    size: totalSize,
    isFrozen: Boolean(isFrozen)
  };
}
function bitmapRangeUint32(bm, offset, limit, out) {
  const maxWrite = limit < out.length ? limit : out.length;
  if (maxWrite <= 0 || offset >= UINT32_RANGE || bm.len === 0)
    return 0;
  const nc = bm.len;
  let { keys: bmKeys, types: bmTypes, cards: bmCards, data: bmData } = bm;
  if (bm.d0 !== null || bm.packed !== null) {
    bindViewA(bm);
    bmKeys = VIEW_KEYS_A;
    bmTypes = VIEW_TYPES_A;
    bmCards = VIEW_CARDS_A;
    bmData = VIEW_DATA_A;
  }
  let skip = offset > 0 ? offset : 0;
  let startCi = 0;
  while (startCi < nc) {
    const card = bmCards[startCi];
    if (skip >= card) {
      skip -= card;
      startCi++;
    } else {
      break;
    }
  }
  if (startCi >= nc) {
    clearViewA(bm);
    return 0;
  }
  let written = 0;
  for (let ci = startCi;ci < nc && written < maxWrite; ci++) {
    const hi = bmKeys[ci] << 16;
    const t = bmTypes[ci];
    const card = bmCards[ci];
    if (t === TYPE_ARRAY) {
      const arr = bmData[ci];
      const avail = card - skip;
      const need = maxWrite - written;
      const take = avail < need ? avail : need;
      for (let j = 0;j < take; j++) {
        out[written++] = (hi | arr[skip + j]) >>> 0;
      }
      skip = 0;
    } else if (t === TYPE_RUN) {
      const runs = bmData[ci];
      const nr = runs.length >>> 1;
      for (let ri = 0;ri < nr && written < maxWrite; ri++) {
        let s = runs[ri << 1];
        const rlen = runs[(ri << 1) + 1] + 1;
        if (skip >= rlen) {
          skip -= rlen;
          continue;
        }
        s += skip;
        const avail = rlen - skip;
        const need = maxWrite - written;
        const take = avail < need ? avail : need;
        skip = 0;
        for (let j = 0;j < take; j++) {
          out[written++] = (hi | s + j) >>> 0;
        }
      }
    } else {
      const bs = bmData[ci];
      for (let w = 0;w < 2048 && written < maxWrite; w++) {
        let word = bs[w];
        if (word === 0)
          continue;
        if (skip > 0) {
          const c = pop32(word);
          if (skip >= c) {
            skip -= c;
            continue;
          }
          while (skip > 0) {
            word &= word - 1;
            skip--;
          }
        }
        const baseHi = hi | w << 5;
        while (word !== 0 && written < maxWrite) {
          const lowBit = word & -word;
          out[written++] = (baseHi | 31 - Math.clz32(lowBit)) >>> 0;
          word ^= lowBit;
        }
      }
    }
  }
  clearViewA(bm);
  return written;
}
function bitmapToUint32Array(bm, maxLen) {
  const total = bitmapGetSize(bm);
  const count = maxLen === undefined || maxLen >= total ? total : maxLen <= 0 ? 0 : Math.floor(maxLen);
  const out = new Uint32Array(count);
  if (count > 0)
    bitmapRangeUint32(bm, 0, count, out);
  return out;
}
function bitmapToUint32Reversed(bm, out, maxLen, skipFromEnd = 0) {
  const cap = maxLen === undefined ? out.length : maxLen < out.length ? maxLen : out.length;
  if (cap <= 0 || skipFromEnd >= UINT32_RANGE || bm.len === 0)
    return 0;
  const nc = bm.len;
  let { keys: bmKeys, types: bmTypes, cards: bmCards, data: bmData } = bm;
  if (bm.d0 !== null || bm.packed !== null) {
    bindViewA(bm);
    bmKeys = VIEW_KEYS_A;
    bmTypes = VIEW_TYPES_A;
    bmCards = VIEW_CARDS_A;
    bmData = VIEW_DATA_A;
  }
  let skip = skipFromEnd > 0 ? skipFromEnd : 0;
  let startCi = nc - 1;
  while (startCi >= 0) {
    const card = bmCards[startCi];
    if (skip >= card) {
      skip -= card;
      startCi--;
    } else {
      break;
    }
  }
  if (startCi < 0) {
    clearViewA(bm);
    return 0;
  }
  let written = 0;
  for (let ci = startCi;ci >= 0 && written < cap; ci--) {
    const hi = bmKeys[ci] << 16;
    const t = bmTypes[ci];
    const card = bmCards[ci];
    if (t === TYPE_ARRAY) {
      const arr = bmData[ci];
      const avail = card - skip;
      const need = cap - written;
      const take = avail < need ? avail : need;
      let idx = card - 1 - skip;
      skip = 0;
      for (let j = 0;j < take; j++) {
        out[written++] = (hi | arr[idx--]) >>> 0;
      }
    } else if (t === TYPE_RUN) {
      const runs = bmData[ci];
      const nr = runs.length >>> 1;
      for (let ri = nr - 1;ri >= 0 && written < cap; ri--) {
        const s = runs[ri << 1];
        const lm1 = runs[(ri << 1) + 1];
        const rlen = lm1 + 1;
        if (skip >= rlen) {
          skip -= rlen;
          continue;
        }
        const curVal = s + lm1 - skip;
        const avail = rlen - skip;
        const need = cap - written;
        const take = avail < need ? avail : need;
        skip = 0;
        for (let j = 0;j < take; j++) {
          out[written++] = (hi | curVal - j) >>> 0;
        }
      }
    } else {
      const bs = bmData[ci];
      for (let w = 2047;w >= 0 && written < cap; w--) {
        let word = bs[w];
        if (word === 0)
          continue;
        if (skip > 0) {
          const c = pop32(word);
          if (skip >= c) {
            skip -= c;
            continue;
          }
          while (skip > 0) {
            const bit = 31 - Math.clz32(word);
            word ^= 1 << bit;
            skip--;
          }
        }
        const baseHi = hi | w << 5;
        while (word !== 0 && written < cap) {
          const bit = 31 - Math.clz32(word);
          out[written++] = (baseHi | bit) >>> 0;
          word ^= 1 << bit;
        }
      }
    }
  }
  clearViewA(bm);
  return written;
}
function bitmapCreateChunkState(bm, reverse = false) {
  const numC = bm.len;
  return {
    done: numC === 0,
    numC,
    ci: reverse ? numC - 1 : 0,
    cLoaded: false,
    type: 0,
    hi: 0,
    cnt: 0,
    off: 0,
    sub: 0,
    runOff: 0,
    word: 0,
    wordLoaded: false
  };
}
function bitmapReadChunk(bm, state, out, reverse = false) {
  if (state.done)
    return 0;
  const cap = out.length;
  if (cap === 0)
    return 0;
  let written = 0;
  const numC = state.numC;
  const inline = bm.d0 !== null;
  const packed = bm.packed;
  if (!reverse) {
    while (written < cap) {
      if (!state.cLoaded) {
        if (state.ci >= numC) {
          state.done = true;
          break;
        }
        const ci = state.ci;
        if (packed !== null) {
          const h = ci << 2;
          const t = packed[h + 1];
          const off = packed[h + 3];
          const end = ci + 1 < numC ? packed[(ci + 1 << 2) + 3] : packed[numC << 2];
          state.type = t;
          state.hi = packed[h] << 16;
          state.off = off;
          state.cnt = t === TYPE_RUN ? end - off >>> 1 : packed[h + 2] + 1;
        } else {
          const t = inline ? bm.t0 : bm.types[ci];
          state.type = t;
          state.hi = (inline ? bm.k0 : bm.keys[ci]) << 16;
          state.off = 0;
          state.cnt = t === TYPE_RUN ? (inline ? bm.d0 : bm.data[ci]).length >>> 1 : inline ? bm.c0 : bm.cards[ci];
        }
        state.sub = 0;
        state.runOff = 0;
        state.word = 0;
        state.wordLoaded = false;
        state.cLoaded = true;
      }
      const ci = state.ci;
      const hi = state.hi;
      const t = state.type;
      const off = state.off;
      const d = packed !== null ? packed : inline ? bm.d0 : bm.data[ci];
      if (t === TYPE_ARRAY) {
        const arr = d;
        const card = state.cnt;
        let idx = state.sub;
        const avail = card - idx;
        const need = cap - written;
        const take = avail < need ? avail : need;
        const base = off + idx;
        for (let j = 0;j < take; j++) {
          out[written++] = (hi | arr[base + j]) >>> 0;
        }
        idx += take;
        if (idx >= card) {
          state.ci++;
          state.cLoaded = false;
        } else {
          state.sub = idx;
        }
      } else if (t === TYPE_RUN) {
        const runs = d;
        const nRuns = state.cnt;
        let ri = state.sub;
        let runOff = state.runOff;
        while (ri < nRuns && written < cap) {
          const p = off + (ri << 1);
          const s = runs[p];
          const rlen = runs[p + 1] + 1;
          const avail = rlen - runOff;
          const need = cap - written;
          const take = avail < need ? avail : need;
          const startVal = s + runOff;
          for (let j = 0;j < take; j++) {
            out[written++] = (hi | startVal + j) >>> 0;
          }
          runOff += take;
          if (runOff >= rlen) {
            ri++;
            runOff = 0;
          }
        }
        if (ri >= nRuns) {
          state.ci++;
          state.cLoaded = false;
        } else {
          state.sub = ri;
          state.runOff = runOff;
        }
      } else {
        const bs = d;
        let w = state.sub;
        let word = state.wordLoaded ? state.word : 0;
        let wordLoaded = state.wordLoaded;
        while (w < 2048 && written < cap) {
          if (!wordLoaded) {
            word = bs[w];
            if (word === 0) {
              w++;
              continue;
            }
            wordLoaded = true;
          }
          const baseHi = hi | w << 5;
          while (word !== 0 && written < cap) {
            const lowBit = word & -word;
            out[written++] = (baseHi | 31 - Math.clz32(lowBit)) >>> 0;
            word ^= lowBit;
          }
          if (word === 0) {
            w++;
            wordLoaded = false;
          }
        }
        if (w >= 2048) {
          state.ci++;
          state.cLoaded = false;
        } else {
          state.sub = w;
          state.word = word;
          state.wordLoaded = wordLoaded;
        }
      }
    }
  } else {
    while (written < cap) {
      if (!state.cLoaded) {
        if (state.ci < 0) {
          state.done = true;
          break;
        }
        const ci = state.ci;
        if (packed !== null) {
          const h = ci << 2;
          const t = packed[h + 1];
          const off = packed[h + 3];
          const end = ci + 1 < numC ? packed[(ci + 1 << 2) + 3] : packed[numC << 2];
          state.type = t;
          state.hi = packed[h] << 16;
          state.off = off;
          if (t === TYPE_ARRAY) {
            const card = packed[h + 2] + 1;
            state.cnt = card;
            state.sub = card - 1;
          } else {
            const nr = end - off >>> 1;
            state.cnt = nr;
            state.sub = nr - 1;
          }
        } else {
          const t = inline ? bm.t0 : bm.types[ci];
          state.type = t;
          state.hi = (inline ? bm.k0 : bm.keys[ci]) << 16;
          state.off = 0;
          if (t === TYPE_ARRAY) {
            const card = inline ? bm.c0 : bm.cards[ci];
            state.cnt = card;
            state.sub = card - 1;
          } else if (t === TYPE_RUN) {
            const nr = (inline ? bm.d0 : bm.data[ci]).length >>> 1;
            state.cnt = nr;
            state.sub = nr - 1;
          } else {
            state.cnt = inline ? bm.c0 : bm.cards[ci];
            state.sub = 2047;
          }
        }
        state.runOff = 0;
        state.word = 0;
        state.wordLoaded = false;
        state.cLoaded = true;
      }
      const ci = state.ci;
      const hi = state.hi;
      const t = state.type;
      const off = state.off;
      const d = packed !== null ? packed : inline ? bm.d0 : bm.data[ci];
      if (t === TYPE_ARRAY) {
        const arr = d;
        let idx = state.sub;
        const avail = idx + 1;
        const need = cap - written;
        const take = avail < need ? avail : need;
        for (let j = 0;j < take; j++) {
          out[written++] = (hi | arr[off + idx--]) >>> 0;
        }
        if (idx < 0) {
          state.ci--;
          state.cLoaded = false;
        } else {
          state.sub = idx;
        }
      } else if (t === TYPE_RUN) {
        const runs = d;
        let ri = state.sub;
        let runOff = state.runOff;
        while (ri >= 0 && written < cap) {
          const p = off + (ri << 1);
          const s = runs[p];
          const lm1 = runs[p + 1];
          const rlen = lm1 + 1;
          const avail = rlen - runOff;
          const need = cap - written;
          const take = avail < need ? avail : need;
          const curVal = s + lm1 - runOff;
          for (let j = 0;j < take; j++) {
            out[written++] = (hi | curVal - j) >>> 0;
          }
          runOff += take;
          if (runOff >= rlen) {
            ri--;
            runOff = 0;
          }
        }
        if (ri < 0) {
          state.ci--;
          state.cLoaded = false;
        } else {
          state.sub = ri;
          state.runOff = runOff;
        }
      } else {
        const bs = d;
        let w = state.sub;
        let word = state.wordLoaded ? state.word : 0;
        let wordLoaded = state.wordLoaded;
        while (w >= 0 && written < cap) {
          if (!wordLoaded) {
            word = bs[w];
            if (word === 0) {
              w--;
              continue;
            }
            wordLoaded = true;
          }
          const baseHi = hi | w << 5;
          while (word !== 0 && written < cap) {
            const bit = 31 - Math.clz32(word);
            out[written++] = (baseHi | bit) >>> 0;
            word ^= 1 << bit;
          }
          if (word === 0) {
            w--;
            wordLoaded = false;
          }
        }
        if (w < 0) {
          state.ci--;
          state.cLoaded = false;
        } else {
          state.sub = w;
          state.word = word;
          state.wordLoaded = wordLoaded;
        }
      }
    }
  }
  return written;
}
function validateContainer(type, card, data) {
  if (type === TYPE_ARRAY) {
    if (card < 1 || card > MAX_ARRAY_CARD)
      return false;
    const arr = data;
    if (arr.length < card)
      return false;
    let prev = arr[0];
    for (let j = 1;j < card; j++) {
      const v = arr[j];
      if (v <= prev)
        return false;
      prev = v;
    }
    return true;
  }
  if (type === TYPE_BITSET) {
    if (card <= MAX_ARRAY_CARD || card > 65536)
      return false;
    const bs = data;
    if (bs.length !== BITSET_WORDS)
      return false;
    return bitsetPopcnt(bs) === card;
  }
  if (type === TYPE_RUN) {
    if (card < 1 || card > 65536)
      return false;
    const runs = data;
    const rlen = runs.length;
    if (rlen < 2 || (rlen & 1) !== 0)
      return false;
    const nRuns = rlen >>> 1;
    let sumCard = 0;
    let prevEnd = -2;
    for (let r = 0;r < nRuns; r++) {
      const s = runs[r << 1];
      const lm1 = runs[(r << 1) + 1];
      const e = s + lm1;
      if (e > 65535)
        return false;
      if (r > 0 && s <= prevEnd + 1)
        return false;
      prevEnd = e;
      sumCard += lm1 + 1;
    }
    return sumCard === card;
  }
  return false;
}
function bitmapValidate(bm) {
  const nc = bm.len;
  if (nc === 0) {
    return bm.size <= 0;
  }
  if (bm.d0 !== null) {
    if (nc !== 1)
      return false;
    if (bm.size >= 0 && bm.size !== bm.c0)
      return false;
    return validateContainer(bm.t0, bm.c0, bm.d0);
  }
  const bp = bm.packed;
  if (bp !== null) {
    if (nc < 2)
      return false;
    let prevKey = -1;
    let totalCard = 0;
    for (let i = 0;i < nc; i++) {
      const h = i << 2;
      const key = bp[h];
      if (key <= prevKey)
        return false;
      prevKey = key;
      const t = bp[h + 1];
      const card = bp[h + 2] + 1;
      const off = bp[h + 3];
      const end = i + 1 < nc ? bp[(i + 1 << 2) + 3] : bp[nc << 2];
      totalCard += card;
      if (t === TYPE_ARRAY) {
        if (card < 1 || card > MAX_ARRAY_CARD || end - off !== card)
          return false;
        let prev = bp[off];
        for (let p = off + 1;p < end; p++) {
          const v = bp[p];
          if (v <= prev)
            return false;
          prev = v;
        }
      } else if (t === TYPE_RUN) {
        const span = end - off;
        if (span < 2 || (span & 1) !== 0)
          return false;
        let sumCard = 0;
        let prevEnd = -2;
        for (let p = off;p < end; p += 2) {
          const s = bp[p];
          const lm1 = bp[p + 1];
          const e = s + lm1;
          if (e > 65535)
            return false;
          if (p > off && s <= prevEnd + 1)
            return false;
          prevEnd = e;
          sumCard += lm1 + 1;
        }
        if (sumCard !== card)
          return false;
      } else {
        return false;
      }
    }
    return bm.size < 0 || totalCard === bm.size;
  }
  const keys = bm.keys;
  const types = bm.types;
  const cards = bm.cards;
  const data = bm.data;
  let prevKey = -1;
  let totalCard = 0;
  for (let i = 0;i < nc; i++) {
    const key = keys[i];
    if (key <= prevKey)
      return false;
    prevKey = key;
    const card = cards[i];
    totalCard += card;
    if (!validateContainer(types[i], card, data[i]))
      return false;
  }
  return bm.size < 0 || totalCard === bm.size;
}

// ts/src/codecs.ts
var EMPTY_PORTABLE = new Uint8Array([58, 48, 0, 0, 0, 0, 0, 0]);
var EMPTY_FROZEN_CROARING = new Uint8Array([198, 53, 0, 0]);
var DESER_OFFSETS = new Uint32Array(65536);
var DESER_NRUNS = new Uint16Array(65536);
function readU16(b, off) {
  return b[off] | b[off + 1] << 8;
}
function readI32(b, off) {
  return b[off] | b[off + 1] << 8 | b[off + 2] << 16 | b[off + 3] << 24;
}
function readU32(b, off) {
  return (b[off] | b[off + 1] << 8 | b[off + 2] << 16 | b[off + 3] << 24) >>> 0;
}
function writeU16(b, off, val) {
  b[off] = val & 255;
  b[off + 1] = val >>> 8 & 255;
}
function writeU32(b, off, val) {
  b[off] = val & 255;
  b[off + 1] = val >>> 8 & 255;
  b[off + 2] = val >>> 16 & 255;
  b[off + 3] = val >>> 24 & 255;
}
function prepareSerializeOut(reqBytes, outBuf, aligned) {
  if (outBuf !== undefined) {
    if (!isValidSerializeOutputBuffer(outBuf)) {
      throw new Error("RoaringBitmap32 serialization buffer argument was invalid");
    }
    if (outBuf.byteLength < reqBytes) {
      throw new Error("RoaringBitmap32 serialization buffer is too small");
    }
    return {
      destU8: toUint8Array(outBuf),
      result: wrapOutputSlice(outBuf, reqBytes)
    };
  }
  const result = allocOutputBuffer(reqBytes, aligned);
  return { destU8: toUint8Array(result), result };
}
function getPortableSizeInBytes(bm) {
  const nc = bm.len;
  if (nc === 0)
    return 8;
  if (bm.d0 !== null) {
    const t = bm.t0;
    if (t === TYPE_ARRAY)
      return 16 + (bm.c0 << 1);
    if (t === TYPE_BITSET)
      return 16 + BITSET_BYTES;
    return 11 + (bm.d0.length << 1);
  }
  if (bm.packed !== null) {
    const bp = bm.packed;
    const endSentinel = bp[nc << 2];
    let hasRun = false;
    let payloadBytes = 0;
    for (let i = 0;i < nc; i++) {
      const h = i << 2;
      if (bp[h + 1] === TYPE_ARRAY) {
        payloadBytes += bp[h + 2] + 1 << 1;
      } else {
        hasRun = true;
        const off = bp[h + 3];
        const end = i + 1 < nc ? bp[(i + 1 << 2) + 3] : endSentinel;
        payloadBytes += 2 + (end - off << 1);
      }
    }
    const headerBytes = hasRun ? 4 + (nc + 7 >> 3) + 4 * nc + (nc >= NO_OFFSET_THRESHOLD ? 4 * nc : 0) : 8 + 8 * nc;
    return headerBytes + payloadBytes;
  }
  let hasRun = false;
  let payloadBytes = 0;
  const types = bm.types;
  const cards = bm.cards;
  const data = bm.data;
  for (let i = 0;i < nc; i++) {
    const t = types[i];
    if (t === TYPE_ARRAY) {
      payloadBytes += cards[i] * 2;
    } else if (t === TYPE_BITSET) {
      payloadBytes += BITSET_BYTES;
    } else {
      hasRun = true;
      payloadBytes += 2 + data[i].length * 2;
    }
  }
  const headerBytes = hasRun ? 4 + (nc + 7 >> 3) + 4 * nc + (nc >= NO_OFFSET_THRESHOLD ? 4 * nc : 0) : 8 + 8 * nc;
  return headerBytes + payloadBytes;
}
function writePortableAt(bm, dest, prefixOff) {
  const nc = bm.len;
  if (nc === 0) {
    writeU32(dest, prefixOff, SERIAL_COOKIE_NO_RUN);
    writeU32(dest, prefixOff + 4, 0);
    return prefixOff + 8;
  }
  if (bm.d0 !== null) {
    const key = bm.k0;
    const t = bm.t0;
    const card = bm.c0;
    const d = bm.d0;
    let pos = prefixOff;
    if (t === TYPE_RUN) {
      writeU32(dest, pos, SERIAL_COOKIE);
      dest[pos + 4] = 1;
      writeU16(dest, pos + 5, key);
      writeU16(dest, pos + 7, card - 1);
      pos += 9;
      const runs = d;
      const runLen = runs.length;
      const nRuns = runLen >>> 1;
      writeU16(dest, pos, nRuns);
      pos += 2;
      if (IS_LITTLE_ENDIAN && runLen > 32) {
        dest.set(new Uint8Array(runs.buffer, runs.byteOffset, runs.byteLength), pos);
        pos += runs.byteLength;
      } else {
        for (let j = 0;j < runLen; j++) {
          const v = runs[j];
          dest[pos] = v & 255;
          dest[pos + 1] = v >>> 8;
          pos += 2;
        }
      }
      return pos;
    }
    writeU32(dest, pos, SERIAL_COOKIE_NO_RUN);
    writeU32(dest, pos + 4, 1);
    writeU16(dest, pos + 8, key);
    writeU16(dest, pos + 10, card - 1);
    writeU32(dest, pos + 12, 16);
    pos += 16;
    if (t === TYPE_ARRAY) {
      if (IS_LITTLE_ENDIAN && card > 32) {
        const byteLen = card << 1;
        dest.set(new Uint8Array(d.buffer, d.byteOffset, byteLen), pos);
        pos += byteLen;
      } else {
        const arr = d;
        for (let j = 0;j < card; j++) {
          const v = arr[j];
          dest[pos] = v & 255;
          dest[pos + 1] = v >>> 8;
          pos += 2;
        }
      }
    } else {
      if (IS_LITTLE_ENDIAN) {
        dest.set(new Uint8Array(d.buffer, d.byteOffset, BITSET_BYTES), pos);
        pos += BITSET_BYTES;
      } else {
        const bs = d;
        for (let w = 0;w < BITSET_WORDS; w++) {
          writeU32(dest, pos, bs[w] >>> 0);
          pos += 4;
        }
      }
    }
    return pos;
  }
  if (bm.packed !== null) {
    const bp = bm.packed;
    const endSentinel = bp[nc << 2];
    let hasRun = false;
    for (let i = 0;i < nc; i++) {
      if (bp[(i << 2) + 1] === TYPE_RUN) {
        hasRun = true;
        break;
      }
    }
    const hasOffsets = !hasRun || nc >= NO_OFFSET_THRESHOLD;
    const rbLen = hasRun ? nc + 7 >> 3 : 0;
    const headerBytes = hasRun ? 4 + rbLen + 4 * nc + (hasOffsets ? 4 * nc : 0) : 8 + 8 * nc;
    let pos = prefixOff;
    if (hasRun) {
      writeU32(dest, pos, (SERIAL_COOKIE | nc - 1 << 16) >>> 0);
      pos += 4;
      dest.fill(0, pos, pos + rbLen);
      for (let i = 0;i < nc; i++) {
        if (bp[(i << 2) + 1] === TYPE_RUN) {
          dest[pos + (i >> 3)] |= 1 << (i & 7);
        }
      }
      pos += rbLen;
    } else {
      writeU32(dest, pos, SERIAL_COOKIE_NO_RUN);
      writeU32(dest, pos + 4, nc);
      pos += 8;
    }
    for (let i = 0;i < nc; i++) {
      const h = i << 2;
      writeU16(dest, pos, bp[h]);
      writeU16(dest, pos + 2, bp[h + 2]);
      pos += 4;
    }
    if (hasOffsets) {
      let relOff = headerBytes;
      for (let i = 0;i < nc; i++) {
        writeU32(dest, pos, relOff);
        pos += 4;
        const h = i << 2;
        if (bp[h + 1] === TYPE_ARRAY) {
          relOff += bp[h + 2] + 1 << 1;
        } else {
          const off = bp[h + 3];
          const end = i + 1 < nc ? bp[(i + 1 << 2) + 3] : endSentinel;
          relOff += 2 + (end - off << 1);
        }
      }
    }
    for (let i = 0;i < nc; i++) {
      const h = i << 2;
      const off = bp[h + 3];
      const end = i + 1 < nc ? bp[(i + 1 << 2) + 3] : endSentinel;
      if (bp[h + 1] === TYPE_RUN) {
        writeU16(dest, pos, end - off >>> 1);
        pos += 2;
      }
      for (let j = off;j < end; j++) {
        const v = bp[j];
        dest[pos] = v & 255;
        dest[pos + 1] = v >>> 8;
        pos += 2;
      }
    }
    return pos;
  }
  let hasRun = false;
  const types = bm.types;
  const keys = bm.keys;
  const cards = bm.cards;
  const data = bm.data;
  for (let i = 0;i < nc; i++) {
    if (types[i] === TYPE_RUN) {
      hasRun = true;
      break;
    }
  }
  const hasOffsets = !hasRun || nc >= NO_OFFSET_THRESHOLD;
  const rbLen = hasRun ? nc + 7 >> 3 : 0;
  const headerBytes = hasRun ? 4 + rbLen + 4 * nc + (hasOffsets ? 4 * nc : 0) : 8 + 8 * nc;
  let pos = prefixOff;
  if (hasRun) {
    writeU32(dest, pos, (SERIAL_COOKIE | nc - 1 << 16) >>> 0);
    pos += 4;
    dest.fill(0, pos, pos + rbLen);
    for (let i = 0;i < nc; i++) {
      if (types[i] === TYPE_RUN) {
        dest[pos + (i >> 3)] |= 1 << (i & 7);
      }
    }
    pos += rbLen;
  } else {
    writeU32(dest, pos, SERIAL_COOKIE_NO_RUN);
    writeU32(dest, pos + 4, nc);
    pos += 8;
  }
  for (let i = 0;i < nc; i++) {
    writeU16(dest, pos, keys[i]);
    writeU16(dest, pos + 2, cards[i] - 1);
    pos += 4;
  }
  if (hasOffsets) {
    let relOff = headerBytes;
    for (let i = 0;i < nc; i++) {
      writeU32(dest, pos, relOff);
      pos += 4;
      const t = types[i];
      if (t === TYPE_ARRAY)
        relOff += cards[i] * 2;
      else if (t === TYPE_BITSET)
        relOff += BITSET_BYTES;
      else
        relOff += 2 + data[i].length * 2;
    }
  }
  if (IS_LITTLE_ENDIAN) {
    for (let i = 0;i < nc; i++) {
      const t = types[i];
      const d = data[i];
      if (t === TYPE_ARRAY) {
        const card = cards[i];
        if (card <= 32) {
          const arr = d;
          for (let j = 0;j < card; j++) {
            const v = arr[j];
            dest[pos] = v & 255;
            dest[pos + 1] = v >>> 8;
            pos += 2;
          }
        } else {
          const byteLen = card << 1;
          dest.set(new Uint8Array(d.buffer, d.byteOffset, byteLen), pos);
          pos += byteLen;
        }
      } else if (t === TYPE_BITSET) {
        dest.set(new Uint8Array(d.buffer, d.byteOffset, BITSET_BYTES), pos);
        pos += BITSET_BYTES;
      } else {
        const runs = d;
        const runLen = runs.length;
        const nRuns = runLen >>> 1;
        writeU16(dest, pos, nRuns);
        pos += 2;
        if (runLen <= 32) {
          for (let j = 0;j < runLen; j++) {
            const v = runs[j];
            dest[pos] = v & 255;
            dest[pos + 1] = v >>> 8;
            pos += 2;
          }
        } else {
          const byteLen = runs.byteLength;
          dest.set(new Uint8Array(runs.buffer, runs.byteOffset, byteLen), pos);
          pos += byteLen;
        }
      }
    }
  } else {
    for (let i = 0;i < nc; i++) {
      const t = types[i];
      if (t === TYPE_ARRAY) {
        const arr = data[i];
        const card = cards[i];
        for (let j = 0;j < card; j++) {
          writeU16(dest, pos, arr[j]);
          pos += 2;
        }
      } else if (t === TYPE_BITSET) {
        const bs = data[i];
        for (let w = 0;w < BITSET_WORDS; w++) {
          writeU32(dest, pos, bs[w] >>> 0);
          pos += 4;
        }
      } else {
        const runs = data[i];
        const nRuns = runs.length >>> 1;
        writeU16(dest, pos, nRuns);
        pos += 2;
        for (let j = 0;j < runs.length; j++) {
          writeU16(dest, pos, runs[j]);
          pos += 2;
        }
      }
    }
  }
  return pos;
}
function serializePortableDirect(bm) {
  const nc = bm.len;
  if (nc === 0) {
    const out = allocOutputBuffer(8, false);
    out[0] = 58;
    out[1] = 48;
    out[2] = 0;
    out[3] = 0;
    out[4] = 0;
    out[5] = 0;
    out[6] = 0;
    out[7] = 0;
    return out;
  }
  if (bm.d0 !== null) {
    const t = bm.t0;
    const key = bm.k0;
    const card = bm.c0;
    const d = bm.d0;
    if (t === TYPE_ARRAY) {
      const out = allocOutputBuffer(16 + (card << 1), false);
      out[0] = 58;
      out[1] = 48;
      out[2] = 0;
      out[3] = 0;
      out[4] = 1;
      out[5] = 0;
      out[6] = 0;
      out[7] = 0;
      out[8] = key & 255;
      out[9] = key >>> 8;
      const cm1 = card - 1;
      out[10] = cm1 & 255;
      out[11] = cm1 >>> 8;
      out[12] = 16;
      out[13] = 0;
      out[14] = 0;
      out[15] = 0;
      if (IS_LITTLE_ENDIAN && card > 32) {
        out.set(new Uint8Array(d.buffer, d.byteOffset, card << 1), 16);
      } else {
        const arr = d;
        let pos = 16;
        for (let j = 0;j < card; j++) {
          const v = arr[j];
          out[pos] = v & 255;
          out[pos + 1] = v >>> 8;
          pos += 2;
        }
      }
      return out;
    }
    if (t === TYPE_RUN) {
      const runs = d;
      const runLen = runs.length;
      const out = allocOutputBuffer(11 + (runLen << 1), false);
      out[0] = 59;
      out[1] = 48;
      out[2] = 0;
      out[3] = 0;
      out[4] = 1;
      out[5] = key & 255;
      out[6] = key >>> 8;
      const cm1 = card - 1;
      out[7] = cm1 & 255;
      out[8] = cm1 >>> 8;
      const nRuns = runLen >>> 1;
      out[9] = nRuns & 255;
      out[10] = nRuns >>> 8;
      if (IS_LITTLE_ENDIAN && runLen > 32) {
        out.set(new Uint8Array(runs.buffer, runs.byteOffset, runs.byteLength), 11);
      } else {
        let pos = 11;
        for (let j = 0;j < runLen; j++) {
          const v = runs[j];
          out[pos] = v & 255;
          out[pos + 1] = v >>> 8;
          pos += 2;
        }
      }
      return out;
    }
    const out = allocOutputBuffer(16 + BITSET_BYTES, false);
    writePortableAt(bm, out, 0);
    return out;
  }
  const reqBytes = getPortableSizeInBytes(bm);
  const out = allocOutputBuffer(reqBytes, false);
  writePortableAt(bm, out, 0);
  return out;
}
function serializePortable(bm, outBuf) {
  if (outBuf === undefined) {
    return serializePortableDirect(bm);
  }
  const reqBytes = getPortableSizeInBytes(bm);
  const { destU8, result } = prepareSerializeOut(reqBytes, outBuf, false);
  writePortableAt(bm, destU8, 0);
  return result;
}
function tryDeserializePortable(u8) {
  const len = u8.length;
  if (len < 4)
    return null;
  const cookieWord = readU32(u8, 0);
  const low16 = cookieWord & 65535;
  let numC;
  let hasRun;
  let rbOff;
  let descOff;
  let hasOffsets;
  let offsetsOff;
  let dataStart;
  if (low16 === SERIAL_COOKIE_NO_RUN) {
    if (cookieWord !== SERIAL_COOKIE_NO_RUN || len < 8)
      return null;
    numC = readU32(u8, 4);
    hasRun = false;
    rbOff = 0;
    descOff = 8;
    hasOffsets = true;
    offsetsOff = 8 + 4 * numC;
    dataStart = offsetsOff + 4 * numC;
  } else if (low16 === SERIAL_COOKIE) {
    numC = (cookieWord >>> 16) + 1;
    hasRun = true;
    rbOff = 4;
    const rbLen = numC + 7 >> 3;
    descOff = 4 + rbLen;
    hasOffsets = numC >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numC;
    dataStart = offsetsOff + (hasOffsets ? 4 * numC : 0);
  } else {
    return null;
  }
  if (numC > 65536 || dataStart > len)
    return null;
  if (numC === 0)
    return EMPTY_BITMAP_DATA;
  if (numC === 1) {
    const key = u8[descOff] | u8[descOff + 1] << 8;
    const card = (u8[descOff + 2] | u8[descOff + 3] << 8) + 1;
    if (hasOffsets && readU32(u8, offsetsOff) !== dataStart)
      return null;
    const isRun = hasRun && (u8[rbOff] & 1) !== 0;
    if (isRun) {
      if (dataStart + 2 > len)
        return null;
      const nRuns = u8[dataStart] | u8[dataStart + 1] << 8;
      const sz = 2 + (nRuns << 2);
      if (nRuns === 0 || dataStart + sz > len)
        return null;
      const runs = new Uint16Array(nRuns << 1);
      if (IS_LITTLE_ENDIAN && nRuns > 16) {
        new Uint8Array(runs.buffer).set(u8.subarray(dataStart + 2, dataStart + sz));
        let sumCard = 0;
        let prevEnd = -2;
        for (let r = 0;r < nRuns; r++) {
          const s = runs[r << 1];
          const lm1 = runs[(r << 1) + 1];
          const e = s + lm1;
          if (e > 65535)
            return null;
          if (r > 0 && s <= prevEnd + 1)
            return null;
          prevEnd = e;
          sumCard += lm1 + 1;
        }
        if (sumCard !== card)
          return null;
      } else {
        let sumCard = 0;
        let prevEnd = -2;
        let p = dataStart + 2;
        for (let r = 0;r < nRuns; r++) {
          const s = u8[p] | u8[p + 1] << 8;
          const lm1 = u8[p + 2] | u8[p + 3] << 8;
          p += 4;
          const e = s + lm1;
          if (e > 65535)
            return null;
          if (r > 0 && s <= prevEnd + 1)
            return null;
          prevEnd = e;
          sumCard += lm1 + 1;
          runs[r << 1] = s;
          runs[(r << 1) + 1] = lm1;
        }
        if (sumCard !== card)
          return null;
      }
      return createSingleContainerBitmapData(key, TYPE_RUN, card, runs);
    }
    if (card <= MAX_ARRAY_CARD) {
      const sz = card << 1;
      if (dataStart + sz > len)
        return null;
      const arr = new Uint16Array(card);
      if (IS_LITTLE_ENDIAN && card > 32) {
        new Uint8Array(arr.buffer).set(u8.subarray(dataStart, dataStart + sz));
      } else {
        let p = dataStart;
        for (let j = 0;j < card; j++) {
          arr[j] = u8[p] | u8[p + 1] << 8;
          p += 2;
        }
      }
      return createSingleContainerBitmapData(key, TYPE_ARRAY, card, arr);
    }
    if (dataStart + BITSET_BYTES > len)
      return null;
    const bs = new Int32Array(allocUninitArrayBuffer(BITSET_BYTES));
    if (IS_LITTLE_ENDIAN) {
      new Uint8Array(bs.buffer).set(u8.subarray(dataStart, dataStart + BITSET_BYTES));
    } else {
      for (let w = 0;w < BITSET_WORDS; w++)
        bs[w] = readI32(u8, dataStart + (w << 2));
    }
    return createSingleContainerBitmapData(key, TYPE_BITSET, card, bs);
  }
  if (len <= 512) {
    let totalCard = 0;
    let totalPayloadU16 = 0;
    let cur = dataStart;
    let prevKey = -1;
    for (let i = 0;i < numC; i++) {
      const dOff = descOff + (i << 2);
      const key = u8[dOff] | u8[dOff + 1] << 8;
      if (key <= prevKey)
        return null;
      prevKey = key;
      const card = (u8[dOff + 2] | u8[dOff + 3] << 8) + 1;
      totalCard += card;
      if (hasOffsets) {
        if (readU32(u8, offsetsOff + (i << 2)) !== cur)
          return null;
      }
      const isRun = hasRun && (u8[rbOff + (i >> 3)] >> (i & 7) & 1) !== 0;
      if (isRun) {
        if (cur + 2 > len)
          return null;
        const nRuns = u8[cur] | u8[cur + 1] << 8;
        const sz = 2 + (nRuns << 2);
        if (nRuns === 0 || cur + sz > len)
          return null;
        totalPayloadU16 += nRuns << 1;
        cur += sz;
      } else if (card <= MAX_ARRAY_CARD) {
        const sz = card << 1;
        if (cur + sz > len)
          return null;
        totalPayloadU16 += card;
        cur += sz;
      } else {
        return null;
      }
    }
    const hdrU16 = (numC << 2) + 1;
    const totalU16 = hdrU16 + totalPayloadU16;
    const packed = new Uint16Array(totalU16);
    packed[numC << 2] = totalU16;
    let u16Pos = hdrU16;
    cur = dataStart;
    for (let i = 0;i < numC; i++) {
      const dOff = descOff + (i << 2);
      const key = u8[dOff] | u8[dOff + 1] << 8;
      const cardM1 = u8[dOff + 2] | u8[dOff + 3] << 8;
      const card = cardM1 + 1;
      const h = i << 2;
      packed[h] = key;
      packed[h + 2] = cardM1;
      packed[h + 3] = u16Pos;
      const isRun = hasRun && (u8[rbOff + (i >> 3)] >> (i & 7) & 1) !== 0;
      if (isRun) {
        packed[h + 1] = TYPE_RUN;
        const nRuns = u8[cur] | u8[cur + 1] << 8;
        let sumCard = 0;
        let prevEnd = -2;
        let p = cur + 2;
        for (let r = 0;r < nRuns; r++) {
          const s = u8[p] | u8[p + 1] << 8;
          const lm1 = u8[p + 2] | u8[p + 3] << 8;
          p += 4;
          const e = s + lm1;
          if (e > 65535)
            return null;
          if (r > 0 && s <= prevEnd + 1)
            return null;
          prevEnd = e;
          sumCard += lm1 + 1;
          packed[u16Pos++] = s;
          packed[u16Pos++] = lm1;
        }
        if (sumCard !== card)
          return null;
        cur = p;
      } else {
        packed[h + 1] = TYPE_ARRAY;
        let p = cur;
        for (let j = 0;j < card; j++) {
          packed[u16Pos++] = u8[p] | u8[p + 1] << 8;
          p += 2;
        }
        cur = p;
      }
    }
    return createPackedBitmapData(numC, totalCard, packed);
  }
  const keys = new Uint16Array(numC);
  const types = new Uint8Array(numC);
  const cards = new Int32Array(numC);
  const data = new Array(numC);
  let totalCard = 0;
  let cur = dataStart;
  let prevKey = -1;
  let totalBitsetBytes = 0;
  let totalU16Bytes = 0;
  for (let i = 0;i < numC; i++) {
    const key = readU16(u8, descOff + (i << 2));
    if (key <= prevKey)
      return null;
    prevKey = key;
    keys[i] = key;
    const card = readU16(u8, descOff + (i << 2) + 2) + 1;
    cards[i] = card;
    totalCard += card;
    if (hasOffsets) {
      const off = readU32(u8, offsetsOff + (i << 2));
      if (off !== cur)
        return null;
    }
    DESER_OFFSETS[i] = cur;
    const isRun = hasRun && (u8[rbOff + (i >> 3)] >> (i & 7) & 1) !== 0;
    if (isRun) {
      if (cur + 2 > len)
        return null;
      const nRuns = readU16(u8, cur);
      const sz = 2 + (nRuns << 2);
      if (nRuns === 0 || cur + sz > len)
        return null;
      types[i] = TYPE_RUN;
      DESER_NRUNS[i] = nRuns;
      totalU16Bytes += nRuns << 2;
      cur += sz;
    } else if (card <= MAX_ARRAY_CARD) {
      const sz = card << 1;
      if (cur + sz > len)
        return null;
      types[i] = TYPE_ARRAY;
      totalU16Bytes += sz;
      cur += sz;
    } else {
      if (cur + BITSET_BYTES > len)
        return null;
      types[i] = TYPE_BITSET;
      totalBitsetBytes += BITSET_BYTES;
      cur += BITSET_BYTES;
    }
  }
  const bsSlab = totalBitsetBytes > 0 ? allocUninitArrayBuffer(totalBitsetBytes) : null;
  const bsSlabU8 = bsSlab !== null ? new Uint8Array(bsSlab, 0, totalBitsetBytes) : null;
  const u16Slab = totalU16Bytes > 0 ? allocUninitArrayBuffer(totalU16Bytes) : null;
  const u16SlabU8 = u16Slab !== null ? new Uint8Array(u16Slab, 0, totalU16Bytes) : null;
  let bsPos = 0;
  let u16Pos = 0;
  if (IS_LITTLE_ENDIAN) {
    for (let i = 0;i < numC; i++) {
      const t = types[i];
      const off = DESER_OFFSETS[i];
      const card = cards[i];
      if (t === TYPE_BITSET) {
        bsSlabU8.set(u8.subarray(off, off + BITSET_BYTES), bsPos);
        data[i] = new Int32Array(bsSlab, bsPos, BITSET_WORDS);
        bsPos += BITSET_BYTES;
      } else if (t === TYPE_ARRAY) {
        const sz = card << 1;
        u16SlabU8.set(u8.subarray(off, off + sz), u16Pos);
        data[i] = new Uint16Array(u16Slab, u16Pos, card);
        u16Pos += sz;
      } else {
        const nRuns = DESER_NRUNS[i];
        const sz = nRuns << 2;
        u16SlabU8.set(u8.subarray(off + 2, off + 2 + sz), u16Pos);
        const runs = new Uint16Array(u16Slab, u16Pos, nRuns << 1);
        u16Pos += sz;
        let sumCard = 0;
        let prevEnd = -2;
        for (let r = 0;r < nRuns; r++) {
          const s = runs[r << 1];
          const lm1 = runs[(r << 1) + 1];
          const e = s + lm1;
          if (e > 65535)
            return null;
          if (r > 0 && s <= prevEnd + 1)
            return null;
          prevEnd = e;
          sumCard += lm1 + 1;
        }
        if (sumCard !== card)
          return null;
        data[i] = runs;
      }
    }
  } else {
    for (let i = 0;i < numC; i++) {
      const t = types[i];
      const off = DESER_OFFSETS[i];
      const card = cards[i];
      if (t === TYPE_BITSET) {
        const bs = new Int32Array(bsSlab, bsPos, BITSET_WORDS);
        bsPos += BITSET_BYTES;
        for (let w = 0;w < BITSET_WORDS; w++) {
          bs[w] = readI32(u8, off + (w << 2));
        }
        data[i] = bs;
      } else if (t === TYPE_ARRAY) {
        const arr = new Uint16Array(u16Slab, u16Pos, card);
        u16Pos += card << 1;
        for (let j = 0;j < card; j++) {
          arr[j] = readU16(u8, off + (j << 1));
        }
        data[i] = arr;
      } else {
        const nRuns = DESER_NRUNS[i];
        const runs = new Uint16Array(u16Slab, u16Pos, nRuns << 1);
        u16Pos += nRuns << 2;
        let sumCard = 0;
        let prevEnd = -2;
        const base = off + 2;
        for (let r = 0;r < nRuns; r++) {
          const s = readU16(u8, base + (r << 2));
          const lm1 = readU16(u8, base + (r << 2) + 2);
          const e = s + lm1;
          if (e > 65535)
            return null;
          if (r > 0 && s <= prevEnd + 1)
            return null;
          prevEnd = e;
          sumCard += lm1 + 1;
          runs[r << 1] = s;
          runs[(r << 1) + 1] = lm1;
        }
        if (sumCard !== card)
          return null;
        data[i] = runs;
      }
    }
  }
  return { keys, types, cards, data, len: numC, size: totalCard, k0: 0, t0: 0, c0: 0, d0: null, packed: null };
}
function deserializePortable(u8) {
  const res = tryDeserializePortable(u8);
  if (res === null) {
    throw new Error("RoaringBitmap32 deserialization - invalid portable roaring bitmap");
  }
  return res;
}
function rawBitsetPopcnt(b, off) {
  if (IS_LITTLE_ENDIAN && (b.byteOffset + off & 3) === 0) {
    return bitsetPopcnt(new Int32Array(b.buffer, b.byteOffset + off, BITSET_WORDS));
  }
  let total = 0;
  for (let w = 0;w < BITSET_WORDS; w++) {
    total += pop32(readI32(b, off + (w << 2)));
  }
  return total;
}
function validateFrozenPortable(b) {
  const hdr = portableParseHeader(b, false);
  if (hdr === null)
    return false;
  const numC = hdr.numContainers;
  if (numC === 0)
    return true;
  const len = b.length;
  let cur = hdr.dataStart;
  let prevKey = -1;
  for (let i = 0;i < numC; i++) {
    const key = readU16(b, hdr.descOff + (i << 2));
    if (key <= prevKey)
      return false;
    prevKey = key;
    const card = readU16(b, hdr.descOff + (i << 2) + 2) + 1;
    if (hdr.hasOffsets && readU32(b, hdr.offsetsOff + (i << 2)) !== cur)
      return false;
    const isRun = hdr.hasRun && (b[hdr.rbOff + (i >> 3)] >> (i & 7) & 1) !== 0;
    if (isRun) {
      if (cur + 2 > len)
        return false;
      const nRuns = readU16(b, cur);
      const sz = 2 + (nRuns << 2);
      if (nRuns === 0 || cur + sz > len)
        return false;
      let sumCard = 0;
      let prevEnd = -2;
      let p = cur + 2;
      for (let r = 0;r < nRuns; r++) {
        const s = readU16(b, p);
        const lm1 = readU16(b, p + 2);
        p += 4;
        const e = s + lm1;
        if (e > 65535)
          return false;
        if (r > 0 && s <= prevEnd + 1)
          return false;
        prevEnd = e;
        sumCard += lm1 + 1;
      }
      if (sumCard !== card)
        return false;
      cur += sz;
    } else if (card <= MAX_ARRAY_CARD) {
      const sz = card << 1;
      if (cur + sz > len)
        return false;
      let prev = readU16(b, cur);
      let p = cur + 2;
      for (let j = 1;j < card; j++) {
        const v = readU16(b, p);
        p += 2;
        if (v <= prev)
          return false;
        prev = v;
      }
      cur += sz;
    } else {
      if (cur + BITSET_BYTES > len)
        return false;
      if (rawBitsetPopcnt(b, cur) !== card)
        return false;
      cur += BITSET_BYTES;
    }
  }
  return true;
}
function validateFrozenCroaring(b, metaIn) {
  const meta = metaIn ?? parseFrozenCroaringMeta(b);
  if (meta === null)
    return false;
  const numC = meta.numC;
  if (numC === 0)
    return true;
  let bsPos = 0;
  let runPos = meta.bitsetZoneSize;
  let arrPos = meta.bitsetZoneSize + meta.runZoneSize;
  let prevKey = -1;
  for (let i = 0;i < numC; i++) {
    const key = readU16(b, meta.keysOff + (i << 1));
    if (key <= prevKey)
      return false;
    prevKey = key;
    const tc = b[meta.typecodesOff + i];
    const cnt = readU16(b, meta.countsOff + (i << 1));
    if (tc === TYPECODE_BITSET) {
      const card = cnt + 1;
      if (card <= MAX_ARRAY_CARD || card > 65536)
        return false;
      if (rawBitsetPopcnt(b, bsPos) !== card)
        return false;
      bsPos += BITSET_BYTES;
    } else if (tc === TYPECODE_ARRAY) {
      const card = cnt + 1;
      if (card < 1 || card > MAX_ARRAY_CARD)
        return false;
      let prev = readU16(b, arrPos);
      let p = arrPos + 2;
      for (let j = 1;j < card; j++) {
        const v = readU16(b, p);
        p += 2;
        if (v <= prev)
          return false;
        prev = v;
      }
      arrPos += card << 1;
    } else if (tc === TYPECODE_RUN) {
      if (cnt === 0)
        return false;
      let prevEnd = -2;
      let p = runPos;
      for (let r = 0;r < cnt; r++) {
        const s = readU16(b, p);
        const lm1 = readU16(b, p + 2);
        p += 4;
        const e = s + lm1;
        if (e > 65535)
          return false;
        if (r > 0 && s <= prevEnd + 1)
          return false;
        prevEnd = e;
      }
      runPos += cnt << 2;
    } else {
      return false;
    }
  }
  return true;
}
function getCroaringSizeInBytes(bm) {
  const card = bitmapGetSize(bm);
  const sizeAsArray = card * 4 + 4;
  const portableSize = getPortableSizeInBytes(bm);
  if (portableSize < sizeAsArray || sizeAsArray >= MAX_SERIALIZATION_ARRAY_SIZE_IN_BYTES - 1) {
    return portableSize + 1;
  }
  return sizeAsArray + 1;
}
function serializeCroaring(bm, outBuf) {
  const card = bitmapGetSize(bm);
  const sizeAsArray = card * 4 + 4;
  const portableSize = getPortableSizeInBytes(bm);
  if (portableSize < sizeAsArray || sizeAsArray >= MAX_SERIALIZATION_ARRAY_SIZE_IN_BYTES - 1) {
    const reqBytes = portableSize + 1;
    const { destU8, result } = prepareSerializeOut(reqBytes, outBuf, false);
    destU8[0] = CROARING_SERIALIZATION_CONTAINER;
    writePortableAt(bm, destU8, 1);
    return result;
  }
  const reqBytes = 5 + card * 4;
  const { destU8, result } = prepareSerializeOut(reqBytes, outBuf, false);
  destU8[0] = CROARING_SERIALIZATION_ARRAY_UINT32;
  writeU32(destU8, 1, card);
  if (card > 0) {
    const vals = bitmapToUint32Array(bm);
    if (IS_LITTLE_ENDIAN) {
      destU8.set(new Uint8Array(vals.buffer, vals.byteOffset, card * 4), 5);
    } else {
      for (let i = 0;i < card; i++) {
        writeU32(destU8, 5 + i * 4, vals[i]);
      }
    }
  }
  return result;
}
function tryDeserializeCroaring(u8) {
  if (u8.length === 0)
    return null;
  const tag = u8[0];
  if (tag === CROARING_SERIALIZATION_ARRAY_UINT32) {
    if (u8.length < 5)
      return null;
    const card = readU32(u8, 1);
    if (card * 4 + 5 !== u8.length)
      return null;
    if (card === 0)
      return EMPTY_BITMAP_DATA;
    const vals = new Uint32Array(card);
    if (IS_LITTLE_ENDIAN) {
      new Uint8Array(vals.buffer).set(u8.subarray(5));
    } else {
      for (let i = 0;i < card; i++) {
        vals[i] = readU32(u8, 5 + i * 4);
      }
    }
    return bitmapFromUnsortedU32(vals, card);
  }
  if (tag === CROARING_SERIALIZATION_CONTAINER) {
    return tryDeserializePortable(u8.subarray(1));
  }
  return null;
}
function deserializeCroaring(u8) {
  if (u8.length === 0) {
    throw new Error("RoaringBitmap32 deserialization - invalid portable header byte");
  }
  const tag = u8[0];
  if (tag !== CROARING_SERIALIZATION_ARRAY_UINT32 && tag !== CROARING_SERIALIZATION_CONTAINER) {
    throw new Error("RoaringBitmap32 deserialization - invalid portable header byte");
  }
  const res = tryDeserializeCroaring(u8);
  if (res === null) {
    throw new Error("RoaringBitmap32 deserialization - invalid croaring bitmap");
  }
  return res;
}
function getFrozenCroaringSizeInBytes(bm) {
  const nc = bm.len;
  if (nc === 0)
    return 4;
  if (bm.d0 !== null) {
    const t = bm.t0;
    const payload = t === TYPE_BITSET ? BITSET_BYTES : t === TYPE_RUN ? bm.d0.length * 2 : bm.c0 * 2;
    return payload + 9;
  }
  if (bm.packed !== null) {
    const bp = bm.packed;
    const hdrU16 = (nc << 2) + 1;
    const payloadBytes = bp[nc << 2] - hdrU16 << 1;
    return payloadBytes + 5 * nc + 4;
  }
  let bytes = 0;
  const types = bm.types;
  const cards = bm.cards;
  const data = bm.data;
  for (let i = 0;i < nc; i++) {
    const t = types[i];
    if (t === TYPE_BITSET)
      bytes += BITSET_BYTES;
    else if (t === TYPE_RUN)
      bytes += data[i].length * 2;
    else
      bytes += cards[i] * 2;
  }
  return bytes + 5 * nc + 4;
}
function serializeFrozenCroaring(bm, outBuf) {
  const nc = bm.len;
  if (bm.d0 !== null) {
    const t = bm.t0;
    const d = bm.d0;
    const card = bm.c0;
    const payload = t === TYPE_BITSET ? BITSET_BYTES : t === TYPE_RUN ? d.byteLength : card * 2;
    const { destU8, result } = prepareSerializeOut(payload + 9, outBuf, true);
    if (t === TYPE_BITSET) {
      if (IS_LITTLE_ENDIAN) {
        destU8.set(new Uint8Array(d.buffer, d.byteOffset, BITSET_BYTES), 0);
      } else {
        const bs = d;
        for (let w = 0;w < BITSET_WORDS; w++)
          writeU32(destU8, w << 2, bs[w] >>> 0);
      }
      writeU16(destU8, payload + 2, card - 1);
      destU8[payload + 4] = TYPECODE_BITSET;
    } else if (t === TYPE_RUN) {
      const runs = d;
      if (IS_LITTLE_ENDIAN) {
        destU8.set(new Uint8Array(runs.buffer, runs.byteOffset, runs.byteLength), 0);
      } else {
        for (let j = 0;j < runs.length; j++)
          writeU16(destU8, j << 1, runs[j]);
      }
      writeU16(destU8, payload + 2, runs.length >>> 1);
      destU8[payload + 4] = TYPECODE_RUN;
    } else {
      if (IS_LITTLE_ENDIAN) {
        destU8.set(new Uint8Array(d.buffer, d.byteOffset, payload), 0);
      } else {
        const arr = d;
        for (let j = 0;j < card; j++)
          writeU16(destU8, j << 1, arr[j]);
      }
      writeU16(destU8, payload + 2, card - 1);
      destU8[payload + 4] = TYPECODE_ARRAY;
    }
    writeU16(destU8, payload, bm.k0);
    writeU32(destU8, payload + 5, (1 << 15 | FROZEN_COOKIE) >>> 0);
    return result;
  }
  if (bm.packed !== null) {
    const bp = bm.packed;
    const endSentinel = bp[nc << 2];
    let runZoneSize = 0;
    let arrayZoneSize = 0;
    for (let i = 0;i < nc; i++) {
      const h = i << 2;
      const off = bp[h + 3];
      const end = i + 1 < nc ? bp[(i + 1 << 2) + 3] : endSentinel;
      const byteLen = end - off << 1;
      if (bp[h + 1] === TYPE_RUN)
        runZoneSize += byteLen;
      else
        arrayZoneSize += byteLen;
    }
    const total = runZoneSize + arrayZoneSize + 5 * nc + 4;
    const { destU8, result } = prepareSerializeOut(total, outBuf, true);
    let runPos = 0;
    let arrPos = runZoneSize;
    const keyOff = runZoneSize + arrayZoneSize;
    const cntOff = keyOff + nc * 2;
    const tcOff = cntOff + nc * 2;
    const hdrOff = tcOff + nc;
    for (let i = 0;i < nc; i++) {
      const h = i << 2;
      writeU16(destU8, keyOff + i * 2, bp[h]);
      const off = bp[h + 3];
      const end = i + 1 < nc ? bp[(i + 1 << 2) + 3] : endSentinel;
      if (bp[h + 1] === TYPE_RUN) {
        for (let j = off;j < end; j++) {
          const v = bp[j];
          destU8[runPos] = v & 255;
          destU8[runPos + 1] = v >>> 8;
          runPos += 2;
        }
        writeU16(destU8, cntOff + i * 2, end - off >>> 1);
        destU8[tcOff + i] = TYPECODE_RUN;
      } else {
        for (let j = off;j < end; j++) {
          const v = bp[j];
          destU8[arrPos] = v & 255;
          destU8[arrPos + 1] = v >>> 8;
          arrPos += 2;
        }
        writeU16(destU8, cntOff + i * 2, bp[h + 2]);
        destU8[tcOff + i] = TYPECODE_ARRAY;
      }
    }
    writeU32(destU8, hdrOff, (nc << 15 | FROZEN_COOKIE) >>> 0);
    return result;
  }
  const types = bm.types;
  const keys = bm.keys;
  const cards = bm.cards;
  const data = bm.data;
  let bitsetZoneSize = 0;
  let runZoneSize = 0;
  let arrayZoneSize = 0;
  for (let i = 0;i < nc; i++) {
    const t = types[i];
    if (t === TYPE_BITSET)
      bitsetZoneSize += BITSET_BYTES;
    else if (t === TYPE_RUN)
      runZoneSize += data[i].length * 2;
    else
      arrayZoneSize += cards[i] * 2;
  }
  const total = bitsetZoneSize + runZoneSize + arrayZoneSize + 5 * nc + 4;
  const { destU8, result } = prepareSerializeOut(total, outBuf, true);
  let bsPos = 0;
  let runPos = bitsetZoneSize;
  let arrPos = bitsetZoneSize + runZoneSize;
  const keyOff = arrPos + arrayZoneSize;
  const cntOff = keyOff + nc * 2;
  const tcOff = cntOff + nc * 2;
  const hdrOff = tcOff + nc;
  for (let i = 0;i < nc; i++) {
    writeU16(destU8, keyOff + i * 2, keys[i]);
    const t = types[i];
    const d = data[i];
    if (t === TYPE_BITSET) {
      if (IS_LITTLE_ENDIAN) {
        destU8.set(new Uint8Array(d.buffer, d.byteOffset, BITSET_BYTES), bsPos);
      } else {
        const bs = d;
        for (let w = 0;w < BITSET_WORDS; w++)
          writeU32(destU8, bsPos + (w << 2), bs[w] >>> 0);
      }
      bsPos += BITSET_BYTES;
      writeU16(destU8, cntOff + i * 2, cards[i] - 1);
      destU8[tcOff + i] = TYPECODE_BITSET;
    } else if (t === TYPE_RUN) {
      const runs = d;
      const byteLen = runs.byteLength;
      if (IS_LITTLE_ENDIAN) {
        destU8.set(new Uint8Array(runs.buffer, runs.byteOffset, byteLen), runPos);
      } else {
        for (let j = 0;j < runs.length; j++)
          writeU16(destU8, runPos + (j << 1), runs[j]);
      }
      runPos += byteLen;
      writeU16(destU8, cntOff + i * 2, runs.length >>> 1);
      destU8[tcOff + i] = TYPECODE_RUN;
    } else {
      const card = cards[i];
      const byteLen = card * 2;
      if (IS_LITTLE_ENDIAN) {
        destU8.set(new Uint8Array(d.buffer, d.byteOffset, byteLen), arrPos);
      } else {
        const arr = d;
        for (let j = 0;j < card; j++)
          writeU16(destU8, arrPos + (j << 1), arr[j]);
      }
      arrPos += byteLen;
      writeU16(destU8, cntOff + i * 2, card - 1);
      destU8[tcOff + i] = TYPECODE_ARRAY;
    }
  }
  writeU32(destU8, hdrOff, (nc << 15 | FROZEN_COOKIE) >>> 0);
  return result;
}
function getPortableContainerOffset(b, idx, hasRun, rbOff, descOff, hasOffsets, offsetsOff) {
  if (hasOffsets) {
    return readU32(b, offsetsOff + 4 * idx);
  }
  let cur = offsetsOff;
  for (let i = 0;i < idx; i++) {
    const isRun = (b[rbOff + (i >> 3)] >> (i & 7) & 1) !== 0;
    if (isRun) {
      cur += 2 + 4 * readU16(b, cur);
    } else {
      const card = readU16(b, descOff + 4 * i + 2) + 1;
      cur += card <= MAX_ARRAY_CARD ? card * 2 : BITSET_BYTES;
    }
  }
  return cur;
}
function portableParseHeader(b, computeSize = false) {
  const len = b.length;
  if (len < 4)
    return null;
  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 65535;
  let numContainers;
  let hasRun;
  let rbOff;
  let descOff;
  let hasOffsets;
  let offsetsOff;
  let dataStart;
  if (low16 === SERIAL_COOKIE_NO_RUN) {
    if (cookieWord !== SERIAL_COOKIE_NO_RUN || len < 8)
      return null;
    numContainers = readU32(b, 4);
    hasRun = false;
    rbOff = 0;
    descOff = 8;
    hasOffsets = true;
    offsetsOff = 8 + 4 * numContainers;
    dataStart = offsetsOff + 4 * numContainers;
  } else if (low16 === SERIAL_COOKIE) {
    numContainers = (cookieWord >>> 16) + 1;
    hasRun = true;
    rbOff = 4;
    const rbLen = numContainers + 7 >> 3;
    descOff = 4 + rbLen;
    hasOffsets = numContainers >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numContainers;
    dataStart = offsetsOff + (hasOffsets ? 4 * numContainers : 0);
  } else {
    return null;
  }
  if (numContainers > 65536 || dataStart > len)
    return null;
  let size = -1;
  if (computeSize) {
    let total = 0;
    for (let i = 0;i < numContainers; i++) {
      total += readU16(b, descOff + 4 * i + 2) + 1;
    }
    size = total;
  }
  return { numContainers, hasRun, rbOff, descOff, hasOffsets, offsetsOff, dataStart, size };
}
function validatePortableHeaderFast(b) {
  const len = b.length;
  if (len < 4)
    return null;
  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 65535;
  let numC;
  let hasRun;
  let rbOff;
  let descOff;
  let hasOffsets;
  let offsetsOff;
  let dataStart;
  if (low16 === SERIAL_COOKIE_NO_RUN) {
    if (cookieWord !== SERIAL_COOKIE_NO_RUN || len < 8)
      return null;
    numC = readU32(b, 4);
    hasRun = false;
    rbOff = 0;
    descOff = 8;
    hasOffsets = true;
    offsetsOff = 8 + 4 * numC;
    dataStart = offsetsOff + 4 * numC;
  } else if (low16 === SERIAL_COOKIE) {
    numC = (cookieWord >>> 16) + 1;
    hasRun = true;
    rbOff = 4;
    const rbLen = numC + 7 >> 3;
    descOff = 4 + rbLen;
    hasOffsets = numC >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numC;
    dataStart = offsetsOff + (hasOffsets ? 4 * numC : 0);
  } else {
    return null;
  }
  if (numC > 65536 || dataStart > len)
    return null;
  let totalCard = 0;
  let cur = dataStart;
  let prevKey = -1;
  for (let i = 0;i < numC; i++) {
    const key = readU16(b, descOff + 4 * i);
    if (key <= prevKey)
      return null;
    prevKey = key;
    const card = readU16(b, descOff + 4 * i + 2) + 1;
    totalCard += card;
    if (hasOffsets) {
      const off = readU32(b, offsetsOff + 4 * i);
      if (off !== cur)
        return null;
    }
    const isRun = hasRun && (b[rbOff + (i >> 3)] >> (i & 7) & 1) !== 0;
    if (isRun) {
      if (cur + 2 > len)
        return null;
      const nRuns = readU16(b, cur);
      if (nRuns === 0)
        return null;
      const sz = 2 + 4 * nRuns;
      if (cur + sz > len)
        return null;
      cur += sz;
    } else if (card <= MAX_ARRAY_CARD) {
      const sz = card * 2;
      if (cur + sz > len)
        return null;
      cur += sz;
    } else {
      if (cur + BITSET_BYTES > len)
        return null;
      cur += BITSET_BYTES;
    }
  }
  return { size: totalCard, consumed: cur };
}
function frozenPortableToBitmapData(u8) {
  return deserializePortable(u8);
}
function emptyStats(isFrozen) {
  return {
    containers: 0,
    arrayContainers: 0,
    runContainers: 0,
    bitsetContainers: 0,
    valuesInArrayContainers: 0,
    valuesInRunContainers: 0,
    valuesInBitsetContainers: 0,
    bytesInArrayContainers: 0,
    bytesInRunContainers: 0,
    bytesInBitsetContainers: 0,
    maxValue: 0,
    minValue: UINT32_MAX,
    size: 0,
    isFrozen: Boolean(isFrozen)
  };
}
function makeChunkState(numC, reverse) {
  return {
    done: numC === 0,
    numC,
    ci: reverse ? numC - 1 : 0,
    cLoaded: false,
    type: 0,
    hi: 0,
    cnt: 0,
    off: 0,
    sub: 0,
    runOff: 0,
    word: 0,
    wordLoaded: false
  };
}
function rawContainerHas(b, type, off, cnt, lo) {
  if (type === TYPE_RUN) {
    let l = 0;
    let r = cnt;
    while (l < r) {
      const mid = l + r >>> 1;
      const s = readU16(b, off + (mid << 2));
      const e = s + readU16(b, off + (mid << 2) + 2);
      if (lo < s)
        r = mid;
      else if (lo > e)
        l = mid + 1;
      else
        return true;
    }
    return false;
  }
  if (type === TYPE_ARRAY) {
    let l = 0;
    let r = cnt;
    while (l < r) {
      const mid = l + r >>> 1;
      const v = readU16(b, off + (mid << 1));
      if (v < lo)
        l = mid + 1;
      else if (v > lo)
        r = mid;
      else
        return true;
    }
    return false;
  }
  return (b[off + (lo >>> 3)] >> (lo & 7) & 1) !== 0;
}
function rawContainerMin(b, type, off, hi) {
  if (type === TYPE_ARRAY || type === TYPE_RUN)
    return (hi | readU16(b, off)) >>> 0;
  for (let w = 0;w < 2048; w++) {
    const word = readI32(b, off + (w << 2));
    if (word !== 0)
      return (hi | (w << 5) + ctz32(word)) >>> 0;
  }
  return UINT32_MAX;
}
function rawContainerMax(b, type, off, cnt, hi) {
  if (type === TYPE_RUN) {
    const p = off + (cnt - 1 << 2);
    return (hi | readU16(b, p) + readU16(b, p + 2)) >>> 0;
  }
  if (type === TYPE_ARRAY)
    return (hi | readU16(b, off + (cnt - 1 << 1))) >>> 0;
  for (let w = 2047;w >= 0; w--) {
    const word = readI32(b, off + (w << 2));
    if (word !== 0)
      return (hi | (w << 5) + (31 - Math.clz32(word))) >>> 0;
  }
  return 0;
}
function rawContainerRank(b, type, off, cnt, card, lo) {
  if (lo >= 65535)
    return card;
  if (type === TYPE_RUN) {
    let total = 0;
    for (let r = 0;r < cnt; r++) {
      const s = readU16(b, off + (r << 2));
      const e = s + readU16(b, off + (r << 2) + 2);
      if (e <= lo)
        total += e - s + 1;
      else if (s <= lo) {
        total += lo - s + 1;
        break;
      } else
        break;
    }
    return total;
  }
  if (type === TYPE_ARRAY) {
    let l = 0;
    let r = cnt;
    while (l < r) {
      const mid = l + r >>> 1;
      if (readU16(b, off + (mid << 1)) <= lo)
        l = mid + 1;
      else
        r = mid;
    }
    return l;
  }
  const fullWords = lo >>> 5;
  let total = 0;
  let p = off;
  for (let w = 0;w < fullWords; w++) {
    total += pop32(readI32(b, p));
    p += 4;
  }
  const mask = -1 >>> 31 - (lo & 31) | 0;
  return total + pop32(readI32(b, p) & mask);
}
function rawContainerSelect(b, type, off, cnt, hi, rem) {
  if (type === TYPE_RUN) {
    for (let r = 0;r < cnt; r++) {
      const s = readU16(b, off + (r << 2));
      const rlen = readU16(b, off + (r << 2) + 2) + 1;
      if (rem < rlen)
        return (hi | s + rem) >>> 0;
      rem -= rlen;
    }
    return;
  }
  if (type === TYPE_ARRAY)
    return (hi | readU16(b, off + (rem << 1))) >>> 0;
  let p = off;
  for (let w = 0;w < 2048; w++) {
    let word = readI32(b, p);
    p += 4;
    if (word === 0)
      continue;
    const c = pop32(word);
    if (rem < c) {
      while (rem > 0) {
        word &= word - 1;
        rem--;
      }
      return (hi | (w << 5) + ctz32(word)) >>> 0;
    }
    rem -= c;
  }
  return;
}
function rawContainerHasRange(b, type, off, cnt, lo0, lo1) {
  if (type === TYPE_RUN) {
    let rl = 0;
    let rr = cnt;
    while (rl < rr) {
      const mid = rl + rr >>> 1;
      const s = readU16(b, off + (mid << 2));
      const e = s + readU16(b, off + (mid << 2) + 2);
      if (lo0 < s)
        rr = mid;
      else if (lo0 > e)
        rl = mid + 1;
      else
        return lo1 <= e;
    }
    return false;
  }
  if (type === TYPE_ARRAY) {
    let al = 0;
    let ar = cnt;
    while (al < ar) {
      const mid = al + ar >>> 1;
      const v = readU16(b, off + (mid << 1));
      if (v < lo0)
        al = mid + 1;
      else if (v > lo0)
        ar = mid;
      else {
        const endIdx = mid + (lo1 - lo0);
        return endIdx < cnt && readU16(b, off + (endIdx << 1)) === lo1;
      }
    }
    return false;
  }
  const wStart = lo0 >>> 5;
  const wEnd = lo1 >>> 5;
  const firstMask = -1 << (lo0 & 31);
  const lastMask = -1 >>> 31 - (lo1 & 31) | 0;
  if (wStart === wEnd) {
    const m = firstMask & lastMask;
    return (readI32(b, off + (wStart << 2)) & m) === m;
  }
  if ((readI32(b, off + (wStart << 2)) & firstMask) !== firstMask)
    return false;
  for (let w = wStart + 1;w < wEnd; w++) {
    if (readI32(b, off + (w << 2)) !== -1)
      return false;
  }
  return (readI32(b, off + (wEnd << 2)) & lastMask) === lastMask;
}
function rawContainerIntersectsRange(b, type, off, cnt, lo0, lo1) {
  if (type === TYPE_RUN) {
    let rl = 0;
    let rr = cnt;
    while (rl < rr) {
      const mid = rl + rr >>> 1;
      const rs = readU16(b, off + (mid << 2));
      const re = rs + readU16(b, off + (mid << 2) + 2);
      if (re < lo0)
        rl = mid + 1;
      else
        rr = mid;
    }
    return rl < cnt && readU16(b, off + (rl << 2)) <= lo1;
  }
  if (type === TYPE_ARRAY) {
    let al = 0;
    let ar = cnt;
    while (al < ar) {
      const mid = al + ar >>> 1;
      if (readU16(b, off + (mid << 1)) < lo0)
        al = mid + 1;
      else
        ar = mid;
    }
    return al < cnt && readU16(b, off + (al << 1)) <= lo1;
  }
  const wStart = lo0 >>> 5;
  const wEnd = lo1 >>> 5;
  const firstMask = -1 << (lo0 & 31);
  const lastMask = -1 >>> 31 - (lo1 & 31) | 0;
  if (wStart === wEnd) {
    return (readI32(b, off + (wStart << 2)) & firstMask & lastMask) !== 0;
  }
  if ((readI32(b, off + (wStart << 2)) & firstMask) !== 0)
    return true;
  for (let w = wStart + 1;w < wEnd; w++) {
    if (readI32(b, off + (w << 2)) !== 0)
      return true;
  }
  return (readI32(b, off + (wEnd << 2)) & lastMask) !== 0;
}
function rawContainerEmitFwd(b, type, off, cnt, hi, skip, out, written, maxWrite) {
  if (type === TYPE_RUN) {
    for (let ri = 0;ri < cnt && written < maxWrite; ri++) {
      let s = readU16(b, off + (ri << 2));
      const rlen = readU16(b, off + (ri << 2) + 2) + 1;
      if (skip >= rlen) {
        skip -= rlen;
        continue;
      }
      s += skip;
      const avail = rlen - skip;
      const need = maxWrite - written;
      const take = avail < need ? avail : need;
      skip = 0;
      for (let j = 0;j < take; j++)
        out[written++] = (hi | s + j) >>> 0;
    }
    return written;
  }
  if (type === TYPE_ARRAY) {
    const avail = cnt - skip;
    const need = maxWrite - written;
    const take = avail < need ? avail : need;
    let p = off + (skip << 1);
    for (let j = 0;j < take; j++) {
      out[written++] = (hi | b[p] | b[p + 1] << 8) >>> 0;
      p += 2;
    }
    return written;
  }
  let p = off;
  for (let w = 0;w < 2048 && written < maxWrite; w++) {
    let word = readI32(b, p);
    p += 4;
    if (word === 0)
      continue;
    if (skip > 0) {
      const c = pop32(word);
      if (skip >= c) {
        skip -= c;
        continue;
      }
      while (skip > 0) {
        word &= word - 1;
        skip--;
      }
    }
    const baseHi = hi | w << 5;
    while (word !== 0 && written < maxWrite) {
      const lowBit = word & -word;
      out[written++] = (baseHi | 31 - Math.clz32(lowBit)) >>> 0;
      word ^= lowBit;
    }
  }
  return written;
}
function rawContainerEmitRev(b, type, off, cnt, hi, skip, out, written, cap) {
  if (type === TYPE_RUN) {
    for (let ri = cnt - 1;ri >= 0 && written < cap; ri--) {
      const s = readU16(b, off + (ri << 2));
      const lm1 = readU16(b, off + (ri << 2) + 2);
      const rlen = lm1 + 1;
      if (skip >= rlen) {
        skip -= rlen;
        continue;
      }
      const curVal = s + lm1 - skip;
      const avail = rlen - skip;
      const need = cap - written;
      const take = avail < need ? avail : need;
      skip = 0;
      for (let j = 0;j < take; j++)
        out[written++] = (hi | curVal - j) >>> 0;
    }
    return written;
  }
  if (type === TYPE_ARRAY) {
    const avail = cnt - skip;
    const need = cap - written;
    const take = avail < need ? avail : need;
    let p = off + (cnt - 1 - skip << 1);
    for (let j = 0;j < take; j++) {
      out[written++] = (hi | b[p] | b[p + 1] << 8) >>> 0;
      p -= 2;
    }
    return written;
  }
  for (let w = 2047;w >= 0 && written < cap; w--) {
    let word = readI32(b, off + (w << 2));
    if (word === 0)
      continue;
    if (skip > 0) {
      const c = pop32(word);
      if (skip >= c) {
        skip -= c;
        continue;
      }
      while (skip > 0) {
        const bit = 31 - Math.clz32(word);
        word ^= 1 << bit;
        skip--;
      }
    }
    const baseHi = hi | w << 5;
    while (word !== 0 && written < cap) {
      const bit = 31 - Math.clz32(word);
      out[written++] = (baseHi | bit) >>> 0;
      word ^= 1 << bit;
    }
  }
  return written;
}
function rawReadChunkStepFwd(b, state, out, written, cap) {
  const hi = state.hi;
  const off = state.off;
  const t = state.type;
  if (t === TYPE_ARRAY) {
    const card = state.cnt;
    let idx = state.sub;
    const avail = card - idx;
    const need = cap - written;
    const take = avail < need ? avail : need;
    let p = off + (idx << 1);
    for (let j = 0;j < take; j++) {
      out[written++] = (hi | b[p] | b[p + 1] << 8) >>> 0;
      p += 2;
    }
    idx += take;
    if (idx >= card) {
      state.ci++;
      state.cLoaded = false;
    } else
      state.sub = idx;
  } else if (t === TYPE_RUN) {
    const nRuns = state.cnt;
    let ri = state.sub;
    let runOff = state.runOff;
    while (ri < nRuns && written < cap) {
      const s = readU16(b, off + (ri << 2));
      const rlen = readU16(b, off + (ri << 2) + 2) + 1;
      const avail = rlen - runOff;
      const need = cap - written;
      const take = avail < need ? avail : need;
      const startVal = s + runOff;
      for (let j = 0;j < take; j++)
        out[written++] = (hi | startVal + j) >>> 0;
      runOff += take;
      if (runOff >= rlen) {
        ri++;
        runOff = 0;
      }
    }
    if (ri >= nRuns) {
      state.ci++;
      state.cLoaded = false;
    } else {
      state.sub = ri;
      state.runOff = runOff;
    }
  } else {
    let w = state.sub;
    let word = state.wordLoaded ? state.word : 0;
    let wordLoaded = state.wordLoaded;
    while (w < 2048 && written < cap) {
      if (!wordLoaded) {
        word = readI32(b, off + (w << 2));
        if (word === 0) {
          w++;
          continue;
        }
        wordLoaded = true;
      }
      const baseHi = hi | w << 5;
      while (word !== 0 && written < cap) {
        const lowBit = word & -word;
        out[written++] = (baseHi | 31 - Math.clz32(lowBit)) >>> 0;
        word ^= lowBit;
      }
      if (word === 0) {
        w++;
        wordLoaded = false;
      }
    }
    if (w >= 2048) {
      state.ci++;
      state.cLoaded = false;
    } else {
      state.sub = w;
      state.word = word;
      state.wordLoaded = wordLoaded;
    }
  }
  return written;
}
function rawReadChunkStepRev(b, state, out, written, cap) {
  const hi = state.hi;
  const off = state.off;
  const t = state.type;
  if (t === TYPE_ARRAY) {
    let idx = state.sub;
    const avail = idx + 1;
    const need = cap - written;
    const take = avail < need ? avail : need;
    let p = off + (idx << 1);
    for (let j = 0;j < take; j++) {
      out[written++] = (hi | b[p] | b[p + 1] << 8) >>> 0;
      p -= 2;
    }
    idx -= take;
    if (idx < 0) {
      state.ci--;
      state.cLoaded = false;
    } else
      state.sub = idx;
  } else if (t === TYPE_RUN) {
    let ri = state.sub;
    let runOff = state.runOff;
    while (ri >= 0 && written < cap) {
      const s = readU16(b, off + (ri << 2));
      const lm1 = readU16(b, off + (ri << 2) + 2);
      const rlen = lm1 + 1;
      const avail = rlen - runOff;
      const need = cap - written;
      const take = avail < need ? avail : need;
      const curVal = s + lm1 - runOff;
      for (let j = 0;j < take; j++)
        out[written++] = (hi | curVal - j) >>> 0;
      runOff += take;
      if (runOff >= rlen) {
        ri--;
        runOff = 0;
      }
    }
    if (ri < 0) {
      state.ci--;
      state.cLoaded = false;
    } else {
      state.sub = ri;
      state.runOff = runOff;
    }
  } else {
    let w = state.sub;
    let word = state.wordLoaded ? state.word : 0;
    let wordLoaded = state.wordLoaded;
    while (w >= 0 && written < cap) {
      if (!wordLoaded) {
        word = readI32(b, off + (w << 2));
        if (word === 0) {
          w--;
          continue;
        }
        wordLoaded = true;
      }
      const baseHi = hi | w << 5;
      while (word !== 0 && written < cap) {
        const bit = 31 - Math.clz32(word);
        out[written++] = (baseHi | bit) >>> 0;
        word ^= 1 << bit;
      }
      if (word === 0) {
        w--;
        wordLoaded = false;
      }
    }
    if (w < 0) {
      state.ci--;
      state.cLoaded = false;
    } else {
      state.sub = w;
      state.word = word;
      state.wordLoaded = wordLoaded;
    }
  }
  return written;
}
function portableSize(b) {
  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 65535;
  let numC;
  let descOff;
  if (low16 === SERIAL_COOKIE_NO_RUN) {
    numC = readU32(b, 4);
    descOff = 8;
  } else {
    numC = (cookieWord >>> 16) + 1;
    descOff = 4 + (numC + 7 >> 3);
  }
  let total = 0;
  for (let i = 0;i < numC; i++) {
    total += readU16(b, descOff + 4 * i + 2) + 1;
  }
  return total;
}
function findPortableKey(b, descOff, numC, hi) {
  let l = 0;
  let r = numC;
  while (l < r) {
    const mid = l + r >>> 1;
    const k = readU16(b, descOff + (mid << 2));
    if (k < hi)
      l = mid + 1;
    else if (k > hi)
      r = mid;
    else
      return mid;
  }
  return -1;
}
function lowerBoundPortableKey(b, descOff, numC, hi) {
  let l = 0;
  let r = numC;
  while (l < r) {
    const mid = l + r >>> 1;
    if (readU16(b, descOff + (mid << 2)) < hi)
      l = mid + 1;
    else
      r = mid;
  }
  return l;
}
function portableHas(b, val) {
  if (!isStrictUint32(val))
    return false;
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0)
    return false;
  const { numContainers: numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;
  const found = findPortableKey(b, descOff, numC, val >>> 16);
  if (found < 0)
    return false;
  const off = getPortableContainerOffset(b, found, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
  const isRun = hasRun && (b[rbOff + (found >> 3)] >> (found & 7) & 1) !== 0;
  const card = readU16(b, descOff + (found << 2) + 2) + 1;
  const type = isRun ? TYPE_RUN : card <= MAX_ARRAY_CARD ? TYPE_ARRAY : TYPE_BITSET;
  return rawContainerHas(b, type, isRun ? off + 2 : off, isRun ? readU16(b, off) : card, val & 65535);
}
function portableMinimum(b) {
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0)
    return UINT32_MAX;
  const { hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;
  const hi = readU16(b, descOff) << 16;
  const off = hasOffsets ? readU32(b, offsetsOff) : offsetsOff;
  const isRun = hasRun && (b[rbOff] & 1) !== 0;
  const card = readU16(b, descOff + 2) + 1;
  const type = isRun ? TYPE_RUN : card <= MAX_ARRAY_CARD ? TYPE_ARRAY : TYPE_BITSET;
  return rawContainerMin(b, type, isRun ? off + 2 : off, hi);
}
function portableMaximum(b) {
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0)
    return 0;
  const { numContainers: numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;
  const last = numC - 1;
  const hi = readU16(b, descOff + (last << 2)) << 16;
  const card = readU16(b, descOff + (last << 2) + 2) + 1;
  const off = getPortableContainerOffset(b, last, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
  const isRun = hasRun && (b[rbOff + (last >> 3)] >> (last & 7) & 1) !== 0;
  const type = isRun ? TYPE_RUN : card <= MAX_ARRAY_CARD ? TYPE_ARRAY : TYPE_BITSET;
  return rawContainerMax(b, type, isRun ? off + 2 : off, isRun ? readU16(b, off) : card, hi);
}
function portableRank(b, val) {
  if (!isStrictUint32(val))
    return 0;
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0)
    return 0;
  const { numContainers: numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;
  const hi = val >>> 16;
  const lo = val & 65535;
  let total = 0;
  for (let i = 0;i < numC; i++) {
    const k = readU16(b, descOff + (i << 2));
    const card = readU16(b, descOff + (i << 2) + 2) + 1;
    if (k < hi)
      total += card;
    else if (k === hi) {
      if (lo === 65535)
        total += card;
      else {
        const off = getPortableContainerOffset(b, i, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
        const isRun = hasRun && (b[rbOff + (i >> 3)] >> (i & 7) & 1) !== 0;
        const type = isRun ? TYPE_RUN : card <= MAX_ARRAY_CARD ? TYPE_ARRAY : TYPE_BITSET;
        total += rawContainerRank(b, type, isRun ? off + 2 : off, isRun ? readU16(b, off) : card, card, lo);
      }
      break;
    } else
      break;
  }
  return total;
}
function portableSelect(b, rank) {
  if (!isStrictUint32(rank))
    return;
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0)
    return;
  const { numContainers: numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;
  let rem = rank;
  for (let i = 0;i < numC; i++) {
    const card = readU16(b, descOff + (i << 2) + 2) + 1;
    if (rem >= card) {
      rem -= card;
      continue;
    }
    const hi = readU16(b, descOff + (i << 2)) << 16;
    const off = getPortableContainerOffset(b, i, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
    const isRun = hasRun && (b[rbOff + (i >> 3)] >> (i & 7) & 1) !== 0;
    const type = isRun ? TYPE_RUN : card <= MAX_ARRAY_CARD ? TYPE_ARRAY : TYPE_BITSET;
    return rawContainerSelect(b, type, isRun ? off + 2 : off, isRun ? readU16(b, off) : card, hi, rem);
  }
  return;
}
function portableRangeUint32(b, offset, limit, out) {
  const maxWrite = limit < out.length ? limit : out.length;
  if (maxWrite <= 0 || offset >= UINT32_RANGE)
    return 0;
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0)
    return 0;
  const { numContainers: numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;
  let startCi = 0;
  let skip = offset > 0 ? offset : 0;
  while (startCi < numC) {
    const card = readU16(b, descOff + (startCi << 2) + 2) + 1;
    if (skip >= card) {
      skip -= card;
      startCi++;
    } else
      break;
  }
  if (startCi >= numC)
    return 0;
  let written = 0;
  for (let ci = startCi;ci < numC && written < maxWrite; ci++) {
    const hi = readU16(b, descOff + (ci << 2)) << 16;
    const card = readU16(b, descOff + (ci << 2) + 2) + 1;
    const off = getPortableContainerOffset(b, ci, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
    const isRun = hasRun && (b[rbOff + (ci >> 3)] >> (ci & 7) & 1) !== 0;
    const type = isRun ? TYPE_RUN : card <= MAX_ARRAY_CARD ? TYPE_ARRAY : TYPE_BITSET;
    written = rawContainerEmitFwd(b, type, isRun ? off + 2 : off, isRun ? readU16(b, off) : card, hi, skip, out, written, maxWrite);
    skip = 0;
  }
  return written;
}
function portableToUint32Reversed(b, out, maxLen, skipFromEnd = 0) {
  const cap = maxLen === undefined ? out.length : maxLen < out.length ? maxLen : out.length;
  if (cap <= 0 || skipFromEnd >= UINT32_RANGE)
    return 0;
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0)
    return 0;
  const { numContainers: numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;
  let skip = skipFromEnd > 0 ? skipFromEnd : 0;
  let startCi = numC - 1;
  while (startCi >= 0) {
    const card = readU16(b, descOff + (startCi << 2) + 2) + 1;
    if (skip >= card) {
      skip -= card;
      startCi--;
    } else
      break;
  }
  if (startCi < 0)
    return 0;
  let written = 0;
  for (let ci = startCi;ci >= 0 && written < cap; ci--) {
    const hi = readU16(b, descOff + (ci << 2)) << 16;
    const card = readU16(b, descOff + (ci << 2) + 2) + 1;
    const off = getPortableContainerOffset(b, ci, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
    const isRun = hasRun && (b[rbOff + (ci >> 3)] >> (ci & 7) & 1) !== 0;
    const type = isRun ? TYPE_RUN : card <= MAX_ARRAY_CARD ? TYPE_ARRAY : TYPE_BITSET;
    written = rawContainerEmitRev(b, type, isRun ? off + 2 : off, isRun ? readU16(b, off) : card, hi, skip, out, written, cap);
    skip = 0;
  }
  return written;
}
function portableCreateChunkState(b, reverse = false) {
  const hdr = portableParseHeader(b, false);
  return makeChunkState(hdr === null ? 0 : hdr.numContainers, reverse);
}
function portableReadChunk(b, state, out, reverse = false) {
  if (state.done)
    return 0;
  const cap = out.length;
  if (cap === 0)
    return 0;
  const hdr = portableParseHeader(b, false);
  if (hdr === null) {
    state.done = true;
    return 0;
  }
  const { numContainers: numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;
  let written = 0;
  while (written < cap) {
    if (!state.cLoaded) {
      if (reverse ? state.ci < 0 : state.ci >= numC) {
        state.done = true;
        break;
      }
      const ci = state.ci;
      const card = readU16(b, descOff + (ci << 2) + 2) + 1;
      const off = getPortableContainerOffset(b, ci, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
      const isRun = hasRun && (b[rbOff + (ci >> 3)] >> (ci & 7) & 1) !== 0;
      state.hi = readU16(b, descOff + (ci << 2)) << 16;
      if (isRun) {
        const nRuns = readU16(b, off);
        state.type = TYPE_RUN;
        state.cnt = nRuns;
        state.off = off + 2;
        state.sub = reverse ? nRuns - 1 : 0;
      } else if (card <= MAX_ARRAY_CARD) {
        state.type = TYPE_ARRAY;
        state.cnt = card;
        state.off = off;
        state.sub = reverse ? card - 1 : 0;
      } else {
        state.type = TYPE_BITSET;
        state.cnt = card;
        state.off = off;
        state.sub = reverse ? 2047 : 0;
      }
      state.runOff = 0;
      state.word = 0;
      state.wordLoaded = false;
      state.cLoaded = true;
    }
    written = reverse ? rawReadChunkStepRev(b, state, out, written, cap) : rawReadChunkStepFwd(b, state, out, written, cap);
  }
  return written;
}
function portableHasRange(b, start, end) {
  if (!(start >= 0 && end <= UINT32_RANGE && start < end))
    return false;
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0)
    return false;
  const { numContainers: numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;
  const last = end - 1;
  const startHi = start >>> 16;
  const startLo = start & 65535;
  const endHi = last >>> 16;
  const endLo = last & 65535;
  const firstIdx = findPortableKey(b, descOff, numC, startHi);
  if (firstIdx < 0)
    return false;
  for (let hi = startHi;hi <= endHi; hi++) {
    const ci = firstIdx + (hi - startHi);
    if (ci >= numC || readU16(b, descOff + (ci << 2)) !== hi)
      return false;
    const card = readU16(b, descOff + (ci << 2) + 2) + 1;
    const lo0 = hi === startHi ? startLo : 0;
    const lo1 = hi === endHi ? endLo : 65535;
    if (lo0 === 0 && lo1 === 65535) {
      if (card !== 65536)
        return false;
    } else if (card < lo1 - lo0 + 1) {
      return false;
    } else if (card < 65536) {
      const off = getPortableContainerOffset(b, ci, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
      const isRun = hasRun && (b[rbOff + (ci >> 3)] >> (ci & 7) & 1) !== 0;
      const type = isRun ? TYPE_RUN : card <= MAX_ARRAY_CARD ? TYPE_ARRAY : TYPE_BITSET;
      if (!rawContainerHasRange(b, type, isRun ? off + 2 : off, isRun ? readU16(b, off) : card, lo0, lo1)) {
        return false;
      }
    }
  }
  return true;
}
function portableRangeCardinality(b, start, end) {
  if (!(start < end && end > 0 && start < UINT32_RANGE))
    return 0;
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e)
    return 0;
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0)
    return 0;
  const { numContainers: numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;
  const last = e - 1;
  const startHi = s >>> 16;
  const startLo = s & 65535;
  const endHi = last >>> 16;
  const endLo = last & 65535;
  let total = 0;
  for (let ci = lowerBoundPortableKey(b, descOff, numC, startHi);ci < numC; ci++) {
    const k = readU16(b, descOff + (ci << 2));
    if (k > endHi)
      break;
    const card = readU16(b, descOff + (ci << 2) + 2) + 1;
    const lo0 = k === startHi ? startLo : 0;
    const lo1 = k === endHi ? endLo : 65535;
    if (lo0 === 0 && lo1 === 65535) {
      total += card;
    } else {
      const off = getPortableContainerOffset(b, ci, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
      const isRun = hasRun && (b[rbOff + (ci >> 3)] >> (ci & 7) & 1) !== 0;
      const type = isRun ? TYPE_RUN : card <= MAX_ARRAY_CARD ? TYPE_ARRAY : TYPE_BITSET;
      const rOff = isRun ? off + 2 : off;
      const rCnt = isRun ? readU16(b, off) : card;
      total += rawContainerRank(b, type, rOff, rCnt, card, lo1) - (lo0 > 0 ? rawContainerRank(b, type, rOff, rCnt, card, lo0 - 1) : 0);
    }
  }
  return total;
}
function portableIntersectsWithRange(b, start, end) {
  if (!(start < end && end > 0 && start < UINT32_RANGE))
    return false;
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e)
    return false;
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0)
    return false;
  const { numContainers: numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;
  const last = e - 1;
  const startHi = s >>> 16;
  const startLo = s & 65535;
  const endHi = last >>> 16;
  const endLo = last & 65535;
  for (let ci = lowerBoundPortableKey(b, descOff, numC, startHi);ci < numC; ci++) {
    const k = readU16(b, descOff + (ci << 2));
    if (k > endHi)
      break;
    if (k > startHi && k < endHi)
      return true;
    const lo0 = k === startHi ? startLo : 0;
    const lo1 = k === endHi ? endLo : 65535;
    if (lo0 === 0 && lo1 === 65535)
      return true;
    const card = readU16(b, descOff + (ci << 2) + 2) + 1;
    if (card === 65536)
      return true;
    const off = getPortableContainerOffset(b, ci, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
    const isRun = hasRun && (b[rbOff + (ci >> 3)] >> (ci & 7) & 1) !== 0;
    const type = isRun ? TYPE_RUN : card <= MAX_ARRAY_CARD ? TYPE_ARRAY : TYPE_BITSET;
    if (rawContainerIntersectsRange(b, type, isRun ? off + 2 : off, isRun ? readU16(b, off) : card, lo0, lo1)) {
      return true;
    }
  }
  return false;
}
function portableStatistics(b, isFrozen = true) {
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0)
    return emptyStats(isFrozen);
  const { numContainers: numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;
  let arrayContainers = 0;
  let runContainers = 0;
  let bitsetContainers = 0;
  let valuesInArrayContainers = 0;
  let valuesInRunContainers = 0;
  let valuesInBitsetContainers = 0;
  let bytesInArrayContainers = 0;
  let bytesInRunContainers = 0;
  let bytesInBitsetContainers = 0;
  let totalSize = 0;
  for (let i = 0;i < numC; i++) {
    const card = readU16(b, descOff + (i << 2) + 2) + 1;
    totalSize += card;
    const isRun = hasRun && (b[rbOff + (i >> 3)] >> (i & 7) & 1) !== 0;
    if (isRun) {
      const off = getPortableContainerOffset(b, i, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
      const nRuns = readU16(b, off);
      runContainers++;
      valuesInRunContainers += card;
      bytesInRunContainers += 2 + 4 * nRuns;
    } else if (card <= MAX_ARRAY_CARD) {
      arrayContainers++;
      valuesInArrayContainers += card;
      bytesInArrayContainers += card * 2;
    } else {
      bitsetContainers++;
      valuesInBitsetContainers += card;
      bytesInBitsetContainers += BITSET_BYTES;
    }
  }
  return {
    containers: numC,
    arrayContainers,
    runContainers,
    bitsetContainers,
    valuesInArrayContainers: valuesInArrayContainers >>> 0,
    valuesInRunContainers: valuesInRunContainers >>> 0,
    valuesInBitsetContainers: valuesInBitsetContainers >>> 0,
    bytesInArrayContainers,
    bytesInRunContainers,
    bytesInBitsetContainers,
    maxValue: portableMaximum(b),
    minValue: portableMinimum(b),
    size: totalSize,
    isFrozen: Boolean(isFrozen)
  };
}
function parseFrozenCroaringMeta(b) {
  const len = b.length;
  if (len < 4)
    return null;
  const header = readU32(b, len - 4);
  if ((header & 32767) !== FROZEN_COOKIE)
    return null;
  const numC = header >>> 15;
  if (numC > 65536)
    return null;
  const footerBytes = 4 + numC * 5;
  if (len < footerBytes)
    return null;
  const keysOff = len - footerBytes;
  const countsOff = keysOff + numC * 2;
  const typecodesOff = countsOff + numC * 2;
  let bitsetZoneSize = 0;
  let runZoneSize = 0;
  let arrayZoneSize = 0;
  let nonRunCard = 0;
  let prevKey = -1;
  for (let i = 0;i < numC; i++) {
    const key = readU16(b, keysOff + i * 2);
    if (key <= prevKey)
      return null;
    prevKey = key;
    const tc = b[typecodesOff + i];
    const cnt = readU16(b, countsOff + i * 2);
    if (tc === TYPECODE_BITSET) {
      const card = cnt + 1;
      if (card <= MAX_ARRAY_CARD)
        return null;
      bitsetZoneSize += BITSET_BYTES;
      nonRunCard += card;
    } else if (tc === TYPECODE_ARRAY) {
      const card = cnt + 1;
      if (card > MAX_ARRAY_CARD)
        return null;
      arrayZoneSize += card * 2;
      nonRunCard += card;
    } else if (tc === TYPECODE_RUN) {
      if (cnt === 0)
        return null;
      runZoneSize += cnt * 4;
    } else {
      return null;
    }
  }
  if (bitsetZoneSize + runZoneSize + arrayZoneSize + footerBytes !== len) {
    return null;
  }
  return {
    numC,
    keysOff,
    countsOff,
    typecodesOff,
    bitsetZoneSize,
    runZoneSize,
    arrayZoneSize,
    nonRunCard,
    offsets: null,
    runCards: null
  };
}
function frozenSize(b, meta) {
  let total = meta.nonRunCard;
  const runSize = meta.runZoneSize;
  if (runSize > 0) {
    const start = meta.bitsetZoneSize;
    const end = start + runSize;
    for (let off = start;off < end; off += 4) {
      total += readU16(b, off + 2) + 1;
    }
  }
  return total;
}
function ensureFrozenIndex(b, meta) {
  if (meta.offsets !== null)
    return;
  const numC = meta.numC;
  const offsets = new Uint32Array(numC);
  const hasRuns = meta.runZoneSize > 0;
  const runCards = hasRuns ? new Uint32Array(numC) : null;
  const countsOff = meta.countsOff;
  const typecodesOff = meta.typecodesOff;
  let bsPos = 0;
  let runPos = meta.bitsetZoneSize;
  let arrPos = meta.bitsetZoneSize + meta.runZoneSize;
  for (let i = 0;i < numC; i++) {
    const tc = b[typecodesOff + i];
    const cnt = readU16(b, countsOff + i * 2);
    if (tc === TYPECODE_BITSET) {
      offsets[i] = bsPos;
      bsPos += BITSET_BYTES;
    } else if (tc === TYPECODE_ARRAY) {
      offsets[i] = arrPos;
      arrPos += (cnt + 1) * 2;
    } else {
      offsets[i] = runPos;
      let rc = 0;
      const end = runPos + cnt * 4;
      for (let p = runPos;p < end; p += 4) {
        rc += readU16(b, p + 2) + 1;
      }
      runCards[i] = rc;
      runPos = end;
    }
  }
  meta.offsets = offsets;
  meta.runCards = runCards;
}
function frozenCroaringToBitmapData(b, metaIn) {
  const meta = metaIn ?? parseFrozenCroaringMeta(b);
  if (meta === null)
    return null;
  const numC = meta.numC;
  if (numC === 0)
    return EMPTY_BITMAP_DATA;
  if (numC === 1) {
    const key = readU16(b, meta.keysOff);
    const tc = b[meta.typecodesOff];
    const cnt = readU16(b, meta.countsOff);
    if (tc === TYPECODE_BITSET) {
      const card = cnt + 1;
      const bs = new Int32Array(allocUninitArrayBuffer(BITSET_BYTES));
      if (IS_LITTLE_ENDIAN) {
        new Uint8Array(bs.buffer).set(b.subarray(0, BITSET_BYTES));
      } else {
        for (let w = 0;w < BITSET_WORDS; w++)
          bs[w] = readI32(b, w << 2);
      }
      return createSingleContainerBitmapData(key, TYPE_BITSET, card, bs);
    }
    if (tc === TYPECODE_ARRAY) {
      const card = cnt + 1;
      const arr = new Uint16Array(card);
      if (IS_LITTLE_ENDIAN) {
        new Uint8Array(arr.buffer).set(b.subarray(0, card << 1));
      } else {
        for (let j = 0;j < card; j++)
          arr[j] = readU16(b, j << 1);
      }
      return createSingleContainerBitmapData(key, TYPE_ARRAY, card, arr);
    }
    const nRuns = cnt;
    const runs = new Uint16Array(nRuns << 1);
    if (IS_LITTLE_ENDIAN) {
      new Uint8Array(runs.buffer).set(b.subarray(0, nRuns << 2));
    }
    let rc = 0;
    for (let r = 0;r < nRuns; r++) {
      const s = IS_LITTLE_ENDIAN ? runs[r << 1] : readU16(b, r << 2);
      const lm1 = IS_LITTLE_ENDIAN ? runs[(r << 1) + 1] : readU16(b, (r << 2) + 2);
      if (!IS_LITTLE_ENDIAN) {
        runs[r << 1] = s;
        runs[(r << 1) + 1] = lm1;
      }
      if (s + lm1 > 65535)
        return null;
      rc += lm1 + 1;
    }
    return createSingleContainerBitmapData(key, TYPE_RUN, rc, runs);
  }
  const keys = new Uint16Array(numC);
  const types = new Uint8Array(numC);
  const cards = new Int32Array(numC);
  const data = new Array(numC);
  const bsZone = meta.bitsetZoneSize;
  const u16Zone = meta.runZoneSize + meta.arrayZoneSize;
  const bsSlab = bsZone > 0 ? allocUninitArrayBuffer(bsZone) : null;
  const u16Slab = u16Zone > 0 ? allocUninitArrayBuffer(u16Zone) : null;
  let bsPos = 0;
  let runPos = 0;
  let arrPos = meta.runZoneSize;
  let totalCard = 0;
  if (IS_LITTLE_ENDIAN) {
    if (bsSlab !== null) {
      new Uint8Array(bsSlab, 0, bsZone).set(b.subarray(0, bsZone), 0);
    }
    if (u16Slab !== null) {
      new Uint8Array(u16Slab, 0, u16Zone).set(b.subarray(bsZone, bsZone + u16Zone), 0);
    }
  }
  for (let i = 0;i < numC; i++) {
    keys[i] = readU16(b, meta.keysOff + i * 2);
    const tc = b[meta.typecodesOff + i];
    const cnt = readU16(b, meta.countsOff + i * 2);
    if (tc === TYPECODE_BITSET) {
      const card = cnt + 1;
      types[i] = TYPE_BITSET;
      cards[i] = card;
      totalCard += card;
      const bs = new Int32Array(bsSlab, bsPos, BITSET_WORDS);
      if (!IS_LITTLE_ENDIAN) {
        for (let w = 0;w < BITSET_WORDS; w++)
          bs[w] = readI32(b, bsPos + (w << 2));
      }
      data[i] = bs;
      bsPos += BITSET_BYTES;
    } else if (tc === TYPECODE_ARRAY) {
      const card = cnt + 1;
      types[i] = TYPE_ARRAY;
      cards[i] = card;
      totalCard += card;
      const arr = new Uint16Array(u16Slab, arrPos, card);
      if (!IS_LITTLE_ENDIAN) {
        const srcOff = bsZone + arrPos;
        for (let j = 0;j < card; j++)
          arr[j] = readU16(b, srcOff + (j << 1));
      }
      data[i] = arr;
      arrPos += card * 2;
    } else {
      const nRuns = cnt;
      types[i] = TYPE_RUN;
      const runs = new Uint16Array(u16Slab, runPos, nRuns << 1);
      const srcOff = bsZone + runPos;
      let rc = 0;
      for (let r = 0;r < nRuns; r++) {
        const s = IS_LITTLE_ENDIAN ? runs[r << 1] : readU16(b, srcOff + (r << 2));
        const lm1 = IS_LITTLE_ENDIAN ? runs[(r << 1) + 1] : readU16(b, srcOff + (r << 2) + 2);
        if (!IS_LITTLE_ENDIAN) {
          runs[r << 1] = s;
          runs[(r << 1) + 1] = lm1;
        }
        if (s + lm1 > 65535)
          return null;
        rc += lm1 + 1;
      }
      cards[i] = rc;
      totalCard += rc;
      data[i] = runs;
      runPos += nRuns * 4;
    }
  }
  return { keys, types, cards, data, len: numC, size: totalCard, k0: 0, t0: 0, c0: 0, d0: null, packed: null };
}
function getFrozenContainerCard(b, meta, idx, tc) {
  if (tc === TYPECODE_RUN)
    return meta.runCards[idx];
  return readU16(b, meta.countsOff + idx * 2) + 1;
}
function findFrozenKey(b, meta, hi) {
  const keysOff = meta.keysOff;
  let l = 0;
  let r = meta.numC;
  while (l < r) {
    const mid = l + r >>> 1;
    const k = readU16(b, keysOff + mid * 2);
    if (k < hi)
      l = mid + 1;
    else if (k > hi)
      r = mid;
    else
      return mid;
  }
  return -1;
}
function lowerBoundFrozenKey(b, meta, hi) {
  const keysOff = meta.keysOff;
  let l = 0;
  let r = meta.numC;
  while (l < r) {
    const mid = l + r >>> 1;
    if (readU16(b, keysOff + mid * 2) < hi)
      l = mid + 1;
    else
      r = mid;
  }
  return l;
}
function tcToType(tc) {
  return tc === TYPECODE_ARRAY ? TYPE_ARRAY : tc === TYPECODE_BITSET ? TYPE_BITSET : TYPE_RUN;
}
function frozenHas(b, meta, val) {
  if (!isStrictUint32(val) || meta.numC === 0)
    return false;
  const idx = findFrozenKey(b, meta, val >>> 16);
  if (idx < 0)
    return false;
  ensureFrozenIndex(b, meta);
  const tc = b[meta.typecodesOff + idx];
  const cnt = readU16(b, meta.countsOff + idx * 2);
  const type = tcToType(tc);
  return rawContainerHas(b, type, meta.offsets[idx], type === TYPE_RUN ? cnt : cnt + 1, val & 65535);
}
function frozenMinimum(b, meta) {
  if (meta.numC === 0)
    return UINT32_MAX;
  ensureFrozenIndex(b, meta);
  return rawContainerMin(b, tcToType(b[meta.typecodesOff]), meta.offsets[0], readU16(b, meta.keysOff) << 16);
}
function frozenMaximum(b, meta) {
  const numC = meta.numC;
  if (numC === 0)
    return 0;
  ensureFrozenIndex(b, meta);
  const last = numC - 1;
  const type = tcToType(b[meta.typecodesOff + last]);
  const cnt = readU16(b, meta.countsOff + last * 2);
  return rawContainerMax(b, type, meta.offsets[last], type === TYPE_RUN ? cnt : cnt + 1, readU16(b, meta.keysOff + last * 2) << 16);
}
function frozenRank(b, meta, val) {
  if (!isStrictUint32(val) || meta.numC === 0)
    return 0;
  ensureFrozenIndex(b, meta);
  const hi = val >>> 16;
  const lo = val & 65535;
  const numC = meta.numC;
  let total = 0;
  for (let i = 0;i < numC; i++) {
    const k = readU16(b, meta.keysOff + i * 2);
    const tc = b[meta.typecodesOff + i];
    const card = getFrozenContainerCard(b, meta, i, tc);
    if (k < hi)
      total += card;
    else if (k === hi) {
      if (lo === 65535)
        total += card;
      else {
        const type = tcToType(tc);
        const cnt = readU16(b, meta.countsOff + i * 2);
        total += rawContainerRank(b, type, meta.offsets[i], type === TYPE_RUN ? cnt : card, card, lo);
      }
      break;
    } else
      break;
  }
  return total;
}
function frozenSelect(b, meta, rank) {
  if (!isStrictUint32(rank) || meta.numC === 0)
    return;
  ensureFrozenIndex(b, meta);
  const numC = meta.numC;
  let rem = rank;
  for (let i = 0;i < numC; i++) {
    const tc = b[meta.typecodesOff + i];
    const card = getFrozenContainerCard(b, meta, i, tc);
    if (rem >= card) {
      rem -= card;
      continue;
    }
    const type = tcToType(tc);
    const cnt = readU16(b, meta.countsOff + i * 2);
    return rawContainerSelect(b, type, meta.offsets[i], type === TYPE_RUN ? cnt : card, readU16(b, meta.keysOff + i * 2) << 16, rem);
  }
  return;
}
function frozenRangeUint32(b, meta, offset, limit, out) {
  const maxWrite = limit < out.length ? limit : out.length;
  if (maxWrite <= 0 || offset >= UINT32_RANGE || meta.numC === 0)
    return 0;
  ensureFrozenIndex(b, meta);
  const numC = meta.numC;
  const offsets = meta.offsets;
  let startCi = 0;
  let skip = offset > 0 ? offset : 0;
  while (startCi < numC) {
    const tc = b[meta.typecodesOff + startCi];
    const card = getFrozenContainerCard(b, meta, startCi, tc);
    if (skip >= card) {
      skip -= card;
      startCi++;
    } else
      break;
  }
  if (startCi >= numC)
    return 0;
  let written = 0;
  for (let ci = startCi;ci < numC && written < maxWrite; ci++) {
    const hi = readU16(b, meta.keysOff + ci * 2) << 16;
    const type = tcToType(b[meta.typecodesOff + ci]);
    const cnt = readU16(b, meta.countsOff + ci * 2);
    written = rawContainerEmitFwd(b, type, offsets[ci], type === TYPE_RUN ? cnt : cnt + 1, hi, skip, out, written, maxWrite);
    skip = 0;
  }
  return written;
}
function frozenToUint32Reversed(b, meta, out, maxLen, skipFromEnd = 0) {
  const cap = maxLen === undefined ? out.length : maxLen < out.length ? maxLen : out.length;
  if (cap <= 0 || skipFromEnd >= UINT32_RANGE || meta.numC === 0)
    return 0;
  ensureFrozenIndex(b, meta);
  const numC = meta.numC;
  const offsets = meta.offsets;
  let skip = skipFromEnd > 0 ? skipFromEnd : 0;
  let startCi = numC - 1;
  while (startCi >= 0) {
    const tc = b[meta.typecodesOff + startCi];
    const card = getFrozenContainerCard(b, meta, startCi, tc);
    if (skip >= card) {
      skip -= card;
      startCi--;
    } else
      break;
  }
  if (startCi < 0)
    return 0;
  let written = 0;
  for (let ci = startCi;ci >= 0 && written < cap; ci--) {
    const hi = readU16(b, meta.keysOff + ci * 2) << 16;
    const type = tcToType(b[meta.typecodesOff + ci]);
    const cnt = readU16(b, meta.countsOff + ci * 2);
    written = rawContainerEmitRev(b, type, offsets[ci], type === TYPE_RUN ? cnt : cnt + 1, hi, skip, out, written, cap);
    skip = 0;
  }
  return written;
}
function frozenCreateChunkState(b, meta, reverse = false) {
  if (meta.numC > 0)
    ensureFrozenIndex(b, meta);
  return makeChunkState(meta.numC, reverse);
}
function frozenReadChunk(b, meta, state, out, reverse = false) {
  if (state.done)
    return 0;
  const cap = out.length;
  if (cap === 0)
    return 0;
  let written = 0;
  const numC = state.numC;
  const offsets = meta.offsets;
  while (written < cap) {
    if (!state.cLoaded) {
      if (reverse ? state.ci < 0 : state.ci >= numC) {
        state.done = true;
        break;
      }
      const ci = state.ci;
      const type = tcToType(b[meta.typecodesOff + ci]);
      const rawCnt = readU16(b, meta.countsOff + ci * 2);
      const cnt = type === TYPE_RUN ? rawCnt : rawCnt + 1;
      state.type = type;
      state.hi = readU16(b, meta.keysOff + ci * 2) << 16;
      state.cnt = cnt;
      state.off = offsets[ci];
      state.sub = reverse ? type === TYPE_BITSET ? 2047 : cnt - 1 : 0;
      state.runOff = 0;
      state.word = 0;
      state.wordLoaded = false;
      state.cLoaded = true;
    }
    written = reverse ? rawReadChunkStepRev(b, state, out, written, cap) : rawReadChunkStepFwd(b, state, out, written, cap);
  }
  return written;
}
function frozenHasRange(b, meta, start, end) {
  if (!(start >= 0 && end <= UINT32_RANGE && start < end) || meta.numC === 0)
    return false;
  ensureFrozenIndex(b, meta);
  const last = end - 1;
  const startHi = start >>> 16;
  const startLo = start & 65535;
  const endHi = last >>> 16;
  const endLo = last & 65535;
  const firstIdx = findFrozenKey(b, meta, startHi);
  if (firstIdx < 0)
    return false;
  for (let hi = startHi;hi <= endHi; hi++) {
    const ci = firstIdx + (hi - startHi);
    if (ci >= meta.numC || readU16(b, meta.keysOff + ci * 2) !== hi)
      return false;
    const tc = b[meta.typecodesOff + ci];
    const card = getFrozenContainerCard(b, meta, ci, tc);
    const lo0 = hi === startHi ? startLo : 0;
    const lo1 = hi === endHi ? endLo : 65535;
    if (lo0 === 0 && lo1 === 65535) {
      if (card !== 65536)
        return false;
    } else if (card < lo1 - lo0 + 1) {
      return false;
    } else if (card < 65536) {
      const type = tcToType(tc);
      const cnt = readU16(b, meta.countsOff + ci * 2);
      if (!rawContainerHasRange(b, type, meta.offsets[ci], type === TYPE_RUN ? cnt : card, lo0, lo1)) {
        return false;
      }
    }
  }
  return true;
}
function frozenRangeCardinality(b, meta, start, end) {
  if (!(start < end && end > 0 && start < UINT32_RANGE) || meta.numC === 0)
    return 0;
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e)
    return 0;
  ensureFrozenIndex(b, meta);
  const last = e - 1;
  const startHi = s >>> 16;
  const startLo = s & 65535;
  const endHi = last >>> 16;
  const endLo = last & 65535;
  let total = 0;
  for (let ci = lowerBoundFrozenKey(b, meta, startHi);ci < meta.numC; ci++) {
    const k = readU16(b, meta.keysOff + ci * 2);
    if (k > endHi)
      break;
    const tc = b[meta.typecodesOff + ci];
    const card = getFrozenContainerCard(b, meta, ci, tc);
    const lo0 = k === startHi ? startLo : 0;
    const lo1 = k === endHi ? endLo : 65535;
    if (lo0 === 0 && lo1 === 65535) {
      total += card;
    } else {
      const type = tcToType(tc);
      const cnt = readU16(b, meta.countsOff + ci * 2);
      const rCnt = type === TYPE_RUN ? cnt : card;
      const off = meta.offsets[ci];
      total += rawContainerRank(b, type, off, rCnt, card, lo1) - (lo0 > 0 ? rawContainerRank(b, type, off, rCnt, card, lo0 - 1) : 0);
    }
  }
  return total;
}
function frozenIntersectsWithRange(b, meta, start, end) {
  if (!(start < end && end > 0 && start < UINT32_RANGE) || meta.numC === 0)
    return false;
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e)
    return false;
  ensureFrozenIndex(b, meta);
  const last = e - 1;
  const startHi = s >>> 16;
  const startLo = s & 65535;
  const endHi = last >>> 16;
  const endLo = last & 65535;
  for (let ci = lowerBoundFrozenKey(b, meta, startHi);ci < meta.numC; ci++) {
    const k = readU16(b, meta.keysOff + ci * 2);
    if (k > endHi)
      break;
    if (k > startHi && k < endHi)
      return true;
    const lo0 = k === startHi ? startLo : 0;
    const lo1 = k === endHi ? endLo : 65535;
    if (lo0 === 0 && lo1 === 65535)
      return true;
    const tc = b[meta.typecodesOff + ci];
    const card = getFrozenContainerCard(b, meta, ci, tc);
    if (card === 65536)
      return true;
    const type = tcToType(tc);
    const cnt = readU16(b, meta.countsOff + ci * 2);
    if (rawContainerIntersectsRange(b, type, meta.offsets[ci], type === TYPE_RUN ? cnt : card, lo0, lo1)) {
      return true;
    }
  }
  return false;
}
function frozenStatistics(b, meta, isFrozen = true) {
  const numC = meta.numC;
  if (numC === 0)
    return emptyStats(isFrozen);
  ensureFrozenIndex(b, meta);
  let arrayContainers = 0;
  let runContainers = 0;
  let bitsetContainers = 0;
  let valuesInArrayContainers = 0;
  let valuesInRunContainers = 0;
  let valuesInBitsetContainers = 0;
  let bytesInArrayContainers = 0;
  let bytesInRunContainers = 0;
  let bytesInBitsetContainers = 0;
  let totalSize = 0;
  for (let i = 0;i < numC; i++) {
    const tc = b[meta.typecodesOff + i];
    const cnt = readU16(b, meta.countsOff + i * 2);
    if (tc === TYPECODE_BITSET) {
      const card = cnt + 1;
      bitsetContainers++;
      valuesInBitsetContainers += card;
      bytesInBitsetContainers += BITSET_BYTES;
      totalSize += card;
    } else if (tc === TYPECODE_ARRAY) {
      const card = cnt + 1;
      arrayContainers++;
      valuesInArrayContainers += card;
      bytesInArrayContainers += card * 2;
      totalSize += card;
    } else {
      const card = meta.runCards[i];
      runContainers++;
      valuesInRunContainers += card;
      bytesInRunContainers += 2 + 4 * cnt;
      totalSize += card;
    }
  }
  return {
    containers: numC,
    arrayContainers,
    runContainers,
    bitsetContainers,
    valuesInArrayContainers: valuesInArrayContainers >>> 0,
    valuesInRunContainers: valuesInRunContainers >>> 0,
    valuesInBitsetContainers: valuesInBitsetContainers >>> 0,
    bytesInArrayContainers,
    bytesInRunContainers,
    bytesInBitsetContainers,
    maxValue: frozenMaximum(b, meta),
    minValue: frozenMinimum(b, meta),
    size: totalSize,
    isFrozen: Boolean(isFrozen)
  };
}
var FROZEN_BS_A = new Int32Array(BITSET_WORDS);
var FROZEN_BS_A_U8 = new Uint8Array(FROZEN_BS_A.buffer);
var FROZEN_BS_B = new Int32Array(BITSET_WORDS);
var FROZEN_BS_B_U8 = new Uint8Array(FROZEN_BS_B.buffer);
var FROZEN_U16_A = new Uint16Array(65536);
var FROZEN_U16_A_U8 = new Uint8Array(FROZEN_U16_A.buffer);
var FROZEN_U16_B = new Uint16Array(65536);
var FROZEN_U16_B_U8 = new Uint8Array(FROZEN_U16_B.buffer);
function makeFrozenCursor() {
  return {
    kind: 0,
    numC: 0,
    bm: null,
    buf: null,
    meta: null,
    hasRun: false,
    rbOff: 0,
    descOff: 0,
    hasOffsets: true,
    offsetsOff: 0,
    smallOffs: new Uint32Array(4),
    cType: 0,
    cCard: 0,
    cData: null
  };
}
var FROZEN_CUR_A = makeFrozenCursor();
var FROZEN_CUR_B = makeFrozenCursor();
function initFrozenCursor(cur, bm, port, cro, meta) {
  if (bm !== null) {
    cur.kind = 0;
    cur.numC = bm.len;
    cur.bm = bm;
    cur.buf = null;
    cur.meta = null;
    return bm.len;
  }
  if (cro !== null && meta !== null) {
    cur.kind = 2;
    cur.numC = meta.numC;
    cur.bm = null;
    cur.buf = cro;
    cur.meta = meta;
    if (meta.numC > 0)
      ensureFrozenIndex(cro, meta);
    return meta.numC;
  }
  if (port !== null) {
    const cookieWord = readU32(port, 0);
    const low16 = cookieWord & 65535;
    let numC;
    let hasRun;
    let rbOff;
    let descOff;
    let hasOffsets;
    let offsetsOff;
    if (low16 === SERIAL_COOKIE_NO_RUN) {
      numC = readU32(port, 4);
      hasRun = false;
      rbOff = 0;
      descOff = 8;
      hasOffsets = true;
      offsetsOff = 8 + (numC << 2);
    } else {
      numC = (cookieWord >>> 16) + 1;
      hasRun = true;
      rbOff = 4;
      descOff = 4 + (numC + 7 >> 3);
      hasOffsets = numC >= NO_OFFSET_THRESHOLD;
      offsetsOff = descOff + (numC << 2);
      if (!hasOffsets && numC > 0) {
        let off = offsetsOff;
        const small = cur.smallOffs;
        for (let i = 0;i < numC; i++) {
          small[i] = off;
          const isRun = (port[rbOff + (i >> 3)] >> (i & 7) & 1) !== 0;
          if (isRun) {
            off += 2 + (readU16(port, off) << 2);
          } else {
            const card = readU16(port, descOff + (i << 2) + 2) + 1;
            off += card <= MAX_ARRAY_CARD ? card << 1 : BITSET_BYTES;
          }
        }
      }
    }
    cur.kind = 1;
    cur.numC = numC;
    cur.bm = null;
    cur.buf = port;
    cur.meta = null;
    cur.hasRun = hasRun;
    cur.rbOff = rbOff;
    cur.descOff = descOff;
    cur.hasOffsets = hasOffsets;
    cur.offsetsOff = offsetsOff;
    return numC;
  }
  cur.kind = 0;
  cur.numC = 0;
  cur.bm = null;
  cur.buf = null;
  cur.meta = null;
  return 0;
}
function releaseFrozenCursors() {
  FROZEN_CUR_A.bm = null;
  FROZEN_CUR_A.buf = null;
  FROZEN_CUR_A.meta = null;
  FROZEN_CUR_A.cData = null;
  FROZEN_CUR_B.bm = null;
  FROZEN_CUR_B.buf = null;
  FROZEN_CUR_B.meta = null;
  FROZEN_CUR_B.cData = null;
}
function cursorKey(cur, idx) {
  const kind = cur.kind;
  if (kind === 0) {
    const bm = cur.bm;
    if (bm.d0 !== null)
      return bm.k0;
    if (bm.packed !== null)
      return bm.packed[idx << 2];
    return bm.keys[idx];
  }
  const b = cur.buf;
  if (kind === 1) {
    const p = cur.descOff + (idx << 2);
    return b[p] | b[p + 1] << 8;
  }
  const p = cur.meta.keysOff + (idx << 1);
  return b[p] | b[p + 1] << 8;
}
function cursorCardOnly(cur, idx) {
  const kind = cur.kind;
  if (kind === 0) {
    const bm = cur.bm;
    if (bm.d0 !== null)
      return bm.c0;
    if (bm.packed !== null)
      return bm.packed[(idx << 2) + 2] + 1;
    return bm.cards[idx];
  }
  const b = cur.buf;
  if (kind === 1) {
    const p = cur.descOff + (idx << 2) + 2;
    return (b[p] | b[p + 1] << 8) + 1;
  }
  const m = cur.meta;
  const tc = b[m.typecodesOff + idx];
  if (tc === TYPECODE_RUN)
    return m.runCards[idx];
  const p = m.countsOff + (idx << 1);
  return (b[p] | b[p + 1] << 8) + 1;
}
function loadRawBitset(b, off, slot) {
  if (IS_LITTLE_ENDIAN) {
    const absOff = b.byteOffset + off;
    if ((absOff & 3) === 0) {
      return new Int32Array(b.buffer, absOff, BITSET_WORDS);
    }
    const dstU8 = slot === 0 ? FROZEN_BS_A_U8 : FROZEN_BS_B_U8;
    dstU8.set(b.subarray(off, off + BITSET_BYTES));
    return slot === 0 ? FROZEN_BS_A : FROZEN_BS_B;
  }
  const dst = slot === 0 ? FROZEN_BS_A : FROZEN_BS_B;
  for (let w = 0;w < BITSET_WORDS; w++)
    dst[w] = readI32(b, off + (w << 2));
  return dst;
}
function loadRawArray(b, off, card, slot) {
  if (IS_LITTLE_ENDIAN && card > 32) {
    const absOff = b.byteOffset + off;
    if ((absOff & 1) === 0) {
      return new Uint16Array(b.buffer, absOff, card);
    }
    const dstU8 = slot === 0 ? FROZEN_U16_A_U8 : FROZEN_U16_B_U8;
    dstU8.set(b.subarray(off, off + (card << 1)));
    return slot === 0 ? FROZEN_U16_A : FROZEN_U16_B;
  }
  const dst = slot === 0 ? FROZEN_U16_A : FROZEN_U16_B;
  let p = off;
  for (let j = 0;j < card; j++) {
    dst[j] = b[p] | b[p + 1] << 8;
    p += 2;
  }
  return dst;
}
function loadRawRun(b, off, nRuns, slot) {
  const u16Len = nRuns << 1;
  if (IS_LITTLE_ENDIAN) {
    const absOff = b.byteOffset + off;
    if ((absOff & 1) === 0) {
      return new Uint16Array(b.buffer, absOff, u16Len);
    }
    const dstU8 = slot === 0 ? FROZEN_U16_A_U8 : FROZEN_U16_B_U8;
    dstU8.set(b.subarray(off, off + (nRuns << 2)));
    return (slot === 0 ? FROZEN_U16_A : FROZEN_U16_B).subarray(0, u16Len);
  }
  const dst = slot === 0 ? FROZEN_U16_A : FROZEN_U16_B;
  let p = off;
  for (let j = 0;j < u16Len; j++) {
    dst[j] = b[p] | b[p + 1] << 8;
    p += 2;
  }
  return dst.subarray(0, u16Len);
}
function cursorLoadContainer(cur, idx, slot) {
  const kind = cur.kind;
  if (kind === 0) {
    const bm = cur.bm;
    if (bm.d0 !== null) {
      cur.cType = bm.t0;
      cur.cCard = bm.c0;
      cur.cData = bm.d0;
    } else if (bm.packed !== null) {
      const bp = bm.packed;
      const h = idx << 2;
      cur.cType = bp[h + 1];
      cur.cCard = bp[h + 2] + 1;
      const off = bp[h + 3];
      const end = idx + 1 < bm.len ? bp[(idx + 1 << 2) + 3] : bp[bm.len << 2];
      cur.cData = bp.subarray(off, end);
    } else {
      cur.cType = bm.types[idx];
      cur.cCard = bm.cards[idx];
      cur.cData = bm.data[idx];
    }
    return;
  }
  const b = cur.buf;
  if (kind === 1) {
    const p = cur.descOff + (idx << 2) + 2;
    const card = (b[p] | b[p + 1] << 8) + 1;
    const isRun = cur.hasRun && (b[cur.rbOff + (idx >> 3)] >> (idx & 7) & 1) !== 0;
    const off = cur.hasOffsets ? readU32(b, cur.offsetsOff + (idx << 2)) : cur.smallOffs[idx];
    cur.cCard = card;
    if (isRun) {
      const nRuns = b[off] | b[off + 1] << 8;
      cur.cType = TYPE_RUN;
      cur.cData = loadRawRun(b, off + 2, nRuns, slot);
    } else if (card <= MAX_ARRAY_CARD) {
      cur.cType = TYPE_ARRAY;
      cur.cData = loadRawArray(b, off, card, slot);
    } else {
      cur.cType = TYPE_BITSET;
      cur.cData = loadRawBitset(b, off, slot);
    }
    return;
  }
  const m = cur.meta;
  const tc = b[m.typecodesOff + idx];
  const cnt = readU16(b, m.countsOff + (idx << 1));
  const off = m.offsets[idx];
  if (tc === TYPECODE_BITSET) {
    cur.cType = TYPE_BITSET;
    cur.cCard = cnt + 1;
    cur.cData = loadRawBitset(b, off, slot);
  } else if (tc === TYPECODE_ARRAY) {
    cur.cType = TYPE_ARRAY;
    cur.cCard = cnt + 1;
    cur.cData = loadRawArray(b, off, cnt + 1, slot);
  } else {
    cur.cType = TYPE_RUN;
    cur.cCard = m.runCards[idx];
    cur.cData = loadRawRun(b, off, cnt, slot);
  }
}
function frozenAnd(bmA, portA, croA, metaA, bmB, portB, croB, metaB) {
  const na = initFrozenCursor(FROZEN_CUR_A, bmA, portA, croA, metaA);
  const nb = initFrozenCursor(FROZEN_CUR_B, bmB, portB, croB, metaB);
  if (na === 0 || nb === 0) {
    releaseFrozenCursors();
    return createEmptyBitmapData(0);
  }
  let directMax = 0;
  if (na <= 16 && nb <= 16) {
    let pa = 0;
    let pb = 0;
    while (pa < na && pb < nb) {
      const ka = cursorKey(FROZEN_CUR_A, pa);
      const kb = cursorKey(FROZEN_CUR_B, pb);
      if (ka < kb)
        pa++;
      else if (kb < ka)
        pb++;
      else {
        if (cursorCardOnly(FROZEN_CUR_A, pa) > MAX_ARRAY_CARD && cursorCardOnly(FROZEN_CUR_B, pb) > MAX_ARRAY_CARD) {
          directMax++;
        }
        pa++;
        pb++;
      }
    }
  }
  const out = createEmptyBitmapData(na < nb ? na : nb);
  const pool = createBitsetPool(directMax);
  let ia = 0;
  let ib = 0;
  while (ia < na && ib < nb) {
    const ka = cursorKey(FROZEN_CUR_A, ia);
    const kb = cursorKey(FROZEN_CUR_B, ib);
    if (ka < kb) {
      ia++;
    } else if (kb < ka) {
      ib++;
    } else {
      cursorLoadContainer(FROZEN_CUR_A, ia, 0);
      cursorLoadContainer(FROZEN_CUR_B, ib, 1);
      emitContainerAnd(out, ka, FROZEN_CUR_A.cType, FROZEN_CUR_A.cCard, FROZEN_CUR_A.cData, FROZEN_CUR_B.cType, FROZEN_CUR_B.cCard, FROZEN_CUR_B.cData, pool);
      ia++;
      ib++;
    }
  }
  flushBitsetPool(out, pool);
  releaseFrozenCursors();
  return out;
}
function frozenAndCard(bmA, portA, croA, metaA, bmB, portB, croB, metaB) {
  const na = initFrozenCursor(FROZEN_CUR_A, bmA, portA, croA, metaA);
  const nb = initFrozenCursor(FROZEN_CUR_B, bmB, portB, croB, metaB);
  if (na === 0 || nb === 0) {
    releaseFrozenCursors();
    return 0;
  }
  let total = 0;
  let ia = 0;
  let ib = 0;
  while (ia < na && ib < nb) {
    const ka = cursorKey(FROZEN_CUR_A, ia);
    const kb = cursorKey(FROZEN_CUR_B, ib);
    if (ka < kb) {
      ia++;
    } else if (kb < ka) {
      ib++;
    } else {
      const ca = cursorCardOnly(FROZEN_CUR_A, ia);
      const cb = cursorCardOnly(FROZEN_CUR_B, ib);
      if (ca === 65536) {
        total += cb;
      } else if (cb === 65536) {
        total += ca;
      } else {
        cursorLoadContainer(FROZEN_CUR_A, ia, 0);
        cursorLoadContainer(FROZEN_CUR_B, ib, 1);
        total += opContainerAndCard(FROZEN_CUR_A.cType, FROZEN_CUR_A.cCard, FROZEN_CUR_A.cData, FROZEN_CUR_B.cType, FROZEN_CUR_B.cCard, FROZEN_CUR_B.cData);
      }
      ia++;
      ib++;
    }
  }
  releaseFrozenCursors();
  return total;
}
function frozenIntersects(bmA, portA, croA, metaA, bmB, portB, croB, metaB) {
  const na = initFrozenCursor(FROZEN_CUR_A, bmA, portA, croA, metaA);
  const nb = initFrozenCursor(FROZEN_CUR_B, bmB, portB, croB, metaB);
  if (na === 0 || nb === 0) {
    releaseFrozenCursors();
    return false;
  }
  let hit = false;
  let ia = 0;
  let ib = 0;
  while (ia < na && ib < nb) {
    const ka = cursorKey(FROZEN_CUR_A, ia);
    const kb = cursorKey(FROZEN_CUR_B, ib);
    if (ka < kb) {
      ia++;
    } else if (kb < ka) {
      ib++;
    } else {
      const ca = cursorCardOnly(FROZEN_CUR_A, ia);
      const cb = cursorCardOnly(FROZEN_CUR_B, ib);
      if (ca + cb > 65536) {
        hit = true;
        break;
      }
      cursorLoadContainer(FROZEN_CUR_A, ia, 0);
      cursorLoadContainer(FROZEN_CUR_B, ib, 1);
      if (opContainerIntersects(FROZEN_CUR_A.cType, FROZEN_CUR_A.cCard, FROZEN_CUR_A.cData, FROZEN_CUR_B.cType, FROZEN_CUR_B.cCard, FROZEN_CUR_B.cData)) {
        hit = true;
        break;
      }
      ia++;
      ib++;
    }
  }
  releaseFrozenCursors();
  return hit;
}
function frozenIsSubset(bmA, portA, croA, metaA, bmB, portB, croB, metaB) {
  const na = initFrozenCursor(FROZEN_CUR_A, bmA, portA, croA, metaA);
  const nb = initFrozenCursor(FROZEN_CUR_B, bmB, portB, croB, metaB);
  if (na > nb) {
    releaseFrozenCursors();
    return false;
  }
  if (na === 0) {
    releaseFrozenCursors();
    return true;
  }
  let ok = true;
  let ia = 0;
  let ib = 0;
  while (ia < na) {
    if (ib >= nb) {
      ok = false;
      break;
    }
    const ka = cursorKey(FROZEN_CUR_A, ia);
    const kb = cursorKey(FROZEN_CUR_B, ib);
    if (ka < kb) {
      ok = false;
      break;
    }
    if (kb < ka) {
      ib++;
    } else {
      const ca = cursorCardOnly(FROZEN_CUR_A, ia);
      const cb = cursorCardOnly(FROZEN_CUR_B, ib);
      if (ca > cb) {
        ok = false;
        break;
      }
      if (cb < 65536) {
        cursorLoadContainer(FROZEN_CUR_A, ia, 0);
        cursorLoadContainer(FROZEN_CUR_B, ib, 1);
        if (!opContainerIsSubset(FROZEN_CUR_A.cType, FROZEN_CUR_A.cCard, FROZEN_CUR_A.cData, FROZEN_CUR_B.cType, FROZEN_CUR_B.cCard, FROZEN_CUR_B.cData)) {
          ok = false;
          break;
        }
      }
      ia++;
      ib++;
    }
  }
  releaseFrozenCursors();
  return ok;
}
function serializeUint32Array(u32arr, outBuf) {
  const count = u32arr.length;
  const reqBytes = count * 4;
  const { destU8, result } = prepareSerializeOut(reqBytes, outBuf, false);
  if (count > 0) {
    if (IS_LITTLE_ENDIAN) {
      destU8.set(new Uint8Array(u32arr.buffer, u32arr.byteOffset, reqBytes), 0);
    } else {
      for (let i = 0;i < count; i++)
        writeU32(destU8, i * 4, u32arr[i]);
    }
  }
  return result;
}
function deserializeUint32Array(buf) {
  if (buf === null || buf === undefined)
    return new Uint32Array(0);
  const u8 = toUint8Array(buf);
  if (u8 === null) {
    throw new Error("RoaringBitmap32 deserialization buffer argument was invalid");
  }
  const len = u8.byteLength;
  if (len === 0)
    return new Uint32Array(0);
  if ((len & 3) !== 0) {
    throw new Error("RoaringBitmap32 deserialization - uint32_array buffer length must be a multiple of 4");
  }
  const count = len >>> 2;
  const out = new Uint32Array(count);
  if (IS_LITTLE_ENDIAN) {
    new Uint8Array(out.buffer).set(u8);
  } else {
    for (let i = 0;i < count; i++)
      out[i] = readU32(u8, i * 4);
  }
  return out;
}
function serializeTextFormat(u32arr, format) {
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
      sep = `
`;
      suffix = `
`;
      emptyResult = `
`;
      break;
    case "json_array":
      sep = ",";
      prefix = "[";
      suffix = "]";
      emptyResult = "[]";
      break;
    default:
      throw new Error(`RoaringBitmap32 text serialization format "${format}" is invalid`);
  }
  const len = u32arr.length;
  if (len === 0)
    return emptyResult;
  const CHUNK = 8192;
  if (len <= CHUNK) {
    const parts = new Array(len);
    for (let i = 0;i < len; i++)
      parts[i] = u32arr[i];
    return prefix + parts.join(sep) + suffix;
  }
  const chunks = [];
  const parts = new Array(CHUNK);
  let offset = 0;
  while (offset < len) {
    const end = offset + CHUNK < len ? offset + CHUNK : len;
    const n = end - offset;
    for (let i = 0;i < n; i++)
      parts[i] = u32arr[offset + i];
    chunks.push(n === CHUNK ? parts.join(sep) : parts.slice(0, n).join(sep));
    offset = end;
  }
  return prefix + chunks.join(sep) + suffix;
}
function deserializeTextFormat(buf, format) {
  if (!isTextFormat(format)) {
    throw new Error(`RoaringBitmap32 text deserialization format "${format}" is invalid`);
  }
  if (buf === null || buf === undefined)
    return new Uint32Array(0);
  let u8;
  if (typeof buf === "string") {
    if (buf.length === 0)
      return new Uint32Array(0);
    if (NodeBuffer !== null) {
      u8 = NodeBuffer.from(buf, "utf8");
    } else if (typeof TextEncoder === "function") {
      u8 = new TextEncoder().encode(buf);
    } else {
      u8 = new Uint8Array(buf.length);
      for (let i = 0;i < buf.length; i++)
        u8[i] = buf.charCodeAt(i) & 255;
    }
  } else {
    u8 = toUint8Array(buf);
    if (u8 === null) {
      throw new Error("RoaringBitmap32 deserialization buffer argument was invalid");
    }
  }
  const len = u8.byteLength;
  if (len === 0)
    return new Uint32Array(0);
  let cap = Math.min(Math.max(16, len >>> 2), 65536);
  let out = new Uint32Array(cap);
  let count = 0;
  let inNumber = false;
  let isNegative = false;
  let overflow = false;
  let acc = 0;
  for (let i = 0;i < len; i++) {
    const c = u8[i];
    if (c >= 48 && c <= 57) {
      const digit = c - 48;
      if (!inNumber) {
        inNumber = true;
        acc = digit;
        overflow = false;
      } else if (!overflow) {
        acc = acc * 10 + digit;
        if (acc > 4294967295)
          overflow = true;
      }
    } else {
      if (inNumber) {
        if (!isNegative && !overflow) {
          if (count === cap) {
            cap = cap < 65536 ? cap * 2 : cap + (cap >>> 1);
            const next = new Uint32Array(cap);
            next.set(out);
            out = next;
          }
          out[count++] = acc;
        }
        inNumber = false;
        overflow = false;
      }
      isNegative = c === 45;
    }
  }
  if (inNumber && !isNegative && !overflow) {
    if (count === cap) {
      const next = new Uint32Array(count + 1);
      next.set(out);
      out = next;
    }
    out[count++] = acc;
  }
  return count === out.length ? out : out.subarray(0, count);
}

// ts/src/iterators32.ts
var { defineProperty } = Reflect;

class RoaringBitmap32IteratorResult {
  value;
  done;
  constructor() {
    this.value = undefined;
    this.done = true;
  }
}
var _iteratorBufferPoolMax = 32;
var _iteratorBufferPoolDefaultLen = 2048;
var _iteratorBufferPool = new Array(_iteratorBufferPoolMax);
var _iteratorBufferPoolLen = 0;
var _symbolDispose = Symbol.dispose;
function normalizeIteratorChunkLength(length) {
  const n = Number(length);
  if (!Number.isFinite(n) || n <= 0) {
    return _iteratorBufferPoolDefaultLen;
  }
  if (n > 16777216) {
    return 16777216;
  }
  const normalized = Math.floor(n);
  return normalized > 0 ? normalized : 1;
}
function acquireIteratorBuffer(length) {
  if (length === _iteratorBufferPoolDefaultLen && _iteratorBufferPoolLen > 0) {
    const buf = _iteratorBufferPool[--_iteratorBufferPoolLen];
    _iteratorBufferPool[_iteratorBufferPoolLen] = undefined;
    return buf;
  }
  return new Uint32Array(length);
}
function releaseIteratorBuffer(buffer) {
  if (_iteratorBufferPoolLen < _iteratorBufferPoolMax) {
    _iteratorBufferPool[_iteratorBufferPoolLen++] = buffer;
  }
}
function createIterator32Classes(deps) {
  const { getRoaringBitmap32, createChunkReader } = deps;
  function normalizeIteratorInputs(bitmap, buffer) {
    const RoaringBitmap32Ctor = getRoaringBitmap32();
    let done = false;
    let resolvedBitmap = null;
    if (bitmap instanceof RoaringBitmap32Ctor) {
      resolvedBitmap = bitmap;
      done = false;
    } else if (bitmap === undefined || bitmap === null) {
      resolvedBitmap = null;
      done = true;
    } else {
      throw new TypeError("RoaringBitmap32Iterator constructor expects a RoaringBitmap32 instance");
    }
    let chunk = null;
    let bufferLength = 0;
    let bufferReusable = false;
    if (!done) {
      if (typeof buffer === "number") {
        bufferLength = normalizeIteratorChunkLength(buffer);
        bufferReusable = bufferLength === _iteratorBufferPoolDefaultLen;
      } else if (buffer instanceof Uint32Array) {
        if (buffer.length === 0) {
          throw new TypeError("RoaringBitmap32Iterator buffer must have a positive length");
        }
        chunk = buffer;
        bufferLength = buffer.length;
        bufferReusable = false;
      } else if (buffer === undefined) {
        bufferLength = _iteratorBufferPoolDefaultLen;
        bufferReusable = true;
      } else {
        throw new TypeError("RoaringBitmap32Iterator buffer must be a number or a Uint32Array");
      }
    }
    return { bitmap: resolvedBitmap, chunk, bufferLength, bufferReusable, done };
  }
  function defineRoaringBitmap32Iterator(reverse, name) {
    function Iterator(bitmapArg, bufferArg = _iteratorBufferPoolDefaultLen) {
      if (!new.target) {
        return new Iterator(bitmapArg, bufferArg);
      }
      let result = null;
      let reader = null;
      let chunk = null;
      let bufferReusable = false;
      let bufferLength = 0;
      let bufferIndex = 0;
      let bufferCount = 0;
      let done = false;
      let trackedBitmap = null;
      let snapshotVersion = undefined;
      const init = normalizeIteratorInputs(bitmapArg, bufferArg);
      let pendingBitmap = init.bitmap;
      chunk = init.chunk;
      bufferLength = init.bufferLength;
      bufferReusable = init.bufferReusable;
      done = init.done;
      function cleanup() {
        if (reader !== null) {
          if (typeof reader.close === "function") {
            reader.close();
          }
          reader = null;
        }
        if (bufferReusable && chunk !== null) {
          releaseIteratorBuffer(chunk);
        }
        pendingBitmap = null;
        trackedBitmap = null;
        snapshotVersion = undefined;
        chunk = null;
        bufferReusable = false;
        done = true;
      }
      this.next = function next() {
        if (done) {
          result ||= new RoaringBitmap32IteratorResult;
          result.value = undefined;
          result.done = true;
          return result;
        }
        while (bufferIndex >= bufferCount) {
          if (reader === null) {
            if (chunk === null) {
              chunk = acquireIteratorBuffer(bufferLength);
            }
            trackedBitmap = pendingBitmap;
            snapshotVersion = pendingBitmap !== null ? pendingBitmap._version : undefined;
            try {
              reader = createChunkReader(pendingBitmap, chunk, reverse);
              bufferCount = typeof reader.n === "number" ? reader.n : reader.fill();
            } catch (err) {
              cleanup();
              throw err;
            }
            pendingBitmap = null;
          } else {
            if (snapshotVersion !== undefined && trackedBitmap !== null && trackedBitmap._version !== snapshotVersion) {
              cleanup();
              throw new Error("RoaringBitmap32 iterator - bitmap changed while iterating");
            }
            try {
              bufferCount = reader.fill();
            } catch (err) {
              cleanup();
              throw err;
            }
          }
          bufferIndex = 0;
          if (bufferCount <= 0) {
            cleanup();
            result ||= new RoaringBitmap32IteratorResult;
            result.value = undefined;
            result.done = true;
            return result;
          }
        }
        result = result || new RoaringBitmap32IteratorResult;
        result.value = chunk[bufferIndex++];
        result.done = false;
        return result;
      };
      const iteratorReturn = function iteratorReturn(value) {
        result ||= new RoaringBitmap32IteratorResult;
        if (!done) {
          cleanup();
        }
        result.value = value;
        result.done = true;
        return result;
      };
      this.return = iteratorReturn;
      return this;
    }
    defineProperty(Iterator, "name", {
      value: name,
      configurable: true,
      enumerable: false,
      writable: false
    });
    const proto = Iterator.prototype;
    proto[Symbol.iterator] = function() {
      return this;
    };
    proto.dispose = function dispose(value) {
      return this.return(value);
    };
    if (_symbolDispose !== undefined) {
      proto[_symbolDispose] = proto.dispose;
    }
    defineProperty(Iterator, "default", {
      value: Iterator,
      writable: false,
      configurable: false,
      enumerable: true
    });
    return Iterator;
  }
  const RoaringBitmap32Iterator = defineRoaringBitmap32Iterator(false, "RoaringBitmap32Iterator");
  const RoaringBitmap32ReverseIterator = defineRoaringBitmap32Iterator(true, "RoaringBitmap32ReverseIterator");
  return {
    RoaringBitmap32Iterator,
    RoaringBitmap32ReverseIterator
  };
}

// ts/src/bitmap32.ts
var MAX_STRING_LEN = 536870880;
var FROZEN_ERROR_MSG = "This bitmap is frozen and cannot be modified";
var SYM_CELL = Symbol("roaring.cell");
var SYM_FROZEN = Symbol("roaring.frozen");
var SYM_VIEW = Symbol("roaring.readonlyView");
var SYM_FAST = Symbol("roaring.fast");
var _fastCell = null;
var _fastSize = 0;
var _fastFrozen = 0;
var _instancesCount = 0;
function getRoaringUsedMemory() {
  return 0;
}
function createCell(bm, frozen = null) {
  return { bm, frozen, version: 0 };
}
function ensureMutableBm(cell) {
  const bm = cell.bm;
  if (bm === EMPTY_BITMAP_DATA) {
    const fresh = createEmptyBitmapData(0);
    cell.bm = fresh;
    return fresh;
  }
  return bm;
}
function cellSize(cell) {
  if (cell.bm !== null) {
    return bitmapGetSize(cell.bm);
  }
  const f = cell.frozen;
  if (f === null)
    return 0;
  if (f.size < 0) {
    if (f.croaring !== null) {
      f.size = frozenSize(f.croaring, f.meta);
    } else if (f.portable !== null) {
      f.size = portableSize(f.portable);
    } else {
      f.size = 0;
    }
  }
  return f.size;
}
function isCellEmptyFast(cell) {
  if (cell.bm !== null) {
    return cell.bm.len === 0;
  }
  const f = cell.frozen;
  if (f === null || f.size === 0)
    return true;
  if (f.croaring !== null) {
    return f.meta.numC === 0;
  }
  if (f.portable !== null) {
    const fp = f.portable;
    return fp === EMPTY_PORTABLE || fp.byteLength === 8 && fp[4] === 0 && fp[5] === 0 && fp[6] === 0 && fp[7] === 0;
  }
  return true;
}
function cellAsBitmapData(cell) {
  if (cell.bm !== null) {
    return cell.bm;
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null) {
      const res = frozenCroaringToBitmapData(f.croaring, f.meta);
      if (res === null) {
        throw new Error("RoaringBitmap32 - invalid unsafe_frozen_croaring view");
      }
      return res;
    }
    if (f.portable !== null) {
      return frozenPortableToBitmapData(f.portable);
    }
  }
  return EMPTY_BITMAP_DATA;
}
function cellCloneToBitmapData(cell) {
  if (cell.bm !== null) {
    return cell.bm.len === 0 ? EMPTY_BITMAP_DATA : bitmapClone(cell.bm);
  }
  return cellAsBitmapData(cell);
}
function cellAnd(cellA, cellB) {
  if (cellA.bm !== null && cellB.bm !== null) {
    return bitmapAnd(cellA.bm, cellB.bm);
  }
  const fA = cellA.frozen;
  const fB = cellB.frozen;
  return frozenAnd(cellA.bm, fA !== null ? fA.portable : null, fA !== null ? fA.croaring : null, fA !== null ? fA.meta : null, cellB.bm, fB !== null ? fB.portable : null, fB !== null ? fB.croaring : null, fB !== null ? fB.meta : null);
}
function cellAndCard(cellA, cellB) {
  if (cellA.bm !== null && cellB.bm !== null) {
    return bitmapAndCard(cellA.bm, cellB.bm);
  }
  const fA = cellA.frozen;
  const fB = cellB.frozen;
  return frozenAndCard(cellA.bm, fA !== null ? fA.portable : null, fA !== null ? fA.croaring : null, fA !== null ? fA.meta : null, cellB.bm, fB !== null ? fB.portable : null, fB !== null ? fB.croaring : null, fB !== null ? fB.meta : null);
}
function cellIntersects(cellA, cellB) {
  if (cellA.bm !== null && cellB.bm !== null) {
    return bitmapIntersects(cellA.bm, cellB.bm);
  }
  const fA = cellA.frozen;
  const fB = cellB.frozen;
  return frozenIntersects(cellA.bm, fA !== null ? fA.portable : null, fA !== null ? fA.croaring : null, fA !== null ? fA.meta : null, cellB.bm, fB !== null ? fB.portable : null, fB !== null ? fB.croaring : null, fB !== null ? fB.meta : null);
}
function cellIsSubset(cellA, cellB) {
  if (cellA.bm !== null && cellB.bm !== null) {
    return bitmapIsSubset(cellA.bm, cellB.bm);
  }
  const fA = cellA.frozen;
  const fB = cellB.frozen;
  return frozenIsSubset(cellA.bm, fA !== null ? fA.portable : null, fA !== null ? fA.croaring : null, fA !== null ? fA.meta : null, cellB.bm, fB !== null ? fB.portable : null, fB !== null ? fB.croaring : null, fB !== null ? fB.meta : null);
}
function syncBitmapProps(bm, cell) {
  const sz = cell.bm !== null ? bitmapGetSize(cell.bm) : cellSize(cell);
  const m = bm;
  m.size = sz;
  m.isEmpty = sz === 0;
}
var DESC_SIZE = {
  get() {
    return cellSize(this[SYM_CELL]);
  },
  enumerable: true,
  configurable: true
};
var DESC_IS_EMPTY = {
  get() {
    return isCellEmptyFast(this[SYM_CELL]);
  },
  enumerable: true,
  configurable: true
};
var DESC_IS_FROZEN = {
  get() {
    return this[SYM_FROZEN] !== 0;
  },
  enumerable: true,
  configurable: true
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
    bm.isFrozen = true;
    return true;
  }
  return false;
}
function endTempFreeze(bm, acquired) {
  if (acquired && bm[SYM_FROZEN] > 0) {
    bm[SYM_FROZEN]--;
    bm.isFrozen = bm[SYM_FROZEN] !== 0;
  }
}
function toUint32Fast(val) {
  if (typeof val === "number") {
    if (val >>> 0 === val)
      return val === 0 ? 0 : val;
    if (!(val > -1 && val < UINT32_RANGE))
      return -1;
    const t = Math.trunc(val);
    return t === 0 ? 0 : t;
  }
  if (val === null || val === undefined)
    return -1;
  const num = +val;
  if (!(num > -1 && num < UINT32_RANGE))
    return -1;
  const t = Math.trunc(num);
  return t === 0 ? 0 : t;
}
function toV8Integer(val) {
  const n = +val;
  if (Number.isNaN(n) || n === 0)
    return 0;
  if (!Number.isFinite(n))
    return n;
  return Math.trunc(n);
}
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
    max = UINT32_RANGE;
  } else if (typeof arg1 === "number") {
    max = arg1;
  } else {
    return null;
  }
  if (Number.isNaN(min) || Number.isNaN(max) || min > UINT32_MAX || max <= 0) {
    return null;
  }
  if (min < 0)
    min = 0;
  min = Math.ceil(min);
  max = Math.ceil(max);
  if (max > UINT32_RANGE)
    max = UINT32_RANGE;
  if (!(min < UINT32_RANGE && min < max))
    return null;
  return [min, max];
}
function clampNonNegInt(val, fallback) {
  if (typeof val !== "number" || Number.isNaN(val))
    return fallback;
  if (val <= 0)
    return 0;
  if (val >= UINT32_RANGE)
    return UINT32_RANGE;
  return Math.floor(val);
}
function parseRangeU32LimitOrOffset(val, name) {
  if (typeof val !== "number" || Number.isNaN(val)) {
    throw new Error(`RoaringBitmap32::rangeUint32Array - ${name} argument must be a valid integer`);
  }
  if (val <= 0)
    return 0;
  if (val >= UINT32_RANGE)
    return UINT32_RANGE;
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
      isU32: false
    };
  }
  if (isArrayBuffer(out) || isSharedArrayBuffer(out)) {
    return {
      output: out,
      view: new Uint32Array(out, 0, out.byteLength >>> 2),
      isU32: false
    };
  }
  throw new Error(`RoaringBitmap32::${methodName} - ${methodName === "rangeUint32Array" ? "output " : ""}argument must be a UInt32Array, Int32Array or ArrayBuffer`);
}
function finalizeU32Output(info, written) {
  if (info.isU32 && info.output.length === written) {
    return info.output;
  }
  return new Uint32Array(info.view.buffer, info.view.byteOffset, written);
}
function normalizeBulkU32(values, allowArrayBuffer) {
  if (values instanceof Uint32Array || values instanceof Int32Array) {
    return values;
  }
  if (Array.isArray(values)) {
    const len = values.length;
    if (len === 0)
      return null;
    for (let i = 0;i < len; i++) {
      if (typeof values[i] !== "number") {
        const coerced = new Uint32Array(len);
        for (let j = 0;j < len; j++) {
          coerced[j] = values[j] >>> 0;
        }
        return coerced;
      }
    }
    return values;
  }
  if (allowArrayBuffer && (isArrayBuffer(values) || isSharedArrayBuffer(values))) {
    const count = values.byteLength >>> 2;
    return count === 0 ? null : new Uint32Array(values, 0, count);
  }
  return Uint32Array.from(values);
}
function buildBitmapFromBulkU32(values, allowArrayBuffer) {
  const arr = normalizeBulkU32(values, allowArrayBuffer);
  if (arr === null || arr.length === 0) {
    return EMPTY_BITMAP_DATA;
  }
  return bitmapFromUnsortedU32(arr, arr.length);
}
function copyBytesClean(src) {
  const out = allocOutputBuffer(src.byteLength, false);
  out.set(src);
  return new Uint8Array(out.buffer, out.byteOffset, src.byteLength);
}
function deserializeToCellData(arg1, arg2) {
  const { format, buffer } = parseFormatAndBufferArgs(arg1, arg2, DeserializationFormat, {
    allowBoolean: true,
    errorMessage: "RoaringBitmap32 deserialization format argument was invalid"
  });
  if (buffer === null || buffer === undefined) {
    return { bm: EMPTY_BITMAP_DATA, frozen: null, hardFrozen: false };
  }
  if (isTextFormat(format)) {
    const u32 = deserializeTextFormat(buffer, format);
    const bm = u32.length === 0 ? EMPTY_BITMAP_DATA : bitmapFromUnsortedU32(u32, u32.length);
    return { bm, frozen: null, hardFrozen: false };
  }
  const u8 = toUint8Array(buffer);
  if (u8 === null) {
    throw new Error("RoaringBitmap32 deserialization buffer argument was invalid");
  }
  if (u8.byteLength === 0) {
    return { bm: EMPTY_BITMAP_DATA, frozen: null, hardFrozen: false };
  }
  if (format === "uint32_array") {
    const u32 = deserializeUint32Array(u8);
    const bm = u32.length === 0 ? EMPTY_BITMAP_DATA : bitmapFromUnsortedU32(u32, u32.length);
    return { bm, frozen: null, hardFrozen: false };
  }
  if (format === "portable") {
    return { bm: deserializePortable(u8), frozen: null, hardFrozen: false };
  }
  if (format === "croaring") {
    return { bm: deserializeCroaring(u8), frozen: null, hardFrozen: false };
  }
  if (format === "unsafe_frozen_portable") {
    const hdr = validatePortableHeaderFast(u8);
    if (hdr === null) {
      throw new Error("RoaringBitmap32 deserialization - failed to create a frozen view");
    }
    const slice = hdr.consumed === u8.byteLength ? u8 : u8.subarray(0, hdr.consumed);
    const copy = hdr.size === 0 ? EMPTY_PORTABLE : copyBytesClean(slice);
    return {
      bm: null,
      frozen: { portable: copy, croaring: null, meta: null, size: hdr.size },
      hardFrozen: true
    };
  }
  const meta = parseFrozenCroaringMeta(u8);
  if (meta === null) {
    throw new Error("RoaringBitmap32 deserialization - failed to create a frozen view");
  }
  const copy = new Uint8Array(u8.byteLength);
  copy.set(u8);
  return {
    bm: null,
    frozen: { portable: null, croaring: copy, meta, size: -1 },
    hardFrozen: true
  };
}
function getNodeFs() {
  const g = globalThis;
  if (typeof g.process?.getBuiltinModule === "function") {
    const mod = g.process.getBuiltinModule("node:fs");
    if (mod)
      return mod;
  }
  try {
    const req = typeof g.require === "function" ? g.require : undefined;
    if (req !== undefined) {
      return req("fs");
    }
  } catch {}
  throw new Error("File serialization/deserialization is only supported in Node.js-compatible environments");
}
function dispatchCallbackOrPromise(cb, fn) {
  if (typeof cb === "function") {
    Promise.resolve().then(fn).then((res) => cb(null, res), (err) => cb(err, undefined));
    return;
  }
  return Promise.resolve().then(fn);
}
function writeRawBytesOutput(src, buffer, aligned) {
  const reqLen = src.byteLength;
  if (buffer !== undefined) {
    if (!isValidSerializeOutputBuffer(buffer)) {
      throw new Error("RoaringBitmap32 serialization buffer argument was invalid");
    }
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
function RoaringBitmap32Impl(arg0, arg1) {
  if (arg0 === SYM_FAST) {
    const m = this;
    m.size = _fastSize;
    m.isEmpty = _fastSize === 0;
    m.isFrozen = _fastFrozen !== 0;
    this[SYM_CELL] = _fastCell;
    this[SYM_FROZEN] = _fastFrozen;
    this[SYM_VIEW] = null;
    _fastCell = null;
    return this;
  }
  if (!new.target) {
    return arguments.length < 1 ? new RoaringBitmap32 : new RoaringBitmap32(arg0);
  }
  if (arguments.length === 0) {
    const m = this;
    m.size = 0;
    m.isEmpty = true;
    m.isFrozen = false;
    this[SYM_CELL] = createCell(EMPTY_BITMAP_DATA);
    this[SYM_FROZEN] = 0;
    this[SYM_VIEW] = null;
    _instancesCount++;
    return this;
  }
  if (arguments.length >= 2 && typeof arg1 === "string" && arg1 === "readonly") {
    if (!(arg0 instanceof RoaringBitmap32)) {
      throw new Error("Invalid RoaringBitmap32 object");
    }
    this[SYM_CELL] = arg0[SYM_CELL];
    this[SYM_FROZEN] = -2;
    this[SYM_VIEW] = null;
    defineOwnBitmapProps(this);
    return this;
  }
  let initialBm;
  if (arg0 === undefined || arg0 === null || typeof arg0 === "number") {
    initialBm = EMPTY_BITMAP_DATA;
  } else if (arg0 instanceof RoaringBitmap32) {
    initialBm = cellCloneToBitmapData(arg0[SYM_CELL]);
  } else if (typeof arg0 !== "object") {
    throw new TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected");
  } else {
    initialBm = buildBitmapFromBulkU32(arg0, true);
  }
  const sz = bitmapGetSize(initialBm);
  const m = this;
  m.size = sz;
  m.isEmpty = sz === 0;
  m.isFrozen = false;
  this[SYM_CELL] = createCell(initialBm);
  this[SYM_FROZEN] = 0;
  this[SYM_VIEW] = null;
  _instancesCount++;
  return this;
}
var RoaringBitmap32 = RoaringBitmap32Impl;
function newFastBitmap(cell, size, frozenState) {
  _fastCell = cell;
  _fastSize = size;
  _fastFrozen = frozenState;
  return new RoaringBitmap32(SYM_FAST);
}
function createFromCell(cell, frozenState) {
  if (cell.bm !== null) {
    _instancesCount++;
    return newFastBitmap(cell, bitmapGetSize(cell.bm), frozenState);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.size >= 0) {
      _instancesCount++;
      return newFastBitmap(cell, f.size, frozenState);
    }
    if (f.croaring !== null && f.meta !== null) {
      if (f.meta.runZoneSize <= 4096) {
        const sz = f.meta.runZoneSize === 0 ? f.meta.nonRunCard : frozenSize(f.croaring, f.meta);
        f.size = sz;
        _instancesCount++;
        return newFastBitmap(cell, sz, frozenState);
      }
      const bm = Object.create(RoaringBitmap32.prototype);
      bm[SYM_CELL] = cell;
      bm[SYM_FROZEN] = frozenState;
      bm[SYM_VIEW] = null;
      defineOwnBitmapProps(bm);
      _instancesCount++;
      return bm;
    }
  }
  _instancesCount++;
  return newFastBitmap(cell, cellSize(cell), frozenState);
}
function createFromBitmapData(bmData) {
  _instancesCount++;
  return newFastBitmap(createCell(bmData), bitmapGetSize(bmData), 0);
}
function createChunkReader(bitmap, chunk, reverse) {
  const cell = bitmap[SYM_CELL];
  if (cell.bm !== null) {
    const bm = cell.bm;
    const state = bitmapCreateChunkState(bm, reverse);
    return {
      fill() {
        return bitmapReadChunk(bm, state, chunk, reverse);
      },
      close() {
        state.done = true;
      }
    };
  }
  const f = cell.frozen;
  if (f !== null && f.croaring !== null) {
    const fc = f.croaring;
    const meta = f.meta;
    const state = frozenCreateChunkState(fc, meta, reverse);
    return {
      fill() {
        return frozenReadChunk(fc, meta, state, chunk, reverse);
      },
      close() {
        state.done = true;
      }
    };
  }
  const fp = f !== null && f.portable !== null ? f.portable : EMPTY_PORTABLE;
  const state = portableCreateChunkState(fp, reverse);
  return {
    fill() {
      return portableReadChunk(fp, state, chunk, reverse);
    },
    close() {
      state.done = true;
    }
  };
}
var iterClasses = createIterator32Classes({
  getRoaringBitmap32: () => RoaringBitmap32,
  createChunkReader
});
var RoaringBitmap32Iterator = iterClasses.RoaringBitmap32Iterator;
var RoaringBitmap32ReverseIterator = iterClasses.RoaringBitmap32ReverseIterator;
var proto = RoaringBitmap32.prototype;
Object.defineProperty(proto, "_version", {
  get() {
    return this[SYM_CELL].version;
  },
  enumerable: false,
  configurable: true
});
proto._fillRangeU32 = function _fillRangeU32(offset, limit, outView) {
  const maxWrite = limit < outView.length ? limit : outView.length;
  if (maxWrite <= 0 || offset >= UINT32_RANGE)
    return 0;
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapRangeUint32(cell.bm, offset, maxWrite, outView);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null)
      return frozenRangeUint32(f.croaring, f.meta, offset, maxWrite, outView);
    if (f.portable !== null)
      return portableRangeUint32(f.portable, offset, maxWrite, outView);
  }
  return 0;
};
proto._fillReversedU32 = function _fillReversedU32(skipFromEnd, limit, outView) {
  const maxWrite = limit < outView.length ? limit : outView.length;
  if (maxWrite <= 0 || skipFromEnd >= UINT32_RANGE)
    return 0;
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapToUint32Reversed(cell.bm, outView, maxWrite, skipFromEnd);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null) {
      return frozenToUint32Reversed(f.croaring, f.meta, outView, maxWrite, skipFromEnd);
    }
    if (f.portable !== null) {
      return portableToUint32Reversed(f.portable, outView, maxWrite, skipFromEnd);
    }
  }
  return 0;
};
function hasImpl(val) {
  if (!isStrictUint32(val))
    return false;
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapHas(cell.bm, val);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null)
      return frozenHas(f.croaring, f.meta, val);
    if (f.portable !== null)
      return portableHas(f.portable, val);
  }
  return false;
}
proto.has = hasImpl;
proto.contains = hasImpl;
proto.includes = hasImpl;
proto.minimum = function minimum() {
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapMinimum(cell.bm);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null)
      return frozenMinimum(f.croaring, f.meta);
    if (f.portable !== null)
      return portableMinimum(f.portable);
  }
  return UINT32_MAX;
};
proto.maximum = function maximum() {
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapMaximum(cell.bm);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null)
      return frozenMaximum(f.croaring, f.meta);
    if (f.portable !== null)
      return portableMaximum(f.portable);
  }
  return 0;
};
proto.rank = function rank(val) {
  if (!isStrictUint32(val))
    return 0;
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapRank(cell.bm, val);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null)
      return frozenRank(f.croaring, f.meta, val);
    if (f.portable !== null)
      return portableRank(f.portable, val);
  }
  return 0;
};
proto.select = function select(rankVal) {
  if (!isStrictUint32(rankVal))
    return;
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapSelect(cell.bm, rankVal);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null)
      return frozenSelect(f.croaring, f.meta, rankVal);
    if (f.portable !== null)
      return portableSelect(f.portable, rankVal);
  }
  return;
};
proto.at = function at(index) {
  if (arguments.length === 0 || index === null || index === undefined)
    return;
  const fast = toUint32Fast(index);
  if (fast >= 0) {
    return this.select(fast);
  }
  const d = +index;
  if (!Number.isFinite(d))
    return;
  let idx = Math.trunc(d);
  if (idx < 0) {
    idx += cellSize(this[SYM_CELL]);
  }
  if (idx < 0 || idx >= UINT32_RANGE)
    return;
  return this.select(idx);
};
proto.indexOf = function indexOf(value, fromIndex) {
  if (!isStrictUint32(value))
    return -1;
  if (!hasImpl.call(this, value))
    return -1;
  const r = this.rank(value) - 1;
  if (arguments.length > 1) {
    let fi = toV8Integer(fromIndex);
    if (fi < 0)
      fi += cellSize(this[SYM_CELL]);
    if (r < fi)
      return -1;
  }
  return r;
};
proto.lastIndexOf = function lastIndexOf(value, fromIndex) {
  if (!isStrictUint32(value))
    return -1;
  if (!hasImpl.call(this, value))
    return -1;
  const r = this.rank(value) - 1;
  if (arguments.length > 1) {
    let fi = toV8Integer(fromIndex);
    if (fi < 0)
      fi += cellSize(this[SYM_CELL]);
    if (r > fi)
      return -1;
  }
  return r;
};
function hasRangeImpl(min, max) {
  if (arguments.length < 2 || typeof min !== "number" || typeof max !== "number") {
    return false;
  }
  const s = Math.ceil(min);
  const e = Math.ceil(max);
  if (!(s >= 0 && e <= UINT32_RANGE && s < e))
    return false;
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapHasRange(cell.bm, s, e);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null)
      return frozenHasRange(f.croaring, f.meta, s, e);
    if (f.portable !== null)
      return portableHasRange(f.portable, s, e);
  }
  return false;
}
proto.hasRange = function hasRange(min, max) {
  return arguments.length < 2 ? false : hasRangeImpl.call(this, min, max);
};
proto.containsRange = function containsRange(min, max) {
  return arguments.length < 2 ? false : hasRangeImpl.call(this, min, max);
};
proto.rangeCardinality = function rangeCardinality(min, max) {
  const params = parseRangeParams(min, max);
  if (params === null)
    return 0;
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapRangeCardinality(cell.bm, params[0], params[1]);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null)
      return frozenRangeCardinality(f.croaring, f.meta, params[0], params[1]);
    if (f.portable !== null)
      return portableRangeCardinality(f.portable, params[0], params[1]);
  }
  return 0;
};
proto.intersectsWithRange = function intersectsWithRange(min, max) {
  const params = parseRangeParams(min, max);
  if (params === null)
    return false;
  const s = params[0];
  const e = params[1] - 1;
  if (e <= s)
    return false;
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapIntersectsWithRange(cell.bm, s, e);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null)
      return frozenIntersectsWithRange(f.croaring, f.meta, s, e);
    if (f.portable !== null)
      return portableIntersectsWithRange(f.portable, s, e);
  }
  return false;
};
proto.add = function add() {
  checkNotFrozen(this);
  const len = arguments.length;
  if (len === 0)
    return this;
  const cell = this[SYM_CELL];
  let bm = cell.bm;
  let mutated = false;
  for (let i = 0;i < len; i++) {
    const v = toUint32Fast(arguments[i]);
    if (v >= 0) {
      if (bm === EMPTY_BITMAP_DATA)
        bm = ensureMutableBm(cell);
      if (bitmapAdd(bm, v))
        mutated = true;
    }
  }
  if (mutated) {
    cell.version++;
    const sz = bm.size >= 0 ? bm.size : bitmapGetSize(bm);
    const m = this;
    m.size = sz;
    m.isEmpty = sz === 0;
  }
  return this;
};
proto.tryAdd = function tryAdd() {
  checkNotFrozen(this);
  const len = arguments.length;
  if (len === 0)
    return false;
  const cell = this[SYM_CELL];
  let bm = cell.bm;
  let added = false;
  for (let i = 0;i < len; i++) {
    const v = toUint32Fast(arguments[i]);
    if (v >= 0) {
      if (bm === EMPTY_BITMAP_DATA)
        bm = ensureMutableBm(cell);
      if (bitmapAdd(bm, v))
        added = true;
    }
  }
  if (added) {
    cell.version++;
    const sz = bm.size >= 0 ? bm.size : bitmapGetSize(bm);
    const m = this;
    m.size = sz;
    m.isEmpty = sz === 0;
  }
  return added;
};
function removeImpl(args) {
  checkNotFrozen(this);
  const len = args.length;
  if (len === 0)
    return false;
  const cell = this[SYM_CELL];
  const bm = cell.bm;
  if (bm.len === 0) {
    for (let i = 0;i < len; i++)
      toUint32Fast(args[i]);
    return false;
  }
  let removed = false;
  for (let i = 0;i < len; i++) {
    const v = toUint32Fast(args[i]);
    if (v >= 0) {
      if (bitmapRemove(bm, v))
        removed = true;
    }
  }
  if (removed) {
    cell.version++;
    const sz = bm.size >= 0 ? bm.size : bitmapGetSize(bm);
    const m = this;
    m.size = sz;
    m.isEmpty = sz === 0;
  }
  return removed;
}
proto.delete = function del() {
  return removeImpl.call(this, arguments);
};
proto.remove = function remove() {
  return removeImpl.call(this, arguments);
};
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
    const otherCell = values[SYM_CELL];
    if (otherCell === cell || isCellEmptyFast(otherCell))
      return this;
    const otherBm = cellAsBitmapData(otherCell);
    bitmapOrInPlace(ensureMutableBm(cell), otherBm);
    cell.version++;
    syncBitmapProps(this, cell);
    return this;
  }
  if (typeof values !== "object") {
    throw new TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected");
  }
  const arr = normalizeBulkU32(values, true);
  if (arr !== null && arr.length > 0) {
    bitmapAddMany(ensureMutableBm(cell), arr, arr.length);
    cell.version++;
    syncBitmapProps(this, cell);
  }
  return this;
}
proto.addMany = function addMany(values) {
  return addManyImpl.call(this, values, arguments.length);
};
proto.orInPlace = function orInPlace(values) {
  return addManyImpl.call(this, values, arguments.length);
};
function removeManyImpl(values, argLen) {
  checkNotFrozen(this);
  if (argLen === 0) {
    throw new TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected");
  }
  const cell = this[SYM_CELL];
  if (values instanceof RoaringBitmap32) {
    const otherCell = values[SYM_CELL];
    if (otherCell === cell) {
      this.clear();
      return this;
    }
    if (cell.bm.len === 0 || isCellEmptyFast(otherCell))
      return this;
    const otherBm = cellAsBitmapData(otherCell);
    bitmapAndNotInPlace(cell.bm, otherBm);
    cell.version++;
    syncBitmapProps(this, cell);
    return this;
  }
  const arr = normalizeBulkU32(values, false);
  if (arr !== null && arr.length > 0 && cell.bm.len > 0) {
    bitmapRemoveMany(cell.bm, arr, arr.length);
    cell.version++;
    syncBitmapProps(this, cell);
  }
  return this;
}
proto.removeMany = function removeMany(values) {
  return removeManyImpl.call(this, values, arguments.length);
};
proto.andNotInPlace = function andNotInPlace(values) {
  return removeManyImpl.call(this, values, arguments.length);
};
proto.andInPlace = function andInPlace(values) {
  checkNotFrozen(this);
  if (arguments.length === 0) {
    throw new TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected");
  }
  const cell = this[SYM_CELL];
  if (values instanceof RoaringBitmap32) {
    const otherCell = values[SYM_CELL];
    if (otherCell === cell || cell.bm.len === 0)
      return this;
    if (isCellEmptyFast(otherCell)) {
      this.clear();
      return this;
    }
    const otherBm = cellAsBitmapData(otherCell);
    bitmapAndInPlace(cell.bm, otherBm);
    cell.version++;
    syncBitmapProps(this, cell);
    return this;
  }
  if (values === null || values === undefined) {
    this.clear();
    return this;
  }
  if (typeof values !== "object") {
    throw new TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected");
  }
  const built = buildBitmapFromBulkU32(values, true);
  if (built.len === 0) {
    this.clear();
    return this;
  }
  if (cell.bm.len > 0) {
    bitmapAndInPlace(cell.bm, built);
    cell.version++;
    syncBitmapProps(this, cell);
  }
  return this;
};
proto.xorInPlace = function xorInPlace(values) {
  checkNotFrozen(this);
  if (arguments.length === 0) {
    throw new TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected");
  }
  const cell = this[SYM_CELL];
  if (values instanceof RoaringBitmap32) {
    const otherCell = values[SYM_CELL];
    if (otherCell === cell) {
      this.clear();
      return this;
    }
    if (isCellEmptyFast(otherCell))
      return this;
    const otherBm = cellAsBitmapData(otherCell);
    bitmapXorInPlace(ensureMutableBm(cell), otherBm);
    cell.version++;
    syncBitmapProps(this, cell);
    return this;
  }
  if (values === null || values === undefined || typeof values !== "object") {
    return this;
  }
  const built = buildBitmapFromBulkU32(values, true);
  if (built.len === 0)
    return this;
  bitmapXorInPlace(ensureMutableBm(cell), built);
  cell.version++;
  syncBitmapProps(this, cell);
  return this;
};
proto.copyFrom = function copyFrom(values) {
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
    const srcCell = values[SYM_CELL];
    if (srcCell === cell)
      return this;
    cell.bm = cellCloneToBitmapData(srcCell);
    cell.frozen = null;
    cell.version++;
    syncBitmapProps(this, cell);
    return this;
  }
  if (typeof values !== "object") {
    throw new Error("RoaringBitmap32::copyFrom expects a RoaringBitmap32, an Uint32Array or an Iterable");
  }
  cell.bm = buildBitmapFromBulkU32(values, true);
  cell.frozen = null;
  cell.version++;
  syncBitmapProps(this, cell);
  return this;
};
proto.addRange = function addRange(min, max) {
  checkNotFrozen(this);
  const params = parseRangeParams(min, max);
  if (params === null)
    return this;
  const cell = this[SYM_CELL];
  bitmapAddRange(ensureMutableBm(cell), params[0], params[1]);
  cell.version++;
  syncBitmapProps(this, cell);
  return this;
};
proto.removeRange = function removeRange(min, max) {
  checkNotFrozen(this);
  const params = parseRangeParams(min, max);
  if (params === null)
    return this;
  const cell = this[SYM_CELL];
  if (cell.bm.len === 0)
    return this;
  bitmapRemoveRange(cell.bm, params[0], params[1]);
  cell.version++;
  syncBitmapProps(this, cell);
  return this;
};
proto.flipRange = function flipRange(min, max) {
  checkNotFrozen(this);
  const params = parseRangeParams(min, max);
  if (params === null)
    return this;
  const cell = this[SYM_CELL];
  bitmapFlipRange(ensureMutableBm(cell), params[0], params[1]);
  cell.version++;
  syncBitmapProps(this, cell);
  return this;
};
proto.clear = function clear() {
  checkNotFrozen(this);
  const cell = this[SYM_CELL];
  const wasNonEmpty = cell.bm !== null ? cell.bm.len > 0 : cellSize(cell) > 0;
  cell.bm = EMPTY_BITMAP_DATA;
  cell.frozen = null;
  const m = this;
  m.size = 0;
  m.isEmpty = true;
  if (wasNonEmpty) {
    cell.version++;
  }
  return wasNonEmpty;
};
proto.dispose = function dispose() {
  this.clear();
};
var _symbolDispose2 = Symbol.dispose;
if (_symbolDispose2 !== undefined) {
  proto[_symbolDispose2] = proto.dispose;
}
proto.pop = function pop() {
  checkNotFrozen(this);
  const cell = this[SYM_CELL];
  if (cell.bm.len === 0)
    return;
  const v = bitmapPop(cell.bm);
  if (v === undefined)
    return;
  cell.version++;
  syncBitmapProps(this, cell);
  return v;
};
proto.shift = function shift() {
  checkNotFrozen(this);
  const cell = this[SYM_CELL];
  if (cell.bm.len === 0)
    return;
  const v = bitmapShift(cell.bm);
  if (v === undefined)
    return;
  cell.version++;
  syncBitmapProps(this, cell);
  return v;
};
proto.runOptimize = function runOptimize() {
  checkNotFrozenHard(this);
  const cell = this[SYM_CELL];
  if (cell.bm === null || cell.bm.len === 0)
    return false;
  return bitmapRunOptimize(cell.bm);
};
proto.removeRunCompression = function removeRunCompression() {
  checkNotFrozenHard(this);
  const cell = this[SYM_CELL];
  if (cell.bm === null || cell.bm.len === 0)
    return false;
  return bitmapRemoveRunCompression(cell.bm);
};
proto.validate = function validate() {
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapValidate(cell.bm);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null) {
      return validateFrozenCroaring(f.croaring, f.meta);
    }
    if (f.portable !== null) {
      return validateFrozenPortable(f.portable);
    }
  }
  return true;
};
proto.shrinkToFit = function shrinkToFit() {
  checkNotFrozenHard(this);
  const cell = this[SYM_CELL];
  if (cell.bm === null)
    return 0;
  return bitmapShrinkToFit(cell.bm);
};
proto.freeze = function freeze() {
  if (this[SYM_FROZEN] === 0) {
    this[SYM_FROZEN] = -1;
    this.isFrozen = true;
  }
  return this;
};
proto.asReadonlyView = function asReadonlyView() {
  if (this[SYM_VIEW] !== null) {
    return this[SYM_VIEW];
  }
  if (this[SYM_FROZEN] < 0) {
    return this;
  }
  this[SYM_VIEW] = new RoaringBitmap32(this, "readonly");
  return this[SYM_VIEW];
};
proto.clone = function clone() {
  return createFromBitmapData(cellCloneToBitmapData(this[SYM_CELL]));
};
proto.isEqual = function isEqual(other) {
  if (!(other instanceof RoaringBitmap32))
    return false;
  const cellA = this[SYM_CELL];
  const cellB = other[SYM_CELL];
  if (cellA === cellB)
    return true;
  const szA = cellSize(cellA);
  if (szA !== cellSize(cellB))
    return false;
  if (szA === 0)
    return true;
  if (cellA.bm !== null && cellB.bm !== null) {
    return bitmapIsEqual(cellA.bm, cellB.bm);
  }
  return cellIsSubset(cellA, cellB);
};
proto.isSubset = function isSubset(other) {
  if (!(other instanceof RoaringBitmap32))
    return false;
  const cellA = this[SYM_CELL];
  const cellB = other[SYM_CELL];
  if (cellA === cellB)
    return true;
  const szA = cellSize(cellA);
  if (szA === 0)
    return true;
  if (szA > cellSize(cellB))
    return false;
  return cellIsSubset(cellA, cellB);
};
proto.isStrictSubset = function isStrictSubset(other) {
  if (!(other instanceof RoaringBitmap32))
    return false;
  const cellA = this[SYM_CELL];
  const cellB = other[SYM_CELL];
  if (cellA === cellB)
    return false;
  if (cellSize(cellA) >= cellSize(cellB))
    return false;
  return cellIsSubset(cellA, cellB);
};
proto.isSuperset = function isSuperset(other) {
  if (!(other instanceof RoaringBitmap32))
    return false;
  return other.isSubset(this);
};
proto.isStrictSuperset = function isStrictSuperset(other) {
  if (!(other instanceof RoaringBitmap32))
    return false;
  return other.isStrictSubset(this);
};
proto.intersects = function intersects(other) {
  if (!(other instanceof RoaringBitmap32))
    return false;
  const cellA = this[SYM_CELL];
  const cellB = other[SYM_CELL];
  if (cellA === cellB) {
    return !isCellEmptyFast(cellA) && cellSize(cellA) > 0;
  }
  if (isCellEmptyFast(cellA) || isCellEmptyFast(cellB))
    return false;
  return cellIntersects(cellA, cellB);
};
proto.andCardinality = function andCardinality(other) {
  if (!(other instanceof RoaringBitmap32))
    return -1;
  const cellA = this[SYM_CELL];
  const cellB = other[SYM_CELL];
  if (cellA === cellB)
    return cellSize(cellA);
  if (isCellEmptyFast(cellA) || isCellEmptyFast(cellB))
    return 0;
  return cellAndCard(cellA, cellB);
};
proto.orCardinality = function orCardinality(other) {
  if (!(other instanceof RoaringBitmap32))
    return -1;
  const cellA = this[SYM_CELL];
  const cellB = other[SYM_CELL];
  if (cellA === cellB)
    return cellSize(cellA);
  if (isCellEmptyFast(cellA))
    return cellSize(cellB);
  if (isCellEmptyFast(cellB))
    return cellSize(cellA);
  if (cellA.bm !== null && cellB.bm !== null) {
    return bitmapOrCard(cellA.bm, cellB.bm);
  }
  return cellSize(cellA) + cellSize(cellB) - cellAndCard(cellA, cellB);
};
proto.andNotCardinality = function andNotCardinality(other) {
  if (!(other instanceof RoaringBitmap32))
    return -1;
  const cellA = this[SYM_CELL];
  const cellB = other[SYM_CELL];
  if (cellA === cellB)
    return 0;
  if (isCellEmptyFast(cellA))
    return 0;
  if (isCellEmptyFast(cellB))
    return cellSize(cellA);
  if (cellA.bm !== null && cellB.bm !== null) {
    return bitmapAndNotCard(cellA.bm, cellB.bm);
  }
  return cellSize(cellA) - cellAndCard(cellA, cellB);
};
proto.xorCardinality = function xorCardinality(other) {
  if (!(other instanceof RoaringBitmap32))
    return -1;
  const cellA = this[SYM_CELL];
  const cellB = other[SYM_CELL];
  if (cellA === cellB)
    return 0;
  if (isCellEmptyFast(cellA))
    return cellSize(cellB);
  if (isCellEmptyFast(cellB))
    return cellSize(cellA);
  if (cellA.bm !== null && cellB.bm !== null) {
    return bitmapXorCard(cellA.bm, cellB.bm);
  }
  return cellSize(cellA) + cellSize(cellB) - 2 * cellAndCard(cellA, cellB);
};
proto.jaccardIndex = function jaccardIndex(other) {
  if (!(other instanceof RoaringBitmap32))
    return -1;
  const cellA = this[SYM_CELL];
  const cellB = other[SYM_CELL];
  if (cellA === cellB) {
    return cellSize(cellA) === 0 ? Number.NaN : 1;
  }
  if (cellA.bm !== null && cellB.bm !== null) {
    return bitmapJaccardIndex(cellA.bm, cellB.bm);
  }
  const sa = cellSize(cellA);
  const sb = cellSize(cellB);
  if (sa === 0 && sb === 0)
    return Number.NaN;
  const inter = cellAndCard(cellA, cellB);
  return inter / (sa + sb - inter);
};
proto.statistics = function statistics() {
  const cell = this[SYM_CELL];
  const isFrozen = this[SYM_FROZEN] !== 0;
  if (cell.bm !== null) {
    return bitmapStatistics(cell.bm, isFrozen);
  }
  const f = cell.frozen;
  if (f !== null && f.croaring !== null) {
    return frozenStatistics(f.croaring, f.meta, isFrozen);
  }
  return portableStatistics(f !== null && f.portable !== null ? f.portable : EMPTY_PORTABLE, isFrozen);
};
proto.toUint32Array = function toUint32Array(outputOrMaxSize) {
  const sz = cellSize(this[SYM_CELL]);
  if (arguments.length === 0 || outputOrMaxSize === undefined) {
    const out = new Uint32Array(sz);
    if (sz > 0)
      this._fillRangeU32(0, sz, out);
    return out;
  }
  if (typeof outputOrMaxSize === "number") {
    if (Number.isNaN(outputOrMaxSize)) {
      throw new Error("RoaringBitmap32::toUint32Array - argument must be a valid integer number");
    }
    if (outputOrMaxSize <= 0 || sz === 0)
      return new Uint32Array(0);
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
proto.rangeUint32Array = function rangeUint32Array(arg0, arg1, arg2) {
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
        const info = extractU32OutputBuffer(arg2, "rangeUint32Array");
        const effLimit = Math.min(limit, info.view.length);
        const written = effLimit > 0 ? this._fillRangeU32(offset, effLimit, info.view) : 0;
        return finalizeU32Output(info, written);
      }
      const sz = cellSize(this[SYM_CELL]);
      const avail = offset >= sz ? 0 : Math.min(limit, sz - offset);
      if (avail <= 0)
        return new Uint32Array(0);
      const out = new Uint32Array(avail);
      const written = this._fillRangeU32(offset, avail, out);
      return written === avail ? out : out.subarray(0, written);
    }
    const info = extractU32OutputBuffer(arg1, "rangeUint32Array");
    const written = info.view.length > 0 ? this._fillRangeU32(offset, info.view.length, info.view) : 0;
    return finalizeU32Output(info, written);
  }
  const info = extractU32OutputBuffer(arg0, "rangeUint32Array");
  const offset = arguments.length >= 2 && arg1 !== undefined ? parseRangeU32LimitOrOffset(arg1, "offset") : 0;
  const limit = arguments.length >= 3 && arg2 !== undefined ? Math.min(parseRangeU32LimitOrOffset(arg2, "limit"), info.view.length) : info.view.length;
  const written = limit > 0 ? this._fillRangeU32(offset, limit, info.view) : 0;
  return finalizeU32Output(info, written);
};
proto.toArray = function toArray(maxLengthOrOutput, maxLength, offset) {
  const sz = cellSize(this[SYM_CELL]);
  if (arguments.length === 0 || maxLengthOrOutput === undefined) {
    if (sz === 0)
      return [];
    const u32 = this.toUint32Array();
    const arr = new Array(u32.length);
    for (let i = 0;i < u32.length; i++)
      arr[i] = u32[i];
    return arr;
  }
  if (typeof maxLengthOrOutput === "number") {
    if (Number.isNaN(maxLengthOrOutput) || maxLengthOrOutput <= 0 || sz === 0)
      return [];
    const n = Math.min(Math.floor(maxLengthOrOutput), sz);
    const u32 = this.toUint32Array(n);
    const arr = new Array(u32.length);
    for (let i = 0;i < u32.length; i++)
      arr[i] = u32[i];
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
    for (let i = 0;i < u32.length; i++) {
      out[off + i] = u32[i];
    }
  }
  return out;
};
proto.toReversed = function toReversed(arg0, arg1, arg2, arg3) {
  const sz = cellSize(this[SYM_CELL]);
  if (arguments.length === 0 || arg0 === undefined) {
    if (sz === 0)
      return [];
    const u32 = new Uint32Array(sz);
    const n = this._fillReversedU32(0, sz, u32);
    const arr = new Array(n);
    for (let i = 0;i < n; i++)
      arr[i] = u32[i];
    return arr;
  }
  if (typeof arg0 === "number") {
    const limit = clampNonNegInt(arg0, 0);
    const skip = arguments.length >= 2 ? clampNonNegInt(arg1, 0) : 0;
    const avail = skip >= sz ? 0 : Math.min(limit, sz - skip);
    if (avail <= 0)
      return [];
    const u32 = new Uint32Array(avail);
    const n = this._fillReversedU32(skip, avail, u32);
    const arr = new Array(n);
    for (let i = 0;i < n; i++)
      arr[i] = u32[i];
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
    for (let i = 0;i < n; i++) {
      out[offset + i] = u32[i];
    }
  }
  return out;
};
proto.toSet = function toSet(maxLengthOrOutput, maxLength) {
  const sz = cellSize(this[SYM_CELL]);
  if (arguments.length === 0 || maxLengthOrOutput === undefined) {
    const s = new Set;
    if (sz > 0) {
      const u32 = this.toUint32Array();
      for (let i = 0;i < u32.length; i++)
        s.add(u32[i]);
    }
    return s;
  }
  if (typeof maxLengthOrOutput === "number") {
    const s = new Set;
    const limit = Number.isNaN(maxLengthOrOutput) ? sz : maxLengthOrOutput <= 0 ? 0 : Math.min(Math.floor(maxLengthOrOutput), sz);
    if (limit > 0) {
      const u32 = this.toUint32Array(limit);
      for (let i = 0;i < u32.length; i++)
        s.add(u32[i]);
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
    for (let i = 0;i < u32.length; i++)
      out.add(u32[i]);
  }
  return out;
};
proto.toSorted = function toSorted(cmp) {
  if (cmp && typeof cmp !== "function") {
    throw new TypeError(`${String(cmp)} is not a function`);
  }
  const result = this.toArray();
  return cmp ? result.sort(cmp) : result;
};
proto.toJSON = function toJSON() {
  return this.toArray();
};
proto.toString = function toString() {
  return "RoaringBitmap32";
};
proto.contentToString = function contentToString(maxLength) {
  if (cellSize(this[SYM_CELL]) === 0)
    return "[]";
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
proto.join = function join(separator) {
  if (cellSize(this[SYM_CELL]) === 0)
    return "";
  const sep = typeof separator === "string" ? separator : ",";
  let str = "";
  let first = true;
  for (const v of this) {
    if (str.length >= MAX_STRING_LEN)
      break;
    if (first) {
      str = String(v);
      first = false;
    } else {
      str += sep + v;
    }
  }
  return str;
};
proto.getSerializationSizeInBytes = function getSerializationSizeInBytes(format) {
  const parsed = tryParseFormat(format, SerializationFormat, true);
  if (parsed === null || parsed === "uint32_array") {
    throw new Error("RoaringBitmap32::getSerializationSizeInBytes format argument was invalid");
  }
  const cell = this[SYM_CELL];
  const f = cell.frozen;
  if (parsed === "portable") {
    if (cell.bm !== null)
      return getPortableSizeInBytes(cell.bm);
    if (f !== null && f.portable !== null)
      return f.portable.byteLength;
    return getPortableSizeInBytes(cellAsBitmapData(cell));
  }
  if (parsed === "croaring") {
    if (cell.bm !== null)
      return getCroaringSizeInBytes(cell.bm);
    if (f !== null && f.portable !== null) {
      const portSize = f.portable.byteLength;
      const sizeAsArray = cellSize(cell) * 4 + 4;
      return portSize < sizeAsArray || sizeAsArray >= 16777214 ? portSize + 1 : sizeAsArray + 1;
    }
    return getCroaringSizeInBytes(cellAsBitmapData(cell));
  }
  if (cell.bm !== null)
    return getFrozenCroaringSizeInBytes(cell.bm);
  if (f !== null && f.croaring !== null)
    return f.croaring.byteLength;
  return getFrozenCroaringSizeInBytes(cellAsBitmapData(cell));
};
proto.serialize = function serialize(arg1, arg2) {
  if (arguments.length === 1 && (arg1 === "portable" || arg1 === true)) {
    const cell = this[SYM_CELL];
    if (cell.bm !== null) {
      return serializePortableDirect(cell.bm);
    }
    const f = cell.frozen;
    if (f !== null && f.portable !== null) {
      const out = allocOutputBuffer(f.portable.byteLength, false);
      out.set(f.portable);
      return out;
    }
    return serializePortableDirect(cellAsBitmapData(cell));
  }
  if (arguments.length === 0) {
    throw new Error("RoaringBitmap32 serialization format argument was invalid");
  }
  const { format, buffer } = parseFormatAndBufferArgs(arg1, arg2, SerializationFormat, {
    allowBoolean: true,
    errorMessage: "RoaringBitmap32 serialization format argument was invalid"
  });
  if (buffer !== undefined && !isValidSerializeOutputBuffer(buffer)) {
    throw new Error("RoaringBitmap32 serialization buffer argument was invalid");
  }
  if (format === "uint32_array") {
    return serializeUint32Array(this.toUint32Array(), buffer);
  }
  const cell = this[SYM_CELL];
  const f = cell.frozen;
  if (format === "portable") {
    if (cell.bm !== null)
      return serializePortable(cell.bm, buffer);
    if (f !== null && f.portable !== null) {
      return writeRawBytesOutput(f.portable, buffer, false);
    }
    return serializePortable(cellAsBitmapData(cell), buffer);
  }
  if (format === "croaring") {
    if (cell.bm !== null)
      return serializeCroaring(cell.bm, buffer);
    if (f !== null && f.portable !== null) {
      const flat = f.portable;
      const portSize = flat.byteLength;
      const sizeAsArray = cellSize(cell) * 4 + 4;
      if (portSize < sizeAsArray || sizeAsArray >= 16777214) {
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
    return serializeCroaring(cellAsBitmapData(cell), buffer);
  }
  if (cell.bm !== null)
    return serializeFrozenCroaring(cell.bm, buffer);
  if (f !== null && f.croaring !== null) {
    return writeRawBytesOutput(f.croaring, buffer, true);
  }
  return serializeFrozenCroaring(cellAsBitmapData(cell), buffer);
};
proto.deserialize = function deserialize(arg1, arg2) {
  checkNotFrozen(this);
  if (arg1 instanceof Uint8Array && (arg2 === "portable" || arg2 === true)) {
    const bm = arg1.byteLength === 0 ? EMPTY_BITMAP_DATA : deserializePortable(arg1);
    const cell = this[SYM_CELL];
    cell.bm = bm;
    cell.frozen = null;
    cell.version++;
    const sz = bm.size;
    const m = this;
    m.size = sz;
    m.isEmpty = sz === 0;
    return this;
  }
  const data = deserializeToCellData(arg1, arg2);
  const cell = this[SYM_CELL];
  cell.bm = data.bm;
  cell.frozen = data.frozen;
  cell.version++;
  syncBitmapProps(this, cell);
  if (data.hardFrozen) {
    this[SYM_FROZEN] = -2;
    this.isFrozen = true;
  }
  return this;
};
proto.serializeAsync = function serializeAsync(arg1, arg2) {
  const argLen = arguments.length;
  const acquired = beginTempFreeze(this);
  return Promise.resolve().then(() => {
    if (argLen === 0)
      return this.serialize();
    if (argLen === 1)
      return this.serialize(arg1);
    return this.serialize(arg1, arg2);
  }).finally(() => {
    endTempFreeze(this, acquired);
  });
};
proto.serializeFileAsync = function serializeFileAsync(filePath, format) {
  const acquired = beginTempFreeze(this);
  return Promise.resolve().then(async () => {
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
  }).finally(() => {
    endTempFreeze(this, acquired);
  });
};
proto.toUint32ArrayAsync = function toUint32ArrayAsync(maxSizeOrOut) {
  const argLen = arguments.length;
  const acquired = beginTempFreeze(this);
  return Promise.resolve().then(() => argLen === 0 ? this.toUint32Array() : this.toUint32Array(maxSizeOrOut)).finally(() => {
    endTempFreeze(this, acquired);
  });
};
function iteratorMethod() {
  return new RoaringBitmap32Iterator(this);
}
proto[Symbol.iterator] = iteratorMethod;
proto.iterator = iteratorMethod;
proto.keys = iteratorMethod;
proto.values = iteratorMethod;
proto.reverseIterator = function reverseIterator() {
  return new RoaringBitmap32ReverseIterator(this);
};
proto.entries = function* entries() {
  for (const v of this) {
    yield [v, v];
  }
};
proto.forEach = function forEach(fn, thisArg) {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
  }
  let idx = 0;
  for (const v of this) {
    fn.call(thisArg, v, idx++, this);
  }
  return this;
};
proto.map = function map(fn, thisArg, output) {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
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
proto.filter = function filter(fn, thisArg, output = []) {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
  }
  let idx = 0;
  for (const v of this) {
    if (fn.call(thisArg, v, idx++, this)) {
      output.push(v);
    }
  }
  return output;
};
proto.every = function every(fn, thisArg) {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
  }
  let idx = 0;
  for (const v of this) {
    if (!fn.call(thisArg, v, idx++, this)) {
      return false;
    }
  }
  return true;
};
proto.some = function some(fn, thisArg) {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
  }
  let idx = 0;
  for (const v of this) {
    if (fn.call(thisArg, v, idx++, this)) {
      return true;
    }
  }
  return false;
};
proto.find = function find(fn, thisArg) {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
  }
  let idx = 0;
  for (const v of this) {
    if (fn.call(thisArg, v, idx++, this)) {
      return v;
    }
  }
  return;
};
proto.findIndex = function findIndex(fn, thisArg) {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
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
proto.reduce = function reduce(fn, initialValue = 0) {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
  }
  let acc = initialValue;
  let idx = 0;
  for (const v of this) {
    acc = fn(acc, v, idx++, this);
  }
  return acc;
};
proto.reduceRight = function reduceRight(fn, initialValue = 0) {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
  }
  let acc = initialValue;
  let idx = cellSize(this[SYM_CELL]) - 1;
  for (const v of this.reverseIterator()) {
    acc = fn(acc, v, idx--, this);
  }
  return acc;
};
proto.union = function union(other) {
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
proto.intersection = function intersection(other) {
  if (other instanceof RoaringBitmap32) {
    return RoaringBitmap32.and(this, other);
  }
  const result = new Set;
  if (other) {
    const s = other;
    if (cellSize(this[SYM_CELL]) <= s.size) {
      for (const v of this) {
        if (s.has(v))
          result.add(v);
      }
    } else {
      const iter = s.keys();
      let step;
      while (!(step = iter.next()).done) {
        if (hasImpl.call(this, step.value))
          result.add(step.value);
      }
    }
  }
  return result;
};
proto.difference = function difference(other) {
  if (other instanceof RoaringBitmap32) {
    return RoaringBitmap32.andNot(this, other);
  }
  const result = new Set;
  const s = other;
  for (const v of this) {
    if (!s || !s.has(v))
      result.add(v);
  }
  return result;
};
proto.symmetricDifference = function symmetricDifference(other) {
  if (other instanceof RoaringBitmap32) {
    return RoaringBitmap32.xor(this, other);
  }
  const result = this.toSet();
  if (other) {
    const iter = other.keys();
    let step;
    while (!(step = iter.next()).done) {
      const v = step.value;
      if (result.has(v))
        result.delete(v);
      else
        result.add(v);
    }
  }
  return result;
};
proto.isSupersetOf = function isSupersetOf(other) {
  if (other instanceof RoaringBitmap32) {
    return this.isSuperset(other);
  }
  if (!other)
    return true;
  const s = other;
  if (cellSize(this[SYM_CELL]) < s.size)
    return false;
  const iter = s.keys();
  let step;
  while (!(step = iter.next()).done) {
    if (!hasImpl.call(this, step.value))
      return false;
  }
  return true;
};
proto.isSubsetOf = function isSubsetOf(other) {
  if (other instanceof RoaringBitmap32) {
    return this.isSubset(other);
  }
  if (!other)
    return cellSize(this[SYM_CELL]) === 0;
  const s = other;
  if (cellSize(this[SYM_CELL]) > s.size)
    return false;
  for (const v of this) {
    if (!s.has(v))
      return false;
  }
  return true;
};
proto.isDisjointFrom = function isDisjointFrom(other) {
  if (other instanceof RoaringBitmap32) {
    return !this.intersects(other);
  }
  if (!other)
    return true;
  const s = other;
  if (cellSize(this[SYM_CELL]) <= s.size) {
    for (const v of this) {
      if (s.has(v))
        return false;
    }
  } else {
    const iter = s.keys();
    let step;
    while (!(step = iter.next()).done) {
      if (hasImpl.call(this, step.value))
        return false;
    }
  }
  return true;
};
RoaringBitmap32.from = RoaringBitmap32;
RoaringBitmap32.of = function of() {
  const len = arguments.length;
  if (len === 0)
    return new RoaringBitmap32;
  const valid = new Uint32Array(len);
  let n = 0;
  for (let i = 0;i < len; i++) {
    const v = toUint32Fast(arguments[i]);
    if (v >= 0)
      valid[n++] = v;
  }
  if (n === 0)
    return new RoaringBitmap32;
  return createFromBitmapData(bitmapFromUnsortedU32(valid, n));
};
RoaringBitmap32.fromRange = function fromRange(start, end, step) {
  const params = parseRangeParams(start, end);
  if (params === null)
    return new RoaringBitmap32;
  let stepU32 = 1;
  if (typeof step === "number") {
    stepU32 = step >>> 0;
    if (stepU32 === 0)
      stepU32 = 1;
  }
  return createFromBitmapData(bitmapFromRange(params[0], params[1], stepU32));
};
RoaringBitmap32.addOffset = function addOffset(bitmap, offset) {
  if (arguments.length < 2 || !(bitmap instanceof RoaringBitmap32)) {
    throw new TypeError("RoaringBitmap32::addOffset expects a RoaringBitmap32 and a number");
  }
  let off = +offset;
  if (Number.isNaN(off)) {
    off = 0;
  } else if (off > UINT32_RANGE) {
    off = UINT32_RANGE;
  } else if (off < -UINT32_RANGE) {
    off = -UINT32_RANGE;
  } else {
    off = Math.trunc(off);
  }
  const bm = cellAsBitmapData(bitmap[SYM_CELL]);
  return createFromBitmapData(bitmapAddOffset(bm, off));
};
RoaringBitmap32.and = function and(a, b) {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap32) || !(b instanceof RoaringBitmap32)) {
    throw new TypeError("RoaringBitmap32::and expects two RoaringBitmap32 instances");
  }
  const cellA = a[SYM_CELL];
  const cellB = b[SYM_CELL];
  if (cellA === cellB)
    return createFromBitmapData(cellCloneToBitmapData(cellA));
  if (isCellEmptyFast(cellA) || isCellEmptyFast(cellB)) {
    return createFromBitmapData(createEmptyBitmapData(0));
  }
  return createFromBitmapData(cellAnd(cellA, cellB));
};
RoaringBitmap32.or = function or(a, b) {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap32) || !(b instanceof RoaringBitmap32)) {
    throw new TypeError("RoaringBitmap32::or expects two RoaringBitmap32 instances");
  }
  const cellA = a[SYM_CELL];
  const cellB = b[SYM_CELL];
  if (cellA === cellB)
    return createFromBitmapData(cellCloneToBitmapData(cellA));
  if (isCellEmptyFast(cellA))
    return createFromBitmapData(cellCloneToBitmapData(cellB));
  if (isCellEmptyFast(cellB))
    return createFromBitmapData(cellCloneToBitmapData(cellA));
  return createFromBitmapData(bitmapOr(cellAsBitmapData(cellA), cellAsBitmapData(cellB)));
};
RoaringBitmap32.andNot = function andNot(a, b) {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap32) || !(b instanceof RoaringBitmap32)) {
    throw new TypeError("RoaringBitmap32::andnot expects two RoaringBitmap32 instances");
  }
  const cellA = a[SYM_CELL];
  const cellB = b[SYM_CELL];
  if (cellA === cellB || isCellEmptyFast(cellA)) {
    return createFromBitmapData(createEmptyBitmapData(0));
  }
  if (isCellEmptyFast(cellB))
    return createFromBitmapData(cellCloneToBitmapData(cellA));
  return createFromBitmapData(bitmapAndNot(cellAsBitmapData(cellA), cellAsBitmapData(cellB)));
};
RoaringBitmap32.xor = function xor(a, b) {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap32) || !(b instanceof RoaringBitmap32)) {
    throw new TypeError("RoaringBitmap32::xor expects two RoaringBitmap32 instances");
  }
  const cellA = a[SYM_CELL];
  const cellB = b[SYM_CELL];
  if (cellA === cellB) {
    return createFromBitmapData(createEmptyBitmapData(0));
  }
  if (isCellEmptyFast(cellA))
    return createFromBitmapData(cellCloneToBitmapData(cellB));
  if (isCellEmptyFast(cellB))
    return createFromBitmapData(cellCloneToBitmapData(cellA));
  return createFromBitmapData(bitmapXor(cellAsBitmapData(cellA), cellAsBitmapData(cellB)));
};
function runMany(isXor, args) {
  const list = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
  const count = list.length;
  if (count === 0)
    return new RoaringBitmap32;
  if (count === 1)
    return new RoaringBitmap32(list[0]);
  const errMsg = isXor ? "RoaringBitmap32::xorMany accepts only RoaringBitmap32 instances" : "RoaringBitmap32::orMany accepts only RoaringBitmap32 instances";
  const activeBms = [];
  for (let i = 0;i < count; i++) {
    const bm = list[i];
    if (!(bm instanceof RoaringBitmap32)) {
      throw new TypeError(errMsg);
    }
    const cell = bm[SYM_CELL];
    if ((!isXor || i >= 2) && isCellEmptyFast(cell)) {
      continue;
    }
    activeBms.push(cellAsBitmapData(cell));
  }
  if (activeBms.length === 0)
    return createFromBitmapData(createEmptyBitmapData(0));
  if (activeBms.length === 1)
    return createFromBitmapData(bitmapClone(activeBms[0]));
  return createFromBitmapData(isXor ? bitmapXorMany(activeBms) : bitmapOrMany(activeBms));
}
RoaringBitmap32.orMany = function orMany() {
  return runMany(false, arguments);
};
RoaringBitmap32.xorMany = function xorMany() {
  return runMany(true, arguments);
};
RoaringBitmap32.swap = function swap(a, b) {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap32) || !(b instanceof RoaringBitmap32)) {
    throw new TypeError("RoaringBitmap32::swap expects two RoaringBitmap32 instances");
  }
  const bmA = a;
  const bmB = b;
  if (bmA[SYM_FROZEN] !== 0 || bmB[SYM_FROZEN] !== 0) {
    throw new Error(FROZEN_ERROR_MSG);
  }
  if (bmA === bmB || bmA[SYM_CELL] === bmB[SYM_CELL])
    return;
  const ca = bmA[SYM_CELL];
  const cb = bmB[SYM_CELL];
  const tmpBm = ca.bm;
  const tmpFrozen = ca.frozen;
  ca.bm = cb.bm;
  ca.frozen = cb.frozen;
  cb.bm = tmpBm;
  cb.frozen = tmpFrozen;
  ca.version++;
  cb.version++;
  syncBitmapProps(bmA, ca);
  syncBitmapProps(bmB, cb);
};
RoaringBitmap32.deserialize = function deserialize(arg1, arg2) {
  if (arg1 instanceof Uint8Array && (arg2 === "portable" || arg2 === true)) {
    return createFromBitmapData(arg1.byteLength === 0 ? EMPTY_BITMAP_DATA : deserializePortable(arg1));
  }
  if (arg2 instanceof Uint8Array && (arg1 === "portable" || arg1 === true)) {
    return createFromBitmapData(arg2.byteLength === 0 ? EMPTY_BITMAP_DATA : deserializePortable(arg2));
  }
  const data = deserializeToCellData(arg1, arg2);
  const cell = createCell(data.bm, data.frozen);
  return createFromCell(cell, data.hardFrozen ? -2 : 0);
};
RoaringBitmap32.unsafeFrozenView = function unsafeFrozenView(arg1, arg2) {
  if (arg1 instanceof Uint8Array) {
    if (arg2 === "unsafe_frozen_portable") {
      const hdr = validatePortableHeaderFast(arg1);
      if (hdr === null) {
        throw new Error("RoaringBitmap32::unsafeFrozenView failed to deserialize the input");
      }
      const viewBytes = hdr.consumed === arg1.byteLength ? arg1 : arg1.subarray(0, hdr.consumed);
      return createFromCell(createCell(null, { portable: viewBytes, croaring: null, meta: null, size: hdr.size }), -2);
    }
    if (arg2 === "unsafe_frozen_croaring") {
      if ((arg1.byteOffset & 31) !== 0) {
        throw new Error("RoaringBitmap32::unsafeFrozenView with format unsafe_frozen_croaring requires the buffer to be 32 bytes aligned. " + "You can use bufferAlignedAlloc, bufferAlignedAllocUnsafe or ensureBufferAligned exposed by the roaring library.");
      }
      const meta = parseFrozenCroaringMeta(arg1);
      if (meta === null) {
        throw new Error("RoaringBitmap32::unsafeFrozenView failed to deserialize the input");
      }
      return createFromCell(createCell(null, { portable: null, croaring: arg1, meta, size: -1 }), -2);
    }
  }
  if (arguments.length < 2) {
    throw new Error("RoaringBitmap32::unsafeFrozenView expects a format and a buffer arguments");
  }
  const { format, buffer } = parseFormatAndBufferArgs(arg1, arg2, FrozenViewFormat, {
    allowBoolean: false,
    errorMessage: "RoaringBitmap32::unsafeFrozenView format argument is invalid"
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
      throw new Error("RoaringBitmap32::unsafeFrozenView with format unsafe_frozen_croaring requires the buffer to be 32 bytes aligned. " + "You can use bufferAlignedAlloc, bufferAlignedAllocUnsafe or ensureBufferAligned exposed by the roaring library.");
    }
    const meta = parseFrozenCroaringMeta(u8);
    if (meta === null) {
      throw new Error("RoaringBitmap32::unsafeFrozenView failed to deserialize the input");
    }
    return createFromCell(createCell(null, { portable: null, croaring: u8, meta, size: -1 }), -2);
  }
  const hdr = validatePortableHeaderFast(u8);
  if (hdr === null) {
    throw new Error("RoaringBitmap32::unsafeFrozenView failed to deserialize the input");
  }
  const viewBytes = hdr.consumed === u8.byteLength ? u8 : u8.subarray(0, hdr.consumed);
  return createFromCell(createCell(null, { portable: viewBytes, croaring: null, meta: null, size: hdr.size }), -2);
};
RoaringBitmap32.deserializeAsync = function deserializeAsync(arg1, arg2, cb) {
  const callback = typeof cb === "function" ? cb : undefined;
  return dispatchCallbackOrPromise(callback, () => RoaringBitmap32.deserialize(arg1, arg2));
};
function normalizeFileReadError(err, filePath) {
  if (err && typeof err === "object" && err.code === "ENOENT") {
    const e = err;
    e.message = `ENOENT, No such file or directory, open '${filePath}'`;
    if (!e.syscall)
      e.syscall = "open";
    if (!e.path)
      e.path = filePath;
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
    if (buffers.length > 33554431) {
      throw new RangeError("RoaringBitmap32::deserializeParallelAsync array length exceeds maximum");
    }
    const parsed = tryParseFormat(format, DeserializationFormat, true);
    if (parsed === null) {
      throw new Error("RoaringBitmap32::deserializeParallelAsync format argument was invalid");
    }
    const len = buffers.length;
    const result = new Array(len);
    for (let i = 0;i < len; i++) {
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

// ts/src/bitmap64.ts
var { defineProperty: defineProperty2 } = Reflect;
var MAX_U64 = 0xffffffffffffffffn;
var SPAN_U64 = 0x10000000000000000n;
var MASK_32 = 0xffffffffn;
var MAX_STRING_LEN2 = 536870880;
var MAX_TYPED_ARRAY_U64_LEN = 268435455;
var MAX_RANGE_CHUNKS = 65536;
var FROZEN_ERROR_MSG2 = "This bitmap is frozen and cannot be modified";
var SerializationFormat64 = Object.freeze({
  portable: "portable",
  biguint64_array: "biguint64_array",
  comma_separated_values: "comma_separated_values",
  tab_separated_values: "tab_separated_values",
  newline_separated_values: "newline_separated_values",
  json_array: "json_array"
});
var DeserializationFormat64 = SerializationFormat64;
var FileSerializationFormat64 = SerializationFormat64;
var FileDeserializationFormat64 = SerializationFormat64;
var SYM_CELL2 = Symbol("roaring64.cell");
var SYM_FROZEN2 = Symbol("roaring64.frozen");
var SYM_VIEW2 = Symbol("roaring64.readonlyView");
var _symbolDispose3 = Symbol.dispose;

class RoaringBitmap64IteratorResult {
  value;
  done;
  constructor() {
    this.value = undefined;
    this.done = true;
  }
}
var _iter64PoolMax = 32;
var _iter64PoolDefaultLen = 2048;
var _iter64Pool = new Array(_iter64PoolMax);
var _iter64PoolLen = 0;
function acquireIteratorBuffer64(length) {
  if (length === _iter64PoolDefaultLen && _iter64PoolLen > 0) {
    const buf = _iter64Pool[--_iter64PoolLen];
    _iter64Pool[_iter64PoolLen] = undefined;
    return buf;
  }
  return new BigUint64Array(length);
}
function releaseIteratorBuffer64(buffer) {
  if (_iter64PoolLen < _iter64PoolMax) {
    _iter64Pool[_iter64PoolLen++] = buffer;
  }
}
var _instancesCount2 = 0;
function createCell2(keys, chunks, size = -1n) {
  return {
    keys,
    chunks,
    size,
    version: 0
  };
}
function cellSize2(cell) {
  if (cell.size >= 0n)
    return cell.size;
  const chunks = cell.chunks;
  let total = 0n;
  for (let i = 0;i < chunks.length; i++) {
    total += BigInt(chunks[i].size);
  }
  cell.size = total;
  return total;
}
var DESC_SIZE2 = {
  get() {
    return cellSize2(this[SYM_CELL2]);
  },
  enumerable: true,
  configurable: true
};
var DESC_IS_EMPTY2 = {
  get() {
    return this[SYM_CELL2].chunks.length === 0;
  },
  enumerable: true,
  configurable: true
};
var DESC_IS_FROZEN2 = {
  get() {
    return this[SYM_FROZEN2] !== 0;
  },
  enumerable: true,
  configurable: true
};
function checkNotFrozen2(bm) {
  if (bm[SYM_FROZEN2] !== 0) {
    throw new Error(FROZEN_ERROR_MSG2);
  }
}
function checkNotFrozenHard2(bm) {
  if (bm[SYM_FROZEN2] === -2 || bm[SYM_FROZEN2] > 0) {
    throw new Error(FROZEN_ERROR_MSG2);
  }
}
function beginTempFreeze2(bm) {
  if (bm[SYM_FROZEN2] >= 0) {
    bm[SYM_FROZEN2]++;
    return true;
  }
  return false;
}
function endTempFreeze2(bm, acquired) {
  if (acquired && bm[SYM_FROZEN2] > 0) {
    bm[SYM_FROZEN2]--;
  }
}
function disposeChunks(chunks) {
  for (let i = 0;i < chunks.length; i++) {
    const c = chunks[i];
    if (!c.isFrozen) {
      c.dispose();
    }
  }
}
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
  if (typeof val === "bigint")
    return { kind: "finite", value: val };
  if (typeof val === "number") {
    if (Number.isNaN(val) || val === 0)
      return { kind: "finite", value: 0n };
    if (val === Infinity)
      return { kind: "posInf", value: 0n };
    if (val === -Infinity)
      return { kind: "negInf", value: 0n };
    return { kind: "finite", value: BigInt(Math.trunc(val)) };
  }
  if (val === undefined)
    return { kind: "finite", value: 0n };
  if (typeof val === "symbol") {
    throw new TypeError("Cannot convert a Symbol value to a number");
  }
  const n = Number(val);
  if (Number.isNaN(n) || n === 0)
    return { kind: "finite", value: 0n };
  if (n === Infinity)
    return { kind: "posInf", value: 0n };
  if (n === -Infinity)
    return { kind: "negInf", value: 0n };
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
  if (min > MAX_U64 || max <= 0n)
    return null;
  if (min < 0n)
    min = 0n;
  if (max > SPAN_U64)
    max = SPAN_U64;
  if (min >= max)
    return null;
  return [min, max];
}
function parseRangeU64Offset(val) {
  if (typeof val === "bigint") {
    if (val <= 0n)
      return 0n;
    if (val >= SPAN_U64)
      return SPAN_U64;
    return val;
  }
  if (typeof val === "number") {
    if (Number.isNaN(val)) {
      throw new Error("RoaringBitmap64::rangeBigUint64Array - offset argument must be a valid integer");
    }
    if (val <= 0)
      return 0n;
    if (!Number.isFinite(val))
      return SPAN_U64;
    return BigInt(Math.floor(val));
  }
  throw new Error("RoaringBitmap64::rangeBigUint64Array - offset argument must be a valid integer");
}
function parseRangeU64Limit(val) {
  if (typeof val === "bigint") {
    if (val <= 0n)
      return 0;
    if (val >= BigInt(MAX_TYPED_ARRAY_U64_LEN))
      return MAX_TYPED_ARRAY_U64_LEN;
    return Number(val);
  }
  if (typeof val === "number") {
    if (Number.isNaN(val)) {
      throw new Error("RoaringBitmap64::rangeBigUint64Array - limit argument must be a valid integer");
    }
    if (val <= 0)
      return 0;
    if (val >= MAX_TYPED_ARRAY_U64_LEN)
      return MAX_TYPED_ARRAY_U64_LEN;
    return Math.floor(val);
  }
  throw new Error("RoaringBitmap64::rangeBigUint64Array - limit argument must be a valid integer");
}
function clampNonNegSafeInt(val, fallback) {
  if (typeof val === "bigint") {
    if (val <= 0n)
      return 0;
    if (val >= BigInt(MAX_TYPED_ARRAY_U64_LEN))
      return MAX_TYPED_ARRAY_U64_LEN;
    return Number(val);
  }
  if (typeof val !== "number" || Number.isNaN(val))
    return fallback;
  if (val <= 0)
    return 0;
  if (val >= MAX_TYPED_ARRAY_U64_LEN)
    return MAX_TYPED_ARRAY_U64_LEN;
  return Math.floor(val);
}
function clampNonNegBigInt(val, fallback) {
  if (typeof val === "bigint") {
    if (val <= 0n)
      return 0n;
    if (val >= SPAN_U64)
      return SPAN_U64;
    return val;
  }
  if (typeof val !== "number" || Number.isNaN(val))
    return fallback;
  if (val <= 0)
    return 0n;
  if (!Number.isFinite(val))
    return SPAN_U64;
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
      isU64: false
    };
  }
  if (isArrayBuffer(out) || isSharedArrayBuffer(out)) {
    return {
      output: out,
      view: new BigUint64Array(out, 0, Math.floor(out.byteLength / 8)),
      isU64: false
    };
  }
  throw new Error(`RoaringBitmap64::${methodName} - ${methodName === "rangeBigUint64Array" ? "output " : ""}argument must be a BigUint64Array, BigInt64Array or ArrayBuffer`);
}
function finalizeU64Output(info, written) {
  if (info.isU64 && info.output.length === written) {
    return info.output;
  }
  return new BigUint64Array(info.view.buffer, info.view.byteOffset, written);
}
function findKey2(keys, target) {
  let lo = 0;
  let hi = keys.length - 1;
  while (lo <= hi) {
    const mid = lo + hi >>> 1;
    const k = keys[mid];
    if (k === target)
      return mid;
    if (k < target)
      lo = mid + 1;
    else
      hi = mid - 1;
  }
  return ~lo;
}
function lowerBound(keys, target) {
  let lo = 0;
  let hi = keys.length;
  while (lo < hi) {
    const mid = lo + hi >>> 1;
    if (keys[mid] < target)
      lo = mid + 1;
    else
      hi = mid;
  }
  return lo;
}
function createBucket(initialCap = 16) {
  return {
    data: new Uint32Array(initialCap),
    len: 0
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
function groupBulkValues(values, allowArrayBuffer, filterKeySet = null) {
  const buckets = new Map;
  let lastHi = -1;
  let lastBucket = null;
  function addPair(hi, lo) {
    if (filterKeySet !== null && !filterKeySet.has(hi))
      return;
    if (hi === lastHi && lastBucket !== null) {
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
        for (let i = 0;i < count; i++) {
          addPair(u32[i * 2 + 1], u32[i * 2]);
        }
      } else {
        const dv = new DataView(values.buffer, values.byteOffset, values.byteLength);
        for (let i = 0;i < count; i++) {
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
        for (let i = 0;i < count; i++) {
          addPair(u32[i * 2 + 1], u32[i * 2]);
        }
      } else {
        const dv = new DataView(values, 0, count * 8);
        for (let i = 0;i < count; i++) {
          addPair(dv.getUint32(i * 8 + 4, true), dv.getUint32(i * 8, true));
        }
      }
    }
  } else if (Array.isArray(values)) {
    const count = values.length;
    for (let i = 0;i < count; i++) {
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
    const arrLike = values;
    const count = Math.max(0, Math.floor(arrLike.length));
    for (let i = 0;i < count; i++) {
      const v = arrLike[i];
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
  for (let i = 0;i < keys.length; i++) {
    const b = buckets.get(keys[i]);
    const slice = b.len === b.data.length ? b.data : b.data.subarray(0, b.len);
    chunks[i] = new RoaringBitmap32(slice);
  }
  return { keys, chunks };
}
function readU16LE(b, off) {
  return b[off] | b[off + 1] << 8;
}
function readU32LE(b, off) {
  return (b[off] | b[off + 1] << 8 | b[off + 2] << 16 | b[off + 3] << 24) >>> 0;
}
function measurePortable32(u8, start) {
  const rem = u8.byteLength - start;
  if (rem < 4) {
    throw new Error("RoaringBitmap64 deserialization - truncated 32-bit portable chunk header");
  }
  const cookieWord = readU32LE(u8, start);
  const low16 = cookieWord & 65535;
  if (low16 === SERIAL_COOKIE_NO_RUN) {
    if (cookieWord !== SERIAL_COOKIE_NO_RUN || rem < 8) {
      throw new Error("RoaringBitmap64 deserialization - invalid 32-bit portable cookie");
    }
    const numContainers = readU32LE(u8, start + 4);
    if (numContainers === 0)
      return 8;
    if (numContainers > 65536) {
      throw new Error("RoaringBitmap64 deserialization - invalid container count");
    }
    const descOff = start + 8;
    const offsetsOff = descOff + 4 * numContainers;
    let expectedRel = 8 + 8 * numContainers;
    if (expectedRel > rem) {
      throw new Error("RoaringBitmap64 deserialization - truncated 32-bit portable header");
    }
    for (let i = 0;i < numContainers; i++) {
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
    const rbLen = numContainers + 7 >> 3;
    const descOff = rbOff + rbLen;
    const hasOffsets = numContainers >= NO_OFFSET_THRESHOLD;
    const offsetsOff = descOff + 4 * numContainers;
    let expectedRel = 4 + rbLen + 4 * numContainers + (hasOffsets ? 4 * numContainers : 0);
    if (expectedRel > rem) {
      throw new Error("RoaringBitmap64 deserialization - truncated 32-bit portable run header");
    }
    for (let i = 0;i < numContainers; i++) {
      if (hasOffsets) {
        const off = readU32LE(u8, offsetsOff + 4 * i);
        if (off !== expectedRel) {
          throw new Error("RoaringBitmap64 deserialization - invalid 32-bit portable container offset");
        }
      }
      const isRun = (u8[rbOff + (i >> 3)] >> (i & 7) & 1) !== 0;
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
      for (let i = 0;i < count; i++) {
        dv.setBigUint64(i * 8, u64arr[i], true);
      }
    }
  }
  return result;
}
function deserializeBigUint64Array(u8) {
  const len = u8.byteLength;
  if (len === 0)
    return new BigUint64Array(0);
  if ((len & 7) !== 0) {
    throw new Error("RoaringBitmap64 deserialization - biguint64_array buffer length must be a multiple of 8");
  }
  const count = len / 8;
  const out = new BigUint64Array(count);
  if (IS_LITTLE_ENDIAN) {
    new Uint8Array(out.buffer).set(u8);
  } else {
    const dv = new DataView(u8.buffer, u8.byteOffset, len);
    for (let i = 0;i < count; i++) {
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
      sep = `
`;
      suffix = `
`;
      emptyResult = `
`;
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
  if (bm.isEmpty)
    return emptyResult;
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
  if (NodeBuffer !== null)
    return NodeBuffer.from(str, "utf8");
  if (typeof TextEncoder === "function")
    return new TextEncoder().encode(str);
  const out = new Uint8Array(str.length);
  for (let i = 0;i < str.length; i++)
    out[i] = str.charCodeAt(i) & 255;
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
    if (buf.length === 0)
      return { keys: [], chunks: [] };
    u8 = encodeAsciiBytes(buf);
  } else {
    u8 = toUint8Array(buf);
    if (u8 === null) {
      throw new Error("RoaringBitmap64 deserialization buffer argument was invalid");
    }
  }
  const len = u8.byteLength;
  if (len === 0)
    return { keys: [], chunks: [] };
  const buckets = new Map;
  let lastHi = -1;
  let lastBucket = null;
  function emit(val) {
    const hi = Number(val >> 32n);
    const lo = Number(val & MASK_32);
    if (hi === lastHi && lastBucket !== null) {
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
  for (let i = 0;i < len; i++) {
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
      isNegative = c === 45;
    }
  }
  if (inNumber && !isNegative && !overflow) {
    emit(acc);
  }
  if (buckets.size === 0)
    return { keys: [], chunks: [] };
  const keys = Array.from(buckets.keys()).sort((a, b) => a - b);
  const chunks = new Array(keys.length);
  for (let i = 0;i < keys.length; i++) {
    const b = buckets.get(keys[i]);
    const slice = b.len === b.data.length ? b.data : b.data.subarray(0, b.len);
    chunks[i] = new RoaringBitmap32(slice);
  }
  return { keys, chunks };
}
function tryParseFormat64(value) {
  if (value === true)
    return "portable";
  if (typeof value === "string") {
    return Object.prototype.hasOwnProperty.call(SerializationFormat64, value) ? SerializationFormat64[value] : null;
  }
  return null;
}
function parseSerialize64Args(args) {
  const len = args.length;
  if (len === 0 || len === 1 && args[0] === undefined) {
    return { format: "portable", buffer: undefined };
  }
  if (len === 1) {
    const a0 = args[0];
    const f0 = tryParseFormat64(a0);
    if (f0 !== null)
      return { format: f0, buffer: undefined };
    if (isValidSerializeOutputBuffer(a0))
      return { format: "portable", buffer: a0 };
    throw new Error("RoaringBitmap64 serialization format argument was invalid");
  }
  const a0 = args[0];
  const a1 = args[1];
  if (a0 === undefined && a1 === undefined) {
    return { format: "portable", buffer: undefined };
  }
  if (a0 === undefined) {
    const f1 = tryParseFormat64(a1);
    if (f1 !== null)
      return { format: f1, buffer: undefined };
    if (isValidSerializeOutputBuffer(a1))
      return { format: "portable", buffer: a1 };
    throw new Error("RoaringBitmap64 serialization format argument was invalid");
  }
  if (a1 === undefined) {
    const f0 = tryParseFormat64(a0);
    if (f0 !== null)
      return { format: f0, buffer: undefined };
    if (isValidSerializeOutputBuffer(a0))
      return { format: "portable", buffer: a0 };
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
  for (let i = 0;i < countLo; i++) {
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
function getNodeFs2() {
  const g = globalThis;
  if (typeof g.process?.getBuiltinModule === "function") {
    const mod = g.process.getBuiltinModule("node:fs");
    if (mod)
      return mod;
  }
  try {
    const req = typeof g.require === "function" ? g.require : undefined;
    if (req !== undefined) {
      return req("fs");
    }
  } catch {}
  throw new Error("File serialization/deserialization is only supported in Node.js-compatible environments");
}
function dispatchCallbackOrPromise2(cb, fn) {
  if (typeof cb === "function") {
    Promise.resolve().then(fn).then((res) => cb(null, res), (err) => cb(err, undefined));
    return;
  }
  return Promise.resolve().then(fn);
}
function RoaringBitmap64Impl(arg0, arg1) {
  if (!new.target) {
    return arguments.length < 1 ? new RoaringBitmap64 : new RoaringBitmap64(arg0);
  }
  if (arguments.length >= 2 && typeof arg1 === "string" && arg1 === "readonly") {
    if (!(arg0 instanceof RoaringBitmap64)) {
      throw new Error("Invalid RoaringBitmap64 object");
    }
    this[SYM_CELL2] = arg0[SYM_CELL2];
    this[SYM_FROZEN2] = -2;
    this[SYM_VIEW2] = null;
    return this;
  }
  this[SYM_CELL2] = createCell2([], [], 0n);
  this[SYM_FROZEN2] = 0;
  this[SYM_VIEW2] = null;
  _instancesCount2++;
  if (arg0 === undefined || arg0 === null || typeof arg0 === "number") {
    return this;
  }
  if (arg0 instanceof RoaringBitmap64) {
    const src = arg0[SYM_CELL2];
    const len = src.chunks.length;
    const keys = src.keys.slice();
    const chunks = new Array(len);
    for (let i = 0;i < len; i++) {
      chunks[i] = src.chunks[i].clone();
    }
    this[SYM_CELL2].keys = keys;
    this[SYM_CELL2].chunks = chunks;
    this[SYM_CELL2].size = src.size;
    return this;
  }
  if (typeof arg0 !== "object") {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }
  const built = groupBulkValues(arg0, true);
  this[SYM_CELL2].keys = built.keys;
  this[SYM_CELL2].chunks = built.chunks;
  this[SYM_CELL2].size = -1n;
  return this;
}
var RoaringBitmap64 = RoaringBitmap64Impl;
function createFromParts(keys, chunks, size = -1n) {
  const bm = Object.create(RoaringBitmap64.prototype);
  bm[SYM_CELL2] = createCell2(keys, chunks, size);
  bm[SYM_FROZEN2] = 0;
  bm[SYM_VIEW2] = null;
  _instancesCount2++;
  return bm;
}
function createChunkReader64(bitmap, outChunk, reverse) {
  const cell = bitmap[SYM_CELL2];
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
      if (closed)
        return 0;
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
    }
  };
}
function normalizeIterator64Inputs(bitmap, buffer) {
  let done = false;
  let resolvedBitmap = null;
  if (bitmap instanceof RoaringBitmap64) {
    resolvedBitmap = bitmap;
    done = false;
  } else if (bitmap === undefined || bitmap === null) {
    resolvedBitmap = null;
    done = true;
  } else {
    throw new TypeError("RoaringBitmap64Iterator constructor expects a RoaringBitmap64 instance");
  }
  let chunk = null;
  let bufferLength = 0;
  let bufferReusable = false;
  if (!done) {
    if (typeof buffer === "number") {
      bufferLength = normalizeIteratorChunkLength(buffer);
      bufferReusable = bufferLength === _iter64PoolDefaultLen;
    } else if (buffer instanceof BigUint64Array) {
      if (buffer.length === 0) {
        throw new TypeError("RoaringBitmap64Iterator buffer must have a positive length");
      }
      chunk = buffer;
      bufferLength = buffer.length;
      bufferReusable = false;
    } else if (buffer === undefined) {
      bufferLength = _iter64PoolDefaultLen;
      bufferReusable = true;
    } else {
      throw new TypeError("RoaringBitmap64Iterator buffer must be a number or a BigUint64Array");
    }
  }
  return { bitmap: resolvedBitmap, chunk, bufferLength, bufferReusable, done };
}
function defineRoaringBitmap64Iterator(reverse, name) {
  function Iterator(bitmapArg, bufferArg = _iter64PoolDefaultLen) {
    if (!new.target) {
      return new Iterator(bitmapArg, bufferArg);
    }
    let result = null;
    let reader = null;
    let chunk = null;
    let bufferReusable = false;
    let bufferLength = 0;
    let bufferIndex = 0;
    let bufferCount = 0;
    let done = false;
    let trackedBitmap = null;
    let snapshotVersion = undefined;
    const init = normalizeIterator64Inputs(bitmapArg, bufferArg);
    let pendingBitmap = init.bitmap;
    chunk = init.chunk;
    bufferLength = init.bufferLength;
    bufferReusable = init.bufferReusable;
    done = init.done;
    function cleanup() {
      if (reader !== null) {
        if (typeof reader.close === "function") {
          reader.close();
        }
        reader = null;
      }
      if (bufferReusable && chunk !== null) {
        releaseIteratorBuffer64(chunk);
      }
      pendingBitmap = null;
      trackedBitmap = null;
      snapshotVersion = undefined;
      chunk = null;
      bufferReusable = false;
      done = true;
    }
    this.next = function next() {
      if (done) {
        result ||= new RoaringBitmap64IteratorResult;
        result.value = undefined;
        result.done = true;
        return result;
      }
      while (bufferIndex >= bufferCount) {
        if (reader === null) {
          if (chunk === null) {
            chunk = acquireIteratorBuffer64(bufferLength);
          }
          trackedBitmap = pendingBitmap;
          snapshotVersion = pendingBitmap !== null ? pendingBitmap._version : undefined;
          try {
            reader = createChunkReader64(pendingBitmap, chunk, reverse);
            bufferCount = typeof reader.n === "number" ? reader.n : reader.fill();
          } catch (err) {
            cleanup();
            throw err;
          }
          pendingBitmap = null;
        } else {
          if (snapshotVersion !== undefined && trackedBitmap !== null && trackedBitmap._version !== snapshotVersion) {
            cleanup();
            throw new Error("RoaringBitmap64 iterator - bitmap changed while iterating");
          }
          try {
            bufferCount = reader.fill();
          } catch (err) {
            cleanup();
            throw err;
          }
        }
        bufferIndex = 0;
        if (bufferCount <= 0) {
          cleanup();
          result ||= new RoaringBitmap64IteratorResult;
          result.value = undefined;
          result.done = true;
          return result;
        }
      }
      result = result || new RoaringBitmap64IteratorResult;
      result.value = chunk[bufferIndex++];
      result.done = false;
      return result;
    };
    const iteratorReturn = function iteratorReturn(value) {
      result ||= new RoaringBitmap64IteratorResult;
      if (!done) {
        cleanup();
      }
      result.value = value;
      result.done = true;
      return result;
    };
    this.return = iteratorReturn;
    return this;
  }
  defineProperty2(Iterator, "name", {
    value: name,
    configurable: true,
    enumerable: false,
    writable: false
  });
  const iterProto = Iterator.prototype;
  iterProto[Symbol.iterator] = function() {
    return this;
  };
  iterProto.dispose = function dispose(value) {
    return this.return(value);
  };
  if (_symbolDispose3 !== undefined) {
    iterProto[_symbolDispose3] = iterProto.dispose;
  }
  defineProperty2(Iterator, "default", {
    value: Iterator,
    writable: false,
    configurable: false,
    enumerable: true
  });
  return Iterator;
}
var RoaringBitmap64Iterator = defineRoaringBitmap64Iterator(false, "RoaringBitmap64Iterator");
var RoaringBitmap64ReverseIterator = defineRoaringBitmap64Iterator(true, "RoaringBitmap64ReverseIterator");
var proto2 = RoaringBitmap64.prototype;
Object.defineProperty(proto2, "size", DESC_SIZE2);
Object.defineProperty(proto2, "isEmpty", DESC_IS_EMPTY2);
Object.defineProperty(proto2, "isFrozen", DESC_IS_FROZEN2);
Object.defineProperty(proto2, "_version", {
  get() {
    return this[SYM_CELL2].version;
  },
  enumerable: false,
  configurable: true
});
proto2._fillRangeU64 = function _fillRangeU64(offset, limit, outView) {
  const maxWrite = limit < outView.length ? limit : outView.length;
  if (maxWrite <= 0)
    return 0;
  const cell = this[SYM_CELL2];
  const keys = cell.keys;
  const chunks = cell.chunks;
  const len = chunks.length;
  if (len === 0)
    return 0;
  let remOffset = offset;
  let i = 0;
  while (i < len) {
    const csz = BigInt(chunks[i].size);
    if (remOffset < csz)
      break;
    remOffset -= csz;
    i++;
  }
  if (i >= len)
    return 0;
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
      if (got <= 0)
        break;
      if (outU32 !== null) {
        let dst = written * 2;
        for (let j = 0;j < got; j++) {
          outU32[dst] = tmpU32[j];
          outU32[dst + 1] = hi;
          dst += 2;
        }
      } else {
        for (let j = 0;j < got; j++) {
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
proto2._fillReversedU64 = function _fillReversedU64(skipFromEnd, limit, outView) {
  const maxWrite = limit < outView.length ? limit : outView.length;
  if (maxWrite <= 0)
    return 0;
  const cell = this[SYM_CELL2];
  const keys = cell.keys;
  const chunks = cell.chunks;
  const len = chunks.length;
  if (len === 0)
    return 0;
  let remSkip = skipFromEnd;
  let i = len - 1;
  while (i >= 0) {
    const csz = BigInt(chunks[i].size);
    if (remSkip < csz)
      break;
    remSkip -= csz;
    i--;
  }
  if (i < 0)
    return 0;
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
      if (got <= 0)
        break;
      if (outU32 !== null) {
        let dst = written * 2;
        for (let j = 0;j < got; j++) {
          outU32[dst] = tmpU32[j];
          outU32[dst + 1] = hi;
          dst += 2;
        }
      } else {
        for (let j = 0;j < got; j++) {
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
function hasImpl2(val) {
  if (!isStrictUint64(val))
    return false;
  const cell = this[SYM_CELL2];
  const idx = findKey2(cell.keys, Number(val >> 32n));
  if (idx < 0)
    return false;
  return cell.chunks[idx].has(Number(val & MASK_32));
}
proto2.has = function has(val) {
  return hasImpl2.call(this, val);
};
proto2.contains = function contains(val) {
  return hasImpl2.call(this, val);
};
proto2.includes = function includes(val) {
  return hasImpl2.call(this, val);
};
proto2.minimum = function minimum() {
  const cell = this[SYM_CELL2];
  if (cell.chunks.length === 0)
    return MAX_U64;
  return BigInt(cell.keys[0]) << 32n | BigInt(cell.chunks[0].minimum());
};
proto2.maximum = function maximum() {
  const cell = this[SYM_CELL2];
  const len = cell.chunks.length;
  if (len === 0)
    return 0n;
  return BigInt(cell.keys[len - 1]) << 32n | BigInt(cell.chunks[len - 1].maximum());
};
proto2.rank = function rank(val) {
  if (!isStrictUint64(val))
    return 0n;
  const cell = this[SYM_CELL2];
  const keys = cell.keys;
  const chunks = cell.chunks;
  const hi = Number(val >> 32n);
  const lo = Number(val & MASK_32);
  let total = 0n;
  const len = keys.length;
  for (let i = 0;i < len; i++) {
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
proto2.select = function select(rankVal) {
  if (!isStrictNonNegRank(rankVal))
    return;
  let rem = typeof rankVal === "bigint" ? rankVal : BigInt(rankVal);
  const cell = this[SYM_CELL2];
  const keys = cell.keys;
  const chunks = cell.chunks;
  const len = chunks.length;
  for (let i = 0;i < len; i++) {
    const sz = BigInt(chunks[i].size);
    if (rem < sz) {
      const lo = chunks[i].select(Number(rem));
      if (lo === undefined)
        return;
      return BigInt(keys[i]) << 32n | BigInt(lo);
    }
    rem -= sz;
  }
  return;
};
proto2.at = function at(index) {
  if (arguments.length === 0 || index === null || index === undefined)
    return;
  let idx;
  if (typeof index === "bigint") {
    idx = index;
  } else if (typeof index === "number") {
    if (!Number.isSafeInteger(index))
      return;
    idx = BigInt(index);
  } else {
    return;
  }
  if (idx < 0n) {
    idx += cellSize2(this[SYM_CELL2]);
  }
  if (idx < 0n || idx > MAX_U64)
    return;
  return this.select(idx);
};
function exactIndexOf(cell, value) {
  if (!isStrictUint64(value))
    return -1n;
  const hi = Number(value >> 32n);
  const lo = Number(value & MASK_32);
  const keys = cell.keys;
  const chunks = cell.chunks;
  const idx = findKey2(keys, hi);
  if (idx < 0)
    return -1n;
  const chunk = chunks[idx];
  if (!chunk.has(lo))
    return -1n;
  let r = BigInt(chunk.rank(lo) - 1);
  for (let i = 0;i < idx; i++) {
    r += BigInt(chunks[i].size);
  }
  return r;
}
proto2.indexOf = function indexOf(value, fromIndex) {
  const cell = this[SYM_CELL2];
  const r = exactIndexOf(cell, value);
  if (r < 0n)
    return -1n;
  if (arguments.length > 1) {
    const parsed = parseFromIndex(fromIndex);
    if (parsed.kind === "posInf")
      return -1n;
    if (parsed.kind === "finite") {
      let fi = parsed.value;
      if (fi < 0n)
        fi += cellSize2(cell);
      if (r < fi)
        return -1n;
    }
  }
  return r;
};
proto2.lastIndexOf = function lastIndexOf(value, fromIndex) {
  const cell = this[SYM_CELL2];
  const r = exactIndexOf(cell, value);
  if (r < 0n)
    return -1n;
  if (arguments.length > 1) {
    const parsed = parseFromIndex(fromIndex);
    if (parsed.kind === "negInf")
      return -1n;
    if (parsed.kind === "finite") {
      let fi = parsed.value;
      if (fi < 0n)
        fi += cellSize2(cell);
      if (r > fi)
        return -1n;
    }
  }
  return r;
};
function hasRangeImpl2(min, max) {
  if (arguments.length < 2 || typeof min !== "bigint" || typeof max !== "bigint") {
    return false;
  }
  if (min < 0n || max > SPAN_U64 || min >= max) {
    return false;
  }
  const cell = this[SYM_CELL2];
  const keys = cell.keys;
  const chunks = cell.chunks;
  if (keys.length === 0)
    return false;
  const startHi = Number(min >> 32n);
  const startLo = Number(min & MASK_32);
  const lastVal = max - 1n;
  const endHi = Number(lastVal >> 32n);
  const endLoExcl = Number(lastVal & MASK_32) + 1;
  if (startHi === endHi) {
    const idx = findKey2(keys, startHi);
    if (idx < 0)
      return false;
    return chunks[idx].hasRange(startLo, endLoExcl);
  }
  const startIdx = findKey2(keys, startHi);
  if (startIdx < 0)
    return false;
  const spanChunks = endHi - startHi + 1;
  const endIdx = startIdx + spanChunks - 1;
  if (endIdx >= keys.length || keys[endIdx] !== endHi)
    return false;
  if (!chunks[startIdx].hasRange(startLo, UINT32_RANGE))
    return false;
  for (let i = startIdx + 1;i < endIdx; i++) {
    if (chunks[i].size !== UINT32_RANGE)
      return false;
  }
  return chunks[endIdx].hasRange(0, endLoExcl);
}
proto2.hasRange = function hasRange(min, max) {
  return arguments.length < 2 ? false : hasRangeImpl2.call(this, min, max);
};
proto2.containsRange = function containsRange(min, max) {
  return arguments.length < 2 ? false : hasRangeImpl2.call(this, min, max);
};
proto2.rangeCardinality = function rangeCardinality(min, max) {
  const params = parseRangeParams64(min, max);
  if (params === null)
    return 0n;
  const cell = this[SYM_CELL2];
  const keys = cell.keys;
  const chunks = cell.chunks;
  if (keys.length === 0)
    return 0n;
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
      total += BigInt(chunks[i].rangeCardinality(startLo, UINT32_RANGE));
    } else if (k === endHi) {
      total += BigInt(chunks[i].rangeCardinality(0, endLoExcl));
    } else {
      total += BigInt(chunks[i].size);
    }
    i++;
  }
  return total;
};
proto2.intersectsWithRange = function intersectsWithRange(min, max) {
  const params = parseRangeParams64(min, max);
  if (params === null)
    return false;
  const cell = this[SYM_CELL2];
  const keys = cell.keys;
  const chunks = cell.chunks;
  if (keys.length === 0)
    return false;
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
      if (chunks[i].rangeCardinality(startLo, endLoExcl) > 0)
        return true;
    } else if (k === startHi) {
      if (startLo === 0 || chunks[i].rangeCardinality(startLo, UINT32_RANGE) > 0)
        return true;
    } else if (k === endHi) {
      if (endLoExcl === UINT32_RANGE || chunks[i].rangeCardinality(0, endLoExcl) > 0)
        return true;
    } else {
      return true;
    }
    i++;
  }
  return false;
};
function insertOne(cell, v) {
  const hi = Number(v >> 32n);
  const lo = Number(v & MASK_32);
  const idx = findKey2(cell.keys, hi);
  if (idx >= 0) {
    return cell.chunks[idx].tryAdd(lo);
  }
  const ins = ~idx;
  const chunk = new RoaringBitmap32;
  chunk.add(lo);
  cell.keys.splice(ins, 0, hi);
  cell.chunks.splice(ins, 0, chunk);
  return true;
}
function removeOne(cell, v) {
  const hi = Number(v >> 32n);
  const lo = Number(v & MASK_32);
  const idx = findKey2(cell.keys, hi);
  if (idx < 0)
    return false;
  const chunk = cell.chunks[idx];
  if (!chunk.delete(lo))
    return false;
  if (chunk.isEmpty) {
    chunk.dispose();
    cell.keys.splice(idx, 1);
    cell.chunks.splice(idx, 1);
  }
  return true;
}
proto2.add = function add() {
  checkNotFrozen2(this);
  const len = arguments.length;
  if (len === 0)
    return this;
  const cell = this[SYM_CELL2];
  let mutated = false;
  for (let i = 0;i < len; i++) {
    const v = arguments[i];
    if (isStrictUint64(v)) {
      if (insertOne(cell, v))
        mutated = true;
    }
  }
  if (mutated) {
    cell.size = -1n;
    cell.version++;
  }
  return this;
};
proto2.tryAdd = function tryAdd() {
  checkNotFrozen2(this);
  const len = arguments.length;
  if (len === 0)
    return false;
  const cell = this[SYM_CELL2];
  let added = false;
  for (let i = 0;i < len; i++) {
    const v = arguments[i];
    if (isStrictUint64(v)) {
      if (insertOne(cell, v))
        added = true;
    }
  }
  if (added) {
    cell.size = -1n;
    cell.version++;
  }
  return added;
};
function removeImpl2(args) {
  checkNotFrozen2(this);
  const len = args.length;
  if (len === 0)
    return false;
  const cell = this[SYM_CELL2];
  let removed = false;
  for (let i = 0;i < len; i++) {
    const v = args[i];
    if (isStrictUint64(v)) {
      if (removeOne(cell, v))
        removed = true;
    }
  }
  if (removed) {
    cell.size = -1n;
    cell.version++;
  }
  return removed;
}
proto2.delete = function del() {
  return removeImpl2.call(this, arguments);
};
proto2.remove = function remove() {
  return removeImpl2.call(this, arguments);
};
function orInPlaceParts(cell, otherKeys, otherChunks, cloneOtherChunks) {
  const keysA = cell.keys;
  const chunksA = cell.chunks;
  const lenA = keysA.length;
  const lenB = otherKeys.length;
  if (lenB === 0)
    return;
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
function addManyImpl2(values, argLen) {
  checkNotFrozen2(this);
  if (argLen === 0) {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }
  if (values === null || values === undefined)
    return this;
  const cell = this[SYM_CELL2];
  if (values instanceof RoaringBitmap64) {
    const otherCell = values[SYM_CELL2];
    if (otherCell === cell)
      return this;
    orInPlaceParts(cell, otherCell.keys, otherCell.chunks, true);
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
proto2.addMany = function addMany(values) {
  return addManyImpl2.call(this, values, arguments.length);
};
proto2.orInPlace = function orInPlace(values) {
  return addManyImpl2.call(this, values, arguments.length);
};
function andNotInPlaceParts(cell, otherKeys, otherChunks, disposeOther) {
  const keysA = cell.keys;
  const chunksA = cell.chunks;
  const lenA = keysA.length;
  const lenB = otherKeys.length;
  if (lenA === 0 || lenB === 0) {
    if (disposeOther)
      disposeChunks(otherChunks);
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
      if (disposeOther && !otherChunks[j].isFrozen)
        otherChunks[j].dispose();
      j++;
    } else {
      chunksA[i].andNotInPlace(otherChunks[j]);
      if (disposeOther && !otherChunks[j].isFrozen)
        otherChunks[j].dispose();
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
      if (!otherChunks[j].isFrozen)
        otherChunks[j].dispose();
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
function removeManyImpl2(values, argLen) {
  checkNotFrozen2(this);
  if (argLen === 0) {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }
  if (values === null || values === undefined)
    return this;
  const cell = this[SYM_CELL2];
  if (values instanceof RoaringBitmap64) {
    const otherCell = values[SYM_CELL2];
    if (otherCell === cell) {
      this.clear();
      return this;
    }
    andNotInPlaceParts(cell, otherCell.keys, otherCell.chunks, false);
    return this;
  }
  if (typeof values !== "object") {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }
  if (cell.chunks.length === 0)
    return this;
  const keySet = new Set(cell.keys);
  const built = groupBulkValues(values, false, keySet);
  if (built.keys.length > 0) {
    andNotInPlaceParts(cell, built.keys, built.chunks, true);
  }
  return this;
}
proto2.removeMany = function removeMany(values) {
  return removeManyImpl2.call(this, values, arguments.length);
};
proto2.andNotInPlace = function andNotInPlace(values) {
  return removeManyImpl2.call(this, values, arguments.length);
};
function andInPlaceParts(cell, otherKeys, otherChunks, disposeOther) {
  const keysA = cell.keys;
  const chunksA = cell.chunks;
  const lenA = keysA.length;
  const lenB = otherKeys.length;
  if (lenA === 0) {
    if (disposeOther)
      disposeChunks(otherChunks);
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
      if (disposeOther && !otherChunks[j].isFrozen)
        otherChunks[j].dispose();
      j++;
    } else {
      chunksA[i].andInPlace(otherChunks[j]);
      if (disposeOther && !otherChunks[j].isFrozen)
        otherChunks[j].dispose();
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
      if (!otherChunks[j].isFrozen)
        otherChunks[j].dispose();
      j++;
    }
  }
  cell.keys = nextKeys;
  cell.chunks = nextChunks;
  cell.size = nextChunks.length === 0 ? 0n : -1n;
  cell.version++;
}
proto2.andInPlace = function andInPlace(values) {
  checkNotFrozen2(this);
  if (arguments.length === 0) {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }
  const cell = this[SYM_CELL2];
  if (values instanceof RoaringBitmap64) {
    const otherCell = values[SYM_CELL2];
    if (otherCell === cell)
      return this;
    andInPlaceParts(cell, otherCell.keys, otherCell.chunks, false);
    return this;
  }
  if (values === null || values === undefined) {
    this.clear();
    return this;
  }
  if (typeof values !== "object") {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }
  if (cell.chunks.length === 0)
    return this;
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
  if (lenB === 0)
    return;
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
      if (!cloneOtherChunks && !otherChunks[j].isFrozen)
        otherChunks[j].dispose();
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
proto2.xorInPlace = function xorInPlace(values) {
  checkNotFrozen2(this);
  if (arguments.length === 0) {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }
  const cell = this[SYM_CELL2];
  if (values instanceof RoaringBitmap64) {
    const otherCell = values[SYM_CELL2];
    if (otherCell === cell) {
      this.clear();
      return this;
    }
    xorInPlaceParts(cell, otherCell.keys, otherCell.chunks, true);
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
proto2.copyFrom = function copyFrom(values) {
  checkNotFrozen2(this);
  if (arguments.length === 0) {
    throw new Error("RoaringBitmap64::copyFrom expects a RoaringBitmap64, a BigUint64Array or an Iterable");
  }
  const cell = this[SYM_CELL2];
  if (values === null || values === undefined) {
    this.clear();
    return this;
  }
  if (values instanceof RoaringBitmap64) {
    const src = values[SYM_CELL2];
    if (src === cell)
      return this;
    const len = src.chunks.length;
    const keys = src.keys.slice();
    const chunks = new Array(len);
    for (let i = 0;i < len; i++) {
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
proto2.addRange = function addRange(min, max) {
  checkNotFrozen2(this);
  const params = parseRangeParams64(min, max);
  if (params === null)
    return this;
  const startHi = Number(params[0] >> 32n);
  const startLo = Number(params[0] & MASK_32);
  const lastVal = params[1] - 1n;
  const endHi = Number(lastVal >> 32n);
  const endLoExcl = Number(lastVal & MASK_32) + 1;
  const numSpan = endHi - startHi + 1;
  if (numSpan > MAX_RANGE_CHUNKS) {
    throw new RangeError(`RoaringBitmap64::addRange spans ${numSpan} 32-bit chunks (exceeds limit ${MAX_RANGE_CHUNKS})`);
  }
  const cell = this[SYM_CELL2];
  if (startHi === endHi) {
    const idx = findKey2(cell.keys, startHi);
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
  let fullTemplate = null;
  function getFullChunk() {
    if (fullTemplate === null) {
      fullTemplate = RoaringBitmap32.fromRange(0, UINT32_RANGE);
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
  if (i < oldLen && oldKeys[i] === startHi) {
    oldChunks[i].addRange(startLo, UINT32_RANGE);
    nextKeys.push(startHi);
    nextChunks.push(oldChunks[i]);
    i++;
  } else {
    nextKeys.push(startHi);
    nextChunks.push(startLo === 0 ? getFullChunk() : RoaringBitmap32.fromRange(startLo, UINT32_RANGE));
  }
  for (let k = startHi + 1;k < endHi; k++) {
    if (i < oldLen && oldKeys[i] === k) {
      oldChunks[i].dispose();
      i++;
    }
    nextKeys.push(k);
    nextChunks.push(getFullChunk());
  }
  if (i < oldLen && oldKeys[i] === endHi) {
    oldChunks[i].addRange(0, endLoExcl);
    nextKeys.push(endHi);
    nextChunks.push(oldChunks[i]);
    i++;
  } else {
    nextKeys.push(endHi);
    nextChunks.push(endLoExcl === UINT32_RANGE ? getFullChunk() : RoaringBitmap32.fromRange(0, endLoExcl));
  }
  while (i < oldLen) {
    nextKeys.push(oldKeys[i]);
    nextChunks.push(oldChunks[i]);
    i++;
  }
  if (fullTemplate !== null)
    fullTemplate.dispose();
  cell.keys = nextKeys;
  cell.chunks = nextChunks;
  cell.size = -1n;
  cell.version++;
  return this;
};
proto2.removeRange = function removeRange(min, max) {
  checkNotFrozen2(this);
  const params = parseRangeParams64(min, max);
  if (params === null)
    return this;
  const cell = this[SYM_CELL2];
  if (cell.chunks.length === 0)
    return this;
  const startHi = Number(params[0] >> 32n);
  const startLo = Number(params[0] & MASK_32);
  const lastVal = params[1] - 1n;
  const endHi = Number(lastVal >> 32n);
  const endLoExcl = Number(lastVal & MASK_32) + 1;
  const oldKeys = cell.keys;
  const oldChunks = cell.chunks;
  const oldLen = oldKeys.length;
  const first = lowerBound(oldKeys, startHi);
  if (first >= oldLen || oldKeys[first] > endHi)
    return this;
  const nextKeys = [];
  const nextChunks = [];
  for (let i = 0;i < first; i++) {
    nextKeys.push(oldKeys[i]);
    nextChunks.push(oldChunks[i]);
  }
  let i = first;
  while (i < oldLen && oldKeys[i] <= endHi) {
    const k = oldKeys[i];
    const chunk = oldChunks[i];
    if (k === startHi && k === endHi) {
      chunk.removeRange(startLo, endLoExcl);
      if (chunk.isEmpty)
        chunk.dispose();
      else {
        nextKeys.push(k);
        nextChunks.push(chunk);
      }
    } else if (k === startHi) {
      if (startLo === 0) {
        chunk.dispose();
      } else {
        chunk.removeRange(startLo, UINT32_RANGE);
        if (chunk.isEmpty)
          chunk.dispose();
        else {
          nextKeys.push(k);
          nextChunks.push(chunk);
        }
      }
    } else if (k === endHi) {
      if (endLoExcl === UINT32_RANGE) {
        chunk.dispose();
      } else {
        chunk.removeRange(0, endLoExcl);
        if (chunk.isEmpty)
          chunk.dispose();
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
proto2.flipRange = function flipRange(min, max) {
  checkNotFrozen2(this);
  const params = parseRangeParams64(min, max);
  if (params === null)
    return this;
  const startHi = Number(params[0] >> 32n);
  const startLo = Number(params[0] & MASK_32);
  const lastVal = params[1] - 1n;
  const endHi = Number(lastVal >> 32n);
  const endLoExcl = Number(lastVal & MASK_32) + 1;
  const numSpan = endHi - startHi + 1;
  if (numSpan > MAX_RANGE_CHUNKS) {
    throw new RangeError(`RoaringBitmap64::flipRange spans ${numSpan} 32-bit chunks (exceeds limit ${MAX_RANGE_CHUNKS})`);
  }
  const cell = this[SYM_CELL2];
  if (startHi === endHi) {
    const idx = findKey2(cell.keys, startHi);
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
      fullTemplate = RoaringBitmap32.fromRange(0, UINT32_RANGE);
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
  if (i < oldLen && oldKeys[i] === startHi) {
    oldChunks[i].flipRange(startLo, UINT32_RANGE);
    if (oldChunks[i].isEmpty)
      oldChunks[i].dispose();
    else {
      nextKeys.push(startHi);
      nextChunks.push(oldChunks[i]);
    }
    i++;
  } else {
    nextKeys.push(startHi);
    nextChunks.push(startLo === 0 ? getFullChunk() : RoaringBitmap32.fromRange(startLo, UINT32_RANGE));
  }
  for (let k = startHi + 1;k < endHi; k++) {
    if (i < oldLen && oldKeys[i] === k) {
      oldChunks[i].flipRange(0, UINT32_RANGE);
      if (oldChunks[i].isEmpty)
        oldChunks[i].dispose();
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
  if (i < oldLen && oldKeys[i] === endHi) {
    oldChunks[i].flipRange(0, endLoExcl);
    if (oldChunks[i].isEmpty)
      oldChunks[i].dispose();
    else {
      nextKeys.push(endHi);
      nextChunks.push(oldChunks[i]);
    }
    i++;
  } else {
    nextKeys.push(endHi);
    nextChunks.push(endLoExcl === UINT32_RANGE ? getFullChunk() : RoaringBitmap32.fromRange(0, endLoExcl));
  }
  while (i < oldLen) {
    nextKeys.push(oldKeys[i]);
    nextChunks.push(oldChunks[i]);
    i++;
  }
  if (fullTemplate !== null)
    fullTemplate.dispose();
  cell.keys = nextKeys;
  cell.chunks = nextChunks;
  cell.size = nextChunks.length === 0 ? 0n : -1n;
  cell.version++;
  return this;
};
proto2.clear = function clear() {
  checkNotFrozen2(this);
  const cell = this[SYM_CELL2];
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
proto2.dispose = function dispose() {
  this.clear();
};
if (_symbolDispose3 !== undefined) {
  proto2[_symbolDispose3] = proto2.dispose;
}
proto2.pop = function pop() {
  checkNotFrozen2(this);
  const cell = this[SYM_CELL2];
  const len = cell.chunks.length;
  if (len === 0)
    return;
  const lastIdx = len - 1;
  const hi = cell.keys[lastIdx];
  const chunk = cell.chunks[lastIdx];
  const lo = chunk.pop();
  if (chunk.isEmpty) {
    chunk.dispose();
    cell.keys.pop();
    cell.chunks.pop();
  }
  if (cell.size > 0n)
    cell.size--;
  else
    cell.size = -1n;
  cell.version++;
  return BigInt(hi) << 32n | BigInt(lo);
};
proto2.shift = function shift() {
  checkNotFrozen2(this);
  const cell = this[SYM_CELL2];
  if (cell.chunks.length === 0)
    return;
  const hi = cell.keys[0];
  const chunk = cell.chunks[0];
  const lo = chunk.shift();
  if (chunk.isEmpty) {
    chunk.dispose();
    cell.keys.shift();
    cell.chunks.shift();
  }
  if (cell.size > 0n)
    cell.size--;
  else
    cell.size = -1n;
  cell.version++;
  return BigInt(hi) << 32n | BigInt(lo);
};
proto2.runOptimize = function runOptimize() {
  checkNotFrozenHard2(this);
  const chunks = this[SYM_CELL2].chunks;
  let anyRuns = false;
  for (let i = 0;i < chunks.length; i++) {
    if (chunks[i].runOptimize())
      anyRuns = true;
  }
  return anyRuns;
};
proto2.removeRunCompression = function removeRunCompression() {
  checkNotFrozenHard2(this);
  const chunks = this[SYM_CELL2].chunks;
  let anyChanged = false;
  for (let i = 0;i < chunks.length; i++) {
    if (chunks[i].removeRunCompression())
      anyChanged = true;
  }
  return anyChanged;
};
proto2.shrinkToFit = function shrinkToFit() {
  checkNotFrozenHard2(this);
  const chunks = this[SYM_CELL2].chunks;
  let saved = 0;
  for (let i = 0;i < chunks.length; i++) {
    saved += chunks[i].shrinkToFit();
  }
  return saved;
};
proto2.freeze = function freeze() {
  if (this[SYM_FROZEN2] === 0) {
    this[SYM_FROZEN2] = -1;
    const chunks = this[SYM_CELL2].chunks;
    for (let i = 0;i < chunks.length; i++) {
      chunks[i].freeze();
    }
  }
  return this;
};
proto2.asReadonlyView = function asReadonlyView() {
  if (this[SYM_VIEW2] !== null) {
    return this[SYM_VIEW2];
  }
  if (this[SYM_FROZEN2] < 0) {
    return this;
  }
  this[SYM_VIEW2] = new RoaringBitmap64(this, "readonly");
  return this[SYM_VIEW2];
};
proto2.clone = function clone() {
  const src = this[SYM_CELL2];
  const len = src.chunks.length;
  const keys = src.keys.slice();
  const chunks = new Array(len);
  for (let i = 0;i < len; i++) {
    chunks[i] = src.chunks[i].clone();
  }
  return createFromParts(keys, chunks, src.size);
};
proto2.isEqual = function isEqual(other) {
  if (!(other instanceof RoaringBitmap64))
    return false;
  const ca = this[SYM_CELL2];
  const cb = other[SYM_CELL2];
  if (ca === cb)
    return true;
  const len = ca.keys.length;
  if (len !== cb.keys.length)
    return false;
  if (cellSize2(ca) !== cellSize2(cb))
    return false;
  for (let i = 0;i < len; i++) {
    if (ca.keys[i] !== cb.keys[i])
      return false;
    if (!ca.chunks[i].isEqual(cb.chunks[i]))
      return false;
  }
  return true;
};
proto2.isSubset = function isSubset(other) {
  if (!(other instanceof RoaringBitmap64))
    return false;
  const ca = this[SYM_CELL2];
  const cb = other[SYM_CELL2];
  if (ca === cb)
    return true;
  const lenA = ca.keys.length;
  if (lenA === 0)
    return true;
  const lenB = cb.keys.length;
  if (lenA > lenB)
    return false;
  if (cellSize2(ca) > cellSize2(cb))
    return false;
  let i = 0;
  let j = 0;
  while (i < lenA && j < lenB) {
    const ka = ca.keys[i];
    const kb = cb.keys[j];
    if (ka < kb)
      return false;
    if (kb < ka) {
      j++;
    } else {
      if (!ca.chunks[i].isSubset(cb.chunks[j]))
        return false;
      i++;
      j++;
    }
  }
  return i === lenA;
};
proto2.isStrictSubset = function isStrictSubset(other) {
  if (!(other instanceof RoaringBitmap64))
    return false;
  const ca = this[SYM_CELL2];
  const cb = other[SYM_CELL2];
  if (ca === cb)
    return false;
  if (cellSize2(ca) >= cellSize2(cb))
    return false;
  return this.isSubset(other);
};
proto2.isSuperset = function isSuperset(other) {
  if (!(other instanceof RoaringBitmap64))
    return false;
  return other.isSubset(this);
};
proto2.isStrictSuperset = function isStrictSuperset(other) {
  if (!(other instanceof RoaringBitmap64))
    return false;
  return other.isStrictSubset(this);
};
proto2.intersects = function intersects(other) {
  if (!(other instanceof RoaringBitmap64))
    return false;
  const ca = this[SYM_CELL2];
  const cb = other[SYM_CELL2];
  if (ca === cb)
    return ca.chunks.length > 0;
  const lenA = ca.keys.length;
  const lenB = cb.keys.length;
  if (lenA === 0 || lenB === 0)
    return false;
  let i = 0;
  let j = 0;
  while (i < lenA && j < lenB) {
    const ka = ca.keys[i];
    const kb = cb.keys[j];
    if (ka < kb)
      i++;
    else if (kb < ka)
      j++;
    else {
      if (ca.chunks[i].intersects(cb.chunks[j]))
        return true;
      i++;
      j++;
    }
  }
  return false;
};
proto2.andCardinality = function andCardinality(other) {
  if (!(other instanceof RoaringBitmap64))
    return -1n;
  const ca = this[SYM_CELL2];
  const cb = other[SYM_CELL2];
  if (ca === cb)
    return cellSize2(ca);
  const lenA = ca.keys.length;
  const lenB = cb.keys.length;
  let total = 0n;
  let i = 0;
  let j = 0;
  while (i < lenA && j < lenB) {
    const ka = ca.keys[i];
    const kb = cb.keys[j];
    if (ka < kb)
      i++;
    else if (kb < ka)
      j++;
    else {
      total += BigInt(ca.chunks[i].andCardinality(cb.chunks[j]));
      i++;
      j++;
    }
  }
  return total;
};
proto2.orCardinality = function orCardinality(other) {
  if (!(other instanceof RoaringBitmap64))
    return -1n;
  const ca = this[SYM_CELL2];
  const cb = other[SYM_CELL2];
  if (ca === cb)
    return cellSize2(ca);
  return cellSize2(ca) + cellSize2(cb) - this.andCardinality(other);
};
proto2.andNotCardinality = function andNotCardinality(other) {
  if (!(other instanceof RoaringBitmap64))
    return -1n;
  const ca = this[SYM_CELL2];
  const cb = other[SYM_CELL2];
  if (ca === cb)
    return 0n;
  return cellSize2(ca) - this.andCardinality(other);
};
proto2.xorCardinality = function xorCardinality(other) {
  if (!(other instanceof RoaringBitmap64))
    return -1n;
  const ca = this[SYM_CELL2];
  const cb = other[SYM_CELL2];
  if (ca === cb)
    return 0n;
  return cellSize2(ca) + cellSize2(cb) - 2n * this.andCardinality(other);
};
proto2.jaccardIndex = function jaccardIndex(other) {
  if (!(other instanceof RoaringBitmap64))
    return -1;
  const ca = this[SYM_CELL2];
  const cb = other[SYM_CELL2];
  if (ca === cb) {
    return ca.chunks.length === 0 ? Number.NaN : 1;
  }
  const inter = this.andCardinality(other);
  const uni = this.orCardinality(other);
  if (uni === 0n)
    return Number.NaN;
  return Number(inter) / Number(uni);
};
proto2.statistics = function statistics() {
  const cell = this[SYM_CELL2];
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
  for (let i = 0;i < chunks.length; i++) {
    const s = chunks[i].statistics();
    containers += s.containers;
    arrayContainers += s.arrayContainers;
    runContainers += s.runContainers;
    bitsetContainers += s.bitsetContainers;
    valuesInArrayContainers += BigInt(s.valuesInArrayContainers);
    if (s.size === UINT32_RANGE && s.runContainers === 65536) {
      valuesInRunContainers += BigInt(UINT32_RANGE);
    } else {
      valuesInRunContainers += BigInt(s.valuesInRunContainers);
    }
    if (s.size === UINT32_RANGE && s.bitsetContainers === 65536) {
      valuesInBitsetContainers += BigInt(UINT32_RANGE);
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
    size: cellSize2(cell),
    isFrozen: this[SYM_FROZEN2] !== 0
  };
};
proto2.toBigUint64Array = function toBigUint64Array(outputOrMaxSize) {
  const sz = cellSize2(this[SYM_CELL2]);
  if (arguments.length === 0 || outputOrMaxSize === undefined) {
    if (sz > BigInt(MAX_TYPED_ARRAY_U64_LEN)) {
      throw new RangeError("RoaringBitmap64::toBigUint64Array - bitmap size exceeds maximum TypedArray length");
    }
    const n = Number(sz);
    const out = new BigUint64Array(n);
    if (n > 0)
      this._fillRangeU64(0n, n, out);
    return out;
  }
  if (typeof outputOrMaxSize === "number" || typeof outputOrMaxSize === "bigint") {
    if (typeof outputOrMaxSize === "number" && Number.isNaN(outputOrMaxSize)) {
      throw new Error("RoaringBitmap64::toBigUint64Array - argument must be a valid integer number");
    }
    const maxN = clampNonNegSafeInt(outputOrMaxSize, 0);
    if (maxN <= 0 || sz === 0n)
      return new BigUint64Array(0);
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
proto2.rangeBigUint64Array = function rangeBigUint64Array(arg0, arg1, arg2) {
  if (arguments.length === 0) {
    throw new Error("RoaringBitmap64::rangeBigUint64Array - output argument must be a BigUint64Array, BigInt64Array or ArrayBuffer");
  }
  if (typeof arg0 === "number" || typeof arg0 === "bigint") {
    const offset = parseRangeU64Offset(arg0);
    if (arguments.length < 2) {
      throw new Error("RoaringBitmap64::rangeBigUint64Array - missing limit or output argument");
    }
    if (typeof arg1 === "number" || typeof arg1 === "bigint") {
      const limit = parseRangeU64Limit(arg1);
      if (arguments.length >= 3 && arg2 !== undefined) {
        const info = extractU64OutputBuffer(arg2, "rangeBigUint64Array");
        const effLimit = Math.min(limit, info.view.length);
        const written = effLimit > 0 ? this._fillRangeU64(offset, effLimit, info.view) : 0;
        return finalizeU64Output(info, written);
      }
      const sz = cellSize2(this[SYM_CELL2]);
      if (offset >= sz || limit <= 0)
        return new BigUint64Array(0);
      const rem = sz - offset;
      const avail = rem < BigInt(limit) ? Number(rem) : limit;
      const out = new BigUint64Array(avail);
      const written = this._fillRangeU64(offset, avail, out);
      return written === avail ? out : out.subarray(0, written);
    }
    const info = extractU64OutputBuffer(arg1, "rangeBigUint64Array");
    const written = info.view.length > 0 ? this._fillRangeU64(offset, info.view.length, info.view) : 0;
    return finalizeU64Output(info, written);
  }
  const info = extractU64OutputBuffer(arg0, "rangeBigUint64Array");
  const offset = arguments.length >= 2 && arg1 !== undefined ? parseRangeU64Offset(arg1) : 0n;
  const limit = arguments.length >= 3 && arg2 !== undefined ? Math.min(parseRangeU64Limit(arg2), info.view.length) : info.view.length;
  const written = limit > 0 ? this._fillRangeU64(offset, limit, info.view) : 0;
  return finalizeU64Output(info, written);
};
proto2.toArray = function toArray(maxLengthOrOutput, maxLength, offset) {
  const sz = cellSize2(this[SYM_CELL2]);
  if (arguments.length === 0 || maxLengthOrOutput === undefined) {
    if (sz === 0n)
      return [];
    const u64 = this.toBigUint64Array();
    const arr = new Array(u64.length);
    for (let i = 0;i < u64.length; i++)
      arr[i] = u64[i];
    return arr;
  }
  if (typeof maxLengthOrOutput === "number" || typeof maxLengthOrOutput === "bigint") {
    const n = clampNonNegSafeInt(maxLengthOrOutput, 0);
    if (n <= 0 || sz === 0n)
      return [];
    const eff = sz < BigInt(n) ? Number(sz) : n;
    const u64 = this.toBigUint64Array(eff);
    const arr = new Array(u64.length);
    for (let i = 0;i < u64.length; i++)
      arr[i] = u64[i];
    return arr;
  }
  if (!Array.isArray(maxLengthOrOutput)) {
    throw new TypeError("RoaringBitmap64::toArray - argument must be an array");
  }
  const out = maxLengthOrOutput;
  let maxLen = sz > BigInt(MAX_TYPED_ARRAY_U64_LEN) ? MAX_TYPED_ARRAY_U64_LEN : Number(sz);
  if (arguments.length >= 2 && maxLength !== undefined) {
    if (typeof maxLength !== "number" && typeof maxLength !== "bigint" || typeof maxLength === "number" && Number.isNaN(maxLength)) {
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
    for (let i = 0;i < u64.length; i++) {
      out[off + i] = u64[i];
    }
  }
  return out;
};
proto2.toReversed = function toReversed(arg0, arg1, arg2, arg3) {
  const sz = cellSize2(this[SYM_CELL2]);
  if (arguments.length === 0 || arg0 === undefined) {
    if (sz === 0n)
      return [];
    if (sz > BigInt(MAX_TYPED_ARRAY_U64_LEN)) {
      throw new RangeError("RoaringBitmap64::toReversed - bitmap size exceeds maximum array length");
    }
    const n = Number(sz);
    const u64 = new BigUint64Array(n);
    const got = this._fillReversedU64(0n, n, u64);
    const arr = new Array(got);
    for (let i = 0;i < got; i++)
      arr[i] = u64[i];
    return arr;
  }
  if (typeof arg0 === "number" || typeof arg0 === "bigint") {
    const limit = clampNonNegSafeInt(arg0, 0);
    const skip = arguments.length >= 2 ? clampNonNegBigInt(arg1, 0n) : 0n;
    if (skip >= sz || limit <= 0)
      return [];
    const rem = sz - skip;
    const avail = rem < BigInt(limit) ? Number(rem) : limit;
    const u64 = new BigUint64Array(avail);
    const got = this._fillReversedU64(skip, avail, u64);
    const arr = new Array(got);
    for (let i = 0;i < got; i++)
      arr[i] = u64[i];
    return arr;
  }
  if (!Array.isArray(arg0)) {
    throw new TypeError("RoaringBitmap64::toReversed - argument must be an array");
  }
  const out = arg0;
  const limit = arguments.length >= 2 && arg1 !== undefined ? clampNonNegSafeInt(arg1, 0) : sz > BigInt(MAX_TYPED_ARRAY_U64_LEN) ? MAX_TYPED_ARRAY_U64_LEN : Number(sz);
  const offset = arguments.length >= 3 && arg2 !== undefined ? clampNonNegSafeInt(arg2, 0) : out.length;
  const skip = arguments.length >= 4 && arg3 !== undefined ? clampNonNegBigInt(arg3, 0n) : 0n;
  if (skip < sz && limit > 0) {
    const rem = sz - skip;
    const avail = rem < BigInt(limit) ? Number(rem) : limit;
    const u64 = new BigUint64Array(avail);
    const got = this._fillReversedU64(skip, avail, u64);
    for (let i = 0;i < got; i++) {
      out[offset + i] = u64[i];
    }
  }
  return out;
};
proto2.toSet = function toSet(maxLengthOrOutput, maxLength) {
  const sz = cellSize2(this[SYM_CELL2]);
  if (arguments.length === 0 || maxLengthOrOutput === undefined) {
    const s = new Set;
    for (const v of this)
      s.add(v);
    return s;
  }
  if (typeof maxLengthOrOutput === "number" || typeof maxLengthOrOutput === "bigint") {
    const s = new Set;
    const limit = typeof maxLengthOrOutput === "number" && Number.isNaN(maxLengthOrOutput) ? sz : clampNonNegBigInt(maxLengthOrOutput, 0n);
    if (limit > 0n && sz > 0n) {
      let count = 0n;
      for (const v of this) {
        s.add(v);
        if (++count >= limit)
          break;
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
    limit = typeof maxLength === "number" && Number.isNaN(maxLength) ? sz : clampNonNegBigInt(maxLength, 0n);
  }
  if (limit > 0n && sz > 0n) {
    let count = 0n;
    for (const v of this) {
      out.add(v);
      if (++count >= limit)
        break;
    }
  }
  return out;
};
proto2.toSorted = function toSorted(cmp) {
  if (cmp && typeof cmp !== "function") {
    throw new TypeError(`${String(cmp)} is not a function`);
  }
  const result = this.toArray();
  return cmp ? result.sort(cmp) : result;
};
proto2.toJSON = function toJSON() {
  const out = [];
  for (const v of this) {
    out.push(v.toString());
  }
  return out;
};
proto2.toString = function toString() {
  return "RoaringBitmap64";
};
proto2.contentToString = function contentToString(maxLength) {
  if (this[SYM_CELL2].chunks.length === 0)
    return "[]";
  let maxLen = 32000;
  if (typeof maxLength === "number" && !Number.isNaN(maxLength) && maxLength >= 0) {
    maxLen = Math.min(Math.floor(maxLength), MAX_STRING_LEN2);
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
proto2.join = function join(separator) {
  if (this[SYM_CELL2].chunks.length === 0)
    return "";
  const sep = typeof separator === "string" ? separator : ",";
  let str = "";
  let first = true;
  for (const v of this) {
    if (str.length >= MAX_STRING_LEN2)
      break;
    if (first) {
      str = v.toString();
      first = false;
    } else {
      str += sep + v.toString();
    }
  }
  return str;
};
proto2.getSerializationSizeInBytes = function getSerializationSizeInBytes(format) {
  const parsed = format === undefined ? "portable" : tryParseFormat64(format);
  if (parsed === null) {
    throw new Error("RoaringBitmap64::getSerializationSizeInBytes format argument was invalid");
  }
  if (parsed === "portable") {
    const chunks = this[SYM_CELL2].chunks;
    let total = 8;
    for (let i = 0;i < chunks.length; i++) {
      total += 4 + chunks[i].getSerializationSizeInBytes("portable");
    }
    return total;
  }
  if (parsed === "biguint64_array") {
    const sz = cellSize2(this[SYM_CELL2]);
    return Number(sz * 8n);
  }
  return serializeTextFormat64(this, parsed).length;
};
proto2.serialize = function serialize() {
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
    if (NodeBuffer !== null) {
      return NodeBuffer.isBuffer(bytes) ? bytes : NodeBuffer.from(bytes);
    }
    return bytes;
  }
  const cell = this[SYM_CELL2];
  const keys = cell.keys;
  const chunks = cell.chunks;
  const count = chunks.length;
  const chunkSizes = new Array(count);
  let reqLen = 8;
  for (let i = 0;i < count; i++) {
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
  for (let i = 0;i < count; i++) {
    dv.setUint32(pos, keys[i] >>> 0, true);
    pos += 4;
    const cs = chunkSizes[i];
    chunks[i].serialize("portable", dest.subarray(pos, pos + cs));
    pos += cs;
  }
  return result;
};
proto2.deserialize = function deserialize() {
  checkNotFrozen2(this);
  const parts = deserializeToParts64(arguments);
  const cell = this[SYM_CELL2];
  disposeChunks(cell.chunks);
  cell.keys = parts.keys;
  cell.chunks = parts.chunks;
  cell.size = parts.chunks.length === 0 ? 0n : -1n;
  cell.version++;
  return this;
};
proto2.serializeAsync = function serializeAsync(arg1, arg2) {
  const argLen = arguments.length;
  const acquired = beginTempFreeze2(this);
  return Promise.resolve().then(() => {
    if (argLen === 0)
      return this.serialize();
    if (argLen === 1)
      return this.serialize(arg1);
    return this.serialize(arg1, arg2);
  }).finally(() => {
    endTempFreeze2(this, acquired);
  });
};
proto2.serializeFileAsync = function serializeFileAsync(filePath, format = "portable") {
  const acquired = beginTempFreeze2(this);
  return Promise.resolve().then(async () => {
    if (typeof filePath !== "string" || filePath.length === 0) {
      throw new TypeError("RoaringBitmap64::serializeFileAsync expects a valid file path");
    }
    const parsed = tryParseFormat64(format);
    if (parsed === null) {
      throw new Error("RoaringBitmap64::serializeFileAsync format argument was invalid");
    }
    const fs = getNodeFs2();
    if (isTextFormat(parsed)) {
      const content = serializeTextFormat64(this, parsed);
      await fs.promises.writeFile(filePath, content, "utf8");
    } else {
      const buf = this.serialize(parsed);
      await fs.promises.writeFile(filePath, buf);
    }
    return this;
  }).finally(() => {
    endTempFreeze2(this, acquired);
  });
};
proto2.toBigUint64ArrayAsync = function toBigUint64ArrayAsync(outputOrMaxSize) {
  const argLen = arguments.length;
  const acquired = beginTempFreeze2(this);
  return Promise.resolve().then(() => argLen === 0 ? this.toBigUint64Array() : this.toBigUint64Array(outputOrMaxSize)).finally(() => {
    endTempFreeze2(this, acquired);
  });
};
function iteratorMethod2() {
  return new RoaringBitmap64Iterator(this);
}
proto2[Symbol.iterator] = iteratorMethod2;
proto2.iterator = iteratorMethod2;
proto2.keys = iteratorMethod2;
proto2.values = iteratorMethod2;
proto2.reverseIterator = function reverseIterator() {
  return new RoaringBitmap64ReverseIterator(this);
};
proto2.entries = function* entries() {
  for (const v of this) {
    yield [v, v];
  }
};
proto2.forEach = function forEach(fn, thisArg) {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
  }
  let idx = 0;
  for (const v of this) {
    fn.call(thisArg, v, idx++, this);
  }
  return this;
};
proto2.map = function map(fn, thisArg, output) {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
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
proto2.filter = function filter(fn, thisArg, output = []) {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
  }
  let idx = 0;
  for (const v of this) {
    if (fn.call(thisArg, v, idx++, this)) {
      output.push(v);
    }
  }
  return output;
};
proto2.every = function every(fn, thisArg) {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
  }
  let idx = 0;
  for (const v of this) {
    if (!fn.call(thisArg, v, idx++, this)) {
      return false;
    }
  }
  return true;
};
proto2.some = function some(fn, thisArg) {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
  }
  let idx = 0;
  for (const v of this) {
    if (fn.call(thisArg, v, idx++, this)) {
      return true;
    }
  }
  return false;
};
proto2.find = function find(fn, thisArg) {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
  }
  let idx = 0;
  for (const v of this) {
    if (fn.call(thisArg, v, idx++, this)) {
      return v;
    }
  }
  return;
};
proto2.findIndex = function findIndex(fn, thisArg) {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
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
proto2.reduce = function reduce(fn, initialValue = 0n) {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
  }
  let acc = initialValue;
  let idx = 0;
  for (const v of this) {
    acc = fn(acc, v, idx++, this);
  }
  return acc;
};
proto2.reduceRight = function reduceRight(fn, initialValue = 0n) {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
  }
  let acc = initialValue;
  const sz = cellSize2(this[SYM_CELL2]);
  let idx = Number(sz) - 1;
  for (const v of this.reverseIterator()) {
    acc = fn(acc, v, idx--, this);
  }
  return acc;
};
proto2.union = function union(other) {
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
proto2.intersection = function intersection(other) {
  if (other instanceof RoaringBitmap64) {
    return RoaringBitmap64.and(this, other);
  }
  const result = new Set;
  if (other) {
    const s = other;
    const otherSz = typeof s.size === "bigint" ? s.size : typeof s.size === "number" && Number.isFinite(s.size) ? BigInt(Math.floor(s.size)) : null;
    if (otherSz !== null && cellSize2(this[SYM_CELL2]) <= otherSz) {
      for (const v of this) {
        if (s.has(v))
          result.add(v);
      }
    } else {
      const iter = s.keys();
      let step;
      while (!(step = iter.next()).done) {
        if (hasImpl2.call(this, step.value))
          result.add(step.value);
      }
    }
  }
  return result;
};
proto2.difference = function difference(other) {
  if (other instanceof RoaringBitmap64) {
    return RoaringBitmap64.andNot(this, other);
  }
  const result = new Set;
  const s = other;
  for (const v of this) {
    if (!s || !s.has(v))
      result.add(v);
  }
  return result;
};
proto2.symmetricDifference = function symmetricDifference(other) {
  if (other instanceof RoaringBitmap64) {
    return RoaringBitmap64.xor(this, other);
  }
  const result = this.toSet();
  if (other) {
    const iter = other.keys();
    let step;
    while (!(step = iter.next()).done) {
      const v = step.value;
      if (result.has(v))
        result.delete(v);
      else
        result.add(v);
    }
  }
  return result;
};
proto2.isSupersetOf = function isSupersetOf(other) {
  if (other instanceof RoaringBitmap64) {
    return this.isSuperset(other);
  }
  if (!other)
    return true;
  const s = other;
  if (typeof s.size === "number" && Number.isFinite(s.size) && cellSize2(this[SYM_CELL2]) < BigInt(Math.floor(s.size))) {
    return false;
  }
  const iter = s.keys();
  let step;
  while (!(step = iter.next()).done) {
    if (!hasImpl2.call(this, step.value))
      return false;
  }
  return true;
};
proto2.isSubsetOf = function isSubsetOf(other) {
  if (other instanceof RoaringBitmap64) {
    return this.isSubset(other);
  }
  if (!other)
    return this[SYM_CELL2].chunks.length === 0;
  const s = other;
  if (typeof s.size === "number" && Number.isFinite(s.size) && cellSize2(this[SYM_CELL2]) > BigInt(Math.floor(s.size))) {
    return false;
  }
  for (const v of this) {
    if (!s.has(v))
      return false;
  }
  return true;
};
proto2.isDisjointFrom = function isDisjointFrom(other) {
  if (other instanceof RoaringBitmap64) {
    return !this.intersects(other);
  }
  if (!other)
    return true;
  const s = other;
  const otherSz = typeof s.size === "bigint" ? s.size : typeof s.size === "number" && Number.isFinite(s.size) ? BigInt(Math.floor(s.size)) : null;
  if (otherSz !== null && cellSize2(this[SYM_CELL2]) <= otherSz) {
    for (const v of this) {
      if (s.has(v))
        return false;
    }
  } else {
    const iter = s.keys();
    let step;
    while (!(step = iter.next()).done) {
      if (hasImpl2.call(this, step.value))
        return false;
    }
  }
  return true;
};
RoaringBitmap64.from = RoaringBitmap64;
RoaringBitmap64.of = function of() {
  const len = arguments.length;
  if (len === 0)
    return new RoaringBitmap64;
  const arr = new Array(len);
  let n = 0;
  for (let i = 0;i < len; i++) {
    const v = arguments[i];
    if (isStrictUint64(v))
      arr[n++] = v;
  }
  if (n === 0)
    return new RoaringBitmap64;
  arr.length = n;
  const built = groupBulkValues(arr, false);
  return createFromParts(built.keys, built.chunks);
};
RoaringBitmap64.fromRange = function fromRange(start, end, step) {
  const params = parseRangeParams64(start, end);
  if (params === null)
    return new RoaringBitmap64;
  const min = params[0];
  const max = params[1];
  let stepBig = 1n;
  if (typeof step === "bigint") {
    if (step > 0n)
      stepBig = step;
  } else if (typeof step === "number" && Number.isSafeInteger(step) && step > 0) {
    stepBig = BigInt(step);
  }
  if (stepBig === 1n) {
    const bm = new RoaringBitmap64;
    bm.addRange(min, max);
    return bm;
  }
  const startHi = Number(min >> 32n);
  const lastVal = max - 1n;
  const endHi = Number(lastVal >> 32n);
  if (stepBig < BigInt(UINT32_RANGE)) {
    const numSpan = endHi - startHi + 1;
    if (numSpan > MAX_RANGE_CHUNKS) {
      throw new RangeError(`RoaringBitmap64::fromRange spans ${numSpan} 32-bit chunks (exceeds limit ${MAX_RANGE_CHUNKS})`);
    }
    const stepU32 = Number(stepBig);
    const keys = [];
    const chunks = [];
    for (let hi = startHi;hi <= endHi; hi++) {
      const chunkBase = BigInt(hi) << 32n;
      const loBound = chunkBase > min ? chunkBase : min;
      const hiBound = chunkBase + BigInt(UINT32_RANGE) < max ? chunkBase + BigInt(UINT32_RANGE) : max;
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
  const count = (lastVal - min) / stepBig + 1n;
  if (count > BigInt(MAX_RANGE_CHUNKS)) {
    throw new RangeError(`RoaringBitmap64::fromRange produces ${count} chunks (exceeds limit ${MAX_RANGE_CHUNKS})`);
  }
  const keys = [];
  const chunks = [];
  for (let v = min;v < max; v += stepBig) {
    const hi = Number(v >> 32n);
    const lo = Number(v & MASK_32);
    const c = new RoaringBitmap32;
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
  const bm = bitmap;
  if (offset === 0n)
    return bm.clone();
  if (offset >= SPAN_U64 || offset <= -SPAN_U64)
    return new RoaringBitmap64;
  const src = bm[SYM_CELL2];
  const srcKeys = src.keys;
  const srcChunks = src.chunks;
  const len = srcChunks.length;
  if (len === 0)
    return new RoaringBitmap64;
  const loShift = Number(offset & MASK_32);
  const hiShift = offset >> 32n;
  const negLoShift = loShift - UINT32_RANGE;
  const outKeys = [];
  const outChunks = [];
  function emitChunk(destHiBig, chunk) {
    if (destHiBig < 0n || destHiBig > 0xffffffffn || chunk.isEmpty) {
      if (!chunk.isFrozen)
        chunk.dispose();
      return;
    }
    const destHi = Number(destHiBig);
    const lastIdx = outKeys.length - 1;
    if (lastIdx >= 0 && outKeys[lastIdx] === destHi) {
      outChunks[lastIdx].orInPlace(chunk);
      if (!chunk.isFrozen)
        chunk.dispose();
    } else {
      outKeys.push(destHi);
      outChunks.push(chunk);
    }
  }
  for (let i = 0;i < len; i++) {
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
function binaryOp64(op, errName, argLen, a, b) {
  if (argLen < 2 || !(a instanceof RoaringBitmap64) || !(b instanceof RoaringBitmap64)) {
    throw new TypeError(`RoaringBitmap64::${errName} expects two RoaringBitmap64 instances`);
  }
  const bmA = a;
  const ca = bmA[SYM_CELL2];
  const cb = b[SYM_CELL2];
  if (ca === cb) {
    return op === "and" || op === "or" ? bmA.clone() : new RoaringBitmap64;
  }
  const keepA = op !== "and";
  const keepB = op === "or" || op === "xor";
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
      if (keepA) {
        keys.push(ka);
        chunks.push(ca.chunks[i].clone());
      }
      i++;
    } else if (kb < ka) {
      if (keepB) {
        keys.push(kb);
        chunks.push(cb.chunks[j].clone());
      }
      j++;
    } else {
      const c = RoaringBitmap32[op](ca.chunks[i], cb.chunks[j]);
      if (op === "or" || !c.isEmpty) {
        keys.push(ka);
        chunks.push(c);
      }
      i++;
      j++;
    }
  }
  if (keepA) {
    while (i < lenA) {
      keys.push(ca.keys[i]);
      chunks.push(ca.chunks[i].clone());
      i++;
    }
  }
  if (keepB) {
    while (j < lenB) {
      keys.push(cb.keys[j]);
      chunks.push(cb.chunks[j].clone());
      j++;
    }
  }
  return createFromParts(keys, chunks);
}
RoaringBitmap64.and = function and(a, b) {
  return binaryOp64("and", "and", arguments.length, a, b);
};
RoaringBitmap64.or = function or(a, b) {
  return binaryOp64("or", "or", arguments.length, a, b);
};
RoaringBitmap64.andNot = function andNot(a, b) {
  return binaryOp64("andNot", "andnot", arguments.length, a, b);
};
RoaringBitmap64.xor = function xor(a, b) {
  return binaryOp64("xor", "xor", arguments.length, a, b);
};
function runMany64(isXor, args) {
  const list = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
  const count = list.length;
  if (count === 0)
    return new RoaringBitmap64;
  if (count === 1)
    return new RoaringBitmap64(list[0]);
  const errMsg = isXor ? "RoaringBitmap64::xorMany accepts only RoaringBitmap64 instances" : "RoaringBitmap64::orMany accepts only RoaringBitmap64 instances";
  const byKey = new Map;
  for (let i = 0;i < count; i++) {
    const bm = list[i];
    if (!(bm instanceof RoaringBitmap64)) {
      throw new TypeError(errMsg);
    }
    const cell = bm[SYM_CELL2];
    const keys = cell.keys;
    const chunks = cell.chunks;
    for (let j = 0;j < keys.length; j++) {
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
  if (byKey.size === 0)
    return new RoaringBitmap64;
  const sortedKeys = Array.from(byKey.keys()).sort((a, b) => a - b);
  const outKeys = [];
  const outChunks = [];
  for (let i = 0;i < sortedKeys.length; i++) {
    const k = sortedKeys[i];
    const arr = byKey.get(k);
    const combined = arr.length === 1 ? arr[0].clone() : isXor ? RoaringBitmap32.xorMany(arr) : RoaringBitmap32.orMany(arr);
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
  const bmA = a;
  const bmB = b;
  if (bmA[SYM_FROZEN2] !== 0 || bmB[SYM_FROZEN2] !== 0) {
    throw new Error(FROZEN_ERROR_MSG2);
  }
  if (bmA === bmB || bmA[SYM_CELL2] === bmB[SYM_CELL2])
    return;
  const ca = bmA[SYM_CELL2];
  const cb = bmB[SYM_CELL2];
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
  return dispatchCallbackOrPromise2(callback, () => RoaringBitmap64.deserialize.apply(null, dArgs));
};
RoaringBitmap64.deserializeFile = function deserializeFile(filePath, format = "portable") {
  if (typeof filePath !== "string" || filePath.length === 0) {
    throw new TypeError("RoaringBitmap64::deserializeFile expects a valid file path");
  }
  const parsed = tryParseFormat64(format);
  if (parsed === null) {
    throw new Error("RoaringBitmap64::deserializeFile format argument was invalid");
  }
  const fs = getNodeFs2();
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
  return dispatchCallbackOrPromise2(callback, async () => {
    if (typeof filePath !== "string" || filePath.length === 0) {
      throw new TypeError("RoaringBitmap64::deserializeFileAsync expects a valid file path");
    }
    const parsed = tryParseFormat64(fmt);
    if (parsed === null) {
      throw new Error("RoaringBitmap64::deserializeFileAsync format argument was invalid");
    }
    const fs = getNodeFs2();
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
  return dispatchCallbackOrPromise2(callback, () => {
    if (!Array.isArray(buffers)) {
      throw new TypeError("RoaringBitmap64::deserializeParallelAsync expects an array of buffers");
    }
    if (buffers.length > 33554431) {
      throw new RangeError("RoaringBitmap64::deserializeParallelAsync array length exceeds maximum");
    }
    const parsed = tryParseFormat64(fmt);
    if (parsed === null) {
      throw new Error("RoaringBitmap64::deserializeParallelAsync format argument was invalid");
    }
    const len = buffers.length;
    const result = new Array(len);
    for (let i = 0;i < len; i++) {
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
  return dispatchCallbackOrPromise2(callback, () => {
    const bm = new RoaringBitmap64(input);
    bm.runOptimize();
    bm.shrinkToFit();
    return bm;
  });
};
RoaringBitmap64.getInstancesCount = function getInstancesCount() {
  return _instancesCount2;
};
Object.defineProperty(RoaringBitmap64, "default", {
  value: RoaringBitmap64,
  enumerable: false,
  writable: false,
  configurable: false
});
Object.defineProperty(RoaringBitmap64, "RoaringBitmap64", {
  value: RoaringBitmap64,
  enumerable: false,
  writable: false,
  configurable: false
});
Object.defineProperty(RoaringBitmap64, "RoaringBitmap64Iterator", {
  value: RoaringBitmap64Iterator,
  enumerable: true,
  writable: false,
  configurable: false
});
Object.defineProperty(RoaringBitmap64, "RoaringBitmap64ReverseIterator", {
  value: RoaringBitmap64ReverseIterator,
  enumerable: true,
  writable: false,
  configurable: false
});
Object.defineProperty(RoaringBitmap64, "SerializationFormat", {
  value: SerializationFormat64,
  enumerable: true,
  writable: false,
  configurable: false
});
Object.defineProperty(RoaringBitmap64, "DeserializationFormat", {
  value: DeserializationFormat64,
  enumerable: true,
  writable: false,
  configurable: false
});

// ts/src/index.ts
var CRoaringVersion = "4.5.0";
var PackageVersion = "0.1.1";
function init() {
  return Promise.resolve();
}
function isInitialized() {
  return true;
}
function getPackageVersion() {
  return PackageVersion;
}
var roaring = {
  RoaringBitmap32,
  RoaringBitmap64,
  RoaringBitmap64Iterator,
  RoaringBitmap64ReverseIterator,
  SerializationFormat64,
  DeserializationFormat64,
  FileSerializationFormat64,
  FileDeserializationFormat64,
  getRoaringUsedMemory,
  asBuffer,
  init,
  isInitialized
};
function defineOnAll(name, descriptor) {
  Object.defineProperty(roaring, name, descriptor);
  Object.defineProperty(RoaringBitmap32, name, descriptor);
  Object.defineProperty(RoaringBitmap32.prototype, name, descriptor);
}
var mirroredValues = {
  RoaringBitmap32Iterator,
  RoaringBitmap32ReverseIterator,
  SerializationFormat,
  FileSerializationFormat,
  DeserializationFormat,
  FileDeserializationFormat,
  FrozenViewFormat,
  bufferAlignedAlloc,
  bufferAlignedAllocUnsafe,
  bufferAlignedAllocShared,
  bufferAlignedAllocSharedUnsafe,
  isBufferAligned,
  ensureBufferAligned
};
for (const [key, value] of Object.entries(mirroredValues)) {
  defineOnAll(key, {
    value,
    enumerable: true,
    writable: false,
    configurable: false
  });
}
defineOnAll("PackageVersion", {
  get: getPackageVersion,
  enumerable: true,
  configurable: false
});
for (const target of [roaring, RoaringBitmap32]) {
  Object.defineProperty(target, "CRoaringVersion", {
    value: CRoaringVersion,
    enumerable: true,
    writable: false,
    configurable: false
  });
}
RoaringBitmap32.getRoaringUsedMemory = getRoaringUsedMemory;
Object.defineProperty(RoaringBitmap64, "CRoaringVersion", {
  value: CRoaringVersion,
  enumerable: true,
  writable: false,
  configurable: false
});
for (const target of [RoaringBitmap64, RoaringBitmap64.prototype]) {
  Object.defineProperty(target, "PackageVersion", {
    get: getPackageVersion,
    enumerable: true,
    configurable: false
  });
}
Object.defineProperty(RoaringBitmap64, "FileSerializationFormat", {
  value: FileSerializationFormat64,
  enumerable: true,
  writable: false,
  configurable: false
});
Object.defineProperty(RoaringBitmap64, "FileDeserializationFormat", {
  value: FileDeserializationFormat64,
  enumerable: true,
  writable: false,
  configurable: false
});
RoaringBitmap64.getRoaringUsedMemory = getRoaringUsedMemory;
Object.defineProperty(RoaringBitmap32, "default", {
  value: RoaringBitmap32,
  enumerable: false,
  writable: false,
  configurable: false
});
Object.defineProperty(RoaringBitmap32, "RoaringBitmap32", {
  value: RoaringBitmap32,
  enumerable: false,
  writable: false,
  configurable: false
});
Object.defineProperty(roaring, "__esModule", {
  value: true,
  enumerable: false,
  writable: false,
  configurable: true
});
Object.defineProperty(roaring, "default", {
  value: roaring,
  enumerable: false,
  writable: false,
  configurable: false
});
var src_default = roaring;

if (typeof module !== 'undefined' && module.exports && module.exports.default) {
  module.exports = module.exports.default;
}
