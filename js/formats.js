"use strict";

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
