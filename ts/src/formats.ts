/**
 * Format enums, cross-runtime Buffer/TypedArray alignment helpers,
 * and argument-order format/buffer parsers matching `roaring@2.7.0`.
 *
 * Uses strictly erasable TypeScript syntax and zero `@types/node` ambient dependencies
 * so it runs directly in Node 24+, Bun, Deno, and browsers, and passes `deno check` cleanly.
 */

export const SerializationFormat = Object.freeze({
  croaring: "croaring",
  portable: "portable",
  unsafe_frozen_croaring: "unsafe_frozen_croaring",
  uint32_array: "uint32_array",
} as const);

export const FileSerializationFormat = Object.freeze({
  croaring: "croaring",
  portable: "portable",
  unsafe_frozen_croaring: "unsafe_frozen_croaring",
  uint32_array: "uint32_array",
  comma_separated_values: "comma_separated_values",
  tab_separated_values: "tab_separated_values",
  newline_separated_values: "newline_separated_values",
  json_array: "json_array",
} as const);

export const DeserializationFormat = Object.freeze({
  croaring: "croaring",
  portable: "portable",
  unsafe_frozen_croaring: "unsafe_frozen_croaring",
  unsafe_frozen_portable: "unsafe_frozen_portable",
  uint32_array: "uint32_array",
  comma_separated_values: "comma_separated_values",
  tab_separated_values: "tab_separated_values",
  newline_separated_values: "newline_separated_values",
  json_array: "json_array",
} as const);

export const FileDeserializationFormat = Object.freeze({
  croaring: "croaring",
  portable: "portable",
  unsafe_frozen_croaring: "unsafe_frozen_croaring",
  unsafe_frozen_portable: "unsafe_frozen_portable",
  uint32_array: "uint32_array",
  comma_separated_values: "comma_separated_values",
  tab_separated_values: "tab_separated_values",
  newline_separated_values: "newline_separated_values",
  json_array: "json_array",
} as const);

export const FrozenViewFormat = Object.freeze({
  unsafe_frozen_croaring: "unsafe_frozen_croaring",
  unsafe_frozen_portable: "unsafe_frozen_portable",
} as const);

export type SerializationFormatValue =
  (typeof SerializationFormat)[keyof typeof SerializationFormat];
export type FileSerializationFormatValue =
  (typeof FileSerializationFormat)[keyof typeof FileSerializationFormat];
export type DeserializationFormatValue =
  (typeof DeserializationFormat)[keyof typeof DeserializationFormat];
export type FileDeserializationFormatValue =
  (typeof FileDeserializationFormat)[keyof typeof FileDeserializationFormat];
export type FrozenViewFormatValue = (typeof FrozenViewFormat)[keyof typeof FrozenViewFormat];

export type TextFormatValue =
  | "comma_separated_values"
  | "tab_separated_values"
  | "newline_separated_values"
  | "json_array";

export interface NodeBufferCtor {
  (...args: never[]): unknown;
  isBuffer(obj: unknown): obj is Uint8Array;
  from(arrayBuffer: ArrayBufferLike, byteOffset?: number, length?: number): Uint8Array;
  from(data: unknown, encoding?: string): Uint8Array;
  allocUnsafe(size: number): Uint8Array;
  allocUnsafeSlow(size: number): Uint8Array;
}

const g = globalThis as unknown as {
  Buffer?: NodeBufferCtor;
  SharedArrayBuffer?: typeof SharedArrayBuffer;
};

export const NodeBuffer: NodeBufferCtor | null =
  g.Buffer !== undefined &&
  typeof g.Buffer === "function" &&
  typeof g.Buffer.from === "function" &&
  typeof g.Buffer.isBuffer === "function"
    ? g.Buffer
    : null;

export const hasBuffer = NodeBuffer !== null;
export const hasSharedArrayBuffer = typeof g.SharedArrayBuffer === "function";

export const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

const MAX_ALLOC_BYTES = 0x7fffffff; // 2 GiB - 1 safe JS ArrayBuffer/Buffer limit

export function isArrayBuffer(v: unknown): v is ArrayBuffer {
  return (
    v instanceof ArrayBuffer ||
    (typeof v === "object" &&
      v !== null &&
      Object.prototype.toString.call(v) === "[object ArrayBuffer]")
  );
}

export function isSharedArrayBuffer(v: unknown): v is SharedArrayBuffer {
  if (!hasSharedArrayBuffer) return false;
  return (
    v instanceof SharedArrayBuffer ||
    (typeof v === "object" &&
      v !== null &&
      Object.prototype.toString.call(v) === "[object SharedArrayBuffer]")
  );
}

export function isArrayBufferView(v: unknown): v is ArrayBufferView {
  return ArrayBuffer.isView(v);
}

/**
 * Returns true if `v` is an accepted serialization output buffer:
 * `Buffer`, `Uint8Array`, `Int8Array`, `Uint8ClampedArray`, `ArrayBuffer`, or `SharedArrayBuffer`.
 */
export function isValidSerializeOutputBuffer(
  v: unknown,
): v is Uint8Array | Int8Array | Uint8ClampedArray | ArrayBuffer | SharedArrayBuffer {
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
export function toUint8Array(buf: unknown): Uint8Array | null {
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
 * (or `Uint8Array` in browsers/Deno) without copying. Returns non-buffer inputs unchanged.
 */
export function asBufferUnsafe(buffer: unknown): unknown {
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

/**
 * Wraps `buffer` as a Node `Buffer` (or `Uint8Array` in browsers/Deno) without copying when possible;
 * falls back to `Buffer.from(buffer)` (or UTF-8 encoding / `Uint8Array.from` in browsers).
 */
export function asBuffer(buffer: unknown): Uint8Array {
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
    for (let i = 0; i < result.length; i++) {
      out[i] = result.charCodeAt(i) & 0xff;
    }
    return out;
  }
  return Uint8Array.from(result as ArrayLike<number>);
}

/**
 * Wraps an existing output buffer view at exact length `length` as a `Buffer` (Node)
 * or `Uint8Array` (browser/Deno), preserving identity (`===`) when already an exact-length `Buffer`.
 */
export function wrapOutputSlice(
  output: Uint8Array | Int8Array | Uint8ClampedArray | ArrayBuffer | SharedArrayBuffer,
  length: number,
): Uint8Array {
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

/**
 * Allocates a dedicated (`byteOffset === 0`) uninitialized `ArrayBuffer` of exact length `byteLength`.
 * On Node.js:
 * - `4096 < byteLength <= 131072`: uses `Buffer.allocUnsafe` (unpooled above 4 KiB pool threshold,
 *   hits V8 PartitionAlloc without zero-fill or glibc `mmap` overhead).
 * - `byteLength > 131072`: uses `Buffer.allocUnsafeSlow` to skip Linux `calloc` zero-fill page faults.
 * Callers MUST overwrite every byte they read.
 */
export function allocUninitArrayBuffer(byteLength: number): ArrayBuffer {
  if (NodeBuffer !== null && byteLength > 4096) {
    const b =
      byteLength <= 131072
        ? NodeBuffer.allocUnsafe(byteLength)
        : NodeBuffer.allocUnsafeSlow(byteLength);
    if (b.byteOffset === 0 && b.buffer.byteLength === byteLength) {
      return b.buffer as ArrayBuffer;
    }
  }
  return new ArrayBuffer(byteLength);
}

/**
 * Allocates a new byte buffer of exact length `length` (`Buffer` in Node, `Uint8Array` elsewhere).
 */
export function allocOutputBuffer(length: number, aligned = false): Uint8Array {
  if (aligned) {
    return bufferAlignedAllocUnsafe(length, 32);
  }
  if (NodeBuffer !== null) {
    return NodeBuffer.allocUnsafe(length);
  }
  return new Uint8Array(length);
}

function validateAlignedAllocArgs(size: unknown, alignment: unknown): number {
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
export function bufferAlignedAlloc(size: number, alignment = 32): Uint8Array {
  const byteSize = validateAlignedAllocArgs(size, alignment);
  const ab = new ArrayBuffer(byteSize);
  return NodeBuffer !== null ? NodeBuffer.from(ab) : new Uint8Array(ab);
}

/**
 * Allocates a dedicated (non-slab-pooled) buffer aligned to `alignment` bytes.
 */
export function bufferAlignedAllocUnsafe(size: number, alignment = 32): Uint8Array {
  const byteSize = validateAlignedAllocArgs(size, alignment);
  const ab = allocUninitArrayBuffer(byteSize);
  return NodeBuffer !== null ? NodeBuffer.from(ab, 0, byteSize) : new Uint8Array(ab, 0, byteSize);
}

/**
 * Allocates a dedicated zeroed buffer backed by a `SharedArrayBuffer`, aligned to `alignment` bytes.
 */
export function bufferAlignedAllocShared(size: number, alignment = 32): Uint8Array {
  const byteSize = validateAlignedAllocArgs(size, alignment);
  if (!hasSharedArrayBuffer) {
    throw new Error("SharedArrayBuffer is not supported in this environment");
  }
  const sab = new SharedArrayBuffer(byteSize);
  return NodeBuffer !== null ? NodeBuffer.from(sab) : new Uint8Array(sab);
}

/**
 * Allocates a dedicated buffer backed by a `SharedArrayBuffer`, aligned to `alignment` bytes.
 */
export function bufferAlignedAllocSharedUnsafe(size: number, alignment = 32): Uint8Array {
  const byteSize = validateAlignedAllocArgs(size, alignment);
  if (!hasSharedArrayBuffer) {
    throw new Error("SharedArrayBuffer is not supported in this environment");
  }
  const sab = new SharedArrayBuffer(byteSize);
  return NodeBuffer !== null ? NodeBuffer.from(sab) : new Uint8Array(sab);
}

/**
 * Checks whether `buffer` is aligned to `alignment` bytes (matching `roaring@2.7.0` edge cases).
 */
export function isBufferAligned(buffer?: unknown, alignment = 32): boolean {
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
export function ensureBufferAligned(buffer: unknown, alignment = 32): Uint8Array {
  if (
    typeof alignment !== "number" ||
    alignment < 0 ||
    alignment > 1024 ||
    !Number.isInteger(alignment)
  ) {
    throw new TypeError(
      "ensureBufferAligned alignment must be an integer number between 0 and 1024",
    );
  }
  const buf = asBufferUnsafe(buffer);
  if (NodeBuffer !== null ? !NodeBuffer.isBuffer(buf) : !(buf instanceof Uint8Array)) {
    throw new TypeError("ensureBufferAligned expects a Buffer instance");
  }
  const typedBuf = buf as Uint8Array;
  if (!isBufferAligned(typedBuf, alignment)) {
    const aligned = isSharedArrayBuffer(typedBuf.buffer)
      ? bufferAlignedAllocSharedUnsafe(typedBuf.length, alignment)
      : bufferAlignedAllocUnsafe(typedBuf.length, alignment);
    aligned.set(typedBuf);
    return aligned;
  }
  return typedBuf;
}

const TEXT_FORMATS: Record<string, true> = Object.freeze({
  comma_separated_values: true,
  tab_separated_values: true,
  newline_separated_values: true,
  json_array: true,
});

export function isTextFormat(format: unknown): format is TextFormatValue {
  return typeof format === "string" && Object.prototype.hasOwnProperty.call(TEXT_FORMATS, format);
}

/**
 * Parses a single format argument against `validFormats`.
 * When `allowBoolean` is true (default), `true -> "portable"` and `false -> "croaring"`
 * (provided those keys exist in `validFormats`).
 */
export function tryParseFormat<T extends string>(
  value: unknown,
  validFormats: Readonly<Record<string, T>>,
  allowBoolean = true,
): T | null {
  if (typeof value === "string") {
    return Object.prototype.hasOwnProperty.call(validFormats, value) ? validFormats[value] : null;
  }
  if (allowBoolean && typeof value === "boolean") {
    const key = value ? "portable" : "croaring";
    return Object.prototype.hasOwnProperty.call(validFormats, key) ? validFormats[key] : null;
  }
  return null;
}

export interface ParseFormatOptions {
  allowBoolean?: boolean;
  errorMessage?: string;
}

export interface ParsedFormatAndBuffer<T extends string> {
  format: T;
  buffer: unknown;
}

/**
 * Parses `(format, buf)` or `(buf, format)` in either argument order, supporting
 * boolean shorthand (`true -> "portable"`, `false -> "croaring"`) when `allowBoolean` is true.
 */
export function parseFormatAndBufferArgs<T extends string>(
  arg1: unknown,
  arg2: unknown,
  validFormats: Readonly<Record<string, T>>,
  options?: ParseFormatOptions,
): ParsedFormatAndBuffer<T> {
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
