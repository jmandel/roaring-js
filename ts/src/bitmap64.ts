/**
 * 100% Pure TypeScript `RoaringBitmap64`, `RoaringBitmap64Iterator`, and
 * `RoaringBitmap64ReverseIterator` (RoaringTreemap architecture over pure-TS `RoaringBitmap32`).
 *
 * - Sorted parallel arrays `cell.keys: number[]` (strictly increasing uint32 high words `0..=0xFFFFFFFF`)
 *   and `cell.chunks: RoaringBitmap32Instance[]` (every chunk strictly non-empty).
 * - Strict `BigInt` domain `[0n, 18446744073709551615n]` (`0n..=0xFFFFFFFFFFFFFFFFn`).
 * - Portable 64-bit wire format compatible with CRoaring / Rust `roaring::RoaringTreemap` / Java / Go.
 * - Strict erasable TypeScript syntax (runs natively in Node 24+, Bun, Deno, and browsers).
 */

import {
  BITSET_BYTES,
  MAX_ARRAY_CARD,
  NO_OFFSET_THRESHOLD,
  SERIAL_COOKIE,
  SERIAL_COOKIE_NO_RUN,
  UINT32_MAX,
  UINT32_RANGE,
} from "./types.ts";
import {
  IS_LITTLE_ENDIAN,
  NodeBuffer,
  allocOutputBuffer,
  isArrayBuffer,
  isSharedArrayBuffer,
  isTextFormat,
  isValidSerializeOutputBuffer,
  toUint8Array,
  wrapOutputSlice,
} from "./formats.ts";
import { normalizeIteratorChunkLength } from "./iterators32.ts";
import { RoaringBitmap32 } from "./bitmap32.ts";
import type { RoaringBitmap32Instance } from "./bitmap32.ts";

const { defineProperty } = Reflect;

const MAX_U64 = 0xffffffffffffffffn;
const SPAN_U64 = 0x10000000000000000n;
const MASK_32 = 0xffffffffn;
const MAX_STRING_LEN = 536870880;
const MAX_TYPED_ARRAY_U64_LEN = 0x0fffffff; // 2 GiB / 8 bytes
const MAX_RANGE_CHUNKS = 65536;
const FROZEN_ERROR_MSG = "This bitmap is frozen and cannot be modified";

export const SerializationFormat64 = Object.freeze({
  portable: "portable",
  biguint64_array: "biguint64_array",
  comma_separated_values: "comma_separated_values",
  tab_separated_values: "tab_separated_values",
  newline_separated_values: "newline_separated_values",
  json_array: "json_array",
} as const);

export const DeserializationFormat64 = SerializationFormat64;
export const FileSerializationFormat64 = SerializationFormat64;
export const FileDeserializationFormat64 = SerializationFormat64;

export type SerializationFormat64Value =
  (typeof SerializationFormat64)[keyof typeof SerializationFormat64];

const SYM_CELL = Symbol("roaring64.cell");
const SYM_FROZEN = Symbol("roaring64.frozen");
const SYM_VIEW = Symbol("roaring64.readonlyView");

const _symbolDispose: symbol | undefined = (Symbol as unknown as { dispose?: symbol }).dispose;

export interface Bitmap64Statistics {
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
  minValue: bigint;
  maxValue: bigint;
  size: bigint;
  isFrozen: boolean;
}

interface Bitmap64Cell {
  keys: number[];
  chunks: RoaringBitmap32Instance[];
  size: bigint;
  version: number;
}

export interface RoaringBitmap64IteratorInstance extends IterableIterator<bigint> {
  next(): IteratorResult<bigint, undefined>;
  return(value?: unknown): IteratorResult<bigint, unknown>;
  dispose(value?: unknown): IteratorResult<bigint, unknown>;
  [Symbol.iterator](): RoaringBitmap64IteratorInstance;
}

export interface RoaringBitmap64IteratorConstructor {
  new (
    bitmap?: RoaringBitmap64Instance | null,
    buffer?: number | BigUint64Array,
  ): RoaringBitmap64IteratorInstance;
  (
    bitmap?: RoaringBitmap64Instance | null,
    buffer?: number | BigUint64Array,
  ): RoaringBitmap64IteratorInstance;
  readonly prototype: RoaringBitmap64IteratorInstance;
  readonly default: RoaringBitmap64IteratorConstructor;
}

export interface RoaringBitmap64Instance extends Iterable<bigint> {
  readonly size: bigint;
  readonly isEmpty: boolean;
  readonly isFrozen: boolean;
  readonly _version: number;
  [SYM_CELL]: Bitmap64Cell;
  [SYM_FROZEN]: number;
  [SYM_VIEW]: RoaringBitmap64Instance | null;

  _fillRangeU64(offset: bigint, limit: number, outView: BigUint64Array): number;
  _fillReversedU64(skipFromEnd: bigint, limit: number, outView: BigUint64Array): number;

  has(val: unknown): boolean;
  contains(val: unknown): boolean;
  includes(val: unknown): boolean;
  minimum(): bigint;
  maximum(): bigint;
  rank(val: unknown): bigint;
  select(rank: unknown): bigint | undefined;
  at(index?: unknown): bigint | undefined;
  indexOf(value: unknown, fromIndex?: unknown): bigint;
  lastIndexOf(value: unknown, fromIndex?: unknown): bigint;

  hasRange(min: unknown, max: unknown): boolean;
  containsRange(min: unknown, max: unknown): boolean;
  rangeCardinality(min?: unknown, max?: unknown): bigint;
  intersectsWithRange(min?: unknown, max?: unknown): boolean;

  add(...values: unknown[]): this;
  tryAdd(...values: unknown[]): boolean;
  delete(...values: unknown[]): boolean;
  remove(...values: unknown[]): boolean;
  addMany(values?: unknown): this;
  orInPlace(values?: unknown): this;
  removeMany(values?: unknown): this;
  andNotInPlace(values?: unknown): this;
  andInPlace(values?: unknown): this;
  xorInPlace(values?: unknown): this;
  copyFrom(values?: unknown): this;
  addRange(min?: unknown, max?: unknown): this;
  removeRange(min?: unknown, max?: unknown): this;
  flipRange(min?: unknown, max?: unknown): this;
  clear(): boolean;
  dispose(): void;
  pop(): bigint | undefined;
  shift(): bigint | undefined;

  runOptimize(): boolean;
  removeRunCompression(): boolean;
  shrinkToFit(): number;
  freeze(): this;
  asReadonlyView(): RoaringBitmap64Instance;
  clone(): RoaringBitmap64Instance;

  isEqual(other: unknown): boolean;
  isSubset(other: unknown): boolean;
  isStrictSubset(other: unknown): boolean;
  isSuperset(other: unknown): boolean;
  isStrictSuperset(other: unknown): boolean;
  intersects(other: unknown): boolean;
  andCardinality(other: unknown): bigint;
  orCardinality(other: unknown): bigint;
  andNotCardinality(other: unknown): bigint;
  xorCardinality(other: unknown): bigint;
  jaccardIndex(other: unknown): number;
  statistics(): Bitmap64Statistics;

  toBigUint64Array(outputOrMaxSize?: unknown): BigUint64Array;
  rangeBigUint64Array(arg0?: unknown, arg1?: unknown, arg2?: unknown): BigUint64Array;
  toArray(maxLengthOrOutput?: unknown, maxLength?: unknown, offset?: unknown): bigint[];
  toReversed(arg0?: unknown, arg1?: unknown, arg2?: unknown, arg3?: unknown): bigint[];
  toSet(maxLengthOrOutput?: unknown, maxLength?: unknown): Set<bigint>;
  toSorted(cmp?: (a: bigint, b: bigint) => number): bigint[];
  toJSON(): string[];
  toString(): string;
  contentToString(maxLength?: unknown): string;
  join(separator?: unknown): string;

  getSerializationSizeInBytes(format?: unknown): number;
  serialize(arg1?: unknown, arg2?: unknown): Uint8Array;
  deserialize(arg1?: unknown, arg2?: unknown): this;
  serializeAsync(arg1?: unknown, arg2?: unknown): Promise<Uint8Array>;
  serializeFileAsync(filePath: unknown, format?: unknown): Promise<this>;
  toBigUint64ArrayAsync(outputOrMaxSize?: unknown): Promise<BigUint64Array>;

  [Symbol.iterator](): RoaringBitmap64IteratorInstance;
  iterator(): RoaringBitmap64IteratorInstance;
  keys(): RoaringBitmap64IteratorInstance;
  values(): RoaringBitmap64IteratorInstance;
  reverseIterator(): RoaringBitmap64IteratorInstance;
  entries(): Generator<[bigint, bigint], void, undefined>;

  forEach(fn: (v: bigint, i: number, bm: this) => void, thisArg?: unknown): this;
  map<T>(fn: (v: bigint, i: number, bm: this) => T, thisArg?: unknown, output?: T[]): T[];
  filter(
    fn: (v: bigint, i: number, bm: this) => unknown,
    thisArg?: unknown,
    output?: bigint[],
  ): bigint[];
  every(fn: (v: bigint, i: number, bm: this) => unknown, thisArg?: unknown): boolean;
  some(fn: (v: bigint, i: number, bm: this) => unknown, thisArg?: unknown): boolean;
  find(fn: (v: bigint, i: number, bm: this) => unknown, thisArg?: unknown): bigint | undefined;
  findIndex(fn: (v: bigint, i: number, bm: this) => unknown, thisArg?: unknown): number;
  reduce<T = bigint>(fn: (acc: T, v: bigint, i: number, bm: this) => T, initialValue?: T): T;
  reduceRight<T = bigint>(fn: (acc: T, v: bigint, i: number, bm: this) => T, initialValue?: T): T;

  union(other?: unknown): RoaringBitmap64Instance | Set<bigint>;
  intersection(other?: unknown): RoaringBitmap64Instance | Set<bigint>;
  difference(other?: unknown): RoaringBitmap64Instance | Set<bigint>;
  symmetricDifference(other?: unknown): RoaringBitmap64Instance | Set<bigint>;
  isSupersetOf(other?: unknown): boolean;
  isSubsetOf(other?: unknown): boolean;
  isDisjointFrom(other?: unknown): boolean;
}

export interface RoaringBitmap64Constructor {
  new (arg0?: unknown, arg1?: unknown): RoaringBitmap64Instance;
  (arg0?: unknown, arg1?: unknown): RoaringBitmap64Instance;
  readonly prototype: RoaringBitmap64Instance;
  from: RoaringBitmap64Constructor;
  of(...values: unknown[]): RoaringBitmap64Instance;
  fromRange(start?: unknown, end?: unknown, step?: unknown): RoaringBitmap64Instance;
  addOffset(bitmap: unknown, offset: unknown): RoaringBitmap64Instance;
  and(a: unknown, b: unknown): RoaringBitmap64Instance;
  or(a: unknown, b: unknown): RoaringBitmap64Instance;
  andNot(a: unknown, b: unknown): RoaringBitmap64Instance;
  xor(a: unknown, b: unknown): RoaringBitmap64Instance;
  orMany(...args: unknown[]): RoaringBitmap64Instance;
  xorMany(...args: unknown[]): RoaringBitmap64Instance;
  swap(a: unknown, b: unknown): void;
  deserialize(arg1?: unknown, arg2?: unknown): RoaringBitmap64Instance;
  deserializeAsync(
    arg1?: unknown,
    arg2?: unknown,
    cb?: unknown,
  ): Promise<RoaringBitmap64Instance> | undefined;
  deserializeFile(filePath: unknown, format?: unknown): RoaringBitmap64Instance;
  deserializeFileAsync(
    filePath: unknown,
    format?: unknown,
    cb?: unknown,
  ): Promise<RoaringBitmap64Instance> | undefined;
  deserializeParallelAsync(
    buffers: unknown,
    format?: unknown,
    cb?: unknown,
  ): Promise<RoaringBitmap64Instance[]> | undefined;
  fromArrayAsync(
    values?: unknown,
    cb?: unknown,
  ): Promise<RoaringBitmap64Instance> | undefined;
  getInstancesCount(): number;
  getRoaringUsedMemory?: () => number;
}

// ============================================================================
// Buffered 64-bit Iterators
// ============================================================================

class RoaringBitmap64IteratorResult {
  value: bigint | undefined;
  done: boolean;

  constructor() {
    this.value = undefined;
    this.done = true;
  }
}

const _iter64PoolMax = 32;
const _iter64PoolDefaultLen = 2048;
const _iter64Pool: Array<BigUint64Array | undefined> = new Array(_iter64PoolMax);
let _iter64PoolLen = 0;

function acquireIteratorBuffer64(length: number): BigUint64Array {
  if (length === _iter64PoolDefaultLen && _iter64PoolLen > 0) {
    const buf = _iter64Pool[--_iter64PoolLen]!;
    _iter64Pool[_iter64PoolLen] = undefined;
    return buf;
  }
  return new BigUint64Array(length);
}

function releaseIteratorBuffer64(buffer: BigUint64Array): void {
  if (_iter64PoolLen < _iter64PoolMax) {
    _iter64Pool[_iter64PoolLen++] = buffer;
  }
}

interface IteratorChunkReader64 {
  n?: number;
  fill(): number;
  close?(): void;
}

// ============================================================================
// Instance tracking & cell helpers
// ============================================================================

let _instancesCount = 0;

function createCell(
  keys: number[],
  chunks: RoaringBitmap32Instance[],
  size = -1n,
): Bitmap64Cell {
  return {
    keys,
    chunks,
    size,
    version: 0,
  };
}

function cellSize(cell: Bitmap64Cell): bigint {
  if (cell.size >= 0n) return cell.size;
  const chunks = cell.chunks;
  let total = 0n;
  for (let i = 0; i < chunks.length; i++) {
    total += BigInt(chunks[i].size);
  }
  cell.size = total;
  return total;
}

const DESC_SIZE: PropertyDescriptor = {
  get(this: RoaringBitmap64Instance) {
    return cellSize(this[SYM_CELL]);
  },
  enumerable: true,
  configurable: true,
};

const DESC_IS_EMPTY: PropertyDescriptor = {
  get(this: RoaringBitmap64Instance) {
    return this[SYM_CELL].chunks.length === 0;
  },
  enumerable: true,
  configurable: true,
};

const DESC_IS_FROZEN: PropertyDescriptor = {
  get(this: RoaringBitmap64Instance) {
    return this[SYM_FROZEN] !== 0;
  },
  enumerable: true,
  configurable: true,
};

function checkNotFrozen(bm: RoaringBitmap64Instance): void {
  if (bm[SYM_FROZEN] !== 0) {
    throw new Error(FROZEN_ERROR_MSG);
  }
}

function checkNotFrozenHard(bm: RoaringBitmap64Instance): void {
  if (bm[SYM_FROZEN] === -2 || bm[SYM_FROZEN] > 0) {
    throw new Error(FROZEN_ERROR_MSG);
  }
}

function beginTempFreeze(bm: RoaringBitmap64Instance): boolean {
  if (bm[SYM_FROZEN] >= 0) {
    bm[SYM_FROZEN]++;
    return true;
  }
  return false;
}

function endTempFreeze(bm: RoaringBitmap64Instance, acquired: boolean): void {
  if (acquired && bm[SYM_FROZEN] > 0) {
    bm[SYM_FROZEN]--;
  }
}

function disposeChunks(chunks: RoaringBitmap32Instance[]): void {
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    if (!c.isFrozen) {
      c.dispose();
    }
  }
}

// ============================================================================
// Value & Index Helpers
// ============================================================================

function isStrictUint64(v: unknown): v is bigint {
  return typeof v === "bigint" && v >= 0n && v <= MAX_U64;
}

function isStrictNonNegRank(v: unknown): v is bigint | number {
  if (typeof v === "bigint") {
    return v >= 0n && v <= MAX_U64;
  }
  return (
    typeof v === "number" &&
    Number.isSafeInteger(v) &&
    v >= 0 &&
    (v !== 0 || 1 / v === Infinity)
  );
}

function parseFromIndex(
  val: unknown,
): { kind: "finite" | "posInf" | "negInf"; value: bigint } {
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

function parseRangeParams64(arg0: unknown, arg1: unknown): [bigint, bigint] | null {
  let min: bigint;
  if (arg0 === undefined) {
    min = 0n;
  } else if (typeof arg0 === "bigint") {
    min = arg0;
  } else {
    return null;
  }

  let max: bigint;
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

function parseRangeU64Offset(val: unknown): bigint {
  if (typeof val === "bigint") {
    if (val <= 0n) return 0n;
    if (val >= SPAN_U64) return SPAN_U64;
    return val;
  }
  if (typeof val === "number") {
    if (Number.isNaN(val)) {
      throw new Error(
        "RoaringBitmap64::rangeBigUint64Array - offset argument must be a valid integer",
      );
    }
    if (val <= 0) return 0n;
    if (!Number.isFinite(val)) return SPAN_U64;
    return BigInt(Math.floor(val));
  }
  throw new Error(
    "RoaringBitmap64::rangeBigUint64Array - offset argument must be a valid integer",
  );
}

function parseRangeU64Limit(val: unknown): number {
  if (typeof val === "bigint") {
    if (val <= 0n) return 0;
    if (val >= BigInt(MAX_TYPED_ARRAY_U64_LEN)) return MAX_TYPED_ARRAY_U64_LEN;
    return Number(val);
  }
  if (typeof val === "number") {
    if (Number.isNaN(val)) {
      throw new Error(
        "RoaringBitmap64::rangeBigUint64Array - limit argument must be a valid integer",
      );
    }
    if (val <= 0) return 0;
    if (val >= MAX_TYPED_ARRAY_U64_LEN) return MAX_TYPED_ARRAY_U64_LEN;
    return Math.floor(val);
  }
  throw new Error(
    "RoaringBitmap64::rangeBigUint64Array - limit argument must be a valid integer",
  );
}

function clampNonNegSafeInt(val: unknown, fallback: number): number {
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

function clampNonNegBigInt(val: unknown, fallback: bigint): bigint {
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

interface U64OutputInfo {
  output: BigUint64Array | BigInt64Array | ArrayBuffer | SharedArrayBuffer;
  view: BigUint64Array;
  isU64: boolean;
}

function extractU64OutputBuffer(out: unknown, methodName: string): U64OutputInfo {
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

function finalizeU64Output(info: U64OutputInfo, written: number): BigUint64Array {
  if (info.isU64 && (info.output as BigUint64Array).length === written) {
    return info.output as BigUint64Array;
  }
  return new BigUint64Array(info.view.buffer, info.view.byteOffset, written);
}

// ============================================================================
// Sorted Key Search & Bulk Grouping
// ============================================================================

function findKey(keys: number[], target: number): number {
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

function lowerBound(keys: number[], target: number): number {
  let lo = 0;
  let hi = keys.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (keys[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

interface U32Bucket {
  data: Uint32Array;
  len: number;
}

function createBucket(initialCap = 16): U32Bucket {
  return {
    data: new Uint32Array(initialCap),
    len: 0,
  };
}

function pushBucket(bucket: U32Bucket, lo: number): void {
  if (bucket.len === bucket.data.length) {
    const nextCap =
      bucket.data.length < 65536
        ? bucket.data.length * 2
        : bucket.data.length + (bucket.data.length >>> 1);
    const next = new Uint32Array(nextCap);
    next.set(bucket.data);
    bucket.data = next;
  }
  bucket.data[bucket.len++] = lo;
}

function groupBulkValues(
  values: unknown,
  allowArrayBuffer: boolean,
  filterKeySet: Set<number> | null = null,
): { keys: number[]; chunks: RoaringBitmap32Instance[] } {
  const buckets = new Map<number, U32Bucket>();
  let lastHi = -1;
  let lastBucket: U32Bucket | null = null;

  function addPair(hi: number, lo: number): void {
    if (filterKeySet !== null && !filterKeySet.has(hi)) return;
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
  } else if (
    values !== null &&
    typeof values === "object" &&
    typeof (values as Iterable<unknown>)[Symbol.iterator] === "function"
  ) {
    for (const v of values as Iterable<unknown>) {
      if (isStrictUint64(v)) {
        addPair(Number(v >> 32n), Number(v & MASK_32));
      }
    }
  } else if (
    values !== null &&
    typeof values === "object" &&
    typeof (values as ArrayLike<unknown>).length === "number"
  ) {
    const arrLike = values as ArrayLike<unknown>;
    const count = Math.max(0, Math.floor(arrLike.length));
    for (let i = 0; i < count; i++) {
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
  const chunks = new Array<RoaringBitmap32Instance>(keys.length);
  for (let i = 0; i < keys.length; i++) {
    const b = buckets.get(keys[i])!;
    const slice = b.len === b.data.length ? b.data : b.data.subarray(0, b.len);
    chunks[i] = new RoaringBitmap32(slice);
  }
  return { keys, chunks };
}

// ============================================================================
// Portable 64-bit, BigUint64Array & Text Codecs
// ============================================================================

function readU16LE(b: Uint8Array, off: number): number {
  return b[off] | (b[off + 1] << 8);
}

function readU32LE(b: Uint8Array, off: number): number {
  return (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0;
}

function measurePortable32(u8: Uint8Array, start: number): number {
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
        throw new Error(
          "RoaringBitmap64 deserialization - invalid 32-bit portable container offset",
        );
      }
      const card = readU16LE(u8, descOff + 4 * i + 2) + 1;
      expectedRel += card <= MAX_ARRAY_CARD ? card * 2 : BITSET_BYTES;
      if (expectedRel > rem) {
        throw new Error(
          "RoaringBitmap64 deserialization - truncated 32-bit portable container data",
        );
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
          throw new Error(
            "RoaringBitmap64 deserialization - invalid 32-bit portable container offset",
          );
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
        throw new Error(
          "RoaringBitmap64 deserialization - truncated 32-bit portable container data",
        );
      }
    }
    return expectedRel;
  }

  throw new Error("RoaringBitmap64 deserialization - invalid 32-bit portable cookie");
}

function serializeBigUint64Array(u64arr: BigUint64Array, outBuf?: unknown): Uint8Array {
  const count = u64arr.length;
  const reqBytes = count * 8;

  let destU8: Uint8Array;
  let result: Uint8Array;
  if (outBuf !== undefined) {
    if (!isValidSerializeOutputBuffer(outBuf)) {
      throw new Error("RoaringBitmap64 serialization buffer argument was invalid");
    }
    if (outBuf.byteLength < reqBytes) {
      throw new Error("RoaringBitmap64 serialization buffer is too small");
    }
    destU8 = toUint8Array(outBuf)!;
    result = wrapOutputSlice(outBuf, reqBytes);
  } else {
    result = allocOutputBuffer(reqBytes, false);
    destU8 = toUint8Array(result)!;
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

function deserializeBigUint64Array(u8: Uint8Array): BigUint64Array {
  const len = u8.byteLength;
  if (len === 0) return new BigUint64Array(0);
  if ((len & 7) !== 0) {
    throw new Error(
      "RoaringBitmap64 deserialization - biguint64_array buffer length must be a multiple of 8",
    );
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

function serializeTextFormat64(bm: RoaringBitmap64Instance, format: string): string {
  let sep: string;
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

  const chunks: string[] = [];
  const CHUNK = 8192;
  let parts: string[] = [];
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

function encodeAsciiBytes(str: string): Uint8Array {
  if (NodeBuffer !== null) return NodeBuffer.from(str, "utf8");
  if (typeof TextEncoder === "function") return new TextEncoder().encode(str);
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
  return out;
}

function deserializeTextFormat64(
  buf: unknown,
  format: string,
): { keys: number[]; chunks: RoaringBitmap32Instance[] } {
  if (!isTextFormat(format)) {
    throw new Error(`RoaringBitmap64 text deserialization format "${format}" is invalid`);
  }
  if (buf === null || buf === undefined) {
    return { keys: [], chunks: [] };
  }

  let u8: Uint8Array | null;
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

  const buckets = new Map<number, U32Bucket>();
  let lastHi = -1;
  let lastBucket: U32Bucket | null = null;

  function emit(val: bigint): void {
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
  const chunks = new Array<RoaringBitmap32Instance>(keys.length);
  for (let i = 0; i < keys.length; i++) {
    const b = buckets.get(keys[i])!;
    const slice = b.len === b.data.length ? b.data : b.data.subarray(0, b.len);
    chunks[i] = new RoaringBitmap32(slice);
  }
  return { keys, chunks };
}

function tryParseFormat64(value: unknown): SerializationFormat64Value | null {
  if (value === true) return "portable";
  if (typeof value === "string") {
    return Object.prototype.hasOwnProperty.call(SerializationFormat64, value)
      ? (SerializationFormat64 as Record<string, SerializationFormat64Value>)[value]
      : null;
  }
  return null;
}

function parseSerialize64Args(args: ArrayLike<unknown>): {
  format: SerializationFormat64Value;
  buffer: unknown;
} {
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

function parseDeserialize64Args(args: ArrayLike<unknown>): {
  format: SerializationFormat64Value;
  buffer: unknown;
} {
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

function deserializeToParts64(args: ArrayLike<unknown>): {
  keys: number[];
  chunks: RoaringBitmap32Instance[];
} {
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

  const keys: number[] = [];
  const chunks: RoaringBitmap32Instance[] = [];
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

    let consumed: number;
    let chunk: RoaringBitmap32Instance;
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

interface NodeFsLike {
  readFileSync(path: string): Uint8Array;
  promises: {
    readFile(path: string): Promise<Uint8Array>;
    writeFile(path: string, data: Uint8Array | string, encoding?: string): Promise<void>;
  };
}

function getNodeFs(): NodeFsLike {
  const g = globalThis as unknown as {
    process?: { getBuiltinModule?: (id: string) => unknown };
    require?: (id: string) => unknown;
  };
  if (typeof g.process?.getBuiltinModule === "function") {
    const mod = g.process.getBuiltinModule("node:fs");
    if (mod) return mod as NodeFsLike;
  }
  try {
    const req = typeof g.require === "function" ? g.require : undefined;
    if (req !== undefined) {
      return req("fs") as NodeFsLike;
    }
  } catch {
    // ignore
  }
  throw new Error(
    "File serialization/deserialization is only supported in Node.js-compatible environments",
  );
}

function dispatchCallbackOrPromise<T>(
  cb: ((err: unknown, res: T | undefined) => void) | undefined,
  fn: () => T | Promise<T>,
): Promise<T> | undefined {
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

// ============================================================================
// Main Constructor
// ============================================================================

function RoaringBitmap64Impl(
  this: RoaringBitmap64Instance,
  arg0?: unknown,
  arg1?: unknown,
): RoaringBitmap64Instance {
  if (!new.target) {
    return arguments.length < 1 ? new RoaringBitmap64() : new RoaringBitmap64(arg0);
  }

  // Live readonly view overload: `new RoaringBitmap64(src, "readonly")`
  if (arguments.length >= 2 && typeof arg1 === "string" && arg1 === "readonly") {
    if (!(arg0 instanceof RoaringBitmap64)) {
      throw new Error("Invalid RoaringBitmap64 object");
    }
    this[SYM_CELL] = (arg0 as RoaringBitmap64Instance)[SYM_CELL];
    this[SYM_FROZEN] = -2;
    this[SYM_VIEW] = null;
    // Intentionally does NOT increment _instancesCount
    return this;
  }

  this[SYM_CELL] = createCell([], [], 0n);
  this[SYM_FROZEN] = 0;
  this[SYM_VIEW] = null;
  _instancesCount++;

  if (arg0 === undefined || arg0 === null || typeof arg0 === "number") {
    return this;
  }

  if (arg0 instanceof RoaringBitmap64) {
    const src = (arg0 as RoaringBitmap64Instance)[SYM_CELL];
    const len = src.chunks.length;
    const keys = src.keys.slice();
    const chunks = new Array<RoaringBitmap32Instance>(len);
    for (let i = 0; i < len; i++) {
      chunks[i] = src.chunks[i].clone();
    }
    this[SYM_CELL].keys = keys;
    this[SYM_CELL].chunks = chunks;
    this[SYM_CELL].size = src.size;
    return this;
  }

  if (typeof arg0 !== "object") {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }

  const built = groupBulkValues(arg0, true);
  this[SYM_CELL].keys = built.keys;
  this[SYM_CELL].chunks = built.chunks;
  this[SYM_CELL].size = -1n;
  return this;
}

export const RoaringBitmap64 = RoaringBitmap64Impl as unknown as RoaringBitmap64Constructor;

function createFromParts(
  keys: number[],
  chunks: RoaringBitmap32Instance[],
  size = -1n,
): RoaringBitmap64Instance {
  const bm = Object.create(RoaringBitmap64.prototype) as RoaringBitmap64Instance;
  bm[SYM_CELL] = createCell(keys, chunks, size);
  bm[SYM_FROZEN] = 0;
  bm[SYM_VIEW] = null;
  _instancesCount++;
  return bm;
}

// ============================================================================
// 64-bit Iterators
// ============================================================================

function createChunkReader64(
  bitmap: RoaringBitmap64Instance,
  outChunk: BigUint64Array,
  reverse: boolean,
): IteratorChunkReader64 {
  const cell = bitmap[SYM_CELL];
  const keys = cell.keys;
  const chunks = cell.chunks;
  const len = chunks.length;
  let ci = reverse ? len - 1 : 0;
  let subIter: ReturnType<RoaringBitmap32Instance["iterator"]> | null = null;
  let curHi = 0;
  let curHiBig = 0n;
  let closed = false;
  const outU32 = IS_LITTLE_ENDIAN
    ? new Uint32Array(outChunk.buffer, outChunk.byteOffset, outChunk.length * 2)
    : null;

  return {
    fill(): number {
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
    close(): void {
      closed = true;
      if (subIter !== null) {
        subIter.return();
        subIter = null;
      }
    },
  };
}

function normalizeIterator64Inputs(
  bitmap: unknown,
  buffer: unknown,
): {
  bitmap: RoaringBitmap64Instance | null;
  chunk: BigUint64Array | null;
  bufferLength: number;
  bufferReusable: boolean;
  done: boolean;
} {
  let done = false;
  let resolvedBitmap: RoaringBitmap64Instance | null = null;
  if (bitmap instanceof RoaringBitmap64) {
    resolvedBitmap = bitmap as RoaringBitmap64Instance;
    done = false;
  } else if (bitmap === undefined || bitmap === null) {
    resolvedBitmap = null;
    done = true;
  } else {
    throw new TypeError("RoaringBitmap64Iterator constructor expects a RoaringBitmap64 instance");
  }

  let chunk: BigUint64Array | null = null;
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

function defineRoaringBitmap64Iterator(
  reverse: boolean,
  name: string,
): RoaringBitmap64IteratorConstructor {
  function Iterator(
    this: RoaringBitmap64IteratorInstance,
    bitmapArg?: unknown,
    bufferArg: unknown = _iter64PoolDefaultLen,
  ): RoaringBitmap64IteratorInstance {
    if (!new.target) {
      return new (Iterator as unknown as RoaringBitmap64IteratorConstructor)(
        bitmapArg as RoaringBitmap64Instance | null | undefined,
        bufferArg as number | BigUint64Array | undefined,
      );
    }

    let result: RoaringBitmap64IteratorResult | null = null;
    let reader: IteratorChunkReader64 | null = null;
    let chunk: BigUint64Array | null = null;
    let bufferReusable = false;
    let bufferLength = 0;
    let bufferIndex = 0;
    let bufferCount = 0;
    let done = false;
    let trackedBitmap: RoaringBitmap64Instance | null = null;
    let snapshotVersion: number | undefined = undefined;

    const init = normalizeIterator64Inputs(bitmapArg, bufferArg);
    let pendingBitmap: RoaringBitmap64Instance | null = init.bitmap;
    chunk = init.chunk;
    bufferLength = init.bufferLength;
    bufferReusable = init.bufferReusable;
    done = init.done;

    function cleanup(): void {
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

    this.next = function next(): IteratorResult<bigint, undefined> {
      if (done) {
        result ||= new RoaringBitmap64IteratorResult();
        result.value = undefined;
        result.done = true;
        return result as IteratorResult<bigint, undefined>;
      }

      while (bufferIndex >= bufferCount) {
        if (reader === null) {
          if (chunk === null) {
            chunk = acquireIteratorBuffer64(bufferLength);
          }
          trackedBitmap = pendingBitmap;
          snapshotVersion = pendingBitmap !== null ? pendingBitmap._version : undefined;
          try {
            reader = createChunkReader64(pendingBitmap!, chunk, reverse);
            bufferCount = typeof reader.n === "number" ? reader.n : reader.fill();
          } catch (err) {
            cleanup();
            throw err;
          }
          pendingBitmap = null;
        } else {
          if (
            snapshotVersion !== undefined &&
            trackedBitmap !== null &&
            trackedBitmap._version !== snapshotVersion
          ) {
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
          return result as IteratorResult<bigint, undefined>;
        }
      }

      result = result || new RoaringBitmap64IteratorResult();
      result.value = chunk![bufferIndex++];
      result.done = false;
      return result as IteratorResult<bigint, undefined>;
    };

    const iteratorReturn = function iteratorReturn(
      value?: unknown,
    ): IteratorResult<bigint, unknown> {
      result ||= new RoaringBitmap64IteratorResult();
      if (!done) {
        cleanup();
      }
      (result as unknown as { value: unknown; done: boolean }).value = value;
      result.done = true;
      return result as unknown as IteratorResult<bigint, unknown>;
    };

    this.return = iteratorReturn;
    return this;
  }

  defineProperty(Iterator, "name", {
    value: name,
    configurable: true,
    enumerable: false,
    writable: false,
  });

  const iterProto = Iterator.prototype as unknown as Record<PropertyKey, unknown>;

  iterProto[Symbol.iterator] = function (this: RoaringBitmap64IteratorInstance) {
    return this;
  };

  iterProto.dispose = function dispose(
    this: RoaringBitmap64IteratorInstance,
    value?: unknown,
  ): IteratorResult<bigint, unknown> {
    return this.return(value);
  };

  if (_symbolDispose !== undefined) {
    iterProto[_symbolDispose] = iterProto.dispose;
  }

  defineProperty(Iterator, "default", {
    value: Iterator,
    writable: false,
    configurable: false,
    enumerable: true,
  });

  return Iterator as unknown as RoaringBitmap64IteratorConstructor;
}

export const RoaringBitmap64Iterator = defineRoaringBitmap64Iterator(
  false,
  "RoaringBitmap64Iterator",
);
export const RoaringBitmap64ReverseIterator = defineRoaringBitmap64Iterator(
  true,
  "RoaringBitmap64ReverseIterator",
);

// ============================================================================
// Prototype Properties & Fill Helpers
// ============================================================================

const proto = RoaringBitmap64.prototype;

Object.defineProperty(proto, "size", DESC_SIZE);
Object.defineProperty(proto, "isEmpty", DESC_IS_EMPTY);
Object.defineProperty(proto, "isFrozen", DESC_IS_FROZEN);

Object.defineProperty(proto, "_version", {
  get(this: RoaringBitmap64Instance) {
    return this[SYM_CELL].version;
  },
  enumerable: false,
  configurable: true,
});

proto._fillRangeU64 = function _fillRangeU64(
  this: RoaringBitmap64Instance,
  offset: bigint,
  limit: number,
  outView: BigUint64Array,
): number {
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

  const outU32 = IS_LITTLE_ENDIAN
    ? new Uint32Array(outView.buffer, outView.byteOffset, outView.length * 2)
    : null;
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

proto._fillReversedU64 = function _fillReversedU64(
  this: RoaringBitmap64Instance,
  skipFromEnd: bigint,
  limit: number,
  outView: BigUint64Array,
): number {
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

  const outU32 = IS_LITTLE_ENDIAN
    ? new Uint32Array(outView.buffer, outView.byteOffset, outView.length * 2)
    : null;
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

// ============================================================================
// Point Queries, Indexing, Rank & Select
// ============================================================================

function hasImpl(this: RoaringBitmap64Instance, val: unknown): boolean {
  if (!isStrictUint64(val)) return false;
  const cell = this[SYM_CELL];
  const idx = findKey(cell.keys, Number(val >> 32n));
  if (idx < 0) return false;
  return cell.chunks[idx].has(Number(val & MASK_32));
}

proto.has = function has(val: unknown): boolean {
  return hasImpl.call(this, val);
};
proto.contains = function contains(val: unknown): boolean {
  return hasImpl.call(this, val);
};
proto.includes = function includes(val: unknown): boolean {
  return hasImpl.call(this, val);
};

proto.minimum = function minimum(this: RoaringBitmap64Instance): bigint {
  const cell = this[SYM_CELL];
  if (cell.chunks.length === 0) return MAX_U64;
  return (BigInt(cell.keys[0]) << 32n) | BigInt(cell.chunks[0].minimum());
};

proto.maximum = function maximum(this: RoaringBitmap64Instance): bigint {
  const cell = this[SYM_CELL];
  const len = cell.chunks.length;
  if (len === 0) return 0n;
  return (BigInt(cell.keys[len - 1]) << 32n) | BigInt(cell.chunks[len - 1].maximum());
};

proto.rank = function rank(this: RoaringBitmap64Instance, val: unknown): bigint {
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

proto.select = function select(this: RoaringBitmap64Instance, rankVal: unknown): bigint | undefined {
  if (!isStrictNonNegRank(rankVal)) return undefined;
  let rem = typeof rankVal === "bigint" ? rankVal : BigInt(rankVal);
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

proto.at = function at(this: RoaringBitmap64Instance, index?: unknown): bigint | undefined {
  if (arguments.length === 0 || index === null || index === undefined) return undefined;
  let idx: bigint;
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

function exactIndexOf(cell: Bitmap64Cell, value: unknown): bigint {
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

proto.indexOf = function indexOf(
  this: RoaringBitmap64Instance,
  value: unknown,
  fromIndex?: unknown,
): bigint {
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

proto.lastIndexOf = function lastIndexOf(
  this: RoaringBitmap64Instance,
  value: unknown,
  fromIndex?: unknown,
): bigint {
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

// ============================================================================
// Range Queries
// ============================================================================

function hasRangeImpl(this: RoaringBitmap64Instance, min: unknown, max: unknown): boolean {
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

  if (!chunks[startIdx].hasRange(startLo, UINT32_RANGE)) return false;
  for (let i = startIdx + 1; i < endIdx; i++) {
    if (chunks[i].size !== UINT32_RANGE) return false;
  }
  return chunks[endIdx].hasRange(0, endLoExcl);
}

proto.hasRange = function hasRange(min: unknown, max: unknown): boolean {
  return arguments.length < 2 ? false : hasRangeImpl.call(this, min, max);
};
proto.containsRange = function containsRange(min: unknown, max: unknown): boolean {
  return arguments.length < 2 ? false : hasRangeImpl.call(this, min, max);
};

proto.rangeCardinality = function rangeCardinality(
  this: RoaringBitmap64Instance,
  min?: unknown,
  max?: unknown,
): bigint {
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

proto.intersectsWithRange = function intersectsWithRange(
  this: RoaringBitmap64Instance,
  min?: unknown,
  max?: unknown,
): boolean {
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
      if (startLo === 0 || chunks[i].rangeCardinality(startLo, UINT32_RANGE) > 0) return true;
    } else if (k === endHi) {
      if (endLoExcl === UINT32_RANGE || chunks[i].rangeCardinality(0, endLoExcl) > 0) return true;
    } else {
      return true;
    }
    i++;
  }
  return false;
};

// ============================================================================
// Mutators
// ============================================================================

function insertOne(cell: Bitmap64Cell, v: bigint): boolean {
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

function removeOne(cell: Bitmap64Cell, v: bigint): boolean {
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

proto.add = function add(this: RoaringBitmap64Instance): RoaringBitmap64Instance {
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

proto.tryAdd = function tryAdd(this: RoaringBitmap64Instance): boolean {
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

function removeImpl(this: RoaringBitmap64Instance, args: IArguments): boolean {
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

proto.delete = function del(): boolean {
  return removeImpl.call(this, arguments);
};
proto.remove = function remove(): boolean {
  return removeImpl.call(this, arguments);
};

function orInPlaceParts(
  cell: Bitmap64Cell,
  otherKeys: number[],
  otherChunks: RoaringBitmap32Instance[],
  cloneOtherChunks: boolean,
): void {
  const keysA = cell.keys;
  const chunksA = cell.chunks;
  const lenA = keysA.length;
  const lenB = otherKeys.length;
  if (lenB === 0) return;

  const nextKeys: number[] = [];
  const nextChunks: RoaringBitmap32Instance[] = [];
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

function addManyImpl(
  this: RoaringBitmap64Instance,
  values: unknown,
  argLen: number,
): RoaringBitmap64Instance {
  checkNotFrozen(this);
  if (argLen === 0) {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }
  if (values === null || values === undefined) return this;
  const cell = this[SYM_CELL];
  if (values instanceof RoaringBitmap64) {
    const otherCell = (values as RoaringBitmap64Instance)[SYM_CELL];
    if (otherCell === cell) return this;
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

proto.addMany = function addMany(values?: unknown): RoaringBitmap64Instance {
  return addManyImpl.call(this, values, arguments.length);
};
proto.orInPlace = function orInPlace(values?: unknown): RoaringBitmap64Instance {
  return addManyImpl.call(this, values, arguments.length);
};

function andNotInPlaceParts(
  cell: Bitmap64Cell,
  otherKeys: number[],
  otherChunks: RoaringBitmap32Instance[],
  disposeOther: boolean,
): void {
  const keysA = cell.keys;
  const chunksA = cell.chunks;
  const lenA = keysA.length;
  const lenB = otherKeys.length;
  if (lenA === 0 || lenB === 0) {
    if (disposeOther) disposeChunks(otherChunks);
    return;
  }

  const nextKeys: number[] = [];
  const nextChunks: RoaringBitmap32Instance[] = [];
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

function removeManyImpl(
  this: RoaringBitmap64Instance,
  values: unknown,
  argLen: number,
): RoaringBitmap64Instance {
  checkNotFrozen(this);
  if (argLen === 0) {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }
  if (values === null || values === undefined) return this;
  const cell = this[SYM_CELL];
  if (values instanceof RoaringBitmap64) {
    const otherCell = (values as RoaringBitmap64Instance)[SYM_CELL];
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
  if (cell.chunks.length === 0) return this;
  const keySet = new Set(cell.keys);
  const built = groupBulkValues(values, false, keySet);
  if (built.keys.length > 0) {
    andNotInPlaceParts(cell, built.keys, built.chunks, true);
  }
  return this;
}

proto.removeMany = function removeMany(values?: unknown): RoaringBitmap64Instance {
  return removeManyImpl.call(this, values, arguments.length);
};
proto.andNotInPlace = function andNotInPlace(values?: unknown): RoaringBitmap64Instance {
  return removeManyImpl.call(this, values, arguments.length);
};

function andInPlaceParts(
  cell: Bitmap64Cell,
  otherKeys: number[],
  otherChunks: RoaringBitmap32Instance[],
  disposeOther: boolean,
): void {
  const keysA = cell.keys;
  const chunksA = cell.chunks;
  const lenA = keysA.length;
  const lenB = otherKeys.length;
  if (lenA === 0) {
    if (disposeOther) disposeChunks(otherChunks);
    return;
  }

  const nextKeys: number[] = [];
  const nextChunks: RoaringBitmap32Instance[] = [];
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

proto.andInPlace = function andInPlace(
  this: RoaringBitmap64Instance,
  values?: unknown,
): RoaringBitmap64Instance {
  checkNotFrozen(this);
  if (arguments.length === 0) {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }
  const cell = this[SYM_CELL];
  if (values instanceof RoaringBitmap64) {
    const otherCell = (values as RoaringBitmap64Instance)[SYM_CELL];
    if (otherCell === cell) return this;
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
  if (cell.chunks.length === 0) return this;
  const keySet = new Set(cell.keys);
  const built = groupBulkValues(values, true, keySet);
  andInPlaceParts(cell, built.keys, built.chunks, true);
  return this;
};

function xorInPlaceParts(
  cell: Bitmap64Cell,
  otherKeys: number[],
  otherChunks: RoaringBitmap32Instance[],
  cloneOtherChunks: boolean,
): void {
  const keysA = cell.keys;
  const chunksA = cell.chunks;
  const lenA = keysA.length;
  const lenB = otherKeys.length;
  if (lenB === 0) return;

  const nextKeys: number[] = [];
  const nextChunks: RoaringBitmap32Instance[] = [];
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

proto.xorInPlace = function xorInPlace(
  this: RoaringBitmap64Instance,
  values?: unknown,
): RoaringBitmap64Instance {
  checkNotFrozen(this);
  if (arguments.length === 0) {
    throw new TypeError("BigUint64Array, RoaringBitmap64 or Iterable<bigint> expected");
  }
  const cell = this[SYM_CELL];
  if (values instanceof RoaringBitmap64) {
    const otherCell = (values as RoaringBitmap64Instance)[SYM_CELL];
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

proto.copyFrom = function copyFrom(
  this: RoaringBitmap64Instance,
  values?: unknown,
): RoaringBitmap64Instance {
  checkNotFrozen(this);
  if (arguments.length === 0) {
    throw new Error(
      "RoaringBitmap64::copyFrom expects a RoaringBitmap64, a BigUint64Array or an Iterable",
    );
  }
  const cell = this[SYM_CELL];
  if (values === null || values === undefined) {
    this.clear();
    return this;
  }
  if (values instanceof RoaringBitmap64) {
    const src = (values as RoaringBitmap64Instance)[SYM_CELL];
    if (src === cell) return this;
    const len = src.chunks.length;
    const keys = src.keys.slice();
    const chunks = new Array<RoaringBitmap32Instance>(len);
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
    throw new Error(
      "RoaringBitmap64::copyFrom expects a RoaringBitmap64, a BigUint64Array or an Iterable",
    );
  }
  const built = groupBulkValues(values, true);
  disposeChunks(cell.chunks);
  cell.keys = built.keys;
  cell.chunks = built.chunks;
  cell.size = built.chunks.length === 0 ? 0n : -1n;
  cell.version++;
  return this;
};

proto.addRange = function addRange(
  this: RoaringBitmap64Instance,
  min?: unknown,
  max?: unknown,
): RoaringBitmap64Instance {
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
    throw new RangeError(
      `RoaringBitmap64::addRange spans ${numSpan} 32-bit chunks (exceeds limit ${MAX_RANGE_CHUNKS})`,
    );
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

  let fullTemplate: RoaringBitmap32Instance | null = null;
  function getFullChunk(): RoaringBitmap32Instance {
    if (fullTemplate === null) {
      fullTemplate = RoaringBitmap32.fromRange(0, UINT32_RANGE);
    }
    return fullTemplate.clone();
  }

  const oldKeys = cell.keys;
  const oldChunks = cell.chunks;
  const oldLen = oldKeys.length;
  const nextKeys: number[] = [];
  const nextChunks: RoaringBitmap32Instance[] = [];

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
    nextChunks.push(
      startLo === 0 ? getFullChunk() : RoaringBitmap32.fromRange(startLo, UINT32_RANGE),
    );
  }

  for (let k = startHi + 1; k < endHi; k++) {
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
    nextChunks.push(
      endLoExcl === UINT32_RANGE ? getFullChunk() : RoaringBitmap32.fromRange(0, endLoExcl),
    );
  }

  while (i < oldLen) {
    nextKeys.push(oldKeys[i]);
    nextChunks.push(oldChunks[i]);
    i++;
  }

  if (fullTemplate !== null) (fullTemplate as RoaringBitmap32Instance).dispose();

  cell.keys = nextKeys;
  cell.chunks = nextChunks;
  cell.size = -1n;
  cell.version++;
  return this;
};

proto.removeRange = function removeRange(
  this: RoaringBitmap64Instance,
  min?: unknown,
  max?: unknown,
): RoaringBitmap64Instance {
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
  const first = lowerBound(oldKeys, startHi);
  if (first >= oldLen || oldKeys[first] > endHi) return this;

  const nextKeys: number[] = [];
  const nextChunks: RoaringBitmap32Instance[] = [];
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
        chunk.removeRange(startLo, UINT32_RANGE);
        if (chunk.isEmpty) chunk.dispose();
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

proto.flipRange = function flipRange(
  this: RoaringBitmap64Instance,
  min?: unknown,
  max?: unknown,
): RoaringBitmap64Instance {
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
    throw new RangeError(
      `RoaringBitmap64::flipRange spans ${numSpan} 32-bit chunks (exceeds limit ${MAX_RANGE_CHUNKS})`,
    );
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

  let fullTemplate: RoaringBitmap32Instance | null = null;
  function getFullChunk(): RoaringBitmap32Instance {
    if (fullTemplate === null) {
      fullTemplate = RoaringBitmap32.fromRange(0, UINT32_RANGE);
    }
    return fullTemplate.clone();
  }

  const oldKeys = cell.keys;
  const oldChunks = cell.chunks;
  const oldLen = oldKeys.length;
  const nextKeys: number[] = [];
  const nextChunks: RoaringBitmap32Instance[] = [];

  let i = 0;
  while (i < oldLen && oldKeys[i] < startHi) {
    nextKeys.push(oldKeys[i]);
    nextChunks.push(oldChunks[i]);
    i++;
  }

  if (i < oldLen && oldKeys[i] === startHi) {
    oldChunks[i].flipRange(startLo, UINT32_RANGE);
    if (oldChunks[i].isEmpty) oldChunks[i].dispose();
    else {
      nextKeys.push(startHi);
      nextChunks.push(oldChunks[i]);
    }
    i++;
  } else {
    nextKeys.push(startHi);
    nextChunks.push(
      startLo === 0 ? getFullChunk() : RoaringBitmap32.fromRange(startLo, UINT32_RANGE),
    );
  }

  for (let k = startHi + 1; k < endHi; k++) {
    if (i < oldLen && oldKeys[i] === k) {
      oldChunks[i].flipRange(0, UINT32_RANGE);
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
    nextChunks.push(
      endLoExcl === UINT32_RANGE ? getFullChunk() : RoaringBitmap32.fromRange(0, endLoExcl),
    );
  }

  while (i < oldLen) {
    nextKeys.push(oldKeys[i]);
    nextChunks.push(oldChunks[i]);
    i++;
  }

  if (fullTemplate !== null) (fullTemplate as RoaringBitmap32Instance).dispose();

  cell.keys = nextKeys;
  cell.chunks = nextChunks;
  cell.size = nextChunks.length === 0 ? 0n : -1n;
  cell.version++;
  return this;
};

proto.clear = function clear(this: RoaringBitmap64Instance): boolean {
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

proto.dispose = function dispose(this: RoaringBitmap64Instance): void {
  this.clear();
};

if (_symbolDispose !== undefined) {
  (proto as unknown as Record<PropertyKey, unknown>)[_symbolDispose] = proto.dispose;
}

proto.pop = function pop(this: RoaringBitmap64Instance): bigint | undefined {
  checkNotFrozen(this);
  const cell = this[SYM_CELL];
  const len = cell.chunks.length;
  if (len === 0) return undefined;
  const lastIdx = len - 1;
  const hi = cell.keys[lastIdx];
  const chunk = cell.chunks[lastIdx];
  const lo = chunk.pop()!;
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

proto.shift = function shift(this: RoaringBitmap64Instance): bigint | undefined {
  checkNotFrozen(this);
  const cell = this[SYM_CELL];
  if (cell.chunks.length === 0) return undefined;
  const hi = cell.keys[0];
  const chunk = cell.chunks[0];
  const lo = chunk.shift()!;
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

// ============================================================================
// Optimization & Freeze
// ============================================================================

proto.runOptimize = function runOptimize(this: RoaringBitmap64Instance): boolean {
  checkNotFrozenHard(this);
  const chunks = this[SYM_CELL].chunks;
  let anyRuns = false;
  for (let i = 0; i < chunks.length; i++) {
    if (chunks[i].runOptimize()) anyRuns = true;
  }
  return anyRuns;
};

proto.removeRunCompression = function removeRunCompression(this: RoaringBitmap64Instance): boolean {
  checkNotFrozenHard(this);
  const chunks = this[SYM_CELL].chunks;
  let anyChanged = false;
  for (let i = 0; i < chunks.length; i++) {
    if (chunks[i].removeRunCompression()) anyChanged = true;
  }
  return anyChanged;
};

proto.shrinkToFit = function shrinkToFit(this: RoaringBitmap64Instance): number {
  checkNotFrozenHard(this);
  const chunks = this[SYM_CELL].chunks;
  let saved = 0;
  for (let i = 0; i < chunks.length; i++) {
    saved += chunks[i].shrinkToFit();
  }
  return saved;
};

proto.freeze = function freeze(this: RoaringBitmap64Instance): RoaringBitmap64Instance {
  if (this[SYM_FROZEN] === 0) {
    this[SYM_FROZEN] = -1;
    const chunks = this[SYM_CELL].chunks;
    for (let i = 0; i < chunks.length; i++) {
      chunks[i].freeze();
    }
  }
  return this;
};

proto.asReadonlyView = function asReadonlyView(
  this: RoaringBitmap64Instance,
): RoaringBitmap64Instance {
  if (this[SYM_VIEW] !== null) {
    return this[SYM_VIEW];
  }
  if (this[SYM_FROZEN] < 0) {
    return this;
  }
  this[SYM_VIEW] = new RoaringBitmap64(this, "readonly");
  return this[SYM_VIEW];
};

proto.clone = function clone(this: RoaringBitmap64Instance): RoaringBitmap64Instance {
  const src = this[SYM_CELL];
  const len = src.chunks.length;
  const keys = src.keys.slice();
  const chunks = new Array<RoaringBitmap32Instance>(len);
  for (let i = 0; i < len; i++) {
    chunks[i] = src.chunks[i].clone();
  }
  return createFromParts(keys, chunks, src.size);
};

// ============================================================================
// Pairwise Comparisons, Cardinalities, Jaccard & Statistics
// ============================================================================

proto.isEqual = function isEqual(this: RoaringBitmap64Instance, other: unknown): boolean {
  if (!(other instanceof RoaringBitmap64)) return false;
  const ca = this[SYM_CELL];
  const cb = (other as RoaringBitmap64Instance)[SYM_CELL];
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

proto.isSubset = function isSubset(this: RoaringBitmap64Instance, other: unknown): boolean {
  if (!(other instanceof RoaringBitmap64)) return false;
  const ca = this[SYM_CELL];
  const cb = (other as RoaringBitmap64Instance)[SYM_CELL];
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

proto.isStrictSubset = function isStrictSubset(
  this: RoaringBitmap64Instance,
  other: unknown,
): boolean {
  if (!(other instanceof RoaringBitmap64)) return false;
  const ca = this[SYM_CELL];
  const cb = (other as RoaringBitmap64Instance)[SYM_CELL];
  if (ca === cb) return false;
  if (cellSize(ca) >= cellSize(cb)) return false;
  return this.isSubset(other);
};

proto.isSuperset = function isSuperset(this: RoaringBitmap64Instance, other: unknown): boolean {
  if (!(other instanceof RoaringBitmap64)) return false;
  return (other as RoaringBitmap64Instance).isSubset(this);
};

proto.isStrictSuperset = function isStrictSuperset(
  this: RoaringBitmap64Instance,
  other: unknown,
): boolean {
  if (!(other instanceof RoaringBitmap64)) return false;
  return (other as RoaringBitmap64Instance).isStrictSubset(this);
};

proto.intersects = function intersects(this: RoaringBitmap64Instance, other: unknown): boolean {
  if (!(other instanceof RoaringBitmap64)) return false;
  const ca = this[SYM_CELL];
  const cb = (other as RoaringBitmap64Instance)[SYM_CELL];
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

proto.andCardinality = function andCardinality(
  this: RoaringBitmap64Instance,
  other: unknown,
): bigint {
  if (!(other instanceof RoaringBitmap64)) return -1n;
  const ca = this[SYM_CELL];
  const cb = (other as RoaringBitmap64Instance)[SYM_CELL];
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

proto.orCardinality = function orCardinality(
  this: RoaringBitmap64Instance,
  other: unknown,
): bigint {
  if (!(other instanceof RoaringBitmap64)) return -1n;
  const ca = this[SYM_CELL];
  const cb = (other as RoaringBitmap64Instance)[SYM_CELL];
  if (ca === cb) return cellSize(ca);
  return cellSize(ca) + cellSize(cb) - this.andCardinality(other);
};

proto.andNotCardinality = function andNotCardinality(
  this: RoaringBitmap64Instance,
  other: unknown,
): bigint {
  if (!(other instanceof RoaringBitmap64)) return -1n;
  const ca = this[SYM_CELL];
  const cb = (other as RoaringBitmap64Instance)[SYM_CELL];
  if (ca === cb) return 0n;
  return cellSize(ca) - this.andCardinality(other);
};

proto.xorCardinality = function xorCardinality(
  this: RoaringBitmap64Instance,
  other: unknown,
): bigint {
  if (!(other instanceof RoaringBitmap64)) return -1n;
  const ca = this[SYM_CELL];
  const cb = (other as RoaringBitmap64Instance)[SYM_CELL];
  if (ca === cb) return 0n;
  return cellSize(ca) + cellSize(cb) - 2n * this.andCardinality(other);
};

proto.jaccardIndex = function jaccardIndex(this: RoaringBitmap64Instance, other: unknown): number {
  if (!(other instanceof RoaringBitmap64)) return -1;
  const ca = this[SYM_CELL];
  const cb = (other as RoaringBitmap64Instance)[SYM_CELL];
  if (ca === cb) {
    return ca.chunks.length === 0 ? Number.NaN : 1;
  }
  const inter = this.andCardinality(other);
  const uni = this.orCardinality(other);
  if (uni === 0n) return Number.NaN;
  return Number(inter) / Number(uni);
};

proto.statistics = function statistics(this: RoaringBitmap64Instance): Bitmap64Statistics {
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
    size: cellSize(cell),
    isFrozen: this[SYM_FROZEN] !== 0,
  };
};

// ============================================================================
// Extraction, Pagination & String Methods
// ============================================================================

proto.toBigUint64Array = function toBigUint64Array(
  this: RoaringBitmap64Instance,
  outputOrMaxSize?: unknown,
): BigUint64Array {
  const sz = cellSize(this[SYM_CELL]);
  if (arguments.length === 0 || outputOrMaxSize === undefined) {
    if (sz > BigInt(MAX_TYPED_ARRAY_U64_LEN)) {
      throw new RangeError(
        "RoaringBitmap64::toBigUint64Array - bitmap size exceeds maximum TypedArray length",
      );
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

proto.rangeBigUint64Array = function rangeBigUint64Array(
  this: RoaringBitmap64Instance,
  arg0?: unknown,
  arg1?: unknown,
  arg2?: unknown,
): BigUint64Array {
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
        const info = extractU64OutputBuffer(arg2, "rangeBigUint64Array");
        const effLimit = Math.min(limit, info.view.length);
        const written = effLimit > 0 ? this._fillRangeU64(offset, effLimit, info.view) : 0;
        return finalizeU64Output(info, written);
      }
      const sz = cellSize(this[SYM_CELL]);
      if (offset >= sz || limit <= 0) return new BigUint64Array(0);
      const rem = sz - offset;
      const avail = rem < BigInt(limit) ? Number(rem) : limit;
      const out = new BigUint64Array(avail);
      const written = this._fillRangeU64(offset, avail, out);
      return written === avail ? out : out.subarray(0, written);
    }
    const info = extractU64OutputBuffer(arg1, "rangeBigUint64Array");
    const written =
      info.view.length > 0 ? this._fillRangeU64(offset, info.view.length, info.view) : 0;
    return finalizeU64Output(info, written);
  }

  const info = extractU64OutputBuffer(arg0, "rangeBigUint64Array");
  const offset = arguments.length >= 2 && arg1 !== undefined ? parseRangeU64Offset(arg1) : 0n;
  const limit =
    arguments.length >= 3 && arg2 !== undefined
      ? Math.min(parseRangeU64Limit(arg2), info.view.length)
      : info.view.length;
  const written = limit > 0 ? this._fillRangeU64(offset, limit, info.view) : 0;
  return finalizeU64Output(info, written);
};

proto.toArray = function toArray(
  this: RoaringBitmap64Instance,
  maxLengthOrOutput?: unknown,
  maxLength?: unknown,
  offset?: unknown,
): bigint[] {
  const sz = cellSize(this[SYM_CELL]);
  if (arguments.length === 0 || maxLengthOrOutput === undefined) {
    if (sz === 0n) return [];
    const u64 = this.toBigUint64Array();
    const arr = new Array<bigint>(u64.length);
    for (let i = 0; i < u64.length; i++) arr[i] = u64[i];
    return arr;
  }
  if (typeof maxLengthOrOutput === "number" || typeof maxLengthOrOutput === "bigint") {
    const n = clampNonNegSafeInt(maxLengthOrOutput, 0);
    if (n <= 0 || sz === 0n) return [];
    const eff = sz < BigInt(n) ? Number(sz) : n;
    const u64 = this.toBigUint64Array(eff);
    const arr = new Array<bigint>(u64.length);
    for (let i = 0; i < u64.length; i++) arr[i] = u64[i];
    return arr;
  }
  if (!Array.isArray(maxLengthOrOutput)) {
    throw new TypeError("RoaringBitmap64::toArray - argument must be an array");
  }
  const out = maxLengthOrOutput as bigint[];
  let maxLen = sz > BigInt(MAX_TYPED_ARRAY_U64_LEN) ? MAX_TYPED_ARRAY_U64_LEN : Number(sz);
  if (arguments.length >= 2 && maxLength !== undefined) {
    if (
      (typeof maxLength !== "number" && typeof maxLength !== "bigint") ||
      (typeof maxLength === "number" && Number.isNaN(maxLength))
    ) {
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

proto.toReversed = function toReversed(
  this: RoaringBitmap64Instance,
  arg0?: unknown,
  arg1?: unknown,
  arg2?: unknown,
  arg3?: unknown,
): bigint[] {
  const sz = cellSize(this[SYM_CELL]);
  if (arguments.length === 0 || arg0 === undefined) {
    if (sz === 0n) return [];
    if (sz > BigInt(MAX_TYPED_ARRAY_U64_LEN)) {
      throw new RangeError("RoaringBitmap64::toReversed - bitmap size exceeds maximum array length");
    }
    const n = Number(sz);
    const u64 = new BigUint64Array(n);
    const got = this._fillReversedU64(0n, n, u64);
    const arr = new Array<bigint>(got);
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
    const arr = new Array<bigint>(got);
    for (let i = 0; i < got; i++) arr[i] = u64[i];
    return arr;
  }
  if (!Array.isArray(arg0)) {
    throw new TypeError("RoaringBitmap64::toReversed - argument must be an array");
  }
  const out = arg0 as bigint[];
  const limit =
    arguments.length >= 2 && arg1 !== undefined
      ? clampNonNegSafeInt(arg1, 0)
      : sz > BigInt(MAX_TYPED_ARRAY_U64_LEN)
        ? MAX_TYPED_ARRAY_U64_LEN
        : Number(sz);
  const offset =
    arguments.length >= 3 && arg2 !== undefined ? clampNonNegSafeInt(arg2, 0) : out.length;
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

proto.toSet = function toSet(
  this: RoaringBitmap64Instance,
  maxLengthOrOutput?: unknown,
  maxLength?: unknown,
): Set<bigint> {
  const sz = cellSize(this[SYM_CELL]);
  if (arguments.length === 0 || maxLengthOrOutput === undefined) {
    const s = new Set<bigint>();
    for (const v of this) s.add(v);
    return s;
  }
  if (typeof maxLengthOrOutput === "number" || typeof maxLengthOrOutput === "bigint") {
    const s = new Set<bigint>();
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
  const out = maxLengthOrOutput as Set<bigint>;
  let limit = sz;
  if (arguments.length >= 2 && maxLength !== undefined) {
    if (typeof maxLength !== "number" && typeof maxLength !== "bigint") {
      throw new TypeError("RoaringBitmap64::toSet - maxLength argument must be a number or bigint");
    }
    limit =
      typeof maxLength === "number" && Number.isNaN(maxLength)
        ? sz
        : clampNonNegBigInt(maxLength, 0n);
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

proto.toSorted = function toSorted(
  this: RoaringBitmap64Instance,
  cmp?: (a: bigint, b: bigint) => number,
): bigint[] {
  if (cmp && typeof cmp !== "function") {
    throw new TypeError(`${String(cmp)} is not a function`);
  }
  const result = this.toArray();
  return cmp ? result.sort(cmp) : result;
};

proto.toJSON = function toJSON(this: RoaringBitmap64Instance): string[] {
  const out: string[] = [];
  for (const v of this) {
    out.push(v.toString());
  }
  return out;
};

proto.toString = function toString(): string {
  return "RoaringBitmap64";
};

proto.contentToString = function contentToString(
  this: RoaringBitmap64Instance,
  maxLength?: unknown,
): string {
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

proto.join = function join(this: RoaringBitmap64Instance, separator?: unknown): string {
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

// ============================================================================
// Serialization & Deserialization (Instance)
// ============================================================================

proto.getSerializationSizeInBytes = function getSerializationSizeInBytes(
  this: RoaringBitmap64Instance,
  format?: unknown,
): number {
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
  return serializeTextFormat64(this, parsed).length;
};

proto.serialize = function serialize(this: RoaringBitmap64Instance): Uint8Array {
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
      toUint8Array(buffer)!.set(bytes, 0);
      return wrapOutputSlice(buffer, reqLen);
    }
    if (NodeBuffer !== null) {
      return NodeBuffer.isBuffer(bytes) ? bytes : NodeBuffer.from(bytes);
    }
    return bytes;
  }

  // format === "portable"
  const cell = this[SYM_CELL];
  const keys = cell.keys;
  const chunks = cell.chunks;
  const count = chunks.length;

  const chunkSizes = new Array<number>(count);
  let reqLen = 8;
  for (let i = 0; i < count; i++) {
    const cs = chunks[i].getSerializationSizeInBytes("portable");
    chunkSizes[i] = cs;
    reqLen += 4 + cs;
  }

  let result: Uint8Array;
  let dest: Uint8Array;
  if (buffer !== undefined) {
    if (buffer.byteLength < reqLen) {
      throw new Error("RoaringBitmap64 serialization buffer is too small");
    }
    dest = toUint8Array(buffer)!;
    result = wrapOutputSlice(buffer, reqLen);
  } else {
    result = allocOutputBuffer(reqLen, false);
    dest = toUint8Array(result)!;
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

proto.deserialize = function deserialize(this: RoaringBitmap64Instance): RoaringBitmap64Instance {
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

// ============================================================================
// Async & File Instance Methods
// ============================================================================

proto.serializeAsync = function serializeAsync(
  this: RoaringBitmap64Instance,
  arg1?: unknown,
  arg2?: unknown,
): Promise<Uint8Array> {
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

proto.serializeFileAsync = function serializeFileAsync(
  this: RoaringBitmap64Instance,
  filePath: unknown,
  format: unknown = "portable",
): Promise<RoaringBitmap64Instance> {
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

proto.toBigUint64ArrayAsync = function toBigUint64ArrayAsync(
  this: RoaringBitmap64Instance,
  outputOrMaxSize?: unknown,
): Promise<BigUint64Array> {
  const argLen = arguments.length;
  const acquired = beginTempFreeze(this);
  return Promise.resolve()
    .then(() => (argLen === 0 ? this.toBigUint64Array() : this.toBigUint64Array(outputOrMaxSize)))
    .finally(() => {
      endTempFreeze(this, acquired);
    });
};

// ============================================================================
// Iteration Methods
// ============================================================================

function iteratorMethod(this: RoaringBitmap64Instance): RoaringBitmap64IteratorInstance {
  return new RoaringBitmap64Iterator(this);
}

proto[Symbol.iterator] = iteratorMethod;
proto.iterator = iteratorMethod;
proto.keys = iteratorMethod;
proto.values = iteratorMethod;

proto.reverseIterator = function reverseIterator(
  this: RoaringBitmap64Instance,
): RoaringBitmap64IteratorInstance {
  return new RoaringBitmap64ReverseIterator(this);
};

proto.entries = function* entries(
  this: RoaringBitmap64Instance,
): Generator<[bigint, bigint], void, undefined> {
  for (const v of this) {
    yield [v, v];
  }
};

// ============================================================================
// Higher-Order Collection Methods
// ============================================================================

proto.forEach = function forEach(
  this: RoaringBitmap64Instance,
  fn: (v: bigint, i: number, bm: RoaringBitmap64Instance) => void,
  thisArg?: unknown,
): RoaringBitmap64Instance {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
  }
  let idx = 0;
  for (const v of this) {
    fn.call(thisArg, v, idx++, this);
  }
  return this;
};

proto.map = function map<T>(
  this: RoaringBitmap64Instance,
  fn: (v: bigint, i: number, bm: RoaringBitmap64Instance) => T,
  thisArg?: unknown,
  output?: T[],
): T[] {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
  }
  if (!output) {
    const result: T[] = [];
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

proto.filter = function filter(
  this: RoaringBitmap64Instance,
  fn: (v: bigint, i: number, bm: RoaringBitmap64Instance) => unknown,
  thisArg?: unknown,
  output: bigint[] = [],
): bigint[] {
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

proto.every = function every(
  this: RoaringBitmap64Instance,
  fn: (v: bigint, i: number, bm: RoaringBitmap64Instance) => unknown,
  thisArg?: unknown,
): boolean {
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

proto.some = function some(
  this: RoaringBitmap64Instance,
  fn: (v: bigint, i: number, bm: RoaringBitmap64Instance) => unknown,
  thisArg?: unknown,
): boolean {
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

proto.find = function find(
  this: RoaringBitmap64Instance,
  fn: (v: bigint, i: number, bm: RoaringBitmap64Instance) => unknown,
  thisArg?: unknown,
): bigint | undefined {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
  }
  let idx = 0;
  for (const v of this) {
    if (fn.call(thisArg, v, idx++, this)) {
      return v;
    }
  }
  return undefined;
};

proto.findIndex = function findIndex(
  this: RoaringBitmap64Instance,
  fn: (v: bigint, i: number, bm: RoaringBitmap64Instance) => unknown,
  thisArg?: unknown,
): number {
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

proto.reduce = function reduce<T = bigint>(
  this: RoaringBitmap64Instance,
  fn: (acc: T, v: bigint, i: number, bm: RoaringBitmap64Instance) => T,
  initialValue: T = 0n as unknown as T,
): T {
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

proto.reduceRight = function reduceRight<T = bigint>(
  this: RoaringBitmap64Instance,
  fn: (acc: T, v: bigint, i: number, bm: RoaringBitmap64Instance) => T,
  initialValue: T = 0n as unknown as T,
): T {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
  }
  let acc = initialValue;
  const sz = cellSize(this[SYM_CELL]);
  let idx = Number(sz) - 1;
  for (const v of this.reverseIterator()) {
    acc = fn(acc, v, idx--, this);
  }
  return acc;
};

// ============================================================================
// ES2025 Set Methods
// ============================================================================

interface SetLike64 {
  size: number | bigint;
  has(v: bigint): boolean;
  keys(): Iterator<bigint>;
}

proto.union = function union(
  this: RoaringBitmap64Instance,
  other?: unknown,
): RoaringBitmap64Instance | Set<bigint> {
  if (other instanceof RoaringBitmap64) {
    return RoaringBitmap64.or(this, other);
  }
  const result = this.toSet();
  if (other) {
    const iter = (other as SetLike64).keys();
    let step: IteratorResult<bigint>;
    while (!(step = iter.next()).done) {
      result.add(step.value);
    }
  }
  return result;
};

proto.intersection = function intersection(
  this: RoaringBitmap64Instance,
  other?: unknown,
): RoaringBitmap64Instance | Set<bigint> {
  if (other instanceof RoaringBitmap64) {
    return RoaringBitmap64.and(this, other);
  }
  const result = new Set<bigint>();
  if (other) {
    const s = other as SetLike64;
    const otherSz =
      typeof s.size === "bigint"
        ? s.size
        : typeof s.size === "number" && Number.isFinite(s.size)
          ? BigInt(Math.floor(s.size))
          : null;
    if (otherSz !== null && cellSize(this[SYM_CELL]) <= otherSz) {
      for (const v of this) {
        if (s.has(v)) result.add(v);
      }
    } else {
      const iter = s.keys();
      let step: IteratorResult<bigint>;
      while (!(step = iter.next()).done) {
        if (hasImpl.call(this, step.value)) result.add(step.value);
      }
    }
  }
  return result;
};

proto.difference = function difference(
  this: RoaringBitmap64Instance,
  other?: unknown,
): RoaringBitmap64Instance | Set<bigint> {
  if (other instanceof RoaringBitmap64) {
    return RoaringBitmap64.andNot(this, other);
  }
  const result = new Set<bigint>();
  const s = other as SetLike64 | null | undefined;
  for (const v of this) {
    if (!s || !s.has(v)) result.add(v);
  }
  return result;
};

proto.symmetricDifference = function symmetricDifference(
  this: RoaringBitmap64Instance,
  other?: unknown,
): RoaringBitmap64Instance | Set<bigint> {
  if (other instanceof RoaringBitmap64) {
    return RoaringBitmap64.xor(this, other);
  }
  const result = this.toSet();
  if (other) {
    const iter = (other as SetLike64).keys();
    let step: IteratorResult<bigint>;
    while (!(step = iter.next()).done) {
      const v = step.value;
      if (result.has(v)) result.delete(v);
      else result.add(v);
    }
  }
  return result;
};

proto.isSupersetOf = function isSupersetOf(
  this: RoaringBitmap64Instance,
  other?: unknown,
): boolean {
  if (other instanceof RoaringBitmap64) {
    return this.isSuperset(other);
  }
  if (!other) return true;
  const s = other as SetLike64;
  if (
    typeof s.size === "number" &&
    Number.isFinite(s.size) &&
    cellSize(this[SYM_CELL]) < BigInt(Math.floor(s.size))
  ) {
    return false;
  }
  const iter = s.keys();
  let step: IteratorResult<bigint>;
  while (!(step = iter.next()).done) {
    if (!hasImpl.call(this, step.value)) return false;
  }
  return true;
};

proto.isSubsetOf = function isSubsetOf(this: RoaringBitmap64Instance, other?: unknown): boolean {
  if (other instanceof RoaringBitmap64) {
    return this.isSubset(other);
  }
  if (!other) return this[SYM_CELL].chunks.length === 0;
  const s = other as SetLike64;
  if (
    typeof s.size === "number" &&
    Number.isFinite(s.size) &&
    cellSize(this[SYM_CELL]) > BigInt(Math.floor(s.size))
  ) {
    return false;
  }
  for (const v of this) {
    if (!s.has(v)) return false;
  }
  return true;
};

proto.isDisjointFrom = function isDisjointFrom(
  this: RoaringBitmap64Instance,
  other?: unknown,
): boolean {
  if (other instanceof RoaringBitmap64) {
    return !this.intersects(other);
  }
  if (!other) return true;
  const s = other as SetLike64;
  const otherSz =
    typeof s.size === "bigint"
      ? s.size
      : typeof s.size === "number" && Number.isFinite(s.size)
        ? BigInt(Math.floor(s.size))
        : null;
  if (otherSz !== null && cellSize(this[SYM_CELL]) <= otherSz) {
    for (const v of this) {
      if (s.has(v)) return false;
    }
  } else {
    const iter = s.keys();
    let step: IteratorResult<bigint>;
    while (!(step = iter.next()).done) {
      if (hasImpl.call(this, step.value)) return false;
    }
  }
  return true;
};

// ============================================================================
// Static Methods
// ============================================================================

RoaringBitmap64.from = RoaringBitmap64;

RoaringBitmap64.of = function of(): RoaringBitmap64Instance {
  const len = arguments.length;
  if (len === 0) return new RoaringBitmap64();
  const arr = new Array<bigint>(len);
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

RoaringBitmap64.fromRange = function fromRange(
  start?: unknown,
  end?: unknown,
  step?: unknown,
): RoaringBitmap64Instance {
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

  if (stepBig < BigInt(UINT32_RANGE)) {
    const numSpan = endHi - startHi + 1;
    if (numSpan > MAX_RANGE_CHUNKS) {
      throw new RangeError(
        `RoaringBitmap64::fromRange spans ${numSpan} 32-bit chunks (exceeds limit ${MAX_RANGE_CHUNKS})`,
      );
    }
    const stepU32 = Number(stepBig);
    const keys: number[] = [];
    const chunks: RoaringBitmap32Instance[] = [];
    for (let hi = startHi; hi <= endHi; hi++) {
      const chunkBase = BigInt(hi) << 32n;
      const loBound = chunkBase > min ? chunkBase : min;
      const hiBound =
        chunkBase + BigInt(UINT32_RANGE) < max ? chunkBase + BigInt(UINT32_RANGE) : max;
      const rem = (loBound - min) % stepBig;
      const first = rem === 0n ? loBound : loBound + (stepBig - rem);
      if (first < hiBound) {
        const c = RoaringBitmap32.fromRange(
          Number(first - chunkBase),
          Number(hiBound - chunkBase),
          stepU32,
        );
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
    throw new RangeError(
      `RoaringBitmap64::fromRange produces ${count} chunks (exceeds limit ${MAX_RANGE_CHUNKS})`,
    );
  }
  const keys: number[] = [];
  const chunks: RoaringBitmap32Instance[] = [];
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

RoaringBitmap64.addOffset = function addOffset(
  bitmap: unknown,
  offset: unknown,
): RoaringBitmap64Instance {
  if (arguments.length < 2 || !(bitmap instanceof RoaringBitmap64) || typeof offset !== "bigint") {
    throw new TypeError("RoaringBitmap64::addOffset expects a RoaringBitmap64 and a bigint");
  }
  const bm = bitmap as RoaringBitmap64Instance;
  if (offset === 0n) return bm.clone();
  if (offset >= SPAN_U64 || offset <= -SPAN_U64) return new RoaringBitmap64();

  const src = bm[SYM_CELL];
  const srcKeys = src.keys;
  const srcChunks = src.chunks;
  const len = srcChunks.length;
  if (len === 0) return new RoaringBitmap64();

  const loShift = Number(offset & MASK_32);
  const hiShift = offset >> 32n;
  const negLoShift = loShift - UINT32_RANGE;

  const outKeys: number[] = [];
  const outChunks: RoaringBitmap32Instance[] = [];

  function emitChunk(destHiBig: bigint, chunk: RoaringBitmap32Instance): void {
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

function binaryOp64(
  op: "and" | "or" | "andNot" | "xor",
  errName: string,
  argLen: number,
  a: unknown,
  b: unknown,
): RoaringBitmap64Instance {
  if (argLen < 2 || !(a instanceof RoaringBitmap64) || !(b instanceof RoaringBitmap64)) {
    throw new TypeError(`RoaringBitmap64::${errName} expects two RoaringBitmap64 instances`);
  }
  const bmA = a as RoaringBitmap64Instance;
  const ca = bmA[SYM_CELL];
  const cb = (b as RoaringBitmap64Instance)[SYM_CELL];
  if (ca === cb) {
    return op === "and" || op === "or" ? bmA.clone() : new RoaringBitmap64();
  }

  const keepA = op !== "and";
  const keepB = op === "or" || op === "xor";
  const keys: number[] = [];
  const chunks: RoaringBitmap32Instance[] = [];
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

RoaringBitmap64.and = function and(a: unknown, b: unknown): RoaringBitmap64Instance {
  return binaryOp64("and", "and", arguments.length, a, b);
};

RoaringBitmap64.or = function or(a: unknown, b: unknown): RoaringBitmap64Instance {
  return binaryOp64("or", "or", arguments.length, a, b);
};

RoaringBitmap64.andNot = function andNot(a: unknown, b: unknown): RoaringBitmap64Instance {
  return binaryOp64("andNot", "andnot", arguments.length, a, b);
};

RoaringBitmap64.xor = function xor(a: unknown, b: unknown): RoaringBitmap64Instance {
  return binaryOp64("xor", "xor", arguments.length, a, b);
};

function runMany64(isXor: boolean, args: IArguments): RoaringBitmap64Instance {
  const list: ArrayLike<unknown> = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
  const count = list.length;
  if (count === 0) return new RoaringBitmap64();
  if (count === 1) return new RoaringBitmap64(list[0]);

  const errMsg = isXor
    ? "RoaringBitmap64::xorMany accepts only RoaringBitmap64 instances"
    : "RoaringBitmap64::orMany accepts only RoaringBitmap64 instances";

  const byKey = new Map<number, RoaringBitmap32Instance[]>();
  for (let i = 0; i < count; i++) {
    const bm = list[i];
    if (!(bm instanceof RoaringBitmap64)) {
      throw new TypeError(errMsg);
    }
    const cell = (bm as RoaringBitmap64Instance)[SYM_CELL];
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
  const outKeys: number[] = [];
  const outChunks: RoaringBitmap32Instance[] = [];
  for (let i = 0; i < sortedKeys.length; i++) {
    const k = sortedKeys[i];
    const arr = byKey.get(k)!;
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

RoaringBitmap64.orMany = function orMany(): RoaringBitmap64Instance {
  return runMany64(false, arguments);
};

RoaringBitmap64.xorMany = function xorMany(): RoaringBitmap64Instance {
  return runMany64(true, arguments);
};

RoaringBitmap64.swap = function swap(a: unknown, b: unknown): void {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap64) || !(b instanceof RoaringBitmap64)) {
    throw new TypeError("RoaringBitmap64::swap expects two RoaringBitmap64 instances");
  }
  const bmA = a as RoaringBitmap64Instance;
  const bmB = b as RoaringBitmap64Instance;
  if (bmA[SYM_FROZEN] !== 0 || bmB[SYM_FROZEN] !== 0) {
    throw new Error(FROZEN_ERROR_MSG);
  }
  if (bmA === bmB || bmA[SYM_CELL] === bmB[SYM_CELL]) return;

  const ca = bmA[SYM_CELL];
  const cb = bmB[SYM_CELL];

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

RoaringBitmap64.deserialize = function deserialize(): RoaringBitmap64Instance {
  const parts = deserializeToParts64(arguments);
  return createFromParts(parts.keys, parts.chunks, parts.chunks.length === 0 ? 0n : -1n);
};

RoaringBitmap64.deserializeAsync = function deserializeAsync(
  arg1?: unknown,
  arg2?: unknown,
  cb?: unknown,
): Promise<RoaringBitmap64Instance> | undefined {
  let callback: ((err: unknown, res: RoaringBitmap64Instance | undefined) => void) | undefined;
  let dArgs: unknown[];
  if (typeof cb === "function") {
    callback = cb as (err: unknown, res: RoaringBitmap64Instance | undefined) => void;
    dArgs = [arg1, arg2];
  } else if (arguments.length === 2 && typeof arg2 === "function") {
    callback = arg2 as (err: unknown, res: RoaringBitmap64Instance | undefined) => void;
    dArgs = [arg1];
  } else {
    callback = undefined;
    dArgs = arguments.length === 0 ? [] : arguments.length === 1 ? [arg1] : [arg1, arg2];
  }
  return dispatchCallbackOrPromise(callback, () =>
    RoaringBitmap64.deserialize.apply(null, dArgs as [unknown?, unknown?]),
  );
};

RoaringBitmap64.deserializeFile = function deserializeFile(
  filePath: unknown,
  format: unknown = "portable",
): RoaringBitmap64Instance {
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

RoaringBitmap64.deserializeFileAsync = function deserializeFileAsync(
  filePath: unknown,
  format?: unknown,
  cb?: unknown,
): Promise<RoaringBitmap64Instance> | undefined {
  let fmt = format;
  let callback =
    typeof cb === "function"
      ? (cb as (err: unknown, res: RoaringBitmap64Instance | undefined) => void)
      : undefined;
  if (typeof format === "function") {
    callback = format as (err: unknown, res: RoaringBitmap64Instance | undefined) => void;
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

RoaringBitmap64.deserializeParallelAsync = function deserializeParallelAsync(
  buffers: unknown,
  format?: unknown,
  cb?: unknown,
): Promise<RoaringBitmap64Instance[]> | undefined {
  let fmt = format;
  let callback =
    typeof cb === "function"
      ? (cb as (err: unknown, res: RoaringBitmap64Instance[] | undefined) => void)
      : undefined;
  if (typeof format === "function") {
    callback = format as (err: unknown, res: RoaringBitmap64Instance[] | undefined) => void;
    fmt = "portable";
  } else if (fmt === undefined) {
    fmt = "portable";
  }
  return dispatchCallbackOrPromise(callback, () => {
    if (!Array.isArray(buffers)) {
      throw new TypeError("RoaringBitmap64::deserializeParallelAsync expects an array of buffers");
    }
    if (buffers.length > 0x01ffffff) {
      throw new RangeError(
        "RoaringBitmap64::deserializeParallelAsync array length exceeds maximum",
      );
    }
    const parsed = tryParseFormat64(fmt);
    if (parsed === null) {
      throw new Error("RoaringBitmap64::deserializeParallelAsync format argument was invalid");
    }
    const len = buffers.length;
    const result = new Array<RoaringBitmap64Instance>(len);
    for (let i = 0; i < len; i++) {
      result[i] = RoaringBitmap64.deserialize(buffers[i], parsed);
    }
    return result;
  });
};

RoaringBitmap64.fromArrayAsync = function fromArrayAsync(
  values?: unknown,
  cb?: unknown,
): Promise<RoaringBitmap64Instance> | undefined {
  if (values instanceof RoaringBitmap64) {
    throw new TypeError(
      "RoaringBitmap64::fromArrayAsync cannot be called with a RoaringBitmap64 instance",
    );
  }
  let input = values;
  let callback =
    typeof cb === "function"
      ? (cb as (err: unknown, res: RoaringBitmap64Instance | undefined) => void)
      : undefined;
  if (typeof values === "function") {
    callback = values as (err: unknown, res: RoaringBitmap64Instance | undefined) => void;
    input = undefined;
  }
  return dispatchCallbackOrPromise(callback, () => {
    const bm = new RoaringBitmap64(input);
    bm.runOptimize();
    bm.shrinkToFit();
    return bm;
  });
};

RoaringBitmap64.getInstancesCount = function getInstancesCount(): number {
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
