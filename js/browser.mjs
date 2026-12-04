/**
 * Pure ESM browser entry point for roaring-js/wasm.
 *
 * - Zero Node.js built-ins (no fs, path, module, process, or require).
 * - Call `await init()` (fetches `../dist/roaring.wasm` relative to `import.meta.url`)
 *   or `await init(wasmBytesOrUrlOrResponseOrModule)` before constructing bitmaps.
 */

const __factories = {
  "./wasm-loader"(module, exports, __load) {

let _wasm = null;
let _initPromise = null;

let _buf = null;
let _u8 = null;
let _u32 = null;
let _f64 = null;

function isBufferAvailable() {
  return (
    typeof Buffer === "function" &&
    typeof Buffer.allocUnsafe === "function" &&
    typeof Buffer.from === "function"
  );
}

function bindExports(exports) {
  _wasm = exports;
  _buf = null;
  _u8 = null;
  _u32 = null;
  _f64 = null;
}

function refreshViews() {
  const buf = _wasm.memory.buffer;
  _buf = buf;
  _u8 = new Uint8Array(buf);
  _u32 = new Uint32Array(buf);
  _f64 = new Float64Array(buf);
}

function getWasm() {
  if (_wasm === null) {
    throw new Error(
      "roaring-js/wasm is not initialized. In browser environments, call `await init()` before using RoaringBitmap32 or RoaringBitmap64.",
    );
  }
  return _wasm;
}

function isInitialized() {
  return _wasm !== null;
}

function getU8() {
  const buf = _wasm.memory.buffer;
  if (buf !== _buf) refreshViews();
  return _u8;
}

function getU32() {
  const buf = _wasm.memory.buffer;
  if (buf !== _buf) refreshViews();
  return _u32;
}

function getF64() {
  const buf = _wasm.memory.buffer;
  if (buf !== _buf) refreshViews();
  return _f64;
}

async function instantiateFromResponse(response) {
  if (typeof WebAssembly.instantiateStreaming === "function") {
    try {
      const res = await WebAssembly.instantiateStreaming(response.clone ? response.clone() : response, {});
      return res.instance;
    } catch {
      // Fallback when server does not send `application/wasm` MIME type
    }
  }
  const bytes = await response.arrayBuffer();
  const res = await WebAssembly.instantiate(bytes, {});
  return res.instance;
}

async function instantiateSource(wasmSource) {
  if (wasmSource instanceof WebAssembly.Module) {
    return await WebAssembly.instantiate(wasmSource, {});
  }
  if (wasmSource instanceof ArrayBuffer || ArrayBuffer.isView(wasmSource)) {
    const res = await WebAssembly.instantiate(wasmSource, {});
    return res.instance;
  }
  if (typeof Response !== "undefined" && wasmSource instanceof Response) {
    return await instantiateFromResponse(wasmSource);
  }
  if (typeof wasmSource === "string" || (typeof URL !== "undefined" && wasmSource instanceof URL)) {
    if (typeof fetch !== "function") {
      throw new Error("Global `fetch` is required to load roaring.wasm from a URL");
    }
    const resp = await fetch(wasmSource);
    if (!resp.ok) {
      throw new Error(`Failed to fetch roaring.wasm (${resp.status} ${resp.statusText})`);
    }
    return await instantiateFromResponse(resp);
  }
  throw new TypeError(
    "Unsupported wasmSource for init(): expected URL, string, Response, ArrayBuffer, TypedArray, or WebAssembly.Module",
  );
}

async function init(wasmSource) {
  if (_wasm !== null && wasmSource === undefined) {
    return;
  }
  if (_initPromise !== null && wasmSource === undefined) {
    return _initPromise;
  }

  const promise = (async () => {
    if (wasmSource !== undefined) {
      const instance = await instantiateSource(wasmSource);
      bindExports(instance.exports);
      return;
    }

    if (typeof fetch === "function") {
      const defaultUrl = new URL("../dist/roaring.wasm", import.meta.url);
      const instance = await instantiateSource(defaultUrl);
      bindExports(instance.exports);
      return;
    }

    throw new Error(
      "Could not load dist/roaring.wasm automatically. Pass a URL, Response, ArrayBuffer, Uint8Array, or WebAssembly.Module to init(wasmSource).",
    );
  })();

  if (wasmSource === undefined) {
    _initPromise = promise;
  }

  try {
    await promise;
  } catch (err) {
    if (_initPromise === promise) {
      _initPromise = null;
    }
    throw err;
  }
}

function writeScratchIn(bytes) {
  const w = getWasm();
  const len = bytes.byteLength;
  const ptr = w.scratch_in_ptr(len) >>> 0;
  if (len > 0) {
    getU8().set(bytes, ptr);
  }
  return ptr;
}

function writeScratchIn2(bytes) {
  const w = getWasm();
  const len = bytes.byteLength;
  const ptr = w.scratch_in2_ptr(len) >>> 0;
  if (len > 0) {
    getU8().set(bytes, ptr);
  }
  return ptr;
}

function writeScratchInPair(aBytes, bBytes) {
  const w = getWasm();
  const lenA = aBytes.byteLength;
  const lenB = bBytes.byteLength;
  const ptrA = w.scratch_in_ptr(lenA + lenB) >>> 0;
  const u8 = getU8();
  if (lenA > 0) u8.set(aBytes, ptrA);
  if (lenB > 0) u8.set(bBytes, ptrA + lenA);
  return ptrA;
}

function writeScratchInU32(arr) {
  const w = getWasm();
  const len = arr.length;
  const ptr = w.scratch_in_ptr(len * 4) >>> 0;
  if (len > 0) {
    const u32 = getU32();
    const base = ptr >>> 2;
    if (arr instanceof Uint32Array) {
      u32.set(arr, base);
    } else if (arr instanceof Int32Array) {
      u32.set(new Uint32Array(arr.buffer, arr.byteOffset, len), base);
    } else {
      for (let i = 0; i < len; i++) {
        u32[base + i] = arr[i] >>> 0;
      }
    }
  }
  return ptr;
}

function readOutCopy(len) {
  const w = getWasm();
  const ptr = w.out_ptr() >>> 0;
  return getU8().slice(ptr, ptr + len);
}

function readOutBuffer(len) {
  const w = getWasm();
  const ptr = w.out_ptr() >>> 0;
  const src = getU8().subarray(ptr, ptr + len);
  if (isBufferAvailable()) {
    const out = Buffer.allocUnsafe(len);
    out.set(src);
    return out;
  }
  return src.slice();
}

function readOutU32(ptr, count) {
  const u32 = getU32();
  const base = ptr >>> 2;
  return u32.slice(base, base + count);
}

function getWasmMemoryBytes() {
  return _wasm !== null ? _wasm.memory.buffer.byteLength : 0;
}

module.exports = {
  init,
  isInitialized,
  getWasm,
  getU8,
  getU32,
  getF64,
  writeScratchIn,
  writeScratchIn2,
  writeScratchInPair,
  writeScratchInU32,
  readOutCopy,
  readOutBuffer,
  readOutU32,
  getWasmMemoryBytes,
};

  },
  "./formats"(module, exports, __load) {

/**
 * Format enums, cross-runtime Buffer/TypedArray alignment helpers,
 * text & `uint32_array` serialization/deserialization codecs,
 * and argument-order format/buffer parsers matching `roaring@2.7.0`.
 *
 * Works in Node.js, Bun, Deno, and browsers (gracefully degrading when
 * `Buffer` or `SharedArrayBuffer` is not available).
 */

const SerializationFormat = Object.freeze({
  croaring: "croaring",
  portable: "portable",
  unsafe_frozen_croaring: "unsafe_frozen_croaring",
  uint32_array: "uint32_array",
});

const FileSerializationFormat = Object.freeze({
  croaring: "croaring",
  portable: "portable",
  unsafe_frozen_croaring: "unsafe_frozen_croaring",
  uint32_array: "uint32_array",
  comma_separated_values: "comma_separated_values",
  tab_separated_values: "tab_separated_values",
  newline_separated_values: "newline_separated_values",
  json_array: "json_array",
});

const DeserializationFormat = Object.freeze({
  croaring: "croaring",
  portable: "portable",
  unsafe_frozen_croaring: "unsafe_frozen_croaring",
  unsafe_frozen_portable: "unsafe_frozen_portable",
  uint32_array: "uint32_array",
  comma_separated_values: "comma_separated_values",
  tab_separated_values: "tab_separated_values",
  newline_separated_values: "newline_separated_values",
  json_array: "json_array",
});

const FileDeserializationFormat = Object.freeze({
  croaring: "croaring",
  portable: "portable",
  unsafe_frozen_croaring: "unsafe_frozen_croaring",
  unsafe_frozen_portable: "unsafe_frozen_portable",
  uint32_array: "uint32_array",
  comma_separated_values: "comma_separated_values",
  tab_separated_values: "tab_separated_values",
  newline_separated_values: "newline_separated_values",
  json_array: "json_array",
});

const FrozenViewFormat = Object.freeze({
  unsafe_frozen_croaring: "unsafe_frozen_croaring",
  unsafe_frozen_portable: "unsafe_frozen_portable",
});

const hasBuffer =
  typeof Buffer === "function" &&
  typeof Buffer.from === "function" &&
  typeof Buffer.isBuffer === "function";

const hasSharedArrayBuffer = typeof SharedArrayBuffer === "function";

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

const MAX_ALLOC_BYTES = 0x7fffffff; // 2 GiB - 1 safe JS ArrayBuffer/Buffer limit

function isArrayBuffer(v) {
  return (
    v instanceof ArrayBuffer ||
    (typeof v === "object" && v !== null && Object.prototype.toString.call(v) === "[object ArrayBuffer]")
  );
}

function isSharedArrayBuffer(v) {
  if (!hasSharedArrayBuffer) return false;
  return (
    v instanceof SharedArrayBuffer ||
    (typeof v === "object" && v !== null && Object.prototype.toString.call(v) === "[object SharedArrayBuffer]")
  );
}

function isArrayBufferView(v) {
  return ArrayBuffer.isView(v);
}

/**
 * Returns true if `v` is an accepted serialization output buffer:
 * `Buffer`, `Uint8Array`, `Int8Array`, `Uint8ClampedArray`, `ArrayBuffer`, or `SharedArrayBuffer`.
 */
function isValidSerializeOutputBuffer(v) {
  return (
    v instanceof Uint8Array ||
    v instanceof Int8Array ||
    v instanceof Uint8ClampedArray ||
    isArrayBuffer(v) ||
    isSharedArrayBuffer(v)
  );
}

/**
 * Zero-copy conversion of any `ArrayBufferView`, `ArrayBuffer`, or `SharedArrayBuffer`
 * to a `Uint8Array` view. Returns `null` if `buf` is not buffer-like.
 */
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

/**
 * Wraps an `ArrayBufferView`, `ArrayBuffer`, or `SharedArrayBuffer` as a Node `Buffer`
 * (or `Uint8Array` in browsers) without copying. Returns non-buffer inputs unchanged.
 */
function asBufferUnsafe(buffer) {
  if (hasBuffer) {
    if (Buffer.isBuffer(buffer)) {
      return buffer;
    }
    if (isArrayBufferView(buffer)) {
      return Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    }
    if (isArrayBuffer(buffer) || isSharedArrayBuffer(buffer)) {
      return Buffer.from(buffer);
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

/**
 * Wraps `buffer` as a Node `Buffer` (or `Uint8Array` in browsers) without copying when possible;
 * falls back to `Buffer.from(buffer)` (or UTF-8 encoding / `Uint8Array.from` in browsers).
 */
function asBuffer(buffer) {
  const result = asBufferUnsafe(buffer);
  if (hasBuffer) {
    return Buffer.isBuffer(result) ? result : Buffer.from(result);
  }
  if (result instanceof Uint8Array) {
    return result;
  }
  if (typeof result === "string") {
    if (typeof TextEncoder === "function") {
      return new TextEncoder().encode(result);
    }
    const out = new Uint8Array(result.length);
    for (let i = 0; i < result.length; i++) {
      out[i] = result.charCodeAt(i) & 0xff;
    }
    return out;
  }
  return Uint8Array.from(result);
}

/**
 * Wraps an existing output buffer view at exact length `length` as a `Buffer` (Node)
 * or `Uint8Array` (browser), preserving identity (`===`) when already an exact-length `Buffer`.
 */
function wrapOutputSlice(output, length) {
  if (hasBuffer) {
    if (Buffer.isBuffer(output) && output.byteLength === length) {
      return output;
    }
    if (isArrayBufferView(output)) {
      return Buffer.from(output.buffer, output.byteOffset, length);
    }
    return Buffer.from(output, 0, length);
  }
  if (output instanceof Uint8Array && output.byteLength === length) {
    return output;
  }
  if (isArrayBufferView(output)) {
    return new Uint8Array(output.buffer, output.byteOffset, length);
  }
  return new Uint8Array(output, 0, length);
}

/**
 * Allocates a new byte buffer of exact length `length` (`Buffer` in Node, `Uint8Array` in browsers).
 */
function allocOutputBuffer(length, aligned = false) {
  if (aligned) {
    return bufferAlignedAllocUnsafe(length, 32);
  }
  if (hasBuffer) {
    return Buffer.allocUnsafe(length);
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

/**
 * Allocates a dedicated (non-slab-pooled) zeroed buffer aligned to `alignment` bytes.
 * Because a dedicated `ArrayBuffer` has `byteOffset === 0`, it is aligned to any alignment.
 */
function bufferAlignedAlloc(size, alignment = 32) {
  const byteSize = validateAlignedAllocArgs(size, alignment);
  const ab = new ArrayBuffer(byteSize);
  return hasBuffer ? Buffer.from(ab) : new Uint8Array(ab);
}

/**
 * Allocates a dedicated (non-slab-pooled) buffer aligned to `alignment` bytes.
 * (In JS, `new ArrayBuffer` is always zero-initialized by specification.)
 */
function bufferAlignedAllocUnsafe(size, alignment = 32) {
  const byteSize = validateAlignedAllocArgs(size, alignment);
  const ab = new ArrayBuffer(byteSize);
  return hasBuffer ? Buffer.from(ab) : new Uint8Array(ab);
}

/**
 * Allocates a dedicated zeroed buffer backed by a `SharedArrayBuffer`, aligned to `alignment` bytes.
 */
function bufferAlignedAllocShared(size, alignment = 32) {
  const byteSize = validateAlignedAllocArgs(size, alignment);
  if (!hasSharedArrayBuffer) {
    throw new Error("SharedArrayBuffer is not supported in this environment");
  }
  const sab = new SharedArrayBuffer(byteSize);
  return hasBuffer ? Buffer.from(sab) : new Uint8Array(sab);
}

/**
 * Allocates a dedicated buffer backed by a `SharedArrayBuffer`, aligned to `alignment` bytes.
 */
function bufferAlignedAllocSharedUnsafe(size, alignment = 32) {
  const byteSize = validateAlignedAllocArgs(size, alignment);
  if (!hasSharedArrayBuffer) {
    throw new Error("SharedArrayBuffer is not supported in this environment");
  }
  const sab = new SharedArrayBuffer(byteSize);
  return hasBuffer ? Buffer.from(sab) : new Uint8Array(sab);
}

/**
 * Checks whether `buffer` is aligned to `alignment` bytes (matching `roaring@2.7.0` edge cases).
 */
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
  // Matches native roaring quirk: non-buffer objects have nullptr (0 % align === 0)
  return true;
}

/**
 * Ensures `buffer` is aligned to `alignment` bytes, copying into a freshly aligned buffer only if needed.
 */
function ensureBufferAligned(buffer, alignment = 32) {
  if (typeof alignment !== "number" || alignment < 0 || alignment > 1024 || !Number.isInteger(alignment)) {
    throw new TypeError("ensureBufferAligned alignment must be an integer number between 0 and 1024");
  }
  buffer = asBufferUnsafe(buffer);
  if (hasBuffer ? !Buffer.isBuffer(buffer) : !(buffer instanceof Uint8Array)) {
    throw new TypeError("ensureBufferAligned expects a Buffer instance");
  }
  if (!isBufferAligned(buffer, alignment)) {
    const aligned = isSharedArrayBuffer(buffer.buffer)
      ? bufferAlignedAllocSharedUnsafe(buffer.length, alignment)
      : bufferAlignedAllocUnsafe(buffer.length, alignment);
    aligned.set(buffer);
    return aligned;
  }
  return buffer;
}

/**
 * Serializes a `Uint32Array` to the `uint32_array` format (little-endian raw uint32 bytes).
 * If `outBuf` is provided, writes directly into it and returns a slice/Buffer view of exact length.
 */
function serializeUint32Array(u32arr, outBuf) {
  const count = u32arr.length;
  const reqBytes = count * 4;

  let destU8;
  let result;
  if (outBuf !== undefined) {
    if (!isValidSerializeOutputBuffer(outBuf)) {
      throw new Error("RoaringBitmap32 serialization buffer argument was invalid");
    }
    if (outBuf.byteLength < reqBytes) {
      throw new Error("RoaringBitmap32 serialization buffer is too small");
    }
    destU8 = toUint8Array(outBuf);
    result = wrapOutputSlice(outBuf, reqBytes);
  } else {
    result = allocOutputBuffer(reqBytes, false);
    destU8 = toUint8Array(result);
  }

  if (count > 0) {
    if (IS_LITTLE_ENDIAN) {
      const srcU8 = new Uint8Array(u32arr.buffer, u32arr.byteOffset, reqBytes);
      destU8.set(srcU8, 0);
    } else {
      const dv = new DataView(destU8.buffer, destU8.byteOffset, reqBytes);
      for (let i = 0; i < count; i++) {
        dv.setUint32(i * 4, u32arr[i], true);
      }
    }
  }

  return result;
}

/**
 * Deserializes a `uint32_array` buffer (little-endian raw uint32 bytes) into a `Uint32Array`.
 */
function deserializeUint32Array(buf) {
  if (buf === null || buf === undefined) {
    return new Uint32Array(0);
  }
  const u8 = toUint8Array(buf);
  if (u8 === null) {
    throw new Error("RoaringBitmap32 deserialization buffer argument was invalid");
  }
  const len = u8.byteLength;
  if (len === 0) {
    return new Uint32Array(0);
  }
  if ((len & 3) !== 0) {
    throw new Error("RoaringBitmap32 deserialization - uint32_array buffer length must be a multiple of 4");
  }
  const count = len >>> 2;
  const out = new Uint32Array(count);
  if (IS_LITTLE_ENDIAN) {
    new Uint8Array(out.buffer).set(u8);
  } else {
    const dv = new DataView(u8.buffer, u8.byteOffset, len);
    for (let i = 0; i < count; i++) {
      out[i] = dv.getUint32(i * 4, true);
    }
  }
  return out;
}

/**
 * Serializes a `Uint32Array` (or array of uint32s) into one of the four text formats:
 * - `comma_separated_values`: `"1,2,1000"` (empty: `""`)
 * - `tab_separated_values`: `"1\t2\t1000"` (empty: `""`)
 * - `newline_separated_values`: `"1\n2\n1000\n"` (empty: `"\n"`)
 * - `json_array`: `"[1,2,1000]"` (empty: `"[]"`)
 *
 * Returns a UTF-8/ASCII `string`.
 */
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
      throw new Error(`RoaringBitmap32 text serialization format "${format}" is invalid`);
  }

  const len = u32arr.length;
  if (len === 0) {
    return emptyResult;
  }

  // Chunk joins keep peak intermediate array size modest while avoiding O(n) cons-string depth.
  const CHUNK = 8192;
  if (len <= CHUNK) {
    const parts = new Array(len);
    for (let i = 0; i < len; i++) {
      parts[i] = u32arr[i];
    }
    return prefix + parts.join(sep) + suffix;
  }

  const chunks = [];
  const parts = new Array(CHUNK);
  let offset = 0;
  while (offset < len) {
    const end = Math.min(offset + CHUNK, len);
    const n = end - offset;
    for (let i = 0; i < n; i++) {
      parts[i] = u32arr[offset + i];
    }
    if (n === CHUNK) {
      chunks.push(parts.join(sep));
    } else {
      chunks.push(parts.slice(0, n).join(sep));
    }
    offset = end;
  }
  return prefix + chunks.join(sep) + suffix;
}

const TEXT_FORMATS = Object.freeze({
  comma_separated_values: true,
  tab_separated_values: true,
  newline_separated_values: true,
  json_array: true,
});

function isTextFormat(format) {
  return typeof format === "string" && Object.prototype.hasOwnProperty.call(TEXT_FORMATS, format);
}

/**
 * Deserializes any of the 4 text formats (`comma_separated_values`, `tab_separated_values`,
 * `newline_separated_values`, `json_array`) into a `Uint32Array`, matching native
 * `roaring-node.cpp`'s shared ASCII digit scanner:
 * - Any contiguous run of ASCII digits `'0'..'9'` forms a decimal integer.
 * - Any non-digit byte delimits numbers.
 * - Numbers immediately preceded by `'-'` or exceeding `0xFFFFFFFF` are silently skipped.
 */
function deserializeTextFormat(buf, format) {
  if (!isTextFormat(format)) {
    throw new Error(`RoaringBitmap32 text deserialization format "${format}" is invalid`);
  }
  if (buf === null || buf === undefined) {
    return new Uint32Array(0);
  }

  let u8;
  if (typeof buf === "string") {
    if (buf.length === 0) return new Uint32Array(0);
    if (hasBuffer) {
      u8 = Buffer.from(buf, "utf8");
    } else if (typeof TextEncoder === "function") {
      u8 = new TextEncoder().encode(buf);
    } else {
      u8 = new Uint8Array(buf.length);
      for (let i = 0; i < buf.length; i++) {
        u8[i] = buf.charCodeAt(i) & 0xff;
      }
    }
  } else {
    u8 = toUint8Array(buf);
    if (u8 === null) {
      throw new Error("RoaringBitmap32 deserialization buffer argument was invalid");
    }
  }

  const len = u8.byteLength;
  if (len === 0) {
    return new Uint32Array(0);
  }

  let cap = Math.min(Math.max(16, len >>> 2), 65536);
  let out = new Uint32Array(cap);
  let count = 0;

  let inNumber = false;
  let isNegative = false;
  let overflow = false;
  let acc = 0;

  for (let i = 0; i < len; i++) {
    const c = u8[i];
    if (c >= 48 && c <= 57) {
      const digit = c - 48;
      if (!inNumber) {
        inNumber = true;
        acc = digit;
        overflow = false;
      } else if (!overflow) {
        acc = acc * 10 + digit;
        if (acc > 0xffffffff) {
          overflow = true;
        }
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
      isNegative = c === 45; // '-'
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

/**
 * Parses a single format argument against `validFormats`.
 * When `allowBoolean` is true (default), `true -> "portable"` and `false -> "croaring"`
 * (provided those keys exist in `validFormats`).
 * Returns the canonical format string, or `null` if invalid.
 */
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

/**
 * Parses `(format, buf)` or `(buf, format)` in either argument order, supporting
 * boolean shorthand (`true -> "portable"`, `false -> "croaring"`) when `allowBoolean` is true.
 *
 * @param {any} arg1 First argument
 * @param {any} arg2 Second argument (may be `undefined` for 1-arg calls like `serialize(format)`)
 * @param {Record<string, string>} validFormats Allowed format enum map
 * @param {{ allowBoolean?: boolean, errorMessage?: string }} [options]
 * @returns {{ format: string, buffer: any }}
 */
function parseFormatAndBufferArgs(arg1, arg2, validFormats, options) {
  const allowBoolean = options && options.allowBoolean !== undefined ? options.allowBoolean : true;
  const errorMessage =
    (options && options.errorMessage) || "RoaringBitmap32 serialization format argument was invalid";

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

module.exports = {
  SerializationFormat,
  FileSerializationFormat,
  DeserializationFormat,
  FileDeserializationFormat,
  FrozenViewFormat,
  hasBuffer,
  hasSharedArrayBuffer,
  isArrayBuffer,
  isSharedArrayBuffer,
  isArrayBufferView,
  isValidSerializeOutputBuffer,
  toUint8Array,
  asBufferUnsafe,
  asBuffer,
  wrapOutputSlice,
  allocOutputBuffer,
  bufferAlignedAlloc,
  bufferAlignedAllocUnsafe,
  bufferAlignedAllocShared,
  bufferAlignedAllocSharedUnsafe,
  isBufferAligned,
  ensureBufferAligned,
  serializeUint32Array,
  deserializeUint32Array,
  serializeTextFormat,
  deserializeTextFormat,
  isTextFormat,
  tryParseFormat,
  parseFormatAndBufferArgs,
};

  },
  "./portable-js"(module, exports, __load) {

/**
 * Zero-Wasm-crossing flat CRoaring portable format reader in pure JavaScript.
 *
 * Operates directly on a `Uint8Array` (or Node `Buffer`) containing a valid
 * CRoaring portable bitmap (`SERIAL_COOKIE_NO_RUN = 12346` or `SERIAL_COOKIE = 12347`).
 *
 * Handles:
 * - Empty 8-byte portable bitmaps (`numContainers === 0`)
 * - Run-cookie bitmaps both with `< 4` containers (no offset header) and `>= 4` containers
 * - Full 65,536-element containers (`card = cardMinus1 + 1`)
 * - Full 2^32-element bitmaps (`size === 4294967296`, never using 32-bit truncation on totals)
 * - Strict V8 `IsUint32` semantics (rejecting `-0`, floats, strings, `< 0`, `>= 2^32`, `NaN`)
 */

const SERIAL_COOKIE_NO_RUN = 12346;
const SERIAL_COOKIE = 12347;
const NO_OFFSET_THRESHOLD = 4;
const MAX_ARRAY_CARD = 4096;
const BITSET_BYTES = 8192;
const UINT32_MAX = 0xffffffff;
const UINT32_RANGE = 4294967296;

/** Canonical empty 8-byte CRoaring portable bitmap. */
const EMPTY_PORTABLE = new Uint8Array([0x3a, 0x30, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);

function isStrictUint32(val) {
  return typeof val === "number" && (val >>> 0) === val && (val !== 0 || 1 / val === Infinity);
}

function popcnt32(v) {
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function ctz32(v) {
  return 31 - Math.clz32(v & -v);
}

function readU16(b, off) {
  return b[off] | (b[off + 1] << 8);
}

function readI32(b, off) {
  return b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24);
}

function readU32(b, off) {
  return (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0;
}

function getContainerOffset(b, idx, hasRun, rbOff, descOff, hasOffsets, offsetsOff) {
  if (hasOffsets) {
    return readU32(b, offsetsOff + 4 * idx);
  }
  // hasRun && numContainers < 4: at most 3 preceding containers
  let cur = offsetsOff;
  for (let i = 0; i < idx; i++) {
    const isRun = ((b[rbOff + (i >> 3)] >> (i & 7)) & 1) !== 0;
    if (isRun) {
      cur += 2 + 4 * readU16(b, cur);
    } else {
      const card = readU16(b, descOff + 4 * i + 2) + 1;
      cur += card <= MAX_ARRAY_CARD ? card * 2 : BITSET_BYTES;
    }
  }
  return cur;
}

/**
 * Parses the portable format header layout.
 * Returns null if the buffer header is invalid or truncated.
 * Does not scan container bodies unless `computeSize` is true (default false, sets `size = -1`).
 */
function portableParseHeader(b, computeSize = false) {
  const len = b.length;
  if (len < 4) return null;
  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;

  let numContainers;
  let hasRun;
  let rbOff;
  let descOff;
  let hasOffsets;
  let offsetsOff;
  let dataStart;

  if (low16 === SERIAL_COOKIE_NO_RUN) {
    if (cookieWord !== SERIAL_COOKIE_NO_RUN || len < 8) return null;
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
    const rbLen = (numContainers + 7) >> 3;
    descOff = 4 + rbLen;
    hasOffsets = numContainers >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numContainers;
    dataStart = offsetsOff + (hasOffsets ? 4 * numContainers : 0);
  } else {
    return null;
  }

  if (numContainers > 65536 || dataStart > len) return null;

  let size = -1;
  if (computeSize) {
    let total = 0;
    for (let i = 0; i < numContainers; i++) {
      total += readU16(b, descOff + 4 * i + 2) + 1;
    }
    size = total;
  }

  return {
    numContainers,
    hasRun,
    rbOff,
    descOff,
    hasOffsets,
    offsetsOff,
    dataStart,
    size,
  };
}

/**
 * Validates portable format bytes and returns exact total cardinality (`0..=4294967296`),
 * or `-1` if invalid / truncated / malformed.
 */
function validatePortableJs(b) {
  const len = b.length;
  if (len < 4) return -1;
  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;

  let numC;
  let hasRun;
  let rbOff;
  let descOff;
  let hasOffsets;
  let offsetsOff;
  let dataStart;

  if (low16 === SERIAL_COOKIE_NO_RUN) {
    if (cookieWord !== SERIAL_COOKIE_NO_RUN || len < 8) return -1;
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
    const rbLen = (numC + 7) >> 3;
    descOff = 4 + rbLen;
    hasOffsets = numC >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numC;
    dataStart = offsetsOff + (hasOffsets ? 4 * numC : 0);
  } else {
    return -1;
  }

  if (numC > 65536 || dataStart > len) return -1;

  let totalCard = 0;
  let cur = dataStart;
  let prevKey = -1;

  for (let i = 0; i < numC; i++) {
    const key = readU16(b, descOff + 4 * i);
    if (key <= prevKey) return -1;
    prevKey = key;

    const card = readU16(b, descOff + 4 * i + 2) + 1;
    totalCard += card;

    if (hasOffsets) {
      const off = readU32(b, offsetsOff + 4 * i);
      if (off !== cur) return -1;
    }

    const isRun = hasRun && ((b[rbOff + (i >> 3)] >> (i & 7)) & 1) !== 0;
    if (isRun) {
      if (cur + 2 > len) return -1;
      const nRuns = readU16(b, cur);
      const sz = 2 + 4 * nRuns;
      if (nRuns === 0 || cur + sz > len) return -1;
      let runCard = 0;
      let prevEnd = -2;
      const base = cur + 2;
      for (let r = 0; r < nRuns; r++) {
        const s = readU16(b, base + 4 * r);
        const lMinus1 = readU16(b, base + 4 * r + 2);
        const e = s + lMinus1;
        if (s <= prevEnd || e > 0xffff) return -1;
        prevEnd = e;
        runCard += lMinus1 + 1;
      }
      if (runCard !== card) return -1;
      cur += sz;
    } else if (card <= MAX_ARRAY_CARD) {
      const sz = card * 2;
      if (cur + sz > len) return -1;
      cur += sz;
    } else {
      if (cur + BITSET_BYTES > len) return -1;
      cur += BITSET_BYTES;
    }
  }
  return totalCard;
}

/**
 * Exact cardinality of a valid portable bitmap (`0..=4294967296`).
 */
function portableSize(b) {
  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;
  let numC;
  let descOff;
  if (low16 === SERIAL_COOKIE_NO_RUN) {
    numC = readU32(b, 4);
    descOff = 8;
  } else {
    numC = (cookieWord >>> 16) + 1;
    descOff = 4 + ((numC + 7) >> 3);
  }
  let total = 0;
  for (let i = 0; i < numC; i++) {
    total += readU16(b, descOff + 4 * i + 2) + 1;
  }
  return total;
}

/**
 * Tests membership of `val` using strict uint32 semantics (rejects `-0`, floats, strings, etc.).
 */
function portableHas(b, val) {
  if (!isStrictUint32(val)) return false;
  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;
  let numC;
  let hasRun;
  let rbOff;
  let descOff;
  let hasOffsets;
  let offsetsOff;
  if (low16 === SERIAL_COOKIE_NO_RUN) {
    numC = readU32(b, 4);
    if (numC === 0) return false;
    hasRun = false;
    rbOff = 0;
    descOff = 8;
    hasOffsets = true;
    offsetsOff = 8 + 4 * numC;
  } else {
    numC = (cookieWord >>> 16) + 1;
    hasRun = true;
    rbOff = 4;
    descOff = 4 + ((numC + 7) >> 3);
    hasOffsets = numC >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numC;
  }

  const hi = val >>> 16;
  const lo = val & 0xffff;

  let l = 0;
  let r = numC;
  let found = -1;
  while (l < r) {
    const mid = (l + r) >>> 1;
    const k = readU16(b, descOff + 4 * mid);
    if (k < hi) l = mid + 1;
    else if (k > hi) r = mid;
    else {
      found = mid;
      break;
    }
  }
  if (found < 0) return false;

  const off = getContainerOffset(b, found, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
  const isRun = hasRun && ((b[rbOff + (found >> 3)] >> (found & 7)) & 1) !== 0;
  if (isRun) {
    const nRuns = readU16(b, off);
    const base = off + 2;
    let rl = 0;
    let rr = nRuns;
    while (rl < rr) {
      const mid = (rl + rr) >>> 1;
      const s = readU16(b, base + 4 * mid);
      const e = s + readU16(b, base + 4 * mid + 2);
      if (lo < s) rr = mid;
      else if (lo > e) rl = mid + 1;
      else return true;
    }
    return false;
  }

  const card = readU16(b, descOff + 4 * found + 2) + 1;
  if (card <= MAX_ARRAY_CARD) {
    let al = 0;
    let ar = card;
    while (al < ar) {
      const mid = (al + ar) >>> 1;
      const v = readU16(b, off + 2 * mid);
      if (v < lo) al = mid + 1;
      else if (v > lo) ar = mid;
      else return true;
    }
    return false;
  }

  return ((b[off + (lo >>> 3)] >> (lo & 7)) & 1) !== 0;
}

/**
 * Returns the minimum element as uint32, or `0xFFFFFFFF` (`4294967295`) if empty.
 */
function portableMinimum(b) {
  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;
  let numC;
  let hasRun;
  let rbOff;
  let descOff;
  let hasOffsets;
  let offsetsOff;
  if (low16 === SERIAL_COOKIE_NO_RUN) {
    numC = readU32(b, 4);
    if (numC === 0) return UINT32_MAX;
    hasRun = false;
    rbOff = 0;
    descOff = 8;
    hasOffsets = true;
    offsetsOff = 8 + 4 * numC;
  } else {
    numC = (cookieWord >>> 16) + 1;
    hasRun = true;
    rbOff = 4;
    descOff = 4 + ((numC + 7) >> 3);
    hasOffsets = numC >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numC;
  }

  const hi = readU16(b, descOff) << 16;
  const off = hasOffsets ? readU32(b, offsetsOff) : offsetsOff;
  const isRun = hasRun && (b[rbOff] & 1) !== 0;
  if (isRun) {
    return (hi | readU16(b, off + 2)) >>> 0;
  }
  const card = readU16(b, descOff + 2) + 1;
  if (card <= MAX_ARRAY_CARD) {
    return (hi | readU16(b, off)) >>> 0;
  }
  let p = off;
  for (let w = 0; w < 2048; w++) {
    const word = readI32(b, p);
    if (word !== 0) {
      return (hi | ((w << 5) + ctz32(word))) >>> 0;
    }
    p += 4;
  }
  return UINT32_MAX;
}

/**
 * Returns the maximum element as uint32, or `0` if empty.
 */
function portableMaximum(b) {
  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;
  let numC;
  let hasRun;
  let rbOff;
  let descOff;
  let hasOffsets;
  let offsetsOff;
  if (low16 === SERIAL_COOKIE_NO_RUN) {
    numC = readU32(b, 4);
    if (numC === 0) return 0;
    hasRun = false;
    rbOff = 0;
    descOff = 8;
    hasOffsets = true;
    offsetsOff = 8 + 4 * numC;
  } else {
    numC = (cookieWord >>> 16) + 1;
    hasRun = true;
    rbOff = 4;
    descOff = 4 + ((numC + 7) >> 3);
    hasOffsets = numC >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numC;
  }

  const last = numC - 1;
  const hi = readU16(b, descOff + 4 * last) << 16;
  const card = readU16(b, descOff + 4 * last + 2) + 1;
  const off = getContainerOffset(b, last, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
  const isRun = hasRun && ((b[rbOff + (last >> 3)] >> (last & 7)) & 1) !== 0;
  if (isRun) {
    const nRuns = readU16(b, off);
    const base = off + 2 + 4 * (nRuns - 1);
    return (hi | (readU16(b, base) + readU16(b, base + 2))) >>> 0;
  }
  if (card <= MAX_ARRAY_CARD) {
    return (hi | readU16(b, off + 2 * (card - 1))) >>> 0;
  }
  for (let w = 2047; w >= 0; w--) {
    const word = readI32(b, off + w * 4);
    if (word !== 0) {
      return (hi | ((w << 5) + (31 - Math.clz32(word)))) >>> 0;
    }
  }
  return 0;
}

/**
 * Count of elements in a single container with low 16 bits `<= lo`.
 */
function containerRank(b, off, isRun, card, lo) {
  if (lo >= 0xffff) return card;
  if (isRun) {
    const nRuns = readU16(b, off);
    const base = off + 2;
    let total = 0;
    for (let r = 0; r < nRuns; r++) {
      const s = readU16(b, base + 4 * r);
      const e = s + readU16(b, base + 4 * r + 2);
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
  if (card <= MAX_ARRAY_CARD) {
    let l = 0;
    let r = card;
    while (l < r) {
      const mid = (l + r) >>> 1;
      if (readU16(b, off + 2 * mid) <= lo) l = mid + 1;
      else r = mid;
    }
    return l;
  }
  const fullWords = lo >>> 5;
  let total = 0;
  let p = off;
  for (let w = 0; w < fullWords; w++) {
    total += popcnt32(readI32(b, p));
    p += 4;
  }
  const remBit = lo & 31;
  const lastWord = readI32(b, p);
  const mask = (-1 >>> (31 - remBit)) | 0;
  total += popcnt32(lastWord & mask);
  return total;
}

/**
 * Returns the exact number of elements `<= val` (`0..=4294967296`).
 * Uses strict uint32 semantics (returns `0` for non-uint32 including `-0` and `2^32`).
 */
function portableRank(b, val) {
  if (!isStrictUint32(val)) return 0;
  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;
  let numC;
  let hasRun;
  let rbOff;
  let descOff;
  let hasOffsets;
  let offsetsOff;
  if (low16 === SERIAL_COOKIE_NO_RUN) {
    numC = readU32(b, 4);
    if (numC === 0) return 0;
    hasRun = false;
    rbOff = 0;
    descOff = 8;
    hasOffsets = true;
    offsetsOff = 8 + 4 * numC;
  } else {
    numC = (cookieWord >>> 16) + 1;
    hasRun = true;
    rbOff = 4;
    descOff = 4 + ((numC + 7) >> 3);
    hasOffsets = numC >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numC;
  }

  const hi = val >>> 16;
  const lo = val & 0xffff;
  let total = 0;

  for (let i = 0; i < numC; i++) {
    const k = readU16(b, descOff + 4 * i);
    if (k < hi) {
      total += readU16(b, descOff + 4 * i + 2) + 1;
    } else if (k === hi) {
      const card = readU16(b, descOff + 4 * i + 2) + 1;
      if (lo === 0xffff) {
        total += card;
      } else {
        const off = getContainerOffset(b, i, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
        const isRun = hasRun && ((b[rbOff + (i >> 3)] >> (i & 7)) & 1) !== 0;
        total += containerRank(b, off, isRun, card, lo);
      }
      break;
    } else {
      break;
    }
  }
  return total;
}

/**
 * Returns the 0-based `rank`-th smallest element (uint32), or `undefined` if out of range.
 * Uses strict uint32 semantics and is exact across the full `0..=4294967295` range.
 */
function portableSelect(b, rank) {
  if (!isStrictUint32(rank)) return undefined;
  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;
  let numC;
  let hasRun;
  let rbOff;
  let descOff;
  let hasOffsets;
  let offsetsOff;
  if (low16 === SERIAL_COOKIE_NO_RUN) {
    numC = readU32(b, 4);
    if (numC === 0) return undefined;
    hasRun = false;
    rbOff = 0;
    descOff = 8;
    hasOffsets = true;
    offsetsOff = 8 + 4 * numC;
  } else {
    numC = (cookieWord >>> 16) + 1;
    hasRun = true;
    rbOff = 4;
    descOff = 4 + ((numC + 7) >> 3);
    hasOffsets = numC >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numC;
  }

  let rem = rank;
  for (let i = 0; i < numC; i++) {
    const card = readU16(b, descOff + 4 * i + 2) + 1;
    if (rem >= card) {
      rem -= card;
      continue;
    }
    const hi = readU16(b, descOff + 4 * i) << 16;
    const off = getContainerOffset(b, i, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
    const isRun = hasRun && ((b[rbOff + (i >> 3)] >> (i & 7)) & 1) !== 0;
    if (isRun) {
      const nRuns = readU16(b, off);
      const base = off + 2;
      for (let r = 0; r < nRuns; r++) {
        const s = readU16(b, base + 4 * r);
        const rlen = readU16(b, base + 4 * r + 2) + 1;
        if (rem < rlen) return (hi | (s + rem)) >>> 0;
        rem -= rlen;
      }
      return undefined;
    }
    if (card <= MAX_ARRAY_CARD) {
      return (hi | readU16(b, off + 2 * rem)) >>> 0;
    }
    let p = off;
    for (let w = 0; w < 2048; w++) {
      let word = readI32(b, p);
      p += 4;
      if (word === 0) continue;
      const cnt = popcnt32(word);
      if (rem < cnt) {
        while (rem > 0) {
          word &= word - 1;
          rem--;
        }
        return (hi | ((w << 5) + ctz32(word))) >>> 0;
      }
      rem -= cnt;
    }
    return undefined;
  }
  return undefined;
}

/**
 * Writes up to `min(limit, outUint32Array.length)` sorted uint32 elements starting at
 * 0-based rank `offset` into `outUint32Array`. Returns the number of elements written.
 */
function portableRangeUint32(b, offset, limit, outUint32Array) {
  if (limit <= 0 || outUint32Array.length === 0 || offset >= UINT32_RANGE) return 0;
  const maxWrite = limit < outUint32Array.length ? limit : outUint32Array.length;
  if (maxWrite <= 0) return 0;

  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;
  let numC;
  let hasRun;
  let rbOff;
  let descOff;
  let hasOffsets;
  let offsetsOff;
  if (low16 === SERIAL_COOKIE_NO_RUN) {
    numC = readU32(b, 4);
    if (numC === 0) return 0;
    hasRun = false;
    rbOff = 0;
    descOff = 8;
    hasOffsets = true;
    offsetsOff = 8 + 4 * numC;
  } else {
    numC = (cookieWord >>> 16) + 1;
    hasRun = true;
    rbOff = 4;
    descOff = 4 + ((numC + 7) >> 3);
    hasOffsets = numC >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numC;
  }

  // Fast jump over containers using header cardinalities
  let startCi = 0;
  let skip = offset > 0 ? offset : 0;
  while (startCi < numC) {
    const card = readU16(b, descOff + 4 * startCi + 2) + 1;
    if (skip >= card) {
      skip -= card;
      startCi++;
    } else {
      break;
    }
  }
  if (startCi >= numC) return 0;

  let written = 0;
  for (let ci = startCi; ci < numC && written < maxWrite; ci++) {
    const hi = readU16(b, descOff + 4 * ci) << 16;
    const card = readU16(b, descOff + 4 * ci + 2) + 1;
    const off = getContainerOffset(b, ci, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
    const isRun = hasRun && ((b[rbOff + (ci >> 3)] >> (ci & 7)) & 1) !== 0;

    if (isRun) {
      const nRuns = readU16(b, off);
      const base = off + 2;
      for (let ri = 0; ri < nRuns && written < maxWrite; ri++) {
        let s = readU16(b, base + 4 * ri);
        const rlen = readU16(b, base + 4 * ri + 2) + 1;
        if (skip >= rlen) {
          skip -= rlen;
          continue;
        }
        s += skip;
        const availRun = rlen - skip;
        const need = maxWrite - written;
        const take = availRun < need ? availRun : need;
        skip = 0;
        for (let j = 0; j < take; j++) {
          outUint32Array[written++] = (hi | (s + j)) >>> 0;
        }
      }
    } else if (card <= MAX_ARRAY_CARD) {
      const availArr = card - skip;
      const need = maxWrite - written;
      const take = availArr < need ? availArr : need;
      let p = off + skip * 2;
      skip = 0;
      for (let j = 0; j < take; j++) {
        outUint32Array[written++] = (hi | b[p] | (b[p + 1] << 8)) >>> 0;
        p += 2;
      }
    } else {
      let p = off;
      for (let w = 0; w < 2048 && written < maxWrite; w++) {
        let word = readI32(b, p);
        p += 4;
        if (word === 0) continue;
        if (skip > 0) {
          const cnt = popcnt32(word);
          if (skip >= cnt) {
            skip -= cnt;
            continue;
          }
          while (skip > 0) {
            word &= word - 1;
            skip--;
          }
        }
        const baseHi = hi | (w << 5);
        while (word !== 0 && written < maxWrite) {
          outUint32Array[written++] = (baseHi | ctz32(word)) >>> 0;
          word &= word - 1;
        }
      }
    }
  }
  return written;
}

/**
 * Writes up to `min(maxLen, outUint32Array.length)` elements in descending order into
 * `outUint32Array`, optionally skipping `skipFromEnd` largest elements first.
 * Returns the number of elements written.
 */
function portableToUint32Reversed(b, outUint32Array, maxLen, skipFromEnd = 0) {
  const cap = maxLen === undefined ? outUint32Array.length : Math.min(maxLen, outUint32Array.length);
  if (cap <= 0 || skipFromEnd >= UINT32_RANGE) return 0;

  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;
  let numC;
  let hasRun;
  let rbOff;
  let descOff;
  let hasOffsets;
  let offsetsOff;
  if (low16 === SERIAL_COOKIE_NO_RUN) {
    numC = readU32(b, 4);
    if (numC === 0) return 0;
    hasRun = false;
    rbOff = 0;
    descOff = 8;
    hasOffsets = true;
    offsetsOff = 8 + 4 * numC;
  } else {
    numC = (cookieWord >>> 16) + 1;
    hasRun = true;
    rbOff = 4;
    descOff = 4 + ((numC + 7) >> 3);
    hasOffsets = numC >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numC;
  }

  let skip = skipFromEnd > 0 ? skipFromEnd : 0;
  let startCi = numC - 1;
  while (startCi >= 0) {
    const card = readU16(b, descOff + 4 * startCi + 2) + 1;
    if (skip >= card) {
      skip -= card;
      startCi--;
    } else {
      break;
    }
  }
  if (startCi < 0) return 0;

  let written = 0;
  for (let ci = startCi; ci >= 0 && written < cap; ci--) {
    const hi = readU16(b, descOff + 4 * ci) << 16;
    const card = readU16(b, descOff + 4 * ci + 2) + 1;
    const off = getContainerOffset(b, ci, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
    const isRun = hasRun && ((b[rbOff + (ci >> 3)] >> (ci & 7)) & 1) !== 0;

    if (isRun) {
      const nRuns = readU16(b, off);
      const base = off + 2;
      for (let ri = nRuns - 1; ri >= 0 && written < cap; ri--) {
        const s = readU16(b, base + 4 * ri);
        const lMinus1 = readU16(b, base + 4 * ri + 2);
        const rlen = lMinus1 + 1;
        if (skip >= rlen) {
          skip -= rlen;
          continue;
        }
        let curVal = s + lMinus1 - skip;
        const availRun = rlen - skip;
        const need = cap - written;
        const take = availRun < need ? availRun : need;
        skip = 0;
        for (let j = 0; j < take; j++) {
          outUint32Array[written++] = (hi | (curVal - j)) >>> 0;
        }
      }
    } else if (card <= MAX_ARRAY_CARD) {
      const availArr = card - skip;
      const need = cap - written;
      const take = availArr < need ? availArr : need;
      let p = off + (card - 1 - skip) * 2;
      skip = 0;
      for (let j = 0; j < take; j++) {
        outUint32Array[written++] = (hi | b[p] | (b[p + 1] << 8)) >>> 0;
        p -= 2;
      }
    } else {
      for (let w = 2047; w >= 0 && written < cap; w--) {
        let word = readI32(b, off + w * 4);
        if (word === 0) continue;
        if (skip > 0) {
          const cnt = popcnt32(word);
          if (skip >= cnt) {
            skip -= cnt;
            continue;
          }
          while (skip > 0) {
            const bit = 31 - Math.clz32(word);
            word ^= 1 << bit;
            skip--;
          }
        }
        const baseHi = hi | (w << 5);
        while (word !== 0 && written < cap) {
          const bit = 31 - Math.clz32(word);
          outUint32Array[written++] = (baseHi | bit) >>> 0;
          word ^= 1 << bit;
        }
      }
    }
  }
  return written;
}

/**
 * Creates initial state for `portableReadChunk`.
 * Passing a plain `{}` to `portableReadChunk` is also supported (lazily initialized).
 */
function portableCreateChunkState(b, reverse = false) {
  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;
  let numC;
  let hasRun;
  let rbOff;
  let descOff;
  let hasOffsets;
  let offsetsOff;
  if (low16 === SERIAL_COOKIE_NO_RUN) {
    numC = readU32(b, 4);
    hasRun = false;
    rbOff = 0;
    descOff = 8;
    hasOffsets = true;
    offsetsOff = 8 + 4 * numC;
  } else {
    numC = (cookieWord >>> 16) + 1;
    hasRun = true;
    rbOff = 4;
    descOff = 4 + ((numC + 7) >> 3);
    hasOffsets = numC >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numC;
  }

  return {
    _init: true,
    done: numC === 0,
    numC,
    hasRun,
    rbOff,
    descOff,
    hasOffsets,
    offsetsOff,
    ci: reverse ? numC - 1 : 0,
    cLoaded: false,
    type: 0, // 0 = array, 1 = bitset, 2 = run
    hi: 0,
    card: 0,
    off: 0,
    nRuns: 0,
    sub: 0,
    runOff: 0,
    word: 0,
    wordLoaded: false,
  };
}

function initChunkStateInPlace(b, state, reverse) {
  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;
  let numC;
  let hasRun;
  let rbOff;
  let descOff;
  let hasOffsets;
  let offsetsOff;
  if (low16 === SERIAL_COOKIE_NO_RUN) {
    numC = readU32(b, 4);
    hasRun = false;
    rbOff = 0;
    descOff = 8;
    hasOffsets = true;
    offsetsOff = 8 + 4 * numC;
  } else {
    numC = (cookieWord >>> 16) + 1;
    hasRun = true;
    rbOff = 4;
    descOff = 4 + ((numC + 7) >> 3);
    hasOffsets = numC >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numC;
  }

  state._init = true;
  state.done = numC === 0;
  state.numC = numC;
  state.hasRun = hasRun;
  state.rbOff = rbOff;
  state.descOff = descOff;
  state.hasOffsets = hasOffsets;
  state.offsetsOff = offsetsOff;
  state.ci = reverse ? numC - 1 : 0;
  state.cLoaded = false;
  state.type = 0;
  state.hi = 0;
  state.card = 0;
  state.off = 0;
  state.nRuns = 0;
  state.sub = 0;
  state.runOff = 0;
  state.word = 0;
  state.wordLoaded = false;
}

/**
 * O(chunk) stateful forward or reverse chunk reader over a portable bitmap buffer.
 * Writes up to `outUint32Array.length` values into `outUint32Array` and returns the count written.
 * Returns `0` once exhausted.
 */
function portableReadChunk(b, state, outUint32Array, reverse = false) {
  if (!state._init) {
    initChunkStateInPlace(b, state, reverse);
  }
  if (state.done) return 0;

  const cap = outUint32Array.length;
  if (cap === 0) return 0;

  let written = 0;
  const numC = state.numC;
  const hasRun = state.hasRun;
  const rbOff = state.rbOff;
  const descOff = state.descOff;
  const hasOffsets = state.hasOffsets;
  const offsetsOff = state.offsetsOff;

  if (!reverse) {
    while (written < cap) {
      if (!state.cLoaded) {
        if (state.ci >= numC) {
          state.done = true;
          break;
        }
        const ci = state.ci;
        const hi = readU16(b, descOff + 4 * ci) << 16;
        const card = readU16(b, descOff + 4 * ci + 2) + 1;
        const off = getContainerOffset(b, ci, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
        const isRun = hasRun && ((b[rbOff + (ci >> 3)] >> (ci & 7)) & 1) !== 0;

        state.hi = hi;
        state.card = card;
        state.off = off;
        state.cLoaded = true;
        if (isRun) {
          state.type = 2;
          state.nRuns = readU16(b, off);
          state.sub = 0;
          state.runOff = 0;
        } else if (card <= MAX_ARRAY_CARD) {
          state.type = 0;
          state.sub = 0;
        } else {
          state.type = 1;
          state.sub = 0;
          state.word = 0;
          state.wordLoaded = false;
        }
      }

      const hi = state.hi;
      const off = state.off;

      if (state.type === 0) {
        // Array container
        const card = state.card;
        let idx = state.sub;
        const avail = card - idx;
        const need = cap - written;
        const take = avail < need ? avail : need;
        let p = off + idx * 2;
        for (let j = 0; j < take; j++) {
          outUint32Array[written++] = (hi | b[p] | (b[p + 1] << 8)) >>> 0;
          p += 2;
        }
        idx += take;
        if (idx >= card) {
          state.ci++;
          state.cLoaded = false;
        } else {
          state.sub = idx;
        }
      } else if (state.type === 2) {
        // Run container
        const nRuns = state.nRuns;
        const base = off + 2;
        let ri = state.sub;
        let runOff = state.runOff;
        while (ri < nRuns && written < cap) {
          const s = readU16(b, base + 4 * ri);
          const rlen = readU16(b, base + 4 * ri + 2) + 1;
          const avail = rlen - runOff;
          const need = cap - written;
          const take = avail < need ? avail : need;
          const startVal = s + runOff;
          for (let j = 0; j < take; j++) {
            outUint32Array[written++] = (hi | (startVal + j)) >>> 0;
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
        // Bitset container
        let w = state.sub;
        let word = state.wordLoaded ? state.word : 0;
        let wordLoaded = state.wordLoaded;
        while (w < 2048 && written < cap) {
          if (!wordLoaded) {
            word = readI32(b, off + w * 4);
            if (word === 0) {
              w++;
              continue;
            }
            wordLoaded = true;
          }
          const baseHi = hi | (w << 5);
          while (word !== 0 && written < cap) {
            outUint32Array[written++] = (baseHi | ctz32(word)) >>> 0;
            word &= word - 1;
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
    // Reverse chunk reading
    while (written < cap) {
      if (!state.cLoaded) {
        if (state.ci < 0) {
          state.done = true;
          break;
        }
        const ci = state.ci;
        const hi = readU16(b, descOff + 4 * ci) << 16;
        const card = readU16(b, descOff + 4 * ci + 2) + 1;
        const off = getContainerOffset(b, ci, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
        const isRun = hasRun && ((b[rbOff + (ci >> 3)] >> (ci & 7)) & 1) !== 0;

        state.hi = hi;
        state.card = card;
        state.off = off;
        state.cLoaded = true;
        if (isRun) {
          state.type = 2;
          const nRuns = readU16(b, off);
          state.nRuns = nRuns;
          state.sub = nRuns - 1;
          state.runOff = 0;
        } else if (card <= MAX_ARRAY_CARD) {
          state.type = 0;
          state.sub = card - 1;
        } else {
          state.type = 1;
          state.sub = 2047;
          state.word = 0;
          state.wordLoaded = false;
        }
      }

      const hi = state.hi;
      const off = state.off;

      if (state.type === 0) {
        // Array container (reverse)
        let idx = state.sub;
        const avail = idx + 1;
        const need = cap - written;
        const take = avail < need ? avail : need;
        let p = off + idx * 2;
        for (let j = 0; j < take; j++) {
          outUint32Array[written++] = (hi | b[p] | (b[p + 1] << 8)) >>> 0;
          p -= 2;
        }
        idx -= take;
        if (idx < 0) {
          state.ci--;
          state.cLoaded = false;
        } else {
          state.sub = idx;
        }
      } else if (state.type === 2) {
        // Run container (reverse)
        const base = off + 2;
        let ri = state.sub;
        let runOff = state.runOff;
        while (ri >= 0 && written < cap) {
          const s = readU16(b, base + 4 * ri);
          const lMinus1 = readU16(b, base + 4 * ri + 2);
          const rlen = lMinus1 + 1;
          const avail = rlen - runOff;
          const need = cap - written;
          const take = avail < need ? avail : need;
          const startVal = s + lMinus1 - runOff;
          for (let j = 0; j < take; j++) {
            outUint32Array[written++] = (hi | (startVal - j)) >>> 0;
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
        // Bitset container (reverse)
        let w = state.sub;
        let word = state.wordLoaded ? state.word : 0;
        let wordLoaded = state.wordLoaded;
        while (w >= 0 && written < cap) {
          if (!wordLoaded) {
            word = readI32(b, off + w * 4);
            if (word === 0) {
              w--;
              continue;
            }
            wordLoaded = true;
          }
          const baseHi = hi | (w << 5);
          while (word !== 0 && written < cap) {
            const bit = 31 - Math.clz32(word);
            outUint32Array[written++] = (baseHi | bit) >>> 0;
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

/**
 * Checks whether a single container contains every value in the closed range `[loStart, loEnd]`.
 */
function containerHasClosedRange(b, off, isRun, card, loStart, loEnd) {
  const need = loEnd - loStart + 1;
  if (card < need) return false;
  if (card === 65536) return true;

  if (isRun) {
    const nRuns = readU16(b, off);
    const base = off + 2;
    // Binary search for run containing loStart
    let rl = 0;
    let rr = nRuns;
    let found = -1;
    while (rl < rr) {
      const mid = (rl + rr) >>> 1;
      const s = readU16(b, base + 4 * mid);
      const e = s + readU16(b, base + 4 * mid + 2);
      if (loStart < s) rr = mid;
      else if (loStart > e) rl = mid + 1;
      else {
        found = mid;
        break;
      }
    }
    if (found < 0) return false;
    let curEnd = readU16(b, base + 4 * found) + readU16(b, base + 4 * found + 2);
    while (curEnd < loEnd) {
      found++;
      if (found >= nRuns) return false;
      const ns = readU16(b, base + 4 * found);
      if (ns !== curEnd + 1) return false;
      curEnd = ns + readU16(b, base + 4 * found + 2);
    }
    return true;
  }

  if (card <= MAX_ARRAY_CARD) {
    let al = 0;
    let ar = card;
    let pos = -1;
    while (al < ar) {
      const mid = (al + ar) >>> 1;
      const v = readU16(b, off + 2 * mid);
      if (v < loStart) al = mid + 1;
      else if (v > loStart) ar = mid;
      else {
        pos = mid;
        break;
      }
    }
    if (pos < 0) return false;
    const endPos = pos + need - 1;
    return endPos < card && readU16(b, off + 2 * endPos) === loEnd;
  }

  return bitsetHasClosedRange(b, off, loStart, loEnd);
}

/**
 * Checks whether a bitset container has ALL bits set in closed `[loStart, loEnd]`.
 */
function bitsetHasClosedRange(b, off, loStart, loEnd) {
  const wStart = loStart >>> 5;
  const wEnd = loEnd >>> 5;
  const bStart = loStart & 31;
  const bEnd = loEnd & 31;

  if (wStart === wEnd) {
    const width = bEnd - bStart + 1;
    const mask = (-1 >>> (32 - width)) << bStart;
    return (readI32(b, off + wStart * 4) & mask) === mask;
  }

  const maskFirst = -1 << bStart;
  if ((readI32(b, off + wStart * 4) & maskFirst) !== maskFirst) return false;

  for (let w = wStart + 1; w < wEnd; w++) {
    if (readI32(b, off + w * 4) !== -1) return false;
  }

  const maskLast = (-1 >>> (31 - bEnd)) | 0;
  return (readI32(b, off + wEnd * 4) & maskLast) === maskLast;
}

/**
 * Checks whether the bitmap contains EVERY integer in the half-open range `[start, end)`.
 * Returns `false` if `start < 0 || end > 4294967296 || start >= end` or NaN.
 */
function portableHasRange(b, start, end) {
  if (!(start >= 0 && end <= UINT32_RANGE && start < end)) return false;

  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;
  let numC;
  let hasRun;
  let rbOff;
  let descOff;
  let hasOffsets;
  let offsetsOff;
  if (low16 === SERIAL_COOKIE_NO_RUN) {
    numC = readU32(b, 4);
    if (numC === 0) return false;
    hasRun = false;
    rbOff = 0;
    descOff = 8;
    hasOffsets = true;
    offsetsOff = 8 + 4 * numC;
  } else {
    numC = (cookieWord >>> 16) + 1;
    hasRun = true;
    rbOff = 4;
    descOff = 4 + ((numC + 7) >> 3);
    hasOffsets = numC >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numC;
  }

  const last = end - 1;
  const startHi = start >>> 16;
  const startLo = start & 0xffff;
  const endHi = last >>> 16;
  const endLo = last & 0xffff;

  // Binary search for startHi
  let l = 0;
  let r = numC;
  let idx = -1;
  while (l < r) {
    const mid = (l + r) >>> 1;
    const k = readU16(b, descOff + 4 * mid);
    if (k < startHi) l = mid + 1;
    else if (k > startHi) r = mid;
    else {
      idx = mid;
      break;
    }
  }
  if (idx < 0) return false;

  if (startHi === endHi) {
    const card = readU16(b, descOff + 4 * idx + 2) + 1;
    const off = getContainerOffset(b, idx, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
    const isRun = hasRun && ((b[rbOff + (idx >> 3)] >> (idx & 7)) & 1) !== 0;
    return containerHasClosedRange(b, off, isRun, card, startLo, endLo);
  }

  const endIdx = idx + (endHi - startHi);
  if (endIdx >= numC || readU16(b, descOff + 4 * endIdx) !== endHi) return false;

  // Check all strictly intermediate containers are full (card === 65536) in O(1) per container
  for (let ci = idx + 1; ci < endIdx; ci++) {
    if (readU16(b, descOff + 4 * ci + 2) !== 0xffff) return false;
  }

  // First container: [startLo, 65535]
  {
    const card = readU16(b, descOff + 4 * idx + 2) + 1;
    const off = getContainerOffset(b, idx, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
    const isRun = hasRun && ((b[rbOff + (idx >> 3)] >> (idx & 7)) & 1) !== 0;
    if (!containerHasClosedRange(b, off, isRun, card, startLo, 0xffff)) return false;
  }

  // Last container: [0, endLo]
  {
    const card = readU16(b, descOff + 4 * endIdx + 2) + 1;
    const off = getContainerOffset(b, endIdx, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
    const isRun = hasRun && ((b[rbOff + (endIdx >> 3)] >> (endIdx & 7)) & 1) !== 0;
    if (!containerHasClosedRange(b, off, isRun, card, 0, endLo)) return false;
  }

  return true;
}

/**
 * Exact cardinality of elements in the half-open range `[start, end)` (`0..=4294967296`).
 */
function portableRangeCardinality(b, start, end) {
  if (!(start < end && end > 0 && start < UINT32_RANGE)) return 0;
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e) return 0;

  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;
  let numC;
  let hasRun;
  let rbOff;
  let descOff;
  let hasOffsets;
  let offsetsOff;
  if (low16 === SERIAL_COOKIE_NO_RUN) {
    numC = readU32(b, 4);
    if (numC === 0) return 0;
    hasRun = false;
    rbOff = 0;
    descOff = 8;
    hasOffsets = true;
    offsetsOff = 8 + 4 * numC;
  } else {
    numC = (cookieWord >>> 16) + 1;
    hasRun = true;
    rbOff = 4;
    descOff = 4 + ((numC + 7) >> 3);
    hasOffsets = numC >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numC;
  }

  const last = e - 1;
  const startHi = s >>> 16;
  const startLo = s & 0xffff;
  const endHi = last >>> 16;
  const endLo = last & 0xffff;

  // Lower-bound binary search for first container with key >= startHi
  let l = 0;
  let r = numC;
  while (l < r) {
    const mid = (l + r) >>> 1;
    if (readU16(b, descOff + 4 * mid) < startHi) l = mid + 1;
    else r = mid;
  }

  let total = 0;
  for (let ci = l; ci < numC; ci++) {
    const k = readU16(b, descOff + 4 * ci);
    if (k > endHi) break;
    const card = readU16(b, descOff + 4 * ci + 2) + 1;
    const lo0 = k === startHi ? startLo : 0;
    const lo1 = k === endHi ? endLo : 0xffff;
    if (lo0 === 0 && lo1 === 0xffff) {
      total += card;
    } else {
      const off = getContainerOffset(b, ci, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
      const isRun = hasRun && ((b[rbOff + (ci >> 3)] >> (ci & 7)) & 1) !== 0;
      const rHi = containerRank(b, off, isRun, card, lo1);
      const rLo = lo0 > 0 ? containerRank(b, off, isRun, card, lo0 - 1) : 0;
      total += rHi - rLo;
    }
  }
  return total;
}

/**
 * Checks whether a single container contains at least one value in closed `[loStart, loEnd]`.
 */
function containerIntersectsClosedRange(b, off, isRun, card, loStart, loEnd) {
  if (loStart === 0 && loEnd === 0xffff) return card > 0;
  if (card === 65536) return true;

  if (isRun) {
    const nRuns = readU16(b, off);
    const base = off + 2;
    // Lower-bound binary search for first run whose end >= loStart
    let rl = 0;
    let rr = nRuns;
    while (rl < rr) {
      const mid = (rl + rr) >>> 1;
      const s = readU16(b, base + 4 * mid);
      const e = s + readU16(b, base + 4 * mid + 2);
      if (e < loStart) rl = mid + 1;
      else rr = mid;
    }
    if (rl >= nRuns) return false;
    return readU16(b, base + 4 * rl) <= loEnd;
  }

  if (card <= MAX_ARRAY_CARD) {
    // Lower-bound binary search for first element >= loStart
    let al = 0;
    let ar = card;
    while (al < ar) {
      const mid = (al + ar) >>> 1;
      if (readU16(b, off + 2 * mid) < loStart) al = mid + 1;
      else ar = mid;
    }
    if (al >= card) return false;
    return readU16(b, off + 2 * al) <= loEnd;
  }

  return bitsetIntersectsClosedRange(b, off, loStart, loEnd);
}

/**
 * Checks whether a bitset container has AT LEAST ONE bit set in closed `[loStart, loEnd]`.
 */
function bitsetIntersectsClosedRange(b, off, loStart, loEnd) {
  const wStart = loStart >>> 5;
  const wEnd = loEnd >>> 5;
  const bStart = loStart & 31;
  const bEnd = loEnd & 31;

  if (wStart === wEnd) {
    const width = bEnd - bStart + 1;
    const mask = (-1 >>> (32 - width)) << bStart;
    return (readI32(b, off + wStart * 4) & mask) !== 0;
  }

  const maskFirst = -1 << bStart;
  if ((readI32(b, off + wStart * 4) & maskFirst) !== 0) return true;

  for (let w = wStart + 1; w < wEnd; w++) {
    if (readI32(b, off + w * 4) !== 0) return true;
  }

  const maskLast = (-1 >>> (31 - bEnd)) | 0;
  return (readI32(b, off + wEnd * 4) & maskLast) !== 0;
}

/**
 * Checks whether the bitmap intersects the exact half-open range `[start, end)`.
 *
 * Note on native `roaring@2.7.0` quirk: native `RoaringBitmap32.prototype.intersectsWithRange(min, max)`
 * passes `max - 1` to CRoaring's already half-open function, effectively testing `[min, max - 1)`.
 * This helper implements the exact half-open `[start, end)`; callers matching native's quirk
 * should pass `(buf, min, max - 1)`.
 */
function portableIntersectsWithRange(b, start, end) {
  if (!(start < end && end > 0 && start < UINT32_RANGE)) return false;
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e) return false;

  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;
  let numC;
  let hasRun;
  let rbOff;
  let descOff;
  let hasOffsets;
  let offsetsOff;
  if (low16 === SERIAL_COOKIE_NO_RUN) {
    numC = readU32(b, 4);
    if (numC === 0) return false;
    hasRun = false;
    rbOff = 0;
    descOff = 8;
    hasOffsets = true;
    offsetsOff = 8 + 4 * numC;
  } else {
    numC = (cookieWord >>> 16) + 1;
    hasRun = true;
    rbOff = 4;
    descOff = 4 + ((numC + 7) >> 3);
    hasOffsets = numC >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numC;
  }

  const last = e - 1;
  const startHi = s >>> 16;
  const startLo = s & 0xffff;
  const endHi = last >>> 16;
  const endLo = last & 0xffff;

  let l = 0;
  let r = numC;
  while (l < r) {
    const mid = (l + r) >>> 1;
    if (readU16(b, descOff + 4 * mid) < startHi) l = mid + 1;
    else r = mid;
  }

  for (let ci = l; ci < numC; ci++) {
    const k = readU16(b, descOff + 4 * ci);
    if (k > endHi) break;
    if (k > startHi && k < endHi) return true;
    const lo0 = k === startHi ? startLo : 0;
    const lo1 = k === endHi ? endLo : 0xffff;
    if (lo0 === 0 && lo1 === 0xffff) return true;
    const card = readU16(b, descOff + 4 * ci + 2) + 1;
    const off = getContainerOffset(b, ci, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
    const isRun = hasRun && ((b[rbOff + (ci >> 3)] >> (ci & 7)) & 1) !== 0;
    if (containerIntersectsClosedRange(b, off, isRun, card, lo0, lo1)) return true;
  }
  return false;
}

/**
 * Returns the exact native `statistics()` object for a portable bitmap buffer.
 */
function portableStatistics(b, isFrozen = false) {
  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;
  let numC;
  let hasRun;
  let rbOff;
  let descOff;
  let hasOffsets;
  let offsetsOff;
  if (low16 === SERIAL_COOKIE_NO_RUN) {
    numC = readU32(b, 4);
    hasRun = false;
    rbOff = 0;
    descOff = 8;
    hasOffsets = true;
    offsetsOff = 8 + 4 * numC;
  } else {
    numC = (cookieWord >>> 16) + 1;
    hasRun = true;
    rbOff = 4;
    descOff = 4 + ((numC + 7) >> 3);
    hasOffsets = numC >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numC;
  }

  if (numC === 0) {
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
      isFrozen: Boolean(isFrozen),
    };
  }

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

  let curOff = hasOffsets ? 0 : offsetsOff;

  for (let i = 0; i < numC; i++) {
    const card = readU16(b, descOff + 4 * i + 2) + 1;
    totalSize += card;
    const isRun = hasRun && ((b[rbOff + (i >> 3)] >> (i & 7)) & 1) !== 0;
    if (isRun) {
      const off = hasOffsets ? readU32(b, offsetsOff + 4 * i) : curOff;
      const nRuns = readU16(b, off);
      const sz = 2 + 4 * nRuns;
      runContainers++;
      valuesInRunContainers += card;
      bytesInRunContainers += sz;
      if (!hasOffsets) curOff += sz;
    } else if (card <= MAX_ARRAY_CARD) {
      const sz = card * 2;
      arrayContainers++;
      valuesInArrayContainers += card;
      bytesInArrayContainers += sz;
      if (!hasOffsets) curOff += sz;
    } else {
      bitsetContainers++;
      valuesInBitsetContainers += card;
      bytesInBitsetContainers += BITSET_BYTES;
      if (!hasOffsets) curOff += BITSET_BYTES;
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
    isFrozen: Boolean(isFrozen),
  };
}

// --- Zero-Copy Short-Circuiting Pairwise Predicates ---

function advanceUntilKey(b, descOff, idx, numC, target) {
  let pos = idx + 1;
  if (pos >= numC) return numC;
  if ((b[descOff + 4 * pos] | (b[descOff + 4 * pos + 1] << 8)) >= target) return pos;
  let delta = 1;
  let hi = pos + delta;
  while (hi < numC && (b[descOff + 4 * hi] | (b[descOff + 4 * hi + 1] << 8)) < target) {
    pos = hi;
    delta <<= 1;
    hi = pos + delta;
  }
  if (hi > numC) hi = numC;
  let lo = pos + 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((b[descOff + 4 * mid] | (b[descOff + 4 * mid + 1] << 8)) < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function advanceUntilU16(b, off, idx, len, target) {
  let pos = idx + 1;
  if (pos >= len) return len;
  if ((b[off + pos * 2] | (b[off + pos * 2 + 1] << 8)) >= target) return pos;
  let delta = 1;
  let hi = pos + delta;
  while (hi < len && (b[off + hi * 2] | (b[off + hi * 2 + 1] << 8)) < target) {
    pos = hi;
    delta <<= 1;
    hi = pos + delta;
  }
  if (hi > len) hi = len;
  let lo = pos + 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((b[off + mid * 2] | (b[off + mid * 2 + 1] << 8)) < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function advanceUntilRunEnd(b, rBase, idx, nRuns, target) {
  let pos = idx + 1;
  if (pos >= nRuns) return nRuns;
  if (readU16(b, rBase + 4 * pos) + readU16(b, rBase + 4 * pos + 2) >= target) return pos;
  let delta = 1;
  let hi = pos + delta;
  while (hi < nRuns && readU16(b, rBase + 4 * hi) + readU16(b, rBase + 4 * hi + 2) < target) {
    pos = hi;
    delta <<= 1;
    hi = pos + delta;
  }
  if (hi > nRuns) hi = nRuns;
  let lo = pos + 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (readU16(b, rBase + 4 * mid) + readU16(b, rBase + 4 * mid + 2) < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function bytesEqual(bA, offA, bB, offB, len) {
  let i = 0;
  const len4 = len & ~3;
  for (; i < len4; i += 4) {
    const pa = offA + i;
    const pb = offB + i;
    if (
      ((bA[pa] ^ bB[pb]) |
        (bA[pa + 1] ^ bB[pb + 1]) |
        (bA[pa + 2] ^ bB[pb + 2]) |
        (bA[pa + 3] ^ bB[pb + 3])) !== 0
    ) {
      return false;
    }
  }
  for (; i < len; i++) {
    if (bA[offA + i] !== bB[offB + i]) return false;
  }
  return true;
}

function containerArrayIntersectsArrayGallop(bSmall, offSmall, cardSmall, bBig, offBig, cardBig) {
  let ib = 0;
  let vb = bBig[offBig] | (bBig[offBig + 1] << 8);
  for (let ia = 0; ia < cardSmall; ia++) {
    const va = bSmall[offSmall + ia * 2] | (bSmall[offSmall + ia * 2 + 1] << 8);
    if (va < vb) continue;
    if (va === vb) return true;
    ib = advanceUntilU16(bBig, offBig, ib, cardBig, va);
    if (ib >= cardBig) return false;
    vb = bBig[offBig + ib * 2] | (bBig[offBig + ib * 2 + 1] << 8);
    if (va === vb) return true;
  }
  return false;
}

function containerArrayIntersectsArray(bA, offA, cardA, bB, offB, cardB) {
  if (cardA * 16 < cardB) {
    return containerArrayIntersectsArrayGallop(bA, offA, cardA, bB, offB, cardB);
  }
  if (cardB * 16 < cardA) {
    return containerArrayIntersectsArrayGallop(bB, offB, cardB, bA, offA, cardA);
  }
  let pa = offA;
  let pb = offB;
  const endA = offA + cardA * 2;
  const endB = offB + cardB * 2;
  while (pa < endA && pb < endB) {
    const va = bA[pa] | (bA[pa + 1] << 8);
    const vb = bB[pb] | (bB[pb + 1] << 8);
    if (va === vb) return true;
    if (va < vb) pa += 2;
    else pb += 2;
  }
  return false;
}

function containerArrayIntersectsBitset(bArr, offArr, cardArr, bBit, offBit) {
  const end = offArr + cardArr * 2;
  for (let p = offArr; p < end; p += 2) {
    const v = bArr[p] | (bArr[p + 1] << 8);
    if ((bBit[offBit + (v >>> 3)] & (1 << (v & 7))) !== 0) return true;
  }
  return false;
}

function containerArrayIntersectsRun(bArr, offArr, cardArr, bRun, offRun) {
  const nRuns = readU16(bRun, offRun);
  const rBase = offRun + 2;
  let ia = 0;
  let ir = 0;
  let rs = readU16(bRun, rBase);
  let re = rs + readU16(bRun, rBase + 2);
  let v = bArr[offArr] | (bArr[offArr + 1] << 8);
  while (true) {
    if (v < rs) {
      ia = advanceUntilU16(bArr, offArr, ia, cardArr, rs);
      if (ia >= cardArr) return false;
      v = bArr[offArr + ia * 2] | (bArr[offArr + ia * 2 + 1] << 8);
      if (v <= re) return true;
    } else if (v <= re) {
      return true;
    } else {
      ir = advanceUntilRunEnd(bRun, rBase, ir, nRuns, v);
      if (ir >= nRuns) return false;
      rs = readU16(bRun, rBase + 4 * ir);
      re = rs + readU16(bRun, rBase + 4 * ir + 2);
      if (v >= rs) return true;
    }
  }
}

function containerBitsetIntersectsBitset(bA, offA, bB, offB) {
  for (let i = 0; i < BITSET_BYTES; i += 4) {
    const pa = offA + i;
    const pb = offB + i;
    if (
      ((bA[pa] & bB[pb]) |
        (bA[pa + 1] & bB[pb + 1]) |
        (bA[pa + 2] & bB[pb + 2]) |
        (bA[pa + 3] & bB[pb + 3])) !== 0
    ) {
      return true;
    }
  }
  return false;
}

function containerBitsetIntersectsRun(bBit, offBit, bRun, offRun) {
  const nRuns = readU16(bRun, offRun);
  const base = offRun + 2;
  for (let r = 0; r < nRuns; r++) {
    const s = readU16(bRun, base + 4 * r);
    const e = s + readU16(bRun, base + 4 * r + 2);
    if (bitsetIntersectsClosedRange(bBit, offBit, s, e)) return true;
  }
  return false;
}

function containerRunIntersectsRun(bA, offA, bB, offB) {
  const nA = readU16(bA, offA);
  const nB = readU16(bB, offB);
  const baseA = offA + 2;
  const baseB = offB + 2;
  let ia = 0;
  let ib = 0;
  let sA = readU16(bA, baseA);
  let eA = sA + readU16(bA, baseA + 2);
  let sB = readU16(bB, baseB);
  let eB = sB + readU16(bB, baseB + 2);
  while (true) {
    if (eA < sB) {
      ia = advanceUntilRunEnd(bA, baseA, ia, nA, sB);
      if (ia >= nA) return false;
      sA = readU16(bA, baseA + 4 * ia);
      eA = sA + readU16(bA, baseA + 4 * ia + 2);
      if (sA <= eB) return true;
    } else if (eB < sA) {
      ib = advanceUntilRunEnd(bB, baseB, ib, nB, sA);
      if (ib >= nB) return false;
      sB = readU16(bB, baseB + 4 * ib);
      eB = sB + readU16(bB, baseB + 4 * ib + 2);
      if (sB <= eA) return true;
    } else {
      return true;
    }
  }
}

function containerIntersects(bA, offA, isRunA, cardA, bB, offB, isRunB, cardB) {
  if (isRunA) {
    if (isRunB) return containerRunIntersectsRun(bA, offA, bB, offB);
    if (cardB <= MAX_ARRAY_CARD) return containerArrayIntersectsRun(bB, offB, cardB, bA, offA);
    return containerBitsetIntersectsRun(bB, offB, bA, offA);
  }
  if (cardA <= MAX_ARRAY_CARD) {
    if (isRunB) return containerArrayIntersectsRun(bA, offA, cardA, bB, offB);
    if (cardB <= MAX_ARRAY_CARD) return containerArrayIntersectsArray(bA, offA, cardA, bB, offB, cardB);
    return containerArrayIntersectsBitset(bA, offA, cardA, bB, offB);
  }
  if (isRunB) return containerBitsetIntersectsRun(bA, offA, bB, offB);
  if (cardB <= MAX_ARRAY_CARD) return containerArrayIntersectsBitset(bB, offB, cardB, bA, offA);
  return containerBitsetIntersectsBitset(bA, offA, bB, offB);
}

function containerArrayIsSubsetArray(bA, offA, cardA, bB, offB, cardB) {
  if (cardA * 16 < cardB) {
    let ib = -1;
    for (let ia = 0; ia < cardA; ia++) {
      const va = bA[offA + ia * 2] | (bA[offA + ia * 2 + 1] << 8);
      ib = advanceUntilU16(bB, offB, ib, cardB, va);
      if (ib >= cardB || (bB[offB + ib * 2] | (bB[offB + ib * 2 + 1] << 8)) !== va) {
        return false;
      }
    }
    return true;
  }
  let pa = offA;
  let pb = offB;
  const endA = offA + cardA * 2;
  const endB = offB + cardB * 2;
  while (pa < endA && pb < endB) {
    const va = bA[pa] | (bA[pa + 1] << 8);
    const vb = bB[pb] | (bB[pb + 1] << 8);
    if (va === vb) {
      pa += 2;
      pb += 2;
    } else if (va > vb) {
      pb += 2;
    } else {
      return false;
    }
  }
  return pa === endA;
}

function containerArrayIsSubsetBitset(bA, offA, cardA, bB, offB) {
  const end = offA + cardA * 2;
  for (let p = offA; p < end; p += 2) {
    const v = bA[p] | (bA[p + 1] << 8);
    if ((bB[offB + (v >>> 3)] & (1 << (v & 7))) === 0) return false;
  }
  return true;
}

function containerArrayIsSubsetRun(bA, offA, cardA, bB, offB) {
  const nRunsB = readU16(bB, offB);
  const baseB = offB + 2;
  let ib = 0;
  let rs = readU16(bB, baseB);
  let re = rs + readU16(bB, baseB + 2);
  const endA = offA + cardA * 2;
  for (let p = offA; p < endA; p += 2) {
    const v = bA[p] | (bA[p + 1] << 8);
    if (v < rs) return false;
    if (v <= re) continue;
    ib = advanceUntilRunEnd(bB, baseB, ib, nRunsB, v);
    if (ib >= nRunsB) return false;
    rs = readU16(bB, baseB + 4 * ib);
    re = rs + readU16(bB, baseB + 4 * ib + 2);
    if (v < rs) return false;
  }
  return true;
}

function containerBitsetIsSubsetBitset(bA, offA, bB, offB) {
  for (let i = 0; i < BITSET_BYTES; i += 4) {
    const pa = offA + i;
    const pb = offB + i;
    if (
      ((bA[pa] & ~bB[pb]) |
        (bA[pa + 1] & ~bB[pb + 1]) |
        (bA[pa + 2] & ~bB[pb + 2]) |
        (bA[pa + 3] & ~bB[pb + 3])) !== 0
    ) {
      return false;
    }
  }
  return true;
}

function containerBitsetIsSubsetRun(bA, offA, bB, offB) {
  const nRunsB = readU16(bB, offB);
  const baseB = offB + 2;
  let gapStart = 0;
  for (let r = 0; r < nRunsB; r++) {
    const s = readU16(bB, baseB + 4 * r);
    const e = s + readU16(bB, baseB + 4 * r + 2);
    if (s > gapStart) {
      if (bitsetIntersectsClosedRange(bA, offA, gapStart, s - 1)) return false;
    }
    gapStart = e + 1;
  }
  if (gapStart <= 0xffff) {
    if (bitsetIntersectsClosedRange(bA, offA, gapStart, 0xffff)) return false;
  }
  return true;
}

function containerRunIsSubsetArray(bA, offA, bB, offB, cardB) {
  const nRunsA = readU16(bA, offA);
  const baseA = offA + 2;
  let ib = -1;
  for (let r = 0; r < nRunsA; r++) {
    const s = readU16(bA, baseA + 4 * r);
    const lenM1 = readU16(bA, baseA + 4 * r + 2);
    const e = s + lenM1;
    ib = advanceUntilU16(bB, offB, ib, cardB, s);
    if (ib >= cardB || (bB[offB + ib * 2] | (bB[offB + ib * 2 + 1] << 8)) !== s) {
      return false;
    }
    const endIdx = ib + lenM1;
    if (endIdx >= cardB || (bB[offB + endIdx * 2] | (bB[offB + endIdx * 2 + 1] << 8)) !== e) {
      return false;
    }
    ib = endIdx;
  }
  return true;
}

function containerRunIsSubsetBitset(bA, offA, bB, offB) {
  const nRunsA = readU16(bA, offA);
  const baseA = offA + 2;
  for (let r = 0; r < nRunsA; r++) {
    const s = readU16(bA, baseA + 4 * r);
    const e = s + readU16(bA, baseA + 4 * r + 2);
    if (!bitsetHasClosedRange(bB, offB, s, e)) return false;
  }
  return true;
}

function containerRunIsSubsetRun(bA, offA, bB, offB) {
  const nRunsA = readU16(bA, offA);
  const nRunsB = readU16(bB, offB);
  const baseA = offA + 2;
  const baseB = offB + 2;
  let ib = 0;
  let sB = readU16(bB, baseB);
  let eB = sB + readU16(bB, baseB + 2);
  for (let ia = 0; ia < nRunsA; ia++) {
    const sA = readU16(bA, baseA + 4 * ia);
    const eA = sA + readU16(bA, baseA + 4 * ia + 2);
    if (eB < sA) {
      ib = advanceUntilRunEnd(bB, baseB, ib, nRunsB, sA);
      if (ib >= nRunsB) return false;
      sB = readU16(bB, baseB + 4 * ib);
      eB = sB + readU16(bB, baseB + 4 * ib + 2);
    }
    if (sB > sA) return false;
    while (eB < eA) {
      ib++;
      if (ib >= nRunsB) return false;
      const nextS = readU16(bB, baseB + 4 * ib);
      if (nextS !== eB + 1) return false;
      sB = nextS;
      eB = nextS + readU16(bB, baseB + 4 * ib + 2);
    }
  }
  return true;
}

function containerIsSubset(bA, offA, isRunA, cardA, bB, offB, isRunB, cardB) {
  if (isRunA) {
    if (isRunB) return containerRunIsSubsetRun(bA, offA, bB, offB);
    if (cardB <= MAX_ARRAY_CARD) return containerRunIsSubsetArray(bA, offA, bB, offB, cardB);
    return containerRunIsSubsetBitset(bA, offA, bB, offB);
  }
  if (cardA <= MAX_ARRAY_CARD) {
    if (isRunB) return containerArrayIsSubsetRun(bA, offA, cardA, bB, offB);
    if (cardB <= MAX_ARRAY_CARD) return containerArrayIsSubsetArray(bA, offA, cardA, bB, offB, cardB);
    return containerArrayIsSubsetBitset(bA, offA, cardA, bB, offB);
  }
  // BitsetA: cardA > 4096, so cardB >= cardA > 4096 (cannot be ArrayB)
  if (isRunB) return containerBitsetIsSubsetRun(bA, offA, bB, offB);
  if (cardB <= MAX_ARRAY_CARD) return false;
  return containerBitsetIsSubsetBitset(bA, offA, bB, offB);
}

/**
 * Exact, zero-copy, short-circuiting intersection test between two valid portable bitmaps.
 */
function portableIntersects(bA, bB) {
  const cwA = readU32(bA, 0);
  const lowA = cwA & 0xffff;
  let numCA;
  let hasRunA;
  let rbOffA;
  let descOffA;
  let hasOffsetsA;
  let offsetsOffA;
  if (lowA === SERIAL_COOKIE_NO_RUN) {
    numCA = readU32(bA, 4);
    if (numCA === 0) return false;
    hasRunA = false;
    rbOffA = 0;
    descOffA = 8;
    hasOffsetsA = true;
    offsetsOffA = 8 + 4 * numCA;
  } else {
    numCA = (cwA >>> 16) + 1;
    hasRunA = true;
    rbOffA = 4;
    descOffA = 4 + ((numCA + 7) >> 3);
    hasOffsetsA = numCA >= NO_OFFSET_THRESHOLD;
    offsetsOffA = descOffA + 4 * numCA;
  }

  const cwB = readU32(bB, 0);
  const lowB = cwB & 0xffff;
  let numCB;
  let hasRunB;
  let rbOffB;
  let descOffB;
  let hasOffsetsB;
  let offsetsOffB;
  if (lowB === SERIAL_COOKIE_NO_RUN) {
    numCB = readU32(bB, 4);
    if (numCB === 0) return false;
    hasRunB = false;
    rbOffB = 0;
    descOffB = 8;
    hasOffsetsB = true;
    offsetsOffB = 8 + 4 * numCB;
  } else {
    numCB = (cwB >>> 16) + 1;
    hasRunB = true;
    rbOffB = 4;
    descOffB = 4 + ((numCB + 7) >> 3);
    hasOffsetsB = numCB >= NO_OFFSET_THRESHOLD;
    offsetsOffB = descOffB + 4 * numCB;
  }

  if (bA === bB) return true;

  let ia = 0;
  let ib = 0;
  let ka = readU16(bA, descOffA);
  let kb = readU16(bB, descOffB);
  while (true) {
    if (ka < kb) {
      ia = advanceUntilKey(bA, descOffA, ia, numCA, kb);
      if (ia >= numCA) return false;
      ka = readU16(bA, descOffA + 4 * ia);
    } else if (kb < ka) {
      ib = advanceUntilKey(bB, descOffB, ib, numCB, ka);
      if (ib >= numCB) return false;
      kb = readU16(bB, descOffB + 4 * ib);
    } else {
      const cardA = readU16(bA, descOffA + 4 * ia + 2) + 1;
      const cardB = readU16(bB, descOffB + 4 * ib + 2) + 1;
      if (cardA + cardB > 65536) return true;
      const offA = getContainerOffset(bA, ia, hasRunA, rbOffA, descOffA, hasOffsetsA, offsetsOffA);
      const offB = getContainerOffset(bB, ib, hasRunB, rbOffB, descOffB, hasOffsetsB, offsetsOffB);
      const isRunA = hasRunA && ((bA[rbOffA + (ia >> 3)] >> (ia & 7)) & 1) !== 0;
      const isRunB = hasRunB && ((bB[rbOffB + (ib >> 3)] >> (ib & 7)) & 1) !== 0;
      if (containerIntersects(bA, offA, isRunA, cardA, bB, offB, isRunB, cardB)) {
        return true;
      }
      ia++;
      ib++;
      if (ia >= numCA || ib >= numCB) return false;
      ka = readU16(bA, descOffA + 4 * ia);
      kb = readU16(bB, descOffB + 4 * ib);
    }
  }
}

/**
 * Exact, zero-copy, short-circuiting subset test (`A ⊆ B`) between two valid portable bitmaps.
 */
function portableIsSubset(bA, bB) {
  if (bA === bB) return true;

  const cwA = readU32(bA, 0);
  const lowA = cwA & 0xffff;
  let numCA;
  let hasRunA;
  let rbOffA;
  let descOffA;
  let hasOffsetsA;
  let offsetsOffA;
  if (lowA === SERIAL_COOKIE_NO_RUN) {
    numCA = readU32(bA, 4);
    if (numCA === 0) return true;
    hasRunA = false;
    rbOffA = 0;
    descOffA = 8;
    hasOffsetsA = true;
    offsetsOffA = 8 + 4 * numCA;
  } else {
    numCA = (cwA >>> 16) + 1;
    hasRunA = true;
    rbOffA = 4;
    descOffA = 4 + ((numCA + 7) >> 3);
    hasOffsetsA = numCA >= NO_OFFSET_THRESHOLD;
    offsetsOffA = descOffA + 4 * numCA;
  }

  const cwB = readU32(bB, 0);
  const lowB = cwB & 0xffff;
  let numCB;
  let hasRunB;
  let rbOffB;
  let descOffB;
  let hasOffsetsB;
  let offsetsOffB;
  if (lowB === SERIAL_COOKIE_NO_RUN) {
    numCB = readU32(bB, 4);
    if (numCA > numCB) return false;
    hasRunB = false;
    rbOffB = 0;
    descOffB = 8;
    hasOffsetsB = true;
    offsetsOffB = 8 + 4 * numCB;
  } else {
    numCB = (cwB >>> 16) + 1;
    if (numCA > numCB) return false;
    hasRunB = true;
    rbOffB = 4;
    descOffB = 4 + ((numCB + 7) >> 3);
    hasOffsetsB = numCB >= NO_OFFSET_THRESHOLD;
    offsetsOffB = descOffB + 4 * numCB;
  }

  let ib = -1;
  for (let ia = 0; ia < numCA; ia++) {
    const ka = readU16(bA, descOffA + 4 * ia);
    ib = advanceUntilKey(bB, descOffB, ib, numCB, ka);
    if (ib >= numCB || readU16(bB, descOffB + 4 * ib) !== ka) return false;
    if (numCA - ia > numCB - ib) return false;
    const cardA = readU16(bA, descOffA + 4 * ia + 2) + 1;
    const cardB = readU16(bB, descOffB + 4 * ib + 2) + 1;
    if (cardA > cardB) return false;
    if (cardB === 65536) continue;
    const offA = getContainerOffset(bA, ia, hasRunA, rbOffA, descOffA, hasOffsetsA, offsetsOffA);
    const offB = getContainerOffset(bB, ib, hasRunB, rbOffB, descOffB, hasOffsetsB, offsetsOffB);
    const isRunA = hasRunA && ((bA[rbOffA + (ia >> 3)] >> (ia & 7)) & 1) !== 0;
    const isRunB = hasRunB && ((bB[rbOffB + (ib >> 3)] >> (ib & 7)) & 1) !== 0;
    if (!containerIsSubset(bA, offA, isRunA, cardA, bB, offB, isRunB, cardB)) {
      return false;
    }
  }
  return true;
}

/**
 * Exact, zero-copy, short-circuiting equality test between two valid portable bitmaps.
 */
function portableIsEqual(bA, bB) {
  if (bA === bB) return true;

  const cwA = readU32(bA, 0);
  const lowA = cwA & 0xffff;
  let numCA;
  let hasRunA;
  let rbOffA;
  let descOffA;
  let hasOffsetsA;
  let offsetsOffA;
  if (lowA === SERIAL_COOKIE_NO_RUN) {
    numCA = readU32(bA, 4);
    hasRunA = false;
    rbOffA = 0;
    descOffA = 8;
    hasOffsetsA = true;
    offsetsOffA = 8 + 4 * numCA;
  } else {
    numCA = (cwA >>> 16) + 1;
    hasRunA = true;
    rbOffA = 4;
    descOffA = 4 + ((numCA + 7) >> 3);
    hasOffsetsA = numCA >= NO_OFFSET_THRESHOLD;
    offsetsOffA = descOffA + 4 * numCA;
  }

  const cwB = readU32(bB, 0);
  const lowB = cwB & 0xffff;
  let numCB;
  let hasRunB;
  let rbOffB;
  let descOffB;
  let hasOffsetsB;
  let offsetsOffB;
  if (lowB === SERIAL_COOKIE_NO_RUN) {
    numCB = readU32(bB, 4);
    hasRunB = false;
    rbOffB = 0;
    descOffB = 8;
    hasOffsetsB = true;
    offsetsOffB = 8 + 4 * numCB;
  } else {
    numCB = (cwB >>> 16) + 1;
    hasRunB = true;
    rbOffB = 4;
    descOffB = 4 + ((numCB + 7) >> 3);
    hasOffsetsB = numCB >= NO_OFFSET_THRESHOLD;
    offsetsOffB = descOffB + 4 * numCB;
  }

  if (numCA !== numCB) return false;
  if (numCA === 0) return true;

  // All container keys and cardinalities must match byte-for-byte
  if (!bytesEqual(bA, descOffA, bB, descOffB, numCA * 4)) return false;

  // Fast whole-payload check when layout & container types match
  if (!hasRunA && !hasRunB) {
    const dataStart = offsetsOffA + 4 * numCA;
    return bytesEqual(bA, dataStart, bB, dataStart, bA.byteLength - dataStart);
  }
  if (
    hasRunA &&
    hasRunB &&
    bA.byteLength === bB.byteLength &&
    bytesEqual(bA, rbOffA, bB, rbOffB, (numCA + 7) >> 3)
  ) {
    const dataStart = offsetsOffA + (hasOffsetsA ? 4 * numCA : 0);
    if (bytesEqual(bA, dataStart, bB, dataStart, bA.byteLength - dataStart)) {
      return true;
    }
  }

  for (let i = 0; i < numCA; i++) {
    const card = readU16(bA, descOffA + 4 * i + 2) + 1;
    if (card === 65536) continue;
    const offA = getContainerOffset(bA, i, hasRunA, rbOffA, descOffA, hasOffsetsA, offsetsOffA);
    const offB = getContainerOffset(bB, i, hasRunB, rbOffB, descOffB, hasOffsetsB, offsetsOffB);
    const isRunA = hasRunA && ((bA[rbOffA + (i >> 3)] >> (i & 7)) & 1) !== 0;
    const isRunB = hasRunB && ((bB[rbOffB + (i >> 3)] >> (i & 7)) & 1) !== 0;
    if (isRunA && isRunB) {
      const nRunsA = readU16(bA, offA);
      const nRunsB = readU16(bB, offB);
      if (nRunsA === nRunsB && bytesEqual(bA, offA + 2, bB, offB + 2, nRunsA * 4)) {
        continue;
      }
      if (!containerRunIsSubsetRun(bA, offA, bB, offB)) return false;
    } else if (!isRunA && !isRunB) {
      const byteLen = card <= MAX_ARRAY_CARD ? card * 2 : BITSET_BYTES;
      if (!bytesEqual(bA, offA, bB, offB, byteLen)) return false;
    } else if (isRunA) {
      if (card <= MAX_ARRAY_CARD) {
        if (!containerRunIsSubsetArray(bA, offA, bB, offB, card)) return false;
      } else {
        if (!containerRunIsSubsetBitset(bA, offA, bB, offB)) return false;
      }
    } else {
      if (card <= MAX_ARRAY_CARD) {
        if (!containerRunIsSubsetArray(bB, offB, bA, offA, card)) return false;
      } else {
        if (!containerRunIsSubsetBitset(bB, offB, bA, offA)) return false;
      }
    }
  }
  return true;
}

module.exports = {
  SERIAL_COOKIE_NO_RUN,
  SERIAL_COOKIE,
  NO_OFFSET_THRESHOLD,
  MAX_ARRAY_CARD,
  BITSET_BYTES,
  EMPTY_PORTABLE,
  isStrictUint32,
  portableParseHeader,
  validatePortableJs,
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
};

  },
  "./frozen-js"(module, exports, __load) {

/**
 * Pure-JS zero-container-build reader & validator for CRoaring frozen views:
 * 1. `validatePortableHeaderFast(b)`: O(num_containers) header + offset + bounds validation for
 *    `unsafe_frozen_portable` (~0.5 us on 377 KiB, zero payload scan, zero container building).
 * 2. `parseFrozenCroaringMeta(b)` + `frozen*` query suite: operates directly on CRoaring 4.5.0's
 *    `unsafe_frozen_croaring` byte layout without parsing or building container objects.
 *
 * `unsafe_frozen_croaring` layout (little-endian):
 *   [bitset_zone: 8192 * n_bitsets]
 *   [run_zone: 4 * total_runs]        (pairs of (start: u16, len_m1: u16), NO leading n_runs!)
 *   [array_zone: 2 * total_array_elems]
 *   [keys: u16[numC]]
 *   [counts: u16[numC]]               (bitset/array: card - 1; run: n_runs)
 *   [typecodes: u8[numC]]             (1 = bitset, 2 = array, 3 = run)
 *   [header: u32]                     ((numC << 15) | 13766)
 */

const {
  SERIAL_COOKIE_NO_RUN,
  SERIAL_COOKIE,
  NO_OFFSET_THRESHOLD,
  MAX_ARRAY_CARD,
  BITSET_BYTES,
  isStrictUint32,
} = __load("./portable-js");

const FROZEN_COOKIE = 13766; // 0x35C6
const TYPECODE_BITSET = 1;
const TYPECODE_ARRAY = 2;
const TYPECODE_RUN = 3;
const UINT32_MAX = 0xffffffff;
const UINT32_RANGE = 4294967296;

function popcnt32(v) {
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function ctz32(v) {
  return 31 - Math.clz32(v & -v);
}

function readU16(b, off) {
  return b[off] | (b[off + 1] << 8);
}

function readI32(b, off) {
  return b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24);
}

function readU32(b, off) {
  return (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0;
}

/**
 * Fast O(num_containers) validation of a CRoaring portable buffer for `unsafe_frozen_portable`.
 * Checks cookie, container count, header bounds, strictly increasing keys, exact offsets (when present),
 * non-empty run counts, and payload byte bounds WITHOUT scanning array/bitset payloads.
 *
 * Returns `{ size, consumed }` or `null` if invalid.
 */
function validatePortableHeaderFast(b) {
  const len = b.length;
  if (len < 4) return null;
  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;

  let numC;
  let hasRun;
  let rbOff;
  let descOff;
  let hasOffsets;
  let offsetsOff;
  let dataStart;

  if (low16 === SERIAL_COOKIE_NO_RUN) {
    if (cookieWord !== SERIAL_COOKIE_NO_RUN || len < 8) return null;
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
    const rbLen = (numC + 7) >> 3;
    descOff = 4 + rbLen;
    hasOffsets = numC >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numC;
    dataStart = offsetsOff + (hasOffsets ? 4 * numC : 0);
  } else {
    return null;
  }

  if (numC > 65536 || dataStart > len) return null;

  let totalCard = 0;
  let cur = dataStart;
  let prevKey = -1;

  for (let i = 0; i < numC; i++) {
    const key = readU16(b, descOff + 4 * i);
    if (key <= prevKey) return null;
    prevKey = key;

    const card = readU16(b, descOff + 4 * i + 2) + 1;
    totalCard += card;

    if (hasOffsets) {
      const off = readU32(b, offsetsOff + 4 * i);
      if (off !== cur) return null;
    }

    const isRun = hasRun && ((b[rbOff + (i >> 3)] >> (i & 7)) & 1) !== 0;
    if (isRun) {
      if (cur + 2 > len) return null;
      const nRuns = readU16(b, cur);
      if (nRuns === 0) return null;
      const sz = 2 + 4 * nRuns;
      if (cur + sz > len) return null;
      cur += sz;
    } else if (card <= MAX_ARRAY_CARD) {
      const sz = card * 2;
      if (cur + sz > len) return null;
      cur += sz;
    } else {
      if (cur + BITSET_BYTES > len) return null;
      cur += BITSET_BYTES;
    }
  }

  return { size: totalCard, consumed: cur };
}

/**
 * Fast O(num_containers) footer & structural validation for `unsafe_frozen_croaring`.
 * Does NOT copy or build container objects; returns lightweight layout metadata or `null` if invalid.
 */
function parseFrozenCroaringMeta(b) {
  const len = b.length;
  if (len < 4) return null;
  const header = readU32(b, len - 4);
  if ((header & 0x7fff) !== FROZEN_COOKIE) return null;

  const numC = header >>> 15;
  if (numC > 65536) return null;

  const footerBytes = 4 + numC * 5;
  if (len < footerBytes) return null;

  const keysOff = len - footerBytes;
  const countsOff = keysOff + numC * 2;
  const typecodesOff = countsOff + numC * 2;

  let bitsetZoneSize = 0;
  let runZoneSize = 0;
  let arrayZoneSize = 0;
  let nonRunCard = 0;
  let prevKey = -1;

  for (let i = 0; i < numC; i++) {
    const key = readU16(b, keysOff + i * 2);
    if (key <= prevKey) return null;
    prevKey = key;

    const tc = b[typecodesOff + i];
    const cnt = readU16(b, countsOff + i * 2);
    if (tc === TYPECODE_BITSET) {
      bitsetZoneSize += BITSET_BYTES;
      nonRunCard += cnt + 1;
    } else if (tc === TYPECODE_ARRAY) {
      const card = cnt + 1;
      if (card > MAX_ARRAY_CARD) return null;
      arrayZoneSize += card * 2;
      nonRunCard += card;
    } else if (tc === TYPECODE_RUN) {
      if (cnt === 0) return null;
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
    runCards: null,
  };
}

/**
 * Exact cardinality (`0..=4294967296`) of a frozen CRoaring buffer without building containers.
 */
function frozenSize(b, meta) {
  let total = meta.nonRunCard;
  const runSize = meta.runZoneSize;
  if (runSize > 0) {
    const start = meta.bitsetZoneSize;
    const end = start + runSize;
    for (let off = start; off < end; off += 4) {
      total += readU16(b, off + 2) + 1;
    }
  }
  return total;
}

/**
 * Lazily computes flat `Uint32Array(numC)` of container payload byte offsets (and per-container
 * run cardinalities when run containers exist). Never allocates container objects or copies payloads.
 */
function ensureFrozenIndex(b, meta) {
  if (meta.offsets !== null) return;
  const numC = meta.numC;
  const offsets = new Uint32Array(numC);
  const hasRuns = meta.runZoneSize > 0;
  const runCards = hasRuns ? new Uint32Array(numC) : null;
  const countsOff = meta.countsOff;
  const typecodesOff = meta.typecodesOff;

  let bsPos = 0;
  let runPos = meta.bitsetZoneSize;
  let arrPos = meta.bitsetZoneSize + meta.runZoneSize;

  for (let i = 0; i < numC; i++) {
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
      for (let p = runPos; p < end; p += 4) {
        rc += readU16(b, p + 2) + 1;
      }
      runCards[i] = rc;
      runPos = end;
    }
  }

  meta.offsets = offsets;
  meta.runCards = runCards;
}

function getContainerCard(b, meta, idx, tc) {
  if (tc === TYPECODE_RUN) {
    return meta.runCards[idx];
  }
  return readU16(b, meta.countsOff + idx * 2) + 1;
}

function findKey(b, meta, hi) {
  const keysOff = meta.keysOff;
  let l = 0;
  let r = meta.numC;
  while (l < r) {
    const mid = (l + r) >>> 1;
    const k = readU16(b, keysOff + mid * 2);
    if (k < hi) l = mid + 1;
    else if (k > hi) r = mid;
    else return mid;
  }
  return -1;
}

function lowerBoundKey(b, meta, hi) {
  const keysOff = meta.keysOff;
  let l = 0;
  let r = meta.numC;
  while (l < r) {
    const mid = (l + r) >>> 1;
    if (readU16(b, keysOff + mid * 2) < hi) l = mid + 1;
    else r = mid;
  }
  return l;
}

function frozenHas(b, meta, val) {
  if (!isStrictUint32(val) || meta.numC === 0) return false;
  const idx = findKey(b, meta, val >>> 16);
  if (idx < 0) return false;
  ensureFrozenIndex(b, meta);

  const lo = val & 0xffff;
  const tc = b[meta.typecodesOff + idx];
  const off = meta.offsets[idx];
  const cnt = readU16(b, meta.countsOff + idx * 2);

  if (tc === TYPECODE_RUN) {
    let rl = 0;
    let rr = cnt;
    while (rl < rr) {
      const mid = (rl + rr) >>> 1;
      const s = readU16(b, off + mid * 4);
      const e = s + readU16(b, off + mid * 4 + 2);
      if (lo < s) rr = mid;
      else if (lo > e) rl = mid + 1;
      else return true;
    }
    return false;
  }

  if (tc === TYPECODE_ARRAY) {
    const card = cnt + 1;
    let al = 0;
    let ar = card;
    while (al < ar) {
      const mid = (al + ar) >>> 1;
      const v = readU16(b, off + mid * 2);
      if (v < lo) al = mid + 1;
      else if (v > lo) ar = mid;
      else return true;
    }
    return false;
  }

  return ((b[off + (lo >>> 3)] >> (lo & 7)) & 1) !== 0;
}

function frozenMinimum(b, meta) {
  if (meta.numC === 0) return UINT32_MAX;
  ensureFrozenIndex(b, meta);

  const hi = readU16(b, meta.keysOff) << 16;
  const tc = b[meta.typecodesOff];
  const off = meta.offsets[0];

  if (tc === TYPECODE_RUN || tc === TYPECODE_ARRAY) {
    return (hi | readU16(b, off)) >>> 0;
  }

  let p = off;
  for (let w = 0; w < 2048; w++) {
    const word = readI32(b, p);
    if (word !== 0) {
      return (hi | ((w << 5) + ctz32(word))) >>> 0;
    }
    p += 4;
  }
  return UINT32_MAX;
}

function frozenMaximum(b, meta) {
  const numC = meta.numC;
  if (numC === 0) return 0;
  ensureFrozenIndex(b, meta);

  const last = numC - 1;
  const hi = readU16(b, meta.keysOff + last * 2) << 16;
  const tc = b[meta.typecodesOff + last];
  const off = meta.offsets[last];
  const cnt = readU16(b, meta.countsOff + last * 2);

  if (tc === TYPECODE_RUN) {
    const p = off + (cnt - 1) * 4;
    return (hi | (readU16(b, p) + readU16(b, p + 2))) >>> 0;
  }
  if (tc === TYPECODE_ARRAY) {
    return (hi | readU16(b, off + cnt * 2)) >>> 0;
  }
  for (let w = 2047; w >= 0; w--) {
    const word = readI32(b, off + w * 4);
    if (word !== 0) {
      return (hi | ((w << 5) + (31 - Math.clz32(word)))) >>> 0;
    }
  }
  return 0;
}

function frozenContainerRank(b, off, tc, cnt, card, lo) {
  if (lo >= 0xffff) return card;
  if (tc === TYPECODE_RUN) {
    let total = 0;
    for (let r = 0; r < cnt; r++) {
      const s = readU16(b, off + r * 4);
      const e = s + readU16(b, off + r * 4 + 2);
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
  if (tc === TYPECODE_ARRAY) {
    let l = 0;
    let r = card;
    while (l < r) {
      const mid = (l + r) >>> 1;
      if (readU16(b, off + mid * 2) <= lo) l = mid + 1;
      else r = mid;
    }
    return l;
  }
  const fullWords = lo >>> 5;
  let total = 0;
  let p = off;
  for (let w = 0; w < fullWords; w++) {
    total += popcnt32(readI32(b, p));
    p += 4;
  }
  const remBit = lo & 31;
  const mask = (-1 >>> (31 - remBit)) | 0;
  total += popcnt32(readI32(b, p) & mask);
  return total;
}

function frozenRank(b, meta, val) {
  if (!isStrictUint32(val) || meta.numC === 0) return 0;
  ensureFrozenIndex(b, meta);

  const hi = val >>> 16;
  const lo = val & 0xffff;
  const numC = meta.numC;
  const keysOff = meta.keysOff;
  const tcOff = meta.typecodesOff;
  let total = 0;

  for (let i = 0; i < numC; i++) {
    const k = readU16(b, keysOff + i * 2);
    const tc = b[tcOff + i];
    const card = getContainerCard(b, meta, i, tc);
    if (k < hi) {
      total += card;
    } else if (k === hi) {
      if (lo === 0xffff) {
        total += card;
      } else {
        const cnt = readU16(b, meta.countsOff + i * 2);
        total += frozenContainerRank(b, meta.offsets[i], tc, cnt, card, lo);
      }
      break;
    } else {
      break;
    }
  }
  return total;
}

function frozenSelect(b, meta, rank) {
  if (!isStrictUint32(rank) || meta.numC === 0) return undefined;
  ensureFrozenIndex(b, meta);

  const numC = meta.numC;
  const keysOff = meta.keysOff;
  const tcOff = meta.typecodesOff;
  let rem = rank;

  for (let i = 0; i < numC; i++) {
    const tc = b[tcOff + i];
    const card = getContainerCard(b, meta, i, tc);
    if (rem >= card) {
      rem -= card;
      continue;
    }
    const hi = readU16(b, keysOff + i * 2) << 16;
    const off = meta.offsets[i];
    const cnt = readU16(b, meta.countsOff + i * 2);

    if (tc === TYPECODE_RUN) {
      for (let r = 0; r < cnt; r++) {
        const s = readU16(b, off + r * 4);
        const rlen = readU16(b, off + r * 4 + 2) + 1;
        if (rem < rlen) return (hi | (s + rem)) >>> 0;
        rem -= rlen;
      }
      return undefined;
    }
    if (tc === TYPECODE_ARRAY) {
      return (hi | readU16(b, off + rem * 2)) >>> 0;
    }
    let p = off;
    for (let w = 0; w < 2048; w++) {
      let word = readI32(b, p);
      p += 4;
      if (word === 0) continue;
      const c = popcnt32(word);
      if (rem < c) {
        while (rem > 0) {
          word &= word - 1;
          rem--;
        }
        return (hi | ((w << 5) + ctz32(word))) >>> 0;
      }
      rem -= c;
    }
    return undefined;
  }
  return undefined;
}

function frozenRangeUint32(b, meta, offset, limit, outUint32Array) {
  if (limit <= 0 || outUint32Array.length === 0 || offset >= UINT32_RANGE || meta.numC === 0) {
    return 0;
  }
  const maxWrite = limit < outUint32Array.length ? limit : outUint32Array.length;
  if (maxWrite <= 0) return 0;

  ensureFrozenIndex(b, meta);
  const numC = meta.numC;
  const keysOff = meta.keysOff;
  const countsOff = meta.countsOff;
  const tcOff = meta.typecodesOff;
  const offsets = meta.offsets;

  let startCi = 0;
  let skip = offset > 0 ? offset : 0;
  while (startCi < numC) {
    const tc = b[tcOff + startCi];
    const card = getContainerCard(b, meta, startCi, tc);
    if (skip >= card) {
      skip -= card;
      startCi++;
    } else {
      break;
    }
  }
  if (startCi >= numC) return 0;

  let written = 0;
  for (let ci = startCi; ci < numC && written < maxWrite; ci++) {
    const hi = readU16(b, keysOff + ci * 2) << 16;
    const tc = b[tcOff + ci];
    const cnt = readU16(b, countsOff + ci * 2);
    const off = offsets[ci];

    if (tc === TYPECODE_RUN) {
      for (let ri = 0; ri < cnt && written < maxWrite; ri++) {
        let s = readU16(b, off + ri * 4);
        const rlen = readU16(b, off + ri * 4 + 2) + 1;
        if (skip >= rlen) {
          skip -= rlen;
          continue;
        }
        s += skip;
        const availRun = rlen - skip;
        const need = maxWrite - written;
        const take = availRun < need ? availRun : need;
        skip = 0;
        for (let j = 0; j < take; j++) {
          outUint32Array[written++] = (hi | (s + j)) >>> 0;
        }
      }
    } else if (tc === TYPECODE_ARRAY) {
      const card = cnt + 1;
      const availArr = card - skip;
      const need = maxWrite - written;
      const take = availArr < need ? availArr : need;
      let p = off + skip * 2;
      skip = 0;
      for (let j = 0; j < take; j++) {
        outUint32Array[written++] = (hi | b[p] | (b[p + 1] << 8)) >>> 0;
        p += 2;
      }
    } else {
      let p = off;
      for (let w = 0; w < 2048 && written < maxWrite; w++) {
        let word = readI32(b, p);
        p += 4;
        if (word === 0) continue;
        if (skip > 0) {
          const c = popcnt32(word);
          if (skip >= c) {
            skip -= c;
            continue;
          }
          while (skip > 0) {
            word &= word - 1;
            skip--;
          }
        }
        const baseHi = hi | (w << 5);
        while (word !== 0 && written < maxWrite) {
          outUint32Array[written++] = (baseHi | ctz32(word)) >>> 0;
          word &= word - 1;
        }
      }
    }
  }
  return written;
}

function frozenToUint32Reversed(b, meta, outUint32Array, maxLen, skipFromEnd = 0) {
  const cap = maxLen === undefined ? outUint32Array.length : Math.min(maxLen, outUint32Array.length);
  if (cap <= 0 || skipFromEnd >= UINT32_RANGE || meta.numC === 0) return 0;

  ensureFrozenIndex(b, meta);
  const numC = meta.numC;
  const keysOff = meta.keysOff;
  const countsOff = meta.countsOff;
  const tcOff = meta.typecodesOff;
  const offsets = meta.offsets;

  let skip = skipFromEnd > 0 ? skipFromEnd : 0;
  let startCi = numC - 1;
  while (startCi >= 0) {
    const tc = b[tcOff + startCi];
    const card = getContainerCard(b, meta, startCi, tc);
    if (skip >= card) {
      skip -= card;
      startCi--;
    } else {
      break;
    }
  }
  if (startCi < 0) return 0;

  let written = 0;
  for (let ci = startCi; ci >= 0 && written < cap; ci--) {
    const hi = readU16(b, keysOff + ci * 2) << 16;
    const tc = b[tcOff + ci];
    const cnt = readU16(b, countsOff + ci * 2);
    const off = offsets[ci];

    if (tc === TYPECODE_RUN) {
      for (let ri = cnt - 1; ri >= 0 && written < cap; ri--) {
        const s = readU16(b, off + ri * 4);
        const lMinus1 = readU16(b, off + ri * 4 + 2);
        const rlen = lMinus1 + 1;
        if (skip >= rlen) {
          skip -= rlen;
          continue;
        }
        const curVal = s + lMinus1 - skip;
        const availRun = rlen - skip;
        const need = cap - written;
        const take = availRun < need ? availRun : need;
        skip = 0;
        for (let j = 0; j < take; j++) {
          outUint32Array[written++] = (hi | (curVal - j)) >>> 0;
        }
      }
    } else if (tc === TYPECODE_ARRAY) {
      const card = cnt + 1;
      const availArr = card - skip;
      const need = cap - written;
      const take = availArr < need ? availArr : need;
      let p = off + (card - 1 - skip) * 2;
      skip = 0;
      for (let j = 0; j < take; j++) {
        outUint32Array[written++] = (hi | b[p] | (b[p + 1] << 8)) >>> 0;
        p -= 2;
      }
    } else {
      for (let w = 2047; w >= 0 && written < cap; w--) {
        let word = readI32(b, off + w * 4);
        if (word === 0) continue;
        if (skip > 0) {
          const c = popcnt32(word);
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
        const baseHi = hi | (w << 5);
        while (word !== 0 && written < cap) {
          const bit = 31 - Math.clz32(word);
          outUint32Array[written++] = (baseHi | bit) >>> 0;
          word ^= 1 << bit;
        }
      }
    }
  }
  return written;
}

function frozenCreateChunkState(b, meta, reverse = false) {
  if (meta.numC > 0) {
    ensureFrozenIndex(b, meta);
  }
  const numC = meta.numC;
  return {
    done: numC === 0,
    numC,
    ci: reverse ? numC - 1 : 0,
    cLoaded: false,
    tc: 0,
    hi: 0,
    cnt: 0,
    off: 0,
    sub: 0,
    runOff: 0,
    word: 0,
    wordLoaded: false,
  };
}

function frozenReadChunk(b, meta, state, outUint32Array, reverse = false) {
  if (state.done) return 0;
  const cap = outUint32Array.length;
  if (cap === 0) return 0;

  let written = 0;
  const numC = state.numC;
  const keysOff = meta.keysOff;
  const countsOff = meta.countsOff;
  const tcOff = meta.typecodesOff;
  const offsets = meta.offsets;

  if (!reverse) {
    while (written < cap) {
      if (!state.cLoaded) {
        if (state.ci >= numC) {
          state.done = true;
          break;
        }
        const ci = state.ci;
        const tc = b[tcOff + ci];
        state.tc = tc;
        state.hi = readU16(b, keysOff + ci * 2) << 16;
        state.cnt = readU16(b, countsOff + ci * 2);
        state.off = offsets[ci];
        state.sub = 0;
        state.runOff = 0;
        state.word = 0;
        state.wordLoaded = false;
        state.cLoaded = true;
      }

      const hi = state.hi;
      const off = state.off;
      const tc = state.tc;

      if (tc === TYPECODE_ARRAY) {
        const card = state.cnt + 1;
        let idx = state.sub;
        const avail = card - idx;
        const need = cap - written;
        const take = avail < need ? avail : need;
        let p = off + idx * 2;
        for (let j = 0; j < take; j++) {
          outUint32Array[written++] = (hi | b[p] | (b[p + 1] << 8)) >>> 0;
          p += 2;
        }
        idx += take;
        if (idx >= card) {
          state.ci++;
          state.cLoaded = false;
        } else {
          state.sub = idx;
        }
      } else if (tc === TYPECODE_RUN) {
        const nRuns = state.cnt;
        let ri = state.sub;
        let runOff = state.runOff;
        while (ri < nRuns && written < cap) {
          const s = readU16(b, off + ri * 4);
          const rlen = readU16(b, off + ri * 4 + 2) + 1;
          const avail = rlen - runOff;
          const need = cap - written;
          const take = avail < need ? avail : need;
          const startVal = s + runOff;
          for (let j = 0; j < take; j++) {
            outUint32Array[written++] = (hi | (startVal + j)) >>> 0;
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
        let w = state.sub;
        let word = state.wordLoaded ? state.word : 0;
        let wordLoaded = state.wordLoaded;
        while (w < 2048 && written < cap) {
          if (!wordLoaded) {
            word = readI32(b, off + w * 4);
            if (word === 0) {
              w++;
              continue;
            }
            wordLoaded = true;
          }
          const baseHi = hi | (w << 5);
          while (word !== 0 && written < cap) {
            outUint32Array[written++] = (baseHi | ctz32(word)) >>> 0;
            word &= word - 1;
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
        const tc = b[tcOff + ci];
        const cnt = readU16(b, countsOff + ci * 2);
        state.tc = tc;
        state.hi = readU16(b, keysOff + ci * 2) << 16;
        state.cnt = cnt;
        state.off = offsets[ci];
        state.runOff = 0;
        state.word = 0;
        state.wordLoaded = false;
        if (tc === TYPECODE_ARRAY) {
          state.sub = cnt; // last index = card - 1
        } else if (tc === TYPECODE_RUN) {
          state.sub = cnt - 1;
        } else {
          state.sub = 2047;
        }
        state.cLoaded = true;
      }

      const hi = state.hi;
      const off = state.off;
      const tc = state.tc;

      if (tc === TYPECODE_ARRAY) {
        let idx = state.sub;
        const avail = idx + 1;
        const need = cap - written;
        const take = avail < need ? avail : need;
        let p = off + idx * 2;
        for (let j = 0; j < take; j++) {
          outUint32Array[written++] = (hi | b[p] | (b[p + 1] << 8)) >>> 0;
          p -= 2;
        }
        idx -= take;
        if (idx < 0) {
          state.ci--;
          state.cLoaded = false;
        } else {
          state.sub = idx;
        }
      } else if (tc === TYPECODE_RUN) {
        let ri = state.sub;
        let runOff = state.runOff;
        while (ri >= 0 && written < cap) {
          const s = readU16(b, off + ri * 4);
          const lMinus1 = readU16(b, off + ri * 4 + 2);
          const rlen = lMinus1 + 1;
          const avail = rlen - runOff;
          const need = cap - written;
          const take = avail < need ? avail : need;
          const curVal = s + lMinus1 - runOff;
          for (let j = 0; j < take; j++) {
            outUint32Array[written++] = (hi | (curVal - j)) >>> 0;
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
        let w = state.sub;
        let word = state.wordLoaded ? state.word : 0;
        let wordLoaded = state.wordLoaded;
        while (w >= 0 && written < cap) {
          if (!wordLoaded) {
            word = readI32(b, off + w * 4);
            if (word === 0) {
              w--;
              continue;
            }
            wordLoaded = true;
          }
          const baseHi = hi | (w << 5);
          while (word !== 0 && written < cap) {
            const bit = 31 - Math.clz32(word);
            outUint32Array[written++] = (baseHi | bit) >>> 0;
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

function frozenContainerContainsClosedRange(b, off, tc, cnt, card, loStart, loEnd) {
  const needed = loEnd - loStart + 1;
  if (card < needed) return false;
  if (card === 65536) return true;

  if (tc === TYPECODE_RUN) {
    let rl = 0;
    let rr = cnt;
    while (rl < rr) {
      const mid = (rl + rr) >>> 1;
      const s = readU16(b, off + mid * 4);
      const e = s + readU16(b, off + mid * 4 + 2);
      if (loStart < s) rr = mid;
      else if (loStart > e) rl = mid + 1;
      else return loEnd <= e;
    }
    return false;
  }

  if (tc === TYPECODE_ARRAY) {
    let al = 0;
    let ar = card;
    while (al < ar) {
      const mid = (al + ar) >>> 1;
      const v = readU16(b, off + mid * 2);
      if (v < loStart) al = mid + 1;
      else if (v > loStart) ar = mid;
      else {
        const endIdx = mid + (loEnd - loStart);
        return endIdx < card && readU16(b, off + endIdx * 2) === loEnd;
      }
    }
    return false;
  }

  const wStart = loStart >>> 5;
  const wEnd = loEnd >>> 5;
  const bStart = loStart & 31;
  const bEnd = loEnd & 31;

  if (wStart === wEnd) {
    const width = bEnd - bStart + 1;
    const mask = (-1 >>> (32 - width)) << bStart;
    return (readI32(b, off + wStart * 4) & mask) === mask;
  }

  const maskFirst = -1 << bStart;
  if ((readI32(b, off + wStart * 4) & maskFirst) !== maskFirst) return false;
  for (let w = wStart + 1; w < wEnd; w++) {
    if (readI32(b, off + w * 4) !== -1) return false;
  }
  const maskLast = (-1 >>> (31 - bEnd)) | 0;
  return (readI32(b, off + wEnd * 4) & maskLast) === maskLast;
}

function frozenHasRange(b, meta, start, end) {
  if (!(start >= 0 && end <= UINT32_RANGE && start < end) || meta.numC === 0) return false;
  ensureFrozenIndex(b, meta);

  const last = end - 1;
  const startHi = start >>> 16;
  const startLo = start & 0xffff;
  const endHi = last >>> 16;
  const endLo = last & 0xffff;

  const firstIdx = findKey(b, meta, startHi);
  if (firstIdx < 0) return false;

  const keysOff = meta.keysOff;
  const countsOff = meta.countsOff;
  const tcOff = meta.typecodesOff;
  const offsets = meta.offsets;
  const numC = meta.numC;

  for (let hi = startHi; hi <= endHi; hi++) {
    const ci = firstIdx + (hi - startHi);
    if (ci >= numC || readU16(b, keysOff + ci * 2) !== hi) return false;
    const tc = b[tcOff + ci];
    const card = getContainerCard(b, meta, ci, tc);
    const lo0 = hi === startHi ? startLo : 0;
    const lo1 = hi === endHi ? endLo : 0xffff;
    if (lo0 === 0 && lo1 === 0xffff) {
      if (card !== 65536) return false;
    } else {
      const cnt = readU16(b, countsOff + ci * 2);
      if (!frozenContainerContainsClosedRange(b, offsets[ci], tc, cnt, card, lo0, lo1)) {
        return false;
      }
    }
  }
  return true;
}

function frozenRangeCardinality(b, meta, start, end) {
  if (!(start < end && end > 0 && start < UINT32_RANGE) || meta.numC === 0) return 0;
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e) return 0;

  ensureFrozenIndex(b, meta);
  const last = e - 1;
  const startHi = s >>> 16;
  const startLo = s & 0xffff;
  const endHi = last >>> 16;
  const endLo = last & 0xffff;

  const numC = meta.numC;
  const keysOff = meta.keysOff;
  const countsOff = meta.countsOff;
  const tcOff = meta.typecodesOff;
  const offsets = meta.offsets;

  let total = 0;
  const startCi = lowerBoundKey(b, meta, startHi);
  for (let ci = startCi; ci < numC; ci++) {
    const k = readU16(b, keysOff + ci * 2);
    if (k > endHi) break;
    const tc = b[tcOff + ci];
    const card = getContainerCard(b, meta, ci, tc);
    const lo0 = k === startHi ? startLo : 0;
    const lo1 = k === endHi ? endLo : 0xffff;
    if (lo0 === 0 && lo1 === 0xffff) {
      total += card;
    } else {
      const cnt = readU16(b, countsOff + ci * 2);
      const off = offsets[ci];
      const rHi = frozenContainerRank(b, off, tc, cnt, card, lo1);
      const rLo = lo0 > 0 ? frozenContainerRank(b, off, tc, cnt, card, lo0 - 1) : 0;
      total += rHi - rLo;
    }
  }
  return total;
}

function frozenContainerIntersectsClosedRange(b, off, tc, cnt, card, loStart, loEnd) {
  if (loStart === 0 && loEnd === 0xffff) return card > 0;
  if (card === 65536) return true;

  if (tc === TYPECODE_RUN) {
    let rl = 0;
    let rr = cnt;
    while (rl < rr) {
      const mid = (rl + rr) >>> 1;
      const s = readU16(b, off + mid * 4);
      const e = s + readU16(b, off + mid * 4 + 2);
      if (e < loStart) rl = mid + 1;
      else rr = mid;
    }
    if (rl >= cnt) return false;
    return readU16(b, off + rl * 4) <= loEnd;
  }

  if (tc === TYPECODE_ARRAY) {
    let al = 0;
    let ar = card;
    while (al < ar) {
      const mid = (al + ar) >>> 1;
      if (readU16(b, off + mid * 2) < loStart) al = mid + 1;
      else ar = mid;
    }
    if (al >= card) return false;
    return readU16(b, off + al * 2) <= loEnd;
  }

  const wStart = loStart >>> 5;
  const wEnd = loEnd >>> 5;
  const bStart = loStart & 31;
  const bEnd = loEnd & 31;

  if (wStart === wEnd) {
    const width = bEnd - bStart + 1;
    const mask = (-1 >>> (32 - width)) << bStart;
    return (readI32(b, off + wStart * 4) & mask) !== 0;
  }

  const maskFirst = -1 << bStart;
  if ((readI32(b, off + wStart * 4) & maskFirst) !== 0) return true;
  for (let w = wStart + 1; w < wEnd; w++) {
    if (readI32(b, off + w * 4) !== 0) return true;
  }
  const maskLast = (-1 >>> (31 - bEnd)) | 0;
  return (readI32(b, off + wEnd * 4) & maskLast) !== 0;
}

function frozenIntersectsWithRange(b, meta, start, end) {
  if (!(start < end && end > 0 && start < UINT32_RANGE) || meta.numC === 0) return false;
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e) return false;

  ensureFrozenIndex(b, meta);
  const last = e - 1;
  const startHi = s >>> 16;
  const startLo = s & 0xffff;
  const endHi = last >>> 16;
  const endLo = last & 0xffff;

  const numC = meta.numC;
  const keysOff = meta.keysOff;
  const countsOff = meta.countsOff;
  const tcOff = meta.typecodesOff;
  const offsets = meta.offsets;

  const startCi = lowerBoundKey(b, meta, startHi);
  for (let ci = startCi; ci < numC; ci++) {
    const k = readU16(b, keysOff + ci * 2);
    if (k > endHi) break;
    if (k > startHi && k < endHi) return true;
    const lo0 = k === startHi ? startLo : 0;
    const lo1 = k === endHi ? endLo : 0xffff;
    if (lo0 === 0 && lo1 === 0xffff) return true;
    const tc = b[tcOff + ci];
    const cnt = readU16(b, countsOff + ci * 2);
    const card = getContainerCard(b, meta, ci, tc);
    if (frozenContainerIntersectsClosedRange(b, offsets[ci], tc, cnt, card, lo0, lo1)) {
      return true;
    }
  }
  return false;
}

function frozenStatistics(b, meta, isFrozen = true) {
  const numC = meta.numC;
  if (numC === 0) {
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
      isFrozen: Boolean(isFrozen),
    };
  }

  ensureFrozenIndex(b, meta);
  const countsOff = meta.countsOff;
  const tcOff = meta.typecodesOff;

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

  for (let i = 0; i < numC; i++) {
    const tc = b[tcOff + i];
    const cnt = readU16(b, countsOff + i * 2);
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
    isFrozen: Boolean(isFrozen),
  };
}

function rawBitsetPopcnt(b, off) {
  let total = 0;
  for (let w = 0; w < 2048; w++) {
    total += popcnt32(readI32(b, off + (w << 2)));
  }
  return total;
}

function validateFrozenPortable(b) {
  const len = b.length;
  if (len < 4) return false;
  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;
  let numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff, dataStart;
  if (low16 === SERIAL_COOKIE_NO_RUN) {
    if (cookieWord !== SERIAL_COOKIE_NO_RUN || len < 8) return false;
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
    descOff = 4 + ((numC + 7) >> 3);
    hasOffsets = numC >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numC;
    dataStart = offsetsOff + (hasOffsets ? 4 * numC : 0);
  } else {
    return false;
  }
  if (numC > 65536 || dataStart > len) return false;
  if (numC === 0) return true;
  let cur = dataStart;
  let prevKey = -1;
  for (let i = 0; i < numC; i++) {
    const key = readU16(b, descOff + (i << 2));
    if (key <= prevKey) return false;
    prevKey = key;
    const card = readU16(b, descOff + (i << 2) + 2) + 1;
    if (hasOffsets && readU32(b, offsetsOff + (i << 2)) !== cur) return false;
    const isRun = hasRun && ((b[rbOff + (i >> 3)] >> (i & 7)) & 1) !== 0;
    if (isRun) {
      if (cur + 2 > len) return false;
      const nRuns = readU16(b, cur);
      const sz = 2 + (nRuns << 2);
      if (nRuns === 0 || cur + sz > len) return false;
      let sumCard = 0;
      let prevEnd = -2;
      let p = cur + 2;
      for (let r = 0; r < nRuns; r++) {
        const s = readU16(b, p);
        const lm1 = readU16(b, p + 2);
        p += 4;
        const e = s + lm1;
        if (e > 65535) return false;
        if (r > 0 && s <= prevEnd + 1) return false;
        prevEnd = e;
        sumCard += lm1 + 1;
      }
      if (sumCard !== card) return false;
      cur += sz;
    } else if (card <= MAX_ARRAY_CARD) {
      const sz = card << 1;
      if (cur + sz > len) return false;
      let prev = readU16(b, cur);
      let p = cur + 2;
      for (let j = 1; j < card; j++) {
        const v = readU16(b, p);
        p += 2;
        if (v <= prev) return false;
        prev = v;
      }
      cur += sz;
    } else {
      if (cur + BITSET_BYTES > len) return false;
      if (rawBitsetPopcnt(b, cur) !== card) return false;
      cur += BITSET_BYTES;
    }
  }
  return true;
}

function validateFrozenCroaring(b, metaIn) {
  const meta = metaIn || parseFrozenCroaringMeta(b);
  if (!meta) return false;
  const numC = meta.numC;
  if (numC === 0) return true;
  let bsPos = 0;
  let runPos = meta.bitsetZoneSize;
  let arrPos = meta.bitsetZoneSize + meta.runZoneSize;
  let prevKey = -1;
  for (let i = 0; i < numC; i++) {
    const key = readU16(b, meta.keysOff + (i << 1));
    if (key <= prevKey) return false;
    prevKey = key;
    const tc = b[meta.typecodesOff + i];
    const cnt = readU16(b, meta.countsOff + (i << 1));
    if (tc === TYPECODE_BITSET) {
      const card = cnt + 1;
      if (card <= MAX_ARRAY_CARD || card > 65536) return false;
      if (rawBitsetPopcnt(b, bsPos) !== card) return false;
      bsPos += BITSET_BYTES;
    } else if (tc === TYPECODE_ARRAY) {
      const card = cnt + 1;
      if (card < 1 || card > MAX_ARRAY_CARD) return false;
      let prev = readU16(b, arrPos);
      let p = arrPos + 2;
      for (let j = 1; j < card; j++) {
        const v = readU16(b, p);
        p += 2;
        if (v <= prev) return false;
        prev = v;
      }
      arrPos += card << 1;
    } else if (tc === TYPECODE_RUN) {
      if (cnt === 0) return false;
      let prevEnd = -2;
      let p = runPos;
      for (let r = 0; r < cnt; r++) {
        const s = readU16(b, p);
        const lm1 = readU16(b, p + 2);
        p += 4;
        const e = s + lm1;
        if (e > 65535) return false;
        if (r > 0 && s <= prevEnd + 1) return false;
        prevEnd = e;
      }
      runPos += cnt << 2;
    } else {
      return false;
    }
  }
  return true;
}

module.exports = {
  FROZEN_COOKIE,
  TYPECODE_BITSET,
  TYPECODE_ARRAY,
  TYPECODE_RUN,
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
};

  },
  "./iterators"(module, exports, __load) {

/**
 * Exact native-parity `RoaringBitmap32Iterator` and `RoaringBitmap32ReverseIterator` factory.
 *
 * Matches `roaring@2.7.0`'s iterator semantics:
 * - Callable with or without `new`
 * - Reusable 2048-element Uint32Array buffer pool (max 32 buffers)
 * - Identical argument validation and error types/messages
 * - Single reused `RoaringBitmap32IteratorResult` per iterator instance
 * - Lazy reader initialization on first `next()` and mutation detection on refill/EOF
 * - `[Symbol.iterator]`, `return(value)`, `dispose(value)`, `[Symbol.dispose]`, `.name`, `.default`
 */

const { defineProperty } = Reflect;

class RoaringBitmap32IteratorResult {
  constructor() {
    this.value = undefined;
    this.done = true;
  }
}

const _iteratorBufferPoolMax = 32;
const _iteratorBufferPoolDefaultLen = 2048;
const _iteratorBufferPool = new Array(_iteratorBufferPoolMax);
let _iteratorBufferPoolLen = 0;
const _symbolDispose = typeof Symbol.dispose === "symbol" ? Symbol.dispose : undefined;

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
  if (length === _iteratorBufferPoolDefaultLen && _iteratorBufferPoolLen) {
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

/**
 * Creates `{ RoaringBitmap32Iterator, RoaringBitmap32ReverseIterator }`.
 *
 * @param {object} deps
 * @param {() => Function} deps.getRoaringBitmap32 Returns the `RoaringBitmap32` constructor.
 * @param {(bitmap: any, chunk: Uint32Array, reverse: boolean) => { n?: number, fill: () => number, close?: () => void }} deps.createChunkReader
 *   Creates a stateful chunk reader for `bitmap` writing into `chunk`.
 *   If the returned reader exposes a numeric `.n` property, that count is used as the initial
 *   chunk (matching native `RoaringBitmap32BufferedIterator`); otherwise `reader.fill()` is called
 *   for the initial chunk as well.
 */
function createIteratorClasses({ getRoaringBitmap32, createChunkReader }) {
  function normalizeIteratorInputs(bitmap, buffer) {
    const RoaringBitmap32 = getRoaringBitmap32();
    let done = false;
    if (bitmap instanceof RoaringBitmap32) {
      done = false;
    } else if (bitmap === undefined || bitmap === null) {
      bitmap = undefined;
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

    return { bitmap, chunk, bufferLength, bufferReusable, done };
  }

  function defineRoaringBitmap32Iterator(reverse, name) {
    function Iterator(bitmap, buffer = _iteratorBufferPoolDefaultLen) {
      if (!new.target) {
        return new Iterator(bitmap, buffer);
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

      ({ bitmap, chunk, bufferLength, bufferReusable, done } = normalizeIteratorInputs(bitmap, buffer));

      function cleanup() {
        if (reader) {
          if (typeof reader.close === "function") {
            reader.close();
          }
          reader = null;
        }
        if (bufferReusable && chunk) {
          releaseIteratorBuffer(chunk);
        }
        bitmap = null;
        trackedBitmap = null;
        snapshotVersion = undefined;
        chunk = null;
        bufferReusable = false;
        done = true;
      }

      this.next = function next() {
        if (done) {
          result ||= new RoaringBitmap32IteratorResult();
          result.value = undefined;
          result.done = true;
          return result;
        }

        while (bufferIndex >= bufferCount) {
          if (reader === null) {
            if (!chunk) {
              chunk = acquireIteratorBuffer(bufferLength);
            }
            trackedBitmap = bitmap;
            snapshotVersion = bitmap._version;
            try {
              reader = createChunkReader(bitmap, chunk, reverse);
              bufferCount = typeof reader.n === "number" ? reader.n : reader.fill();
            } catch (err) {
              cleanup();
              throw err;
            }
            bitmap = null;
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
            result ||= new RoaringBitmap32IteratorResult();
            result.value = undefined;
            result.done = true;
            return result;
          }
        }

        result = result || new RoaringBitmap32IteratorResult();
        result.value = chunk[bufferIndex++];
        result.done = false;
        return result;
      };

      const iteratorReturn = function iteratorReturn(value) {
        result ||= new RoaringBitmap32IteratorResult();
        if (!done) {
          cleanup();
        }
        result.value = value;
        result.done = true;
        return result;
      };

      this.return = iteratorReturn;
    }

    defineProperty(Iterator, "name", {
      value: name,
      configurable: true,
      enumerable: false,
      writable: false,
    });

    Iterator.prototype[Symbol.iterator] = function () {
      return this;
    };

    Iterator.prototype.dispose = function dispose(value) {
      return this.return(value);
    };

    if (_symbolDispose) {
      Iterator.prototype[_symbolDispose] = Iterator.prototype.dispose;
    }

    defineProperty(Iterator, "default", {
      value: Iterator,
      writable: false,
      configurable: false,
      enumerable: true,
    });

    return Iterator;
  }

  const RoaringBitmap32Iterator = defineRoaringBitmap32Iterator(false, "RoaringBitmap32Iterator");
  const RoaringBitmap32ReverseIterator = defineRoaringBitmap32Iterator(true, "RoaringBitmap32ReverseIterator");

  return {
    RoaringBitmap32Iterator,
    RoaringBitmap32ReverseIterator,
  };
}

module.exports = {
  createIteratorClasses,
  normalizeIteratorChunkLength,
};

  },
  "./iterators64"(module, exports, __load) {

/**
 * Buffered forward and reverse iterator classes for `RoaringBitmap64`.
 *
 * Mirrors `RoaringBitmap32Iterator` / `RoaringBitmap32ReverseIterator`:
 * - Callable with or without `new`
 * - Reusable 2048-element `BigUint64Array` buffer pool (max 32 buffers)
 * - Single reused `RoaringBitmap64IteratorResult` per iterator instance
 * - Lazy reader initialization on first `next()` and mutation detection on refill/EOF
 * - `[Symbol.iterator]`, `return(value)`, `dispose(value)`, `[Symbol.dispose]`, `.name`, `.default`
 */

const { defineProperty } = Reflect;
const { normalizeIteratorChunkLength } = __load("./iterators");

class RoaringBitmap64IteratorResult {
  constructor() {
    this.value = undefined;
    this.done = true;
  }
}

const _iteratorBufferPoolMax = 32;
const _iteratorBufferPoolDefaultLen = 2048;
const _iteratorBufferPool = new Array(_iteratorBufferPoolMax);
let _iteratorBufferPoolLen = 0;
const _symbolDispose = typeof Symbol.dispose === "symbol" ? Symbol.dispose : undefined;

function acquireIteratorBuffer64(length) {
  if (length === _iteratorBufferPoolDefaultLen && _iteratorBufferPoolLen) {
    const buf = _iteratorBufferPool[--_iteratorBufferPoolLen];
    _iteratorBufferPool[_iteratorBufferPoolLen] = undefined;
    return buf;
  }
  return new BigUint64Array(length);
}

function releaseIteratorBuffer64(buffer) {
  if (_iteratorBufferPoolLen < _iteratorBufferPoolMax) {
    _iteratorBufferPool[_iteratorBufferPoolLen++] = buffer;
  }
}

/**
 * Creates `{ RoaringBitmap64Iterator, RoaringBitmap64ReverseIterator }`.
 *
 * @param {object} deps
 * @param {() => Function} deps.getRoaringBitmap64 Returns the `RoaringBitmap64` constructor.
 * @param {(bitmap: any, chunk: BigUint64Array, reverse: boolean) => { n?: number, fill: () => number, close?: () => void }} deps.createChunkReader
 *   Creates a stateful chunk reader for `bitmap` writing into `chunk`.
 */
function createIterator64Classes({ getRoaringBitmap64, createChunkReader }) {
  function normalizeIteratorInputs(bitmap, buffer) {
    const RoaringBitmap64 = getRoaringBitmap64();
    let done = false;
    if (bitmap instanceof RoaringBitmap64) {
      done = false;
    } else if (bitmap === undefined || bitmap === null) {
      bitmap = undefined;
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
        bufferReusable = bufferLength === _iteratorBufferPoolDefaultLen;
      } else if (buffer instanceof BigUint64Array) {
        if (buffer.length === 0) {
          throw new TypeError("RoaringBitmap64Iterator buffer must have a positive length");
        }
        chunk = buffer;
        bufferLength = buffer.length;
        bufferReusable = false;
      } else if (buffer === undefined) {
        bufferLength = _iteratorBufferPoolDefaultLen;
        bufferReusable = true;
      } else {
        throw new TypeError("RoaringBitmap64Iterator buffer must be a number or a BigUint64Array");
      }
    }

    return { bitmap, chunk, bufferLength, bufferReusable, done };
  }

  function defineRoaringBitmap64Iterator(reverse, name) {
    function Iterator(bitmap, buffer = _iteratorBufferPoolDefaultLen) {
      if (!new.target) {
        return new Iterator(bitmap, buffer);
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

      ({ bitmap, chunk, bufferLength, bufferReusable, done } = normalizeIteratorInputs(bitmap, buffer));

      function cleanup() {
        if (reader) {
          if (typeof reader.close === "function") {
            reader.close();
          }
          reader = null;
        }
        if (bufferReusable && chunk) {
          releaseIteratorBuffer64(chunk);
        }
        bitmap = null;
        trackedBitmap = null;
        snapshotVersion = undefined;
        chunk = null;
        bufferReusable = false;
        done = true;
      }

      this.next = function next() {
        if (done) {
          result ||= new RoaringBitmap64IteratorResult();
          result.value = undefined;
          result.done = true;
          return result;
        }

        while (bufferIndex >= bufferCount) {
          if (reader === null) {
            if (!chunk) {
              chunk = acquireIteratorBuffer64(bufferLength);
            }
            trackedBitmap = bitmap;
            snapshotVersion = bitmap._version;
            try {
              reader = createChunkReader(bitmap, chunk, reverse);
              bufferCount = typeof reader.n === "number" ? reader.n : reader.fill();
            } catch (err) {
              cleanup();
              throw err;
            }
            bitmap = null;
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
            result ||= new RoaringBitmap64IteratorResult();
            result.value = undefined;
            result.done = true;
            return result;
          }
        }

        result = result || new RoaringBitmap64IteratorResult();
        result.value = chunk[bufferIndex++];
        result.done = false;
        return result;
      };

      const iteratorReturn = function iteratorReturn(value) {
        result ||= new RoaringBitmap64IteratorResult();
        if (!done) {
          cleanup();
        }
        result.value = value;
        result.done = true;
        return result;
      };

      this.return = iteratorReturn;
    }

    defineProperty(Iterator, "name", {
      value: name,
      configurable: true,
      enumerable: false,
      writable: false,
    });

    Iterator.prototype[Symbol.iterator] = function () {
      return this;
    };

    Iterator.prototype.dispose = function dispose(value) {
      return this.return(value);
    };

    if (_symbolDispose) {
      Iterator.prototype[_symbolDispose] = Iterator.prototype.dispose;
    }

    defineProperty(Iterator, "default", {
      value: Iterator,
      writable: false,
      configurable: false,
      enumerable: true,
    });

    return Iterator;
  }

  const RoaringBitmap64Iterator = defineRoaringBitmap64Iterator(false, "RoaringBitmap64Iterator");
  const RoaringBitmap64ReverseIterator = defineRoaringBitmap64Iterator(true, "RoaringBitmap64ReverseIterator");

  return {
    RoaringBitmap64Iterator,
    RoaringBitmap64ReverseIterator,
  };
}

module.exports = {
  createIterator64Classes,
};

  },
  "./bitmap32"(module, exports, __load) {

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
  readOutCopy,
  isInitialized,
} = __load("./wasm-loader");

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
} = __load("./portable-js");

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
} = __load("./frozen-js");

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
} = __load("./formats");

const { createIteratorClasses } = __load("./iterators");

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
  const out = new Uint8Array(f.byteLength);
  out.set(f);
  return {
    flat: out,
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

  if (totalBytes <= MANY_BATCH_BYTES && activeCount <= MANY_BATCH_COUNT) {
    return createFromFlat(runMixedManyCells(isXor, activeCells, 0, activeCount, totalBytes), -1);
  }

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
    flat = new Uint8Array(consumed);
    flat.set(consumed === u8.byteLength ? u8 : u8.subarray(0, consumed));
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
    const copy = new Uint8Array(hdr.consumed);
    copy.set(hdr.consumed === u8.byteLength ? u8 : u8.subarray(0, hdr.consumed));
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

RoaringBitmap32.deserializeFile = function deserializeFile(filePath, format) {
  if (typeof filePath !== "string" || filePath.length === 0) {
    throw new TypeError("RoaringBitmap32::deserializeFile expects a valid file path");
  }
  const parsed = tryParseFormat(format, FileDeserializationFormat, true);
  if (parsed === null) {
    throw new Error("RoaringBitmap32::deserializeFile format argument was invalid");
  }
  const fs = getNodeFs();
  const buf = fs.readFileSync(filePath);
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
    const buf = await fs.promises.readFile(filePath);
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

  },
  "./bitmap64"(module, exports, __load) {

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

const { RoaringBitmap32 } = __load("./bitmap32");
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
} = __load("./formats");
const { createIterator64Classes } = __load("./iterators64");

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

  },
};

const __cache = Object.create(null);

function __load(id) {
  if (__cache[id]) {
    return __cache[id].exports;
  }
  const factory = __factories[id];
  if (!factory) {
    throw new Error(`Unknown internal module: ${id}`);
  }
  const mod = { exports: {} };
  __cache[id] = mod;
  factory(mod, mod.exports, __load);
  return mod.exports;
}

const { init, isInitialized } = __load("./wasm-loader");
const {
  RoaringBitmap32,
  RoaringBitmap32Iterator,
  RoaringBitmap32ReverseIterator,
  getRoaringUsedMemory,
} = __load("./bitmap32");
const {
  RoaringBitmap64,
  RoaringBitmap64Iterator,
  RoaringBitmap64ReverseIterator,
  SerializationFormat64,
  DeserializationFormat64,
  FileSerializationFormat64,
  FileDeserializationFormat64,
} = __load("./bitmap64");
const {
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
  ensureBufferAligned,
  asBuffer,
} = __load("./formats");

const CRoaringVersion = "4.5.0";
const PackageVersion = "0.1.0";

const roaring = {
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
  isInitialized,
};

function defineOnAll(name, descriptor) {
  Object.defineProperty(roaring, name, descriptor);
  Object.defineProperty(RoaringBitmap32, name, descriptor);
  Object.defineProperty(RoaringBitmap32.prototype, name, descriptor);
}

const mirroredValues = {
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
  ensureBufferAligned,
};

for (const [key, value] of Object.entries(mirroredValues)) {
  defineOnAll(key, {
    value,
    enumerable: true,
    writable: false,
    configurable: false,
  });
}

defineOnAll("PackageVersion", {
  value: PackageVersion,
  enumerable: true,
  writable: false,
  configurable: false,
});

for (const target of [roaring, RoaringBitmap32, RoaringBitmap64]) {
  Object.defineProperty(target, "CRoaringVersion", {
    value: CRoaringVersion,
    enumerable: true,
    writable: false,
    configurable: false,
  });
}

for (const target of [RoaringBitmap64, RoaringBitmap64.prototype]) {
  Object.defineProperty(target, "PackageVersion", {
    value: PackageVersion,
    enumerable: true,
    writable: false,
    configurable: false,
  });
}

Object.defineProperty(RoaringBitmap64, "FileSerializationFormat", {
  value: FileSerializationFormat64,
  enumerable: true,
  writable: false,
  configurable: false,
});
Object.defineProperty(RoaringBitmap64, "FileDeserializationFormat", {
  value: FileDeserializationFormat64,
  enumerable: true,
  writable: false,
  configurable: false,
});

RoaringBitmap32.getRoaringUsedMemory = getRoaringUsedMemory;
RoaringBitmap64.getRoaringUsedMemory = getRoaringUsedMemory;

Object.defineProperty(RoaringBitmap32, "default", {
  value: RoaringBitmap32,
  enumerable: false,
  writable: false,
  configurable: false,
});

Object.defineProperty(RoaringBitmap32, "RoaringBitmap32", {
  value: RoaringBitmap32,
  enumerable: false,
  writable: false,
  configurable: false,
});

Object.defineProperty(roaring, "__esModule", {
  value: true,
  enumerable: false,
  writable: false,
  configurable: true,
});

Object.defineProperty(roaring, "default", {
  value: roaring,
  enumerable: false,
  writable: false,
  configurable: false,
});

export {
  init,
  isInitialized,
  RoaringBitmap32,
  RoaringBitmap32Iterator,
  RoaringBitmap32ReverseIterator,
  RoaringBitmap64,
  RoaringBitmap64Iterator,
  RoaringBitmap64ReverseIterator,
  SerializationFormat,
  FileSerializationFormat,
  DeserializationFormat,
  FileDeserializationFormat,
  FrozenViewFormat,
  SerializationFormat64,
  DeserializationFormat64,
  FileSerializationFormat64,
  FileDeserializationFormat64,
  CRoaringVersion,
  PackageVersion,
  getRoaringUsedMemory,
  bufferAlignedAlloc,
  bufferAlignedAllocUnsafe,
  bufferAlignedAllocShared,
  bufferAlignedAllocSharedUnsafe,
  isBufferAligned,
  ensureBufferAligned,
  asBuffer,
};

export default roaring;
