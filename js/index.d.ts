/**
 * TypeScript definitions for roaring-js — a zero-dependency Pure TypeScript & Rust/Wasm replacement
 * for native `roaring@2.7.0`, plus async initialization helpers for browser environments.
 */

export type WasmSource =
  | URL
  | string
  | Response
  | ArrayBuffer
  | ArrayBufferView
  | WebAssembly.Module;

/**
 * Ensures the WebAssembly core is initialized.
 * In Node.js, Bun, and Deno, initialization is synchronous on import and `init()` resolves immediately.
 * In browsers (or environments where synchronous Wasm compilation is disallowed), await `init()`
 * (optionally passing a URL, Response, ArrayBuffer, TypedArray, or WebAssembly.Module) before constructing bitmaps.
 */
export function init(wasmSource?: WasmSource): Promise<void>;

/**
 * Returns `true` if the WebAssembly core has finished initializing.
 */
export function isInitialized(): boolean;

export interface ReadonlySetLike<T> {
  /**
   * Despite its name, returns an iterator of the values in the set-like.
   */
  keys(): Iterator<T>;
  /**
   * @returns a boolean indicating whether an element with the specified value exists in the set-like or not.
   */
  has(value: T): boolean;
  /**
   * @returns the number of (unique) elements in the set-like.
   */
  readonly size: number;
}

/** Gets the approximate memory allocated by the roaring bitmap library. */
export function getRoaringUsedMemory(): number;

/**
 * Creates a new zero-initialized buffer with the given size and alignment.
 * If alignment is not specified, the default alignment of 32 is used.
 */
export function bufferAlignedAlloc(size: number, alignment?: number): Buffer;

/**
 * Creates a new buffer with the given size and alignment.
 * If alignment is not specified, the default alignment of 32 is used.
 */
export function bufferAlignedAllocUnsafe(size: number, alignment?: number): Buffer;

/**
 * Creates a new zero-initialized buffer backed by a SharedArrayBuffer with the given size and alignment.
 * If alignment is not specified, the default alignment of 32 is used.
 */
export function bufferAlignedAllocShared(size: number, alignment?: number): Buffer;

/**
 * Creates a new buffer backed by a SharedArrayBuffer with the given size and alignment.
 * If alignment is not specified, the default alignment of 32 is used.
 */
export function bufferAlignedAllocSharedUnsafe(size: number, alignment?: number): Buffer;

/**
 * Given a Buffer, TypedArray, ArrayBufferView, ArrayBuffer, or SharedArrayBuffer,
 * returns a Buffer (or Uint8Array in browsers) sharing the same underlying memory without copying.
 */
export function asBuffer(buffer: Buffer | ArrayBufferView | TypedArray | ArrayBuffer | SharedArrayBuffer): Buffer;

export type TypedArray =
  | Uint8Array
  | Uint16Array
  | Uint32Array
  | Uint8ClampedArray
  | Int8Array
  | Int16Array
  | Int32Array
  | Float32Array
  | Float64Array
  | BigUint64Array
  | BigInt64Array;

/**
 * Checks if the given buffer is aligned to `alignment` bytes (default 32).
 */
export function isBufferAligned(
  buffer: Buffer | TypedArray | ArrayBuffer | SharedArrayBuffer | null | undefined,
  alignment?: number,
): boolean;

/**
 * Ensures that the given buffer is aligned to `alignment` bytes (default 32).
 * Returns the input buffer if already aligned, otherwise returns an aligned copy.
 */
export function ensureBufferAligned(
  buffer: Buffer | Uint8Array | Uint8ClampedArray | Int8Array | SharedArrayBuffer | TypedArray | ArrayBuffer,
  alignment?: number,
): Buffer;

export enum SerializationFormat {
  /** Stable compact CRoaring-node format (1-byte tag prefix). Can be smaller than portable for sparse bitmaps. */
  croaring = "croaring",

  /** Stable portable roaring format compatible with Java, Go, Rust, and CRoaring. */
  portable = "portable",

  /** CRoaring frozen serialization format (32-byte aligned when newly allocated). */
  unsafe_frozen_croaring = "unsafe_frozen_croaring",

  /** Plain little-endian binary array of 32-bit unsigned integers (4 bytes per value). */
  uint32_array = "uint32_array",
}

export enum FileSerializationFormat {
  croaring = "croaring",
  portable = "portable",
  uint32_array = "uint32_array",
  unsafe_frozen_croaring = "unsafe_frozen_croaring",
  /** Comma-separated decimal values in one line without spaces. */
  comma_separated_values = "comma_separated_values",
  /** Tab-separated decimal values in one line. */
  tab_separated_values = "tab_separated_values",
  /** Newline-separated decimal values with a trailing newline (empty bitmap writes `"\n"`). */
  newline_separated_values = "newline_separated_values",
  /** JSON array of decimal numbers (`"[1,2,3]"`). */
  json_array = "json_array",
}

export type SerializationFormatType =
  | SerializationFormat
  | "croaring"
  | "portable"
  | "unsafe_frozen_croaring"
  | "uint32_array"
  | boolean;

export type FileSerializationFormatType =
  | SerializationFormatType
  | FileSerializationFormat
  | "comma_separated_values"
  | "tab_separated_values"
  | "newline_separated_values"
  | "json_array";

export type SerializationDeserializationFormatType = SerializationFormatType & DeserializationFormatType;

export type FileSerializationDeserializationFormatType = FileSerializationFormatType & FileDeserializationFormatType;

export enum DeserializationFormat {
  croaring = "croaring",
  portable = "portable",
  unsafe_frozen_croaring = "unsafe_frozen_croaring",
  unsafe_frozen_portable = "unsafe_frozen_portable",
  uint32_array = "uint32_array",
  comma_separated_values = "comma_separated_values",
  tab_separated_values = "tab_separated_values",
  newline_separated_values = "newline_separated_values",
  json_array = "json_array",
}

export type DeserializationFormatType =
  | DeserializationFormat
  | "croaring"
  | "portable"
  | "unsafe_frozen_croaring"
  | "unsafe_frozen_portable"
  | "uint32_array"
  | "comma_separated_values"
  | "tab_separated_values"
  | "newline_separated_values"
  | "json_array"
  | boolean;

export enum FileDeserializationFormat {
  croaring = "croaring",
  portable = "portable",
  unsafe_frozen_croaring = "unsafe_frozen_croaring",
  unsafe_frozen_portable = "unsafe_frozen_portable",
  uint32_array = "uint32_array",
  comma_separated_values = "comma_separated_values",
  tab_separated_values = "tab_separated_values",
  newline_separated_values = "newline_separated_values",
  json_array = "json_array",
}

export type FileDeserializationFormatType = DeserializationFormatType | FileDeserializationFormat;

export enum FrozenViewFormat {
  unsafe_frozen_croaring = "unsafe_frozen_croaring",
  unsafe_frozen_portable = "unsafe_frozen_portable",
}

export type FrozenViewFormatType = FrozenViewFormat | "unsafe_frozen_croaring" | "unsafe_frozen_portable";

export type SerializeOutputBuffer =
  | Buffer
  | Uint8Array
  | Int8Array
  | Uint8ClampedArray
  | ArrayBuffer
  | SharedArrayBuffer;

export type DeserializeInputBuffer =
  | Buffer
  | Uint8Array
  | Uint8ClampedArray
  | Int8Array
  | ArrayBuffer
  | SharedArrayBuffer
  | TypedArray
  | ArrayBufferView;

export interface ReadonlyRoaringBitmap32
  extends Omit<ReadonlySet<number>, "forEach" | "keys" | "values" | "entries" | typeof Symbol.iterator> {
  /** Number of items in the set (cardinality, `0..=4294967296`). */
  readonly size: number;

  /** `true` if the bitmap is empty (`size === 0`). */
  readonly isEmpty: boolean;

  /** `true` if the bitmap is frozen (readonly) and cannot be mutated. */
  readonly isFrozen: boolean;

  /** Returns a new forward iterator yielding all values in ascending order. */
  [Symbol.iterator](): RoaringBitmap32Iterator;

  /** Returns a new forward iterator yielding all values in ascending order. */
  iterator(): RoaringBitmap32Iterator;

  /** Returns a new reverse iterator yielding all values in descending order. */
  reverseIterator(): RoaringBitmap32ReverseIterator;

  /** Returns a new forward iterator yielding all values in ascending order. */
  keys(): RoaringBitmap32Iterator;

  /** Returns a new forward iterator yielding all values in ascending order. */
  values(): RoaringBitmap32Iterator;

  /** Returns a generator yielding `[value, value]` pairs in ascending order. */
  entries(): ReturnType<Set<number>["entries"]>;

  /**
   * Executes a callback for each value in ascending order.
   * Note: at runtime, the second callback argument is the 0-based element `index` (not `value`).
   * Returns `this`.
   */
  forEach<This = unknown>(
    callbackfn: (this: This, value: number, index: number, set: this) => void,
    thisArg?: This,
  ): this;

  /** Tests whether at least one element satisfies the predicate. */
  some(callbackfn: (value: number, index: number, set: this) => unknown, thisArg?: unknown): boolean;

  /** Tests whether all elements satisfy the predicate. */
  every(callbackfn: (value: number, index: number, set: this) => unknown, thisArg?: unknown): boolean;

  /**
   * Reduces elements from left to right.
   * Note: at runtime, `initialValue` defaults to `0` when omitted or `undefined`.
   */
  reduce(callbackfn: (previousValue: number, currentValue: number, currentIndex: number, set: this) => number): number;
  reduce(
    callbackfn: (previousValue: number, currentValue: number, currentIndex: number, set: this) => number,
    initialValue: number | undefined,
  ): number;
  reduce<U>(
    callbackfn: (previousValue: U, currentValue: number, currentIndex: number, set: this) => U,
    initialValue: U,
  ): U;

  /**
   * Reduces elements from right to left.
   * Note: at runtime, `initialValue` defaults to `0` when omitted or `undefined`.
   */
  reduceRight(
    callbackfn: (previousValue: number, currentValue: number, currentIndex: number, set: this) => number,
  ): number;
  reduceRight(
    callbackfn: (previousValue: number, currentValue: number, currentIndex: number, set: this) => number,
    initialValue: number | undefined,
  ): number;
  reduceRight<U>(
    callbackfn: (previousValue: U, currentValue: number, currentIndex: number, set: this) => U,
    initialValue: U,
  ): U;

  /** Returns the first element satisfying `predicate`, or `undefined`. */
  find(predicate: (value: number, index: number, set: this) => unknown, thisArg?: unknown): number | undefined;

  /** Returns the 0-based index of the first element satisfying `predicate`, or `-1`. */
  findIndex(predicate: (value: number, index: number, set: this) => unknown, thisArg?: unknown): number;

  /** Maps each element into a new array (or appends into `output` if provided). */
  map<U, This = unknown>(
    callbackfn: (this: This, value: number, index: number, set: this) => U,
    thisArg?: This,
    output?: U[],
  ): U[];

  /** Collects elements matching `predicate` into a new array (or pushes into `output`). */
  filter(
    predicate: (value: number, index: number, set: this) => unknown,
    thisArg?: unknown,
    output?: number[],
  ): number[];

  /** Returns a new array containing all elements sorted numerically or by `cmp`. */
  toSorted(cmp?: (a: number, b: number) => number): number[];

  /**
   * Returns elements in descending order, optionally paginated via `limit` and `skipFromEnd`,
   * or written into an existing `output` array starting at `offset`.
   */
  toReversed(): number[];
  toReversed(limit: number, skipFromEnd?: number): number[];
  toReversed(output: number[], limit?: number, offset?: number, skipFromEnd?: number): number[];

  /** Returns the minimum element in the set, or `0xFFFFFFFF` (`4294967295`) if empty. */
  minimum(): number;

  /** Returns the maximum element in the set, or `0` if empty. */
  maximum(): number;

  /** Returns the element at 0-based `index` (supporting negative indices from the end), or `undefined`. */
  at(index: number): number | undefined;

  /** Checks whether unsigned 32-bit integer `value` exists in the set (strict uint32 check). */
  has(value: unknown): boolean;

  /** Alias of `has(value)`. */
  contains(value: unknown): boolean;

  /** Alias of `has(value)`. */
  includes(value: unknown): boolean;

  /** Returns the 0-based index of `value` at or after `fromIndex`, or `-1` if not found. */
  indexOf(value: unknown, fromIndex?: number): number;

  /** Returns the 0-based index of `value` at or before `fromIndex`, or `-1` if not found. */
  lastIndexOf(value: unknown, fromIndex?: number): number;

  /** Checks whether every integer in half-open `[rangeStart, rangeEnd)` is present. */
  hasRange(rangeStart: number | undefined, rangeEnd?: number | undefined): boolean;

  /** Alias of `hasRange(rangeStart, rangeEnd)`. */
  containsRange(rangeStart: number | undefined, rangeEnd?: number | undefined): boolean;

  /** Returns the number of elements in half-open `[rangeStart, rangeEnd)`. */
  rangeCardinality(rangeStart: number | undefined, rangeEnd?: number | undefined): number;

  /** Returns `true` if `this` is a subset of (or equal to) `other`. Returns `false` if `other` is not a bitmap. */
  isSubset(other: ReadonlyRoaringBitmap32): boolean;

  /** Returns `true` if `this` is a superset of (or equal to) `other`. Returns `false` if `other` is not a bitmap. */
  isSuperset(other: ReadonlyRoaringBitmap32): boolean;

  /** Returns `true` if `this` is a strict subset of `other`. */
  isStrictSubset(other: ReadonlyRoaringBitmap32): boolean;

  /** Returns `true` if `this` is a strict superset of `other`. */
  isStrictSuperset(other: ReadonlyRoaringBitmap32): boolean;

  /** Returns `true` if `this` and `other` contain the exact same elements. */
  isEqual(other: ReadonlyRoaringBitmap32): boolean;

  /** Returns `true` if `this` and `other` share at least one element. */
  intersects(other: ReadonlyRoaringBitmap32): boolean;

  /** Checks whether this bitmap intersects the range `[rangeStart, rangeEnd)`. */
  intersectsWithRange(rangeStart: number | undefined, rangeEnd?: number | undefined): boolean;

  /** Returns `|this ∩ other|`, or `-1` if `other` is not a bitmap. */
  andCardinality(other: ReadonlyRoaringBitmap32): number;

  /** Returns `|this ∪ other|`, or `-1` if `other` is not a bitmap. */
  orCardinality(other: ReadonlyRoaringBitmap32): number;

  /** Returns `|this \ other|`, or `-1` if `other` is not a bitmap. */
  andNotCardinality(other: ReadonlyRoaringBitmap32): number;

  /** Returns `|this △ other|`, or `-1` if `other` is not a bitmap. */
  xorCardinality(other: ReadonlyRoaringBitmap32): number;

  /** Returns `|this ∩ other| / |this ∪ other|`, `NaN` if both are empty, or `-1` if `other` is not a bitmap. */
  jaccardIndex(other: ReadonlyRoaringBitmap32): number;

  /** Returns the number of elements `<= maxValue` (strict uint32 check). */
  rank(maxValue: number): number;

  /** Returns the 0-based `rank`-th smallest element, or `undefined` if `rank >= size` or invalid uint32. */
  select(rank: number): number | undefined;

  /** Copies all values into a new `Uint32Array`. */
  toUint32Array(): Uint32Array;
  /** Copies up to `maxSize` values into a new `Uint32Array`. */
  toUint32Array(maxSize: number): Uint32Array;
  /** Copies values into `output` (truncated to `output` capacity) and returns a `Uint32Array` view of written length. */
  toUint32Array(output: Uint32Array | Int32Array | ArrayBuffer | SharedArrayBuffer): Uint32Array;

  /** Asynchronously copies all values into a new `Uint32Array`. */
  toUint32ArrayAsync(): Promise<Uint32Array>;
  /** Asynchronously copies up to `maxSize` values into a new `Uint32Array`. */
  toUint32ArrayAsync(maxSize: number): Promise<Uint32Array>;
  /** Asynchronously copies values into `output` and returns a `Uint32Array` view of written length. */
  toUint32ArrayAsync(output: Uint32Array | Int32Array | ArrayBuffer | SharedArrayBuffer): Promise<Uint32Array>;

  /**
   * Paginated extraction by 0-based rank `offset` and count `limit` into a `Uint32Array`.
   */
  rangeUint32Array(
    output: Uint32Array | Int32Array | ArrayBuffer | SharedArrayBuffer,
    offset: number,
    limit?: number | undefined,
  ): Uint32Array;
  rangeUint32Array(offset: number, limit: number): Uint32Array;
  rangeUint32Array(
    offset: number,
    limit: number,
    output: Uint32Array | Int32Array | ArrayBuffer | SharedArrayBuffer,
  ): Uint32Array;
  rangeUint32Array(
    offset: number,
    output: Uint32Array | Int32Array | ArrayBuffer | SharedArrayBuffer,
  ): Uint32Array;
  rangeUint32Array(output: Uint32Array | Int32Array | ArrayBuffer | SharedArrayBuffer): Uint32Array;

  /** Returns a new JS array containing up to `maxLength` elements in ascending order. */
  toArray(maxLength?: number | undefined): number[];
  /** Writes up to `maxLength` elements into `output` starting at `offset` (default: append). */
  toArray<TOutput extends number[]>(output: TOutput, maxLength?: number, offset?: number): TOutput;

  /** Returns a new `Set<number>` containing up to `maxLength` elements. */
  toSet(maxLength?: number | undefined): Set<number>;
  /** Adds up to `maxLength` elements into `output` and returns `output`. */
  toSet(output: Set<number>, maxLength?: number | undefined): Set<number>;

  /** Returns `this.toArray()` for `JSON.stringify`. */
  toJSON(): number[];

  /** Returns the serialized byte size for `format`. */
  getSerializationSizeInBytes(format: SerializationFormatType): number;

  /** Serializes the bitmap into a new `Buffer` (or `Uint8Array` in browsers). */
  serialize(format: SerializationFormatType, _output?: undefined): Buffer;
  /** Serializes the bitmap into `output` and returns a `Buffer` view of exact serialized length. */
  serialize(format: SerializationFormatType, output: SerializeOutputBuffer): Buffer;
  /** Serializes the bitmap into `output` (swapped argument order). */
  serialize(output: SerializeOutputBuffer, format: SerializationFormatType): Buffer;

  /** Asynchronously serializes the bitmap into a new `Buffer`. */
  serializeAsync(format: SerializationFormatType, _output?: undefined): Promise<Buffer>;
  /** Asynchronously serializes the bitmap into `output`. */
  serializeAsync(format: SerializationFormatType, output: SerializeOutputBuffer): Promise<Buffer>;
  /** Asynchronously serializes the bitmap into `output` (swapped argument order). */
  serializeAsync(output: SerializeOutputBuffer, format: SerializationFormatType): Promise<Buffer>;

  /**
   * Asynchronously serializes the bitmap to a file (Node.js/Bun/Deno).
   * Note: at runtime resolves to `this`; typed as `Promise<void>` for compatibility with `roaring@2.7.0`.
   */
  serializeFileAsync(filePath: string, format: FileSerializationFormatType): Promise<void>;

  /** Returns a new mutable copy of this bitmap. */
  clone(): RoaringBitmap32;

  /** Returns a cached live readonly view over this bitmap (or `this` if permanently frozen). */
  asReadonlyView(): ReadonlyRoaringBitmap32;

  [Symbol.toStringTag]: "Set";

  /** Always returns `"RoaringBitmap32"`. */
  toString(): string;

  /** Returns a human-readable string like `"[1,2,3]"`, truncated near `maxLength` (default 32000). */
  contentToString(maxLength?: number): string;

  /** Joins all decimal element strings using `separator` (default `","`). */
  join(separator?: string): string;

  /** Returns detailed container and memory statistics for this bitmap. */
  statistics(): RoaringBitmap32Statistics;

  /**
   * Performs a full internal consistency check (matching CRoaring's `roaring_bitmap_internal_validate`):
   * verifies strictly ascending keys, strictly ascending array containers, exact bitset popcounts,
   * valid non-overlapping/non-touching run containers, and total cardinality.
   * Call this on bitmaps deserialized from untrusted bytes.
   */
  validate(): boolean;

  union(other: ReadonlyRoaringBitmap32): RoaringBitmap32;
  union<U>(other: ReadonlySetLike<U>): Set<number | U>;
  union<U>(other: ReadonlySetLike<U> | ReadonlyRoaringBitmap32): Set<number | U> | RoaringBitmap32;

  intersection(other: ReadonlyRoaringBitmap32): RoaringBitmap32;
  intersection<U>(other: ReadonlySetLike<U>): Set<number & U>;
  intersection<U>(other: ReadonlySetLike<U> | ReadonlyRoaringBitmap32): Set<number & U> | RoaringBitmap32;

  difference(other: ReadonlyRoaringBitmap32): RoaringBitmap32;
  difference<U>(other: ReadonlySetLike<U>): Set<number>;
  difference<U>(other: ReadonlySetLike<U> | ReadonlyRoaringBitmap32): Set<number> | RoaringBitmap32;

  symmetricDifference(other: ReadonlyRoaringBitmap32): RoaringBitmap32;
  symmetricDifference<U>(other: ReadonlySetLike<U>): Set<number | U>;
  symmetricDifference<U>(other: ReadonlySetLike<U> | ReadonlyRoaringBitmap32): Set<number | U> | RoaringBitmap32;

  isSubsetOf(other: ReadonlySetLike<unknown> | ReadonlyRoaringBitmap32): boolean;
  isSupersetOf(other: ReadonlySetLike<unknown> | ReadonlyRoaringBitmap32): boolean;
  isDisjointFrom(other: ReadonlySetLike<unknown> | ReadonlyRoaringBitmap32): boolean;
}

export interface RoaringBitmap32 extends ReadonlyRoaringBitmap32 {
  readonly CRoaringVersion: string;
  readonly PackageVersion: string;
  readonly RoaringBitmap32Iterator: typeof RoaringBitmap32Iterator;
  readonly RoaringBitmap32ReverseIterator: typeof RoaringBitmap32ReverseIterator;

  [Symbol.iterator](): RoaringBitmap32Iterator;
  [Symbol.toStringTag]: "Set";

  at(index: number): number | undefined;

  /** Removes all values from the set. Returns `true` if the bitmap was non-empty. */
  clear(): boolean;

  /** Releases bitmap resources (equivalent to `clear()`). */
  dispose(): void;

  [Symbol.dispose](): void;

  forEach<This = unknown>(
    callbackfn: (this: This, value: number, index: number, set: this) => void,
    thisArg?: This,
  ): this;

  keys(): RoaringBitmap32Iterator;
  values(): RoaringBitmap32Iterator;

  /** Overwrites this bitmap's contents from another bitmap, TypedArray, buffer, or iterable. */
  copyFrom(
    values: Iterable<number> | ArrayLike<number> | ArrayBuffer | SharedArrayBuffer | null | undefined,
  ): this;

  /** Adds one or more unsigned 32-bit integers to the set. Returns `this`. */
  add(...values: (number | string | null | undefined)[]): this;

  /** Adds values and returns `true` if at least one value was newly inserted. */
  tryAdd(...values: (number | string | null | undefined)[]): boolean;

  /** Bulk-adds values from a bitmap, TypedArray, buffer, or iterable. Returns `this`. */
  addMany(values: Iterable<number> | ArrayLike<number> | ArrayBuffer | SharedArrayBuffer | null | undefined): this;

  /** Removes one or more values. Returns `true` if at least one value was removed. */
  delete(...values: (number | string | null | undefined)[]): boolean;

  /** Alias of `delete(...values)`. */
  remove(...values: (number | string | null | undefined)[]): boolean;

  /** Removes and returns the maximum element, or `undefined` if empty. */
  pop(): number | undefined;

  /** Removes and returns the minimum element, or `undefined` if empty. */
  shift(): number | undefined;

  /** Bulk-removes values from a bitmap, TypedArray, or iterable. Returns `this`. */
  removeMany(values: Iterable<number> | ArrayLike<number>): this;

  /** Flips all bits in half-open `[rangeStart, rangeEnd)` in place. Returns `this`. */
  flipRange(rangeStart: number | undefined, rangeEnd?: number | undefined): this;

  /** Adds all values in half-open `[rangeStart, rangeEnd)` in place. Returns `this`. */
  addRange(rangeStart: number | undefined, rangeEnd?: number | undefined): this;

  /** Removes all values in half-open `[rangeStart, rangeEnd)` in place. Returns `this`. */
  removeRange(rangeStart: number | undefined, rangeEnd?: number | undefined): this;

  /** In-place union (`this = this ∪ values`). Returns `this`. */
  orInPlace(values: Iterable<number> | ArrayLike<number> | ArrayBuffer | SharedArrayBuffer | null | undefined): this;

  /** In-place difference (`this = this \ values`). Returns `this`. */
  andNotInPlace(values: Iterable<number> | ArrayLike<number>): this;

  /** In-place intersection (`this = this ∩ values`). Returns `this`. */
  andInPlace(values: Iterable<number> | ArrayLike<number> | ArrayBuffer | SharedArrayBuffer | null | undefined): this;

  /** In-place symmetric difference (`this = this △ values`). Returns `this`. */
  xorInPlace(values: Iterable<number> | ArrayLike<number> | ArrayBuffer | SharedArrayBuffer | null | undefined): this;

  /** Converts all run containers back to array/bitset containers. Returns `true` if any changed. */
  removeRunCompression(): boolean;

  /** Optimizes containers using run-length encoding where beneficial. Returns `true` if any run container exists. */
  runOptimize(): boolean;

  /** Reallocates internal storage to minimize memory footprint. Returns bytes saved. */
  shrinkToFit(): number;

  /** Soft-freezes this bitmap so mutating calls throw. Idempotent. Returns `this`. */
  freeze(): this;

  /** Returns a cached live readonly view over this bitmap. */
  asReadonlyView(): ReadonlyRoaringBitmap32;

  /** Deserializes `serialized` into this bitmap in place. */
  deserialize(serialized: DeserializeInputBuffer | null | undefined, format: DeserializationFormatType): this;
  /** Deserializes `serialized` into this bitmap in place (swapped argument order). */
  deserialize(format: DeserializationFormatType, serialized: DeserializeInputBuffer | null | undefined): this;

  has(value: unknown): boolean;

  union(other: ReadonlyRoaringBitmap32): RoaringBitmap32;
  union<U>(other: ReadonlySetLike<U>): Set<number | U>;

  intersection(other: ReadonlyRoaringBitmap32): RoaringBitmap32;
  intersection<U>(other: ReadonlySetLike<U>): Set<number & U>;

  difference(other: ReadonlyRoaringBitmap32): RoaringBitmap32;
  difference<U>(other: ReadonlySetLike<U>): Set<number>;

  symmetricDifference(other: ReadonlyRoaringBitmap32): RoaringBitmap32;
  symmetricDifference<U>(other: ReadonlySetLike<U>): Set<number | U>;

  isSubsetOf(other: ReadonlySetLike<unknown> | ReadonlyRoaringBitmap32): boolean;
  isSupersetOf(other: ReadonlySetLike<unknown> | ReadonlyRoaringBitmap32): boolean;
  isDisjointFrom(other: ReadonlySetLike<unknown> | ReadonlyRoaringBitmap32): boolean;
}

/**
 * 32-bit Roaring bitmap storing sorted unsigned 32-bit integers (`0..=4294967295`).
 */
export class RoaringBitmap32 {
  static readonly default: typeof RoaringBitmap32;
  static readonly RoaringBitmap32: typeof RoaringBitmap32;

  static readonly RoaringBitmap32Iterator: typeof RoaringBitmap32Iterator;
  static readonly RoaringBitmap32ReverseIterator: typeof RoaringBitmap32ReverseIterator;

  static readonly SerializationFormat: typeof SerializationFormat;
  readonly SerializationFormat: typeof SerializationFormat;

  static readonly FileSerializationFormat: typeof FileSerializationFormat;
  readonly FileSerializationFormat: typeof FileSerializationFormat;

  static readonly FileDeserializationFormat: typeof FileDeserializationFormat;
  readonly FileDeserializationFormat: typeof FileDeserializationFormat;

  static readonly DeserializationFormat: typeof DeserializationFormat;
  readonly DeserializationFormat: typeof DeserializationFormat;

  static readonly FrozenViewFormat: typeof FrozenViewFormat;
  readonly FrozenViewFormat: typeof FrozenViewFormat;

  static getRoaringUsedMemory(): number;
  static getInstancesCount(): number;

  static bufferAlignedAlloc(size: number, alignment?: number): Buffer;
  static bufferAlignedAllocUnsafe(size: number, alignment?: number): Buffer;
  static bufferAlignedAllocShared(size: number, alignment?: number): Buffer;
  static bufferAlignedAllocSharedUnsafe(size: number, alignment?: number): Buffer;
  static ensureBufferAligned(
    buffer: Buffer | Uint8Array | Uint8ClampedArray | Int8Array | ArrayBuffer | SharedArrayBuffer,
    alignment?: number,
  ): Buffer;
  static isBufferAligned(
    buffer: TypedArray | Buffer | ArrayBuffer | SharedArrayBuffer | null | undefined,
    alignment?: number,
  ): boolean;

  static readonly CRoaringVersion: string;
  static readonly PackageVersion: string;

  /** Creates an empty bitmap with optional initial capacity hint. */
  constructor(capacity?: number | null | undefined);
  /** Creates a bitmap populated from another bitmap, TypedArray, buffer, or iterable. */
  constructor(values: Iterable<number> | ArrayLike<number> | ArrayBuffer | SharedArrayBuffer);
  /**
   * Creates a live hard-frozen readonly view when `mode === "readonly"`.
   * (Passing `"frozen"` is accepted for compatibility with `roaring@2.7.0` types.)
   */
  constructor(roaringBitmap32: ReadonlyRoaringBitmap32, mode: "readonly" | "frozen");

  static from(
    values?: Iterable<number> | ArrayLike<number> | ArrayBuffer | SharedArrayBuffer | number | null | undefined,
  ): RoaringBitmap32;

  static of(...values: (number | string | null | undefined)[]): RoaringBitmap32;

  static fromRange(
    rangeStart?: number | undefined,
    rangeEnd?: number | undefined,
    step?: number | undefined,
  ): RoaringBitmap32;

  static fromArrayAsync(values?: Iterable<number> | null | undefined): Promise<RoaringBitmap32>;
  static fromArrayAsync(callback: RoaringBitmap32Callback): void;
  static fromArrayAsync(values: Iterable<number> | null | undefined, callback: RoaringBitmap32Callback): void;

  static deserialize(
    serialized: DeserializeInputBuffer | null | undefined,
    format: DeserializationFormatType,
  ): RoaringBitmap32;
  static deserialize(
    format: DeserializationFormatType,
    serialized: DeserializeInputBuffer | null | undefined,
  ): RoaringBitmap32;

  static deserializeAsync(
    serialized: DeserializeInputBuffer | null | undefined,
    format: DeserializationFormatType,
  ): Promise<RoaringBitmap32>;
  static deserializeAsync(
    format: DeserializationFormatType,
    serialized: DeserializeInputBuffer | null | undefined,
  ): Promise<RoaringBitmap32>;
  static deserializeAsync(
    serialized: DeserializeInputBuffer | null | undefined,
    format: DeserializationFormatType,
    callback: RoaringBitmap32Callback,
  ): void;
  static deserializeAsync(
    format: DeserializationFormatType,
    serialized: DeserializeInputBuffer | null | undefined,
    callback: RoaringBitmap32Callback,
  ): void;

  static deserializeFile(filePath: string, format: FileDeserializationFormatType): RoaringBitmap32;

  static deserializeFileAsync(filePath: string, format: FileDeserializationFormatType): Promise<RoaringBitmap32>;
  static deserializeFileAsync(
    filePath: string,
    format: FileDeserializationFormatType,
    callback: RoaringBitmap32Callback,
  ): void;

  static deserializeParallelAsync(
    serialized: readonly (DeserializeInputBuffer | null | undefined)[],
    format: DeserializationFormatType,
  ): Promise<RoaringBitmap32[]>;
  static deserializeParallelAsync(
    serialized: readonly (DeserializeInputBuffer | null | undefined)[],
    format: DeserializationFormatType,
    callback: RoaringBitmap32ArrayCallback,
  ): void;

  static unsafeFrozenView(storage: DeserializeInputBuffer, format: FrozenViewFormatType): RoaringBitmap32;
  static unsafeFrozenView(format: FrozenViewFormatType, storage: DeserializeInputBuffer): RoaringBitmap32;

  static swap(a: RoaringBitmap32, b: RoaringBitmap32): void;
  static addOffset(input: ReadonlyRoaringBitmap32, offset: number): RoaringBitmap32;
  static and(a: ReadonlyRoaringBitmap32, b: ReadonlyRoaringBitmap32): RoaringBitmap32;
  static or(a: ReadonlyRoaringBitmap32, b: ReadonlyRoaringBitmap32): RoaringBitmap32;
  static xor(a: ReadonlyRoaringBitmap32, b: ReadonlyRoaringBitmap32): RoaringBitmap32;
  static andNot(a: ReadonlyRoaringBitmap32, b: ReadonlyRoaringBitmap32): RoaringBitmap32;
  static orMany(bitmaps: readonly ReadonlyRoaringBitmap32[]): RoaringBitmap32;
  static orMany(...bitmaps: readonly ReadonlyRoaringBitmap32[]): RoaringBitmap32;
  static xorMany(bitmaps: readonly ReadonlyRoaringBitmap32[]): RoaringBitmap32;
  static xorMany(...bitmaps: readonly ReadonlyRoaringBitmap32[]): RoaringBitmap32;

  union(other: ReadonlyRoaringBitmap32): RoaringBitmap32;
  union<U>(other: ReadonlySetLike<U>): Set<number | U>;
  intersection(other: ReadonlyRoaringBitmap32): RoaringBitmap32;
  intersection<U>(other: ReadonlySetLike<U>): Set<number & U>;
  difference(other: ReadonlyRoaringBitmap32): RoaringBitmap32;
  difference<U>(other: ReadonlySetLike<U>): Set<number>;
  symmetricDifference(other: ReadonlyRoaringBitmap32): RoaringBitmap32;
  symmetricDifference<U>(other: ReadonlySetLike<U>): Set<number | U>;
  isSubsetOf(other: ReadonlySetLike<unknown> | ReadonlyRoaringBitmap32): boolean;
  isSupersetOf(other: ReadonlySetLike<unknown> | ReadonlyRoaringBitmap32): boolean;
  isDisjointFrom(other: ReadonlySetLike<unknown> | ReadonlyRoaringBitmap32): boolean;
}

/**
 * Forward iterator for `RoaringBitmap32`.
 */
export class RoaringBitmap32Iterator implements IterableIterator<number> {
  readonly isReverseIterator?: boolean;

  static readonly default: typeof RoaringBitmap32Iterator;

  constructor(roaringBitmap32?: ReadonlyRoaringBitmap32 | null | undefined, bufferSize?: number);
  constructor(roaringBitmap32: ReadonlyRoaringBitmap32 | null | undefined, buffer: Uint32Array);

  [Symbol.iterator](): this;
  next(): IteratorResult<number>;
  return(value?: number): IteratorResult<number>;
  dispose(value?: number): IteratorResult<number>;
  [Symbol.dispose](): IteratorResult<number>;
}

/**
 * Reverse iterator for `RoaringBitmap32`.
 */
export class RoaringBitmap32ReverseIterator implements IterableIterator<number> {
  readonly isReverseIterator?: boolean;

  static readonly default: typeof RoaringBitmap32ReverseIterator;

  constructor(roaringBitmap32?: ReadonlyRoaringBitmap32 | null | undefined, bufferSize?: number);
  constructor(roaringBitmap32: ReadonlyRoaringBitmap32 | null | undefined, buffer: Uint32Array);

  [Symbol.iterator](): this;
  next(): IteratorResult<number>;
  return(value?: number): IteratorResult<number>;
  dispose(value?: number): IteratorResult<number>;
  [Symbol.dispose](): IteratorResult<number>;
}

/**
 * Object returned by `RoaringBitmap32.prototype.statistics()`.
 */
export interface RoaringBitmap32Statistics {
  containers: number;
  arrayContainers: number;
  runContainers: number;
  bitsetContainers: number;
  valuesInArrayContainers: number;
  valuesInRunContainers: number;
  valuesInBitsetContainers: number;
  bytesInArrayContainers: number;
  bytesInRunContainers: number;
  bytesInBitsetContainers: number;
  maxValue: number;
  minValue: number;
  size: number;
  isFrozen: boolean;
}

export declare const CRoaringVersion: string;
export declare const PackageVersion: string;

export type RoaringBitmap32Callback = (error: Error | null, bitmap: RoaringBitmap32 | undefined) => void;
export type RoaringBitmap32ArrayCallback = (error: Error | null, bitmap: RoaringBitmap32[] | undefined) => void;

export enum SerializationFormat64 {
  /** Standard 64-bit portable Roaring format (CRoaring / Rust RoaringTreemap / Java / Go compatible). */
  portable = "portable",
  /** Plain little-endian binary array of 64-bit unsigned integers (8 bytes per value). */
  biguint64_array = "biguint64_array",
  /** Comma-separated decimal values in one line without spaces. */
  comma_separated_values = "comma_separated_values",
  /** Tab-separated decimal values in one line. */
  tab_separated_values = "tab_separated_values",
  /** Newline-separated decimal values with a trailing newline (empty bitmap writes `"\n"`). */
  newline_separated_values = "newline_separated_values",
  /** JSON array of decimal values (`"[1,2,3]"`). */
  json_array = "json_array",
}

export enum DeserializationFormat64 {
  portable = "portable",
  biguint64_array = "biguint64_array",
  comma_separated_values = "comma_separated_values",
  tab_separated_values = "tab_separated_values",
  newline_separated_values = "newline_separated_values",
  json_array = "json_array",
}

export enum FileSerializationFormat64 {
  portable = "portable",
  biguint64_array = "biguint64_array",
  comma_separated_values = "comma_separated_values",
  tab_separated_values = "tab_separated_values",
  newline_separated_values = "newline_separated_values",
  json_array = "json_array",
}

export enum FileDeserializationFormat64 {
  portable = "portable",
  biguint64_array = "biguint64_array",
  comma_separated_values = "comma_separated_values",
  tab_separated_values = "tab_separated_values",
  newline_separated_values = "newline_separated_values",
  json_array = "json_array",
}

export type SerializationFormat64Type =
  | SerializationFormat64
  | "portable"
  | "biguint64_array"
  | "comma_separated_values"
  | "tab_separated_values"
  | "newline_separated_values"
  | "json_array"
  | true;

export type DeserializationFormat64Type =
  | DeserializationFormat64
  | SerializationFormat64Type;

export type FileSerializationFormat64Type =
  | FileSerializationFormat64
  | SerializationFormat64Type;

export type FileDeserializationFormat64Type =
  | FileDeserializationFormat64
  | DeserializationFormat64Type;

export type RoaringBitmap64OutputBuffer = BigUint64Array | BigInt64Array | ArrayBuffer | SharedArrayBuffer;

export type RoaringBitmap64Input =
  | Iterable<bigint>
  | ArrayLike<bigint>
  | BigUint64Array
  | BigInt64Array
  | ArrayBuffer
  | SharedArrayBuffer;

export interface ReadonlyRoaringBitmap64 {
  /** Number of items in the set (cardinality, `0n..=2n ** 64n`). */
  readonly size: bigint;

  /** `true` if the bitmap is empty (`size === 0n`). */
  readonly isEmpty: boolean;

  /** `true` if the bitmap is frozen (readonly) and cannot be mutated. */
  readonly isFrozen: boolean;

  /** Returns a new forward iterator yielding all values in ascending order. */
  [Symbol.iterator](): RoaringBitmap64Iterator;

  /** Returns a new forward iterator yielding all values in ascending order. */
  iterator(): RoaringBitmap64Iterator;

  /** Returns a new reverse iterator yielding all values in descending order. */
  reverseIterator(): RoaringBitmap64ReverseIterator;

  /** Returns a new forward iterator yielding all values in ascending order. */
  keys(): RoaringBitmap64Iterator;

  /** Returns a new forward iterator yielding all values in ascending order. */
  values(): RoaringBitmap64Iterator;

  /** Returns a generator yielding `[value, value]` pairs in ascending order. */
  entries(): ReturnType<Set<bigint>["entries"]>;

  /** Executes a callback for each value in ascending order. Returns `this`. */
  forEach<This = unknown>(
    callbackfn: (this: This, value: bigint, index: number, set: this) => void,
    thisArg?: This,
  ): this;

  /** Tests whether at least one element satisfies the predicate. */
  some(callbackfn: (value: bigint, index: number, set: this) => unknown, thisArg?: unknown): boolean;

  /** Tests whether all elements satisfy the predicate. */
  every(callbackfn: (value: bigint, index: number, set: this) => unknown, thisArg?: unknown): boolean;

  /** Reduces elements from left to right. `initialValue` defaults to `0n` when omitted or `undefined`. */
  reduce(callbackfn: (previousValue: bigint, currentValue: bigint, currentIndex: number, set: this) => bigint): bigint;
  reduce(
    callbackfn: (previousValue: bigint, currentValue: bigint, currentIndex: number, set: this) => bigint,
    initialValue: bigint | undefined,
  ): bigint;
  reduce<U>(
    callbackfn: (previousValue: U, currentValue: bigint, currentIndex: number, set: this) => U,
    initialValue: U,
  ): U;

  /** Reduces elements from right to left. `initialValue` defaults to `0n` when omitted or `undefined`. */
  reduceRight(
    callbackfn: (previousValue: bigint, currentValue: bigint, currentIndex: number, set: this) => bigint,
  ): bigint;
  reduceRight(
    callbackfn: (previousValue: bigint, currentValue: bigint, currentIndex: number, set: this) => bigint,
    initialValue: bigint | undefined,
  ): bigint;
  reduceRight<U>(
    callbackfn: (previousValue: U, currentValue: bigint, currentIndex: number, set: this) => U,
    initialValue: U,
  ): U;

  /** Returns the first element satisfying `predicate`, or `undefined`. */
  find(predicate: (value: bigint, index: number, set: this) => unknown, thisArg?: unknown): bigint | undefined;

  /** Returns the 0-based index of the first element satisfying `predicate`, or `-1`. */
  findIndex(predicate: (value: bigint, index: number, set: this) => unknown, thisArg?: unknown): number;

  /** Maps each element into a new array (or appends into `output` if provided). */
  map<U, This = unknown>(
    callbackfn: (this: This, value: bigint, index: number, set: this) => U,
    thisArg?: This,
    output?: U[],
  ): U[];

  /** Collects elements matching `predicate` into a new array (or pushes into `output`). */
  filter(
    predicate: (value: bigint, index: number, set: this) => unknown,
    thisArg?: unknown,
    output?: bigint[],
  ): bigint[];

  /** Returns a new array containing all elements sorted numerically or by `cmp`. */
  toSorted(cmp?: (a: bigint, b: bigint) => number): bigint[];

  /**
   * Returns elements in descending order, optionally paginated via `limit` and `skipFromEnd`,
   * or written into an existing `output` array starting at `offset`.
   */
  toReversed(): bigint[];
  toReversed(limit: number | bigint, skipFromEnd?: number | bigint): bigint[];
  toReversed(
    output: bigint[],
    limit?: number | bigint,
    offset?: number | bigint,
    skipFromEnd?: number | bigint,
  ): bigint[];

  /** Returns the minimum element in the set, or `0xFFFFFFFFFFFFFFFFn` (`18446744073709551615n`) if empty. */
  minimum(): bigint;

  /** Returns the maximum element in the set, or `0n` if empty. */
  maximum(): bigint;

  /** Returns the element at 0-based `index` (supporting negative indices from the end), or `undefined`. */
  at(index: bigint | number): bigint | undefined;

  /** Checks whether unsigned 64-bit `bigint` `value` exists in the set (strict uint64 BigInt check). */
  has(value: unknown): boolean;

  /** Alias of `has(value)`. */
  contains(value: unknown): boolean;

  /** Alias of `has(value)`. */
  includes(value: unknown): boolean;

  /** Returns the 0-based `bigint` index of `value` at or after `fromIndex`, or `-1n` if not found. */
  indexOf(value: unknown, fromIndex?: bigint | number): bigint;

  /** Returns the 0-based `bigint` index of `value` at or before `fromIndex`, or `-1n` if not found. */
  lastIndexOf(value: unknown, fromIndex?: bigint | number): bigint;

  /** Checks whether every integer in half-open `[rangeStart, rangeEnd)` is present. */
  hasRange(rangeStart: bigint, rangeEnd: bigint): boolean;

  /** Alias of `hasRange(rangeStart, rangeEnd)`. */
  containsRange(rangeStart: bigint, rangeEnd: bigint): boolean;

  /** Returns the number of elements in half-open `[rangeStart, rangeEnd)`. */
  rangeCardinality(rangeStart: bigint | undefined, rangeEnd?: bigint | undefined): bigint;

  /** Returns `true` if `this` is a subset of (or equal to) `other`. Returns `false` if `other` is not a bitmap. */
  isSubset(other: ReadonlyRoaringBitmap64): boolean;

  /** Returns `true` if `this` is a superset of (or equal to) `other`. Returns `false` if `other` is not a bitmap. */
  isSuperset(other: ReadonlyRoaringBitmap64): boolean;

  /** Returns `true` if `this` is a strict subset of `other`. */
  isStrictSubset(other: ReadonlyRoaringBitmap64): boolean;

  /** Returns `true` if `this` is a strict superset of `other`. */
  isStrictSuperset(other: ReadonlyRoaringBitmap64): boolean;

  /** Returns `true` if `this` and `other` contain the exact same elements. */
  isEqual(other: ReadonlyRoaringBitmap64): boolean;

  /** Returns `true` if `this` and `other` share at least one element. */
  intersects(other: ReadonlyRoaringBitmap64): boolean;

  /** Checks whether this bitmap intersects the range `[rangeStart, rangeEnd)`. */
  intersectsWithRange(rangeStart: bigint | undefined, rangeEnd?: bigint | undefined): boolean;

  /** Returns `|this ∩ other|`, or `-1n` if `other` is not a bitmap. */
  andCardinality(other: ReadonlyRoaringBitmap64): bigint;

  /** Returns `|this ∪ other|`, or `-1n` if `other` is not a bitmap. */
  orCardinality(other: ReadonlyRoaringBitmap64): bigint;

  /** Returns `|this \ other|`, or `-1n` if `other` is not a bitmap. */
  andNotCardinality(other: ReadonlyRoaringBitmap64): bigint;

  /** Returns `|this △ other|`, or `-1n` if `other` is not a bitmap. */
  xorCardinality(other: ReadonlyRoaringBitmap64): bigint;

  /** Returns `|this ∩ other| / |this ∪ other|`, `NaN` if both are empty, or `-1` if `other` is not a bitmap. */
  jaccardIndex(other: ReadonlyRoaringBitmap64): number;

  /** Returns the number of elements `<= maxValue` (strict uint64 BigInt check). */
  rank(maxValue: bigint): bigint;

  /** Returns the 0-based `rank`-th smallest element, or `undefined` if `rank >= size` or invalid. */
  select(rank: bigint | number): bigint | undefined;

  /** Copies all values into a new `BigUint64Array`. */
  toBigUint64Array(): BigUint64Array;
  /** Copies up to `maxSize` values into a new `BigUint64Array`. */
  toBigUint64Array(maxSize: number | bigint): BigUint64Array;
  /** Copies values into `output` (truncated to `output` capacity) and returns a `BigUint64Array` view of written length. */
  toBigUint64Array(output: RoaringBitmap64OutputBuffer): BigUint64Array;

  /** Asynchronously copies all values into a new `BigUint64Array`. */
  toBigUint64ArrayAsync(): Promise<BigUint64Array>;
  /** Asynchronously copies up to `maxSize` values into a new `BigUint64Array`. */
  toBigUint64ArrayAsync(maxSize: number | bigint): Promise<BigUint64Array>;
  /** Asynchronously copies values into `output` and returns a `BigUint64Array` view of written length. */
  toBigUint64ArrayAsync(output: RoaringBitmap64OutputBuffer): Promise<BigUint64Array>;

  /** Paginated extraction by 0-based rank `offset` and count `limit` into a `BigUint64Array`. */
  rangeBigUint64Array(
    output: RoaringBitmap64OutputBuffer,
    offset?: bigint | number | undefined,
    limit?: bigint | number | undefined,
  ): BigUint64Array;
  rangeBigUint64Array(offset: bigint | number, limit: bigint | number): BigUint64Array;
  rangeBigUint64Array(
    offset: bigint | number,
    limit: bigint | number,
    output: RoaringBitmap64OutputBuffer,
  ): BigUint64Array;
  rangeBigUint64Array(offset: bigint | number, output: RoaringBitmap64OutputBuffer): BigUint64Array;

  /** Returns a new JS array containing up to `maxLength` `bigint` elements in ascending order. */
  toArray(maxLength?: number | bigint | undefined): bigint[];
  /** Writes up to `maxLength` `bigint` elements into `output` starting at `offset` (default: append). */
  toArray<TOutput extends bigint[]>(output: TOutput, maxLength?: number | bigint, offset?: number): TOutput;

  /** Returns a new `Set<bigint>` containing up to `maxLength` elements. */
  toSet(maxLength?: number | bigint | undefined): Set<bigint>;
  /** Adds up to `maxLength` elements into `output` and returns `output`. */
  toSet(output: Set<bigint>, maxLength?: number | bigint | undefined): Set<bigint>;

  /** Returns decimal string representations of all elements for `JSON.stringify`. */
  toJSON(): string[];

  /** Returns the serialized byte size for `format` (default `"portable"`). */
  getSerializationSizeInBytes(format?: SerializationFormat64Type): number;

  /** Serializes the bitmap into a new `Buffer` (or `Uint8Array` in browsers). Defaults to `"portable"`. */
  serialize(format?: SerializationFormat64Type, _output?: undefined): Buffer;
  /** Serializes the bitmap into `output` and returns a `Buffer` view of exact serialized length. */
  serialize(format: SerializationFormat64Type | undefined, output: SerializeOutputBuffer): Buffer;
  /** Serializes the bitmap into `output` (swapped argument order or default `"portable"`). */
  serialize(output: SerializeOutputBuffer, format?: SerializationFormat64Type): Buffer;

  /** Asynchronously serializes the bitmap into a new `Buffer`. Defaults to `"portable"`. */
  serializeAsync(format?: SerializationFormat64Type, _output?: undefined): Promise<Buffer>;
  /** Asynchronously serializes the bitmap into `output`. */
  serializeAsync(format: SerializationFormat64Type | undefined, output: SerializeOutputBuffer): Promise<Buffer>;
  /** Asynchronously serializes the bitmap into `output` (swapped argument order). */
  serializeAsync(output: SerializeOutputBuffer, format?: SerializationFormat64Type): Promise<Buffer>;

  /** Asynchronously serializes the bitmap to a file (Node.js/Bun/Deno). Defaults to `"portable"`. */
  serializeFileAsync(filePath: string, format?: FileSerializationFormat64Type): Promise<void>;

  /** Returns a new mutable copy of this bitmap. */
  clone(): RoaringBitmap64;

  /** Returns a cached live readonly view over this bitmap (or `this` if permanently frozen). */
  asReadonlyView(): ReadonlyRoaringBitmap64;

  /** Always returns `"RoaringBitmap64"`. */
  toString(): string;

  /** Returns a human-readable string like `"[1,2,3]"`, truncated near `maxLength` (default 32000). */
  contentToString(maxLength?: number): string;

  /** Joins all decimal element strings using `separator` (default `","`). */
  join(separator?: string): string;

  /** Returns detailed container and memory statistics for this bitmap. */
  statistics(): RoaringBitmap64Statistics;

  union(other: ReadonlyRoaringBitmap64): RoaringBitmap64;
  union<U>(other: ReadonlySetLike<U>): Set<bigint | U>;
  union<U>(other: ReadonlySetLike<U> | ReadonlyRoaringBitmap64): Set<bigint | U> | RoaringBitmap64;

  intersection(other: ReadonlyRoaringBitmap64): RoaringBitmap64;
  intersection<U>(other: ReadonlySetLike<U>): Set<bigint & U>;
  intersection<U>(other: ReadonlySetLike<U> | ReadonlyRoaringBitmap64): Set<bigint & U> | RoaringBitmap64;

  difference(other: ReadonlyRoaringBitmap64): RoaringBitmap64;
  difference<U>(other: ReadonlySetLike<U>): Set<bigint>;
  difference<U>(other: ReadonlySetLike<U> | ReadonlyRoaringBitmap64): Set<bigint> | RoaringBitmap64;

  symmetricDifference(other: ReadonlyRoaringBitmap64): RoaringBitmap64;
  symmetricDifference<U>(other: ReadonlySetLike<U>): Set<bigint | U>;
  symmetricDifference<U>(other: ReadonlySetLike<U> | ReadonlyRoaringBitmap64): Set<bigint | U> | RoaringBitmap64;

  isSubsetOf(other: ReadonlySetLike<unknown> | ReadonlyRoaringBitmap64): boolean;
  isSupersetOf(other: ReadonlySetLike<unknown> | ReadonlyRoaringBitmap64): boolean;
  isDisjointFrom(other: ReadonlySetLike<unknown> | ReadonlyRoaringBitmap64): boolean;
}

export interface RoaringBitmap64 extends ReadonlyRoaringBitmap64 {
  readonly PackageVersion: string;

  [Symbol.iterator](): RoaringBitmap64Iterator;

  /** Removes all values from the set. Returns `true` if the bitmap was non-empty. */
  clear(): boolean;

  /** Releases bitmap resources (equivalent to `clear()`). */
  dispose(): void;

  [Symbol.dispose](): void;

  /** Overwrites this bitmap's contents from another bitmap, BigUint64Array, buffer, or iterable of bigints. */
  copyFrom(values: RoaringBitmap64Input | null | undefined): this;

  /** Adds one or more unsigned 64-bit bigints (`0n..=2n**64n-1n`) to the set. Returns `this`. */
  add(...values: bigint[]): this;

  /** Adds values and returns `true` if at least one value was newly inserted. */
  tryAdd(...values: bigint[]): boolean;

  /** Bulk-adds values from a bitmap, BigUint64Array, buffer, or iterable of bigints. Returns `this`. */
  addMany(values: RoaringBitmap64Input | null | undefined): this;

  /** Removes one or more values. Returns `true` if at least one value was removed. */
  delete(...values: bigint[]): boolean;

  /** Alias of `delete(...values)`. */
  remove(...values: bigint[]): boolean;

  /** Removes and returns the maximum element, or `undefined` if empty. */
  pop(): bigint | undefined;

  /** Removes and returns the minimum element, or `undefined` if empty. */
  shift(): bigint | undefined;

  /** Bulk-removes values from a bitmap, BigUint64Array, or iterable of bigints. Returns `this`. */
  removeMany(values: Iterable<bigint> | ArrayLike<bigint> | BigUint64Array | BigInt64Array): this;

  /** Flips all bits in half-open `[rangeStart, rangeEnd)` in place. Returns `this`. */
  flipRange(rangeStart: bigint | undefined, rangeEnd?: bigint | undefined): this;

  /** Adds all values in half-open `[rangeStart, rangeEnd)` in place. Returns `this`. */
  addRange(rangeStart: bigint | undefined, rangeEnd?: bigint | undefined): this;

  /** Removes all values in half-open `[rangeStart, rangeEnd)` in place. Returns `this`. */
  removeRange(rangeStart: bigint | undefined, rangeEnd?: bigint | undefined): this;

  /** In-place union (`this = this ∪ values`). Returns `this`. */
  orInPlace(values: RoaringBitmap64Input | null | undefined): this;

  /** In-place difference (`this = this \ values`). Returns `this`. */
  andNotInPlace(values: Iterable<bigint> | ArrayLike<bigint> | BigUint64Array | BigInt64Array): this;

  /** In-place intersection (`this = this ∩ values`). Returns `this`. */
  andInPlace(values: RoaringBitmap64Input | null | undefined): this;

  /** In-place symmetric difference (`this = this △ values`). Returns `this`. */
  xorInPlace(values: RoaringBitmap64Input | null | undefined): this;

  /** Converts all run containers back to array/bitset containers. Returns `true` if any changed. */
  removeRunCompression(): boolean;

  /** Optimizes containers using run-length encoding where beneficial. Returns `true` if any run container exists. */
  runOptimize(): boolean;

  /** Reallocates internal storage to minimize memory footprint. Returns bytes saved. */
  shrinkToFit(): number;

  /** Soft-freezes this bitmap so mutating calls throw. Idempotent. Returns `this`. */
  freeze(): this;

  /** Returns a cached live readonly view over this bitmap. */
  asReadonlyView(): ReadonlyRoaringBitmap64;

  /** Deserializes `serialized` into this bitmap in place. Defaults to `"portable"`. */
  deserialize(serialized: DeserializeInputBuffer | string | null | undefined, format?: DeserializationFormat64Type): this;
  /** Deserializes `serialized` into this bitmap in place (swapped argument order). */
  deserialize(format: DeserializationFormat64Type, serialized: DeserializeInputBuffer | string | null | undefined): this;
}

/**
 * 64-bit Roaring bitmap (RoaringTreemap architecture) storing sorted unsigned 64-bit `bigint` values (`0n..=18446744073709551615n`).
 */
export class RoaringBitmap64 {
  static readonly default: typeof RoaringBitmap64;
  static readonly RoaringBitmap64: typeof RoaringBitmap64;

  static readonly RoaringBitmap64Iterator: typeof RoaringBitmap64Iterator;
  static readonly RoaringBitmap64ReverseIterator: typeof RoaringBitmap64ReverseIterator;

  static readonly SerializationFormat: typeof SerializationFormat64;
  static readonly DeserializationFormat: typeof DeserializationFormat64;
  static readonly FileSerializationFormat: typeof FileSerializationFormat64;
  static readonly FileDeserializationFormat: typeof FileDeserializationFormat64;

  static getRoaringUsedMemory(): number;
  static getInstancesCount(): number;

  static readonly CRoaringVersion: string;
  static readonly PackageVersion: string;

  /** Creates an empty 64-bit bitmap with optional initial capacity hint. */
  constructor(capacity?: number | null | undefined);
  /** Creates a 64-bit bitmap populated from another bitmap, BigUint64Array, buffer, or iterable of bigints. */
  constructor(values: RoaringBitmap64Input);
  /** Creates a live hard-frozen readonly view when `mode === "readonly"`. */
  constructor(roaringBitmap64: ReadonlyRoaringBitmap64, mode: "readonly");

  static from(values?: RoaringBitmap64Input | number | null | undefined): RoaringBitmap64;

  static of(...values: bigint[]): RoaringBitmap64;

  static fromRange(
    rangeStart?: bigint | undefined,
    rangeEnd?: bigint | undefined,
    step?: bigint | number | undefined,
  ): RoaringBitmap64;

  static fromArrayAsync(values?: RoaringBitmap64Input | null | undefined): Promise<RoaringBitmap64>;
  static fromArrayAsync(callback: RoaringBitmap64Callback): void;
  static fromArrayAsync(values: RoaringBitmap64Input | null | undefined, callback: RoaringBitmap64Callback): void;

  static deserialize(
    serialized: DeserializeInputBuffer | string | null | undefined,
    format?: DeserializationFormat64Type,
  ): RoaringBitmap64;
  static deserialize(
    format: DeserializationFormat64Type,
    serialized: DeserializeInputBuffer | string | null | undefined,
  ): RoaringBitmap64;

  static deserializeAsync(
    serialized: DeserializeInputBuffer | string | null | undefined,
    format?: DeserializationFormat64Type,
  ): Promise<RoaringBitmap64>;
  static deserializeAsync(
    format: DeserializationFormat64Type,
    serialized: DeserializeInputBuffer | string | null | undefined,
  ): Promise<RoaringBitmap64>;
  static deserializeAsync(
    serialized: DeserializeInputBuffer | string | null | undefined,
    format: DeserializationFormat64Type,
    callback: RoaringBitmap64Callback,
  ): void;
  static deserializeAsync(
    format: DeserializationFormat64Type,
    serialized: DeserializeInputBuffer | string | null | undefined,
    callback: RoaringBitmap64Callback,
  ): void;
  static deserializeAsync(
    serialized: DeserializeInputBuffer | string | null | undefined,
    callback: RoaringBitmap64Callback,
  ): void;

  static deserializeFile(filePath: string, format?: FileDeserializationFormat64Type): RoaringBitmap64;

  static deserializeFileAsync(filePath: string, format?: FileDeserializationFormat64Type): Promise<RoaringBitmap64>;
  static deserializeFileAsync(filePath: string, callback: RoaringBitmap64Callback): void;
  static deserializeFileAsync(
    filePath: string,
    format: FileDeserializationFormat64Type,
    callback: RoaringBitmap64Callback,
  ): void;

  static deserializeParallelAsync(
    serialized: readonly (DeserializeInputBuffer | string | null | undefined)[],
    format?: DeserializationFormat64Type,
  ): Promise<RoaringBitmap64[]>;
  static deserializeParallelAsync(
    serialized: readonly (DeserializeInputBuffer | string | null | undefined)[],
    callback: RoaringBitmap64ArrayCallback,
  ): void;
  static deserializeParallelAsync(
    serialized: readonly (DeserializeInputBuffer | string | null | undefined)[],
    format: DeserializationFormat64Type,
    callback: RoaringBitmap64ArrayCallback,
  ): void;

  static swap(a: RoaringBitmap64, b: RoaringBitmap64): void;
  static addOffset(input: ReadonlyRoaringBitmap64, offset: bigint): RoaringBitmap64;
  static and(a: ReadonlyRoaringBitmap64, b: ReadonlyRoaringBitmap64): RoaringBitmap64;
  static or(a: ReadonlyRoaringBitmap64, b: ReadonlyRoaringBitmap64): RoaringBitmap64;
  static xor(a: ReadonlyRoaringBitmap64, b: ReadonlyRoaringBitmap64): RoaringBitmap64;
  static andNot(a: ReadonlyRoaringBitmap64, b: ReadonlyRoaringBitmap64): RoaringBitmap64;
  static orMany(bitmaps: readonly ReadonlyRoaringBitmap64[]): RoaringBitmap64;
  static orMany(...bitmaps: readonly ReadonlyRoaringBitmap64[]): RoaringBitmap64;
  static xorMany(bitmaps: readonly ReadonlyRoaringBitmap64[]): RoaringBitmap64;
  static xorMany(...bitmaps: readonly ReadonlyRoaringBitmap64[]): RoaringBitmap64;
}

/**
 * Forward iterator for `RoaringBitmap64`.
 */
export class RoaringBitmap64Iterator implements IterableIterator<bigint> {
  static readonly default: typeof RoaringBitmap64Iterator;

  constructor(roaringBitmap64?: ReadonlyRoaringBitmap64 | null | undefined, bufferSize?: number);
  constructor(roaringBitmap64: ReadonlyRoaringBitmap64 | null | undefined, buffer: BigUint64Array);

  [Symbol.iterator](): this;
  next(): IteratorResult<bigint>;
  return(value?: bigint): IteratorResult<bigint>;
  dispose(value?: bigint): IteratorResult<bigint>;
  [Symbol.dispose](): IteratorResult<bigint>;
}

/**
 * Reverse iterator for `RoaringBitmap64`.
 */
export class RoaringBitmap64ReverseIterator implements IterableIterator<bigint> {
  static readonly default: typeof RoaringBitmap64ReverseIterator;

  constructor(roaringBitmap64?: ReadonlyRoaringBitmap64 | null | undefined, bufferSize?: number);
  constructor(roaringBitmap64: ReadonlyRoaringBitmap64 | null | undefined, buffer: BigUint64Array);

  [Symbol.iterator](): this;
  next(): IteratorResult<bigint>;
  return(value?: bigint): IteratorResult<bigint>;
  dispose(value?: bigint): IteratorResult<bigint>;
  [Symbol.dispose](): IteratorResult<bigint>;
}

/**
 * Object returned by `RoaringBitmap64.prototype.statistics()`.
 */
export interface RoaringBitmap64Statistics {
  highKeys: number;
  containers: number;
  arrayContainers: number;
  runContainers: number;
  bitsetContainers: number;
  valuesInArrayContainers: bigint;
  valuesInRunContainers: bigint;
  valuesInBitsetContainers: bigint;
  bytesInArrayContainers: number;
  bytesInRunContainers: number;
  bytesInBitsetContainers: number;
  maxValue: bigint;
  minValue: bigint;
  size: bigint;
  isFrozen: boolean;
}

export type RoaringBitmap64Callback = (error: Error | null, bitmap: RoaringBitmap64 | undefined) => void;
export type RoaringBitmap64ArrayCallback = (error: Error | null, bitmap: RoaringBitmap64[] | undefined) => void;

export interface RoaringModule {
  readonly init: typeof init;
  readonly isInitialized: typeof isInitialized;
  readonly RoaringBitmap32: typeof RoaringBitmap32;
  readonly RoaringBitmap32Iterator: typeof RoaringBitmap32Iterator;
  readonly RoaringBitmap32ReverseIterator: typeof RoaringBitmap32ReverseIterator;
  readonly RoaringBitmap64: typeof RoaringBitmap64;
  readonly RoaringBitmap64Iterator: typeof RoaringBitmap64Iterator;
  readonly RoaringBitmap64ReverseIterator: typeof RoaringBitmap64ReverseIterator;
  readonly SerializationFormat: typeof SerializationFormat;
  readonly FileSerializationFormat: typeof FileSerializationFormat;
  readonly DeserializationFormat: typeof DeserializationFormat;
  readonly FileDeserializationFormat: typeof FileDeserializationFormat;
  readonly FrozenViewFormat: typeof FrozenViewFormat;
  readonly SerializationFormat64: typeof SerializationFormat64;
  readonly DeserializationFormat64: typeof DeserializationFormat64;
  readonly FileSerializationFormat64: typeof FileSerializationFormat64;
  readonly FileDeserializationFormat64: typeof FileDeserializationFormat64;
  readonly CRoaringVersion: string;
  readonly PackageVersion: string;
  readonly getRoaringUsedMemory: typeof getRoaringUsedMemory;
  readonly bufferAlignedAlloc: typeof bufferAlignedAlloc;
  readonly bufferAlignedAllocUnsafe: typeof bufferAlignedAllocUnsafe;
  readonly bufferAlignedAllocShared: typeof bufferAlignedAllocShared;
  readonly bufferAlignedAllocSharedUnsafe: typeof bufferAlignedAllocSharedUnsafe;
  readonly isBufferAligned: typeof isBufferAligned;
  readonly ensureBufferAligned: typeof ensureBufferAligned;
  readonly asBuffer: typeof asBuffer;
  readonly default: RoaringModule;
}

declare const roaring: RoaringModule;
export default roaring;

declare interface Buffer extends Uint8Array {}
