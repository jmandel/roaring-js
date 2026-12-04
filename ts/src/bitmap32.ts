/**
 * 100% Pure TypeScript `RoaringBitmap32` implementation with full `roaring@2.7.0` parity.
 *
 * - Directly backed by monomorphic `BitmapData` parallel container arrays (zero Wasm, zero native deps)
 * - Zero-container-build `Uint8Array` views for `unsafeFrozenView` (`unsafe_frozen_portable` and
 *   `unsafe_frozen_croaring`) — never constructs containers on view creation or on point, range,
 *   statistics, or iterator queries
 * - Live readonly views (`asReadonlyView()` / `new RoaringBitmap32(src, "readonly")`) sharing
 *   a backing cell so mutations to `src` are reflected immediately while mutations on the view throw
 * - Strict erasable TypeScript syntax (runs natively in Node 24+, Bun, Deno, and browsers)
 */

import {
  EMPTY_BITMAP_DATA,
  UINT32_MAX,
  UINT32_RANGE,
  createEmptyBitmapData,
  isStrictUint32,
} from "./types.ts";
import type {
  BitmapData,
  BitmapStatistics,
  FrozenCroaringMeta,
} from "./types.ts";
import {
  DeserializationFormat,
  FileDeserializationFormat,
  FileSerializationFormat,
  FrozenViewFormat,
  SerializationFormat,
  allocOutputBuffer,
  isArrayBuffer,
  isBufferAligned,
  isSharedArrayBuffer,
  isTextFormat,
  isValidSerializeOutputBuffer,
  parseFormatAndBufferArgs,
  toUint8Array,
  tryParseFormat,
  wrapOutputSlice,
} from "./formats.ts";
import {
  bitmapAdd,
  bitmapAddMany,
  bitmapAddOffset,
  bitmapAddRange,
  bitmapAnd,
  bitmapAndCard,
  bitmapAndInPlace,
  bitmapAndNot,
  bitmapAndNotCard,
  bitmapAndNotInPlace,
  bitmapClone,
  bitmapCreateChunkState,
  bitmapFlipRange,
  bitmapFromRange,
  bitmapFromUnsortedU32,
  bitmapGetSize,
  bitmapHas,
  bitmapHasRange,
  bitmapIntersects,
  bitmapIntersectsWithRange,
  bitmapIsEqual,
  bitmapIsSubset,
  bitmapJaccardIndex,
  bitmapMaximum,
  bitmapMinimum,
  bitmapOr,
  bitmapOrCard,
  bitmapOrInPlace,
  bitmapOrMany,
  bitmapPop,
  bitmapRangeCardinality,
  bitmapRangeUint32,
  bitmapRank,
  bitmapReadChunk,
  bitmapRemove,
  bitmapRemoveMany,
  bitmapRemoveRange,
  bitmapRemoveRunCompression,
  bitmapRunOptimize,
  bitmapSelect,
  bitmapShift,
  bitmapShrinkToFit,
  bitmapStatistics,
  bitmapToUint32Array,
  bitmapToUint32Reversed,
  bitmapValidate,
  bitmapXor,
  bitmapXorCard,
  bitmapXorInPlace,
  bitmapXorMany,
} from "./containers.ts";
import {
  EMPTY_PORTABLE,
  deserializeCroaring,
  deserializePortable,
  deserializeTextFormat,
  deserializeUint32Array,
  frozenAnd,
  frozenAndCard,
  frozenCreateChunkState,
  frozenCroaringToBitmapData,
  frozenHas,
  frozenHasRange,
  frozenIntersects,
  frozenIntersectsWithRange,
  frozenIsSubset,
  frozenMaximum,
  frozenMinimum,
  frozenPortableToBitmapData,
  frozenRangeCardinality,
  frozenRangeUint32,
  frozenRank,
  frozenReadChunk,
  frozenSelect,
  frozenSize,
  frozenStatistics,
  frozenToUint32Reversed,
  getCroaringSizeInBytes,
  getFrozenCroaringSizeInBytes,
  getPortableSizeInBytes,
  parseFrozenCroaringMeta,
  portableCreateChunkState,
  portableHas,
  portableHasRange,
  portableIntersectsWithRange,
  portableMaximum,
  portableMinimum,
  portableRangeCardinality,
  portableRangeUint32,
  portableRank,
  portableReadChunk,
  portableSelect,
  portableSize,
  portableStatistics,
  portableToUint32Reversed,
  serializeCroaring,
  serializeFrozenCroaring,
  serializePortable,
  serializePortableDirect,
  serializeTextFormat,
  serializeUint32Array,
  validateFrozenCroaring,
  validateFrozenPortable,
  validatePortableHeaderFast,
} from "./codecs.ts";
import { createIterator32Classes } from "./iterators32.ts";
import type {
  IteratorChunkReader32,
  RoaringBitmap32IteratorConstructor,
  RoaringBitmap32IteratorInstance,
} from "./iterators32.ts";

const MAX_STRING_LEN = 536870880;
const FROZEN_ERROR_MSG = "This bitmap is frozen and cannot be modified";

const SYM_CELL = Symbol("roaring.cell");
const SYM_FROZEN = Symbol("roaring.frozen");
const SYM_VIEW = Symbol("roaring.readonlyView");
const SYM_FAST = Symbol("roaring.fast");

let _fastCell: BitmapCell | null = null;
let _fastSize = 0;
let _fastFrozen = 0;

interface FrozenCellState {
  portable: Uint8Array | null;
  croaring: Uint8Array | null;
  meta: FrozenCroaringMeta | null;
  size: number; // cached size for frozen views, or -1 if lazy
}

interface BitmapCell {
  bm: BitmapData | null; // null ONLY for zero-container-build frozen views
  frozen: FrozenCellState | null;
  version: number;
}

export interface RoaringBitmap32Instance extends Iterable<number> {
  readonly size: number;
  readonly isEmpty: boolean;
  readonly isFrozen: boolean;
  readonly _version: number;
  [SYM_CELL]: BitmapCell;
  [SYM_FROZEN]: number;
  [SYM_VIEW]: RoaringBitmap32Instance | null;

  _fillRangeU32(offset: number, limit: number, outView: Uint32Array): number;
  _fillReversedU32(skipFromEnd: number, limit: number, outView: Uint32Array): number;

  has(val: unknown): boolean;
  contains(val: unknown): boolean;
  includes(val: unknown): boolean;
  minimum(): number;
  maximum(): number;
  rank(val: unknown): number;
  select(rank: unknown): number | undefined;
  at(index?: unknown): number | undefined;
  indexOf(value: unknown, fromIndex?: unknown): number;
  lastIndexOf(value: unknown, fromIndex?: unknown): number;

  hasRange(min: unknown, max: unknown): boolean;
  containsRange(min: unknown, max: unknown): boolean;
  rangeCardinality(min?: unknown, max?: unknown): number;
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
  pop(): number | undefined;
  shift(): number | undefined;

  runOptimize(): boolean;
  removeRunCompression(): boolean;
  shrinkToFit(): number;
  freeze(): this;
  asReadonlyView(): RoaringBitmap32Instance;
  clone(): RoaringBitmap32Instance;

  isEqual(other: unknown): boolean;
  isSubset(other: unknown): boolean;
  isStrictSubset(other: unknown): boolean;
  isSuperset(other: unknown): boolean;
  isStrictSuperset(other: unknown): boolean;
  intersects(other: unknown): boolean;
  andCardinality(other: unknown): number;
  orCardinality(other: unknown): number;
  andNotCardinality(other: unknown): number;
  xorCardinality(other: unknown): number;
  jaccardIndex(other: unknown): number;
  statistics(): BitmapStatistics;
  validate(): boolean;

  toUint32Array(outputOrMaxSize?: unknown): Uint32Array;
  rangeUint32Array(arg0?: unknown, arg1?: unknown, arg2?: unknown): Uint32Array;
  toArray(maxLengthOrOutput?: unknown, maxLength?: unknown, offset?: unknown): number[];
  toReversed(arg0?: unknown, arg1?: unknown, arg2?: unknown, arg3?: unknown): number[];
  toSet(maxLengthOrOutput?: unknown, maxLength?: unknown): Set<number>;
  toSorted(cmp?: (a: number, b: number) => number): number[];
  toJSON(): number[];
  toString(): string;
  contentToString(maxLength?: unknown): string;
  join(separator?: unknown): string;

  getSerializationSizeInBytes(format: unknown): number;
  serialize(arg1?: unknown, arg2?: unknown): Uint8Array;
  deserialize(arg1?: unknown, arg2?: unknown): this;
  serializeAsync(arg1?: unknown, arg2?: unknown): Promise<Uint8Array>;
  serializeFileAsync(filePath: unknown, format: unknown): Promise<this>;
  toUint32ArrayAsync(maxSizeOrOut?: unknown): Promise<Uint32Array>;

  [Symbol.iterator](): RoaringBitmap32IteratorInstance;
  iterator(): RoaringBitmap32IteratorInstance;
  keys(): RoaringBitmap32IteratorInstance;
  values(): RoaringBitmap32IteratorInstance;
  reverseIterator(): RoaringBitmap32IteratorInstance;
  entries(): Generator<[number, number], void, undefined>;

  forEach(fn: (v: number, i: number, bm: this) => void, thisArg?: unknown): this;
  map<T>(fn: (v: number, i: number, bm: this) => T, thisArg?: unknown, output?: T[]): T[];
  filter(
    fn: (v: number, i: number, bm: this) => unknown,
    thisArg?: unknown,
    output?: number[],
  ): number[];
  every(fn: (v: number, i: number, bm: this) => unknown, thisArg?: unknown): boolean;
  some(fn: (v: number, i: number, bm: this) => unknown, thisArg?: unknown): boolean;
  find(fn: (v: number, i: number, bm: this) => unknown, thisArg?: unknown): number | undefined;
  findIndex(fn: (v: number, i: number, bm: this) => unknown, thisArg?: unknown): number;
  reduce<T = number>(fn: (acc: T, v: number, i: number, bm: this) => T, initialValue?: T): T;
  reduceRight<T = number>(fn: (acc: T, v: number, i: number, bm: this) => T, initialValue?: T): T;

  union(other?: unknown): RoaringBitmap32Instance | Set<number>;
  intersection(other?: unknown): RoaringBitmap32Instance | Set<number>;
  difference(other?: unknown): RoaringBitmap32Instance | Set<number>;
  symmetricDifference(other?: unknown): RoaringBitmap32Instance | Set<number>;
  isSupersetOf(other?: unknown): boolean;
  isSubsetOf(other?: unknown): boolean;
  isDisjointFrom(other?: unknown): boolean;
}

export interface RoaringBitmap32Constructor {
  new (arg0?: unknown, arg1?: unknown): RoaringBitmap32Instance;
  (arg0?: unknown, arg1?: unknown): RoaringBitmap32Instance;
  readonly prototype: RoaringBitmap32Instance;
  from: RoaringBitmap32Constructor;
  of(...values: unknown[]): RoaringBitmap32Instance;
  fromRange(start?: unknown, end?: unknown, step?: unknown): RoaringBitmap32Instance;
  addOffset(bitmap: unknown, offset: unknown): RoaringBitmap32Instance;
  and(a: unknown, b: unknown): RoaringBitmap32Instance;
  or(a: unknown, b: unknown): RoaringBitmap32Instance;
  andNot(a: unknown, b: unknown): RoaringBitmap32Instance;
  xor(a: unknown, b: unknown): RoaringBitmap32Instance;
  orMany(...args: unknown[]): RoaringBitmap32Instance;
  xorMany(...args: unknown[]): RoaringBitmap32Instance;
  swap(a: unknown, b: unknown): void;
  deserialize(arg1?: unknown, arg2?: unknown): RoaringBitmap32Instance;
  unsafeFrozenView(arg1?: unknown, arg2?: unknown): RoaringBitmap32Instance;
  deserializeAsync(arg1?: unknown, arg2?: unknown, cb?: unknown): Promise<RoaringBitmap32Instance> | undefined;
  deserializeFile(filePath: unknown, format: unknown): RoaringBitmap32Instance;
  deserializeFileAsync(
    filePath: unknown,
    format: unknown,
    cb?: unknown,
  ): Promise<RoaringBitmap32Instance> | undefined;
  deserializeParallelAsync(
    buffers: unknown,
    format: unknown,
    cb?: unknown,
  ): Promise<RoaringBitmap32Instance[]> | undefined;
  fromArrayAsync(
    values?: unknown,
    cb?: unknown,
  ): Promise<RoaringBitmap32Instance> | undefined;
  getInstancesCount(): number;
  getRoaringUsedMemory?: () => number;
}

// ============================================================================
// Lightweight instance counter (zero FinalizationRegistry / WeakCell overhead)
// ============================================================================

let _instancesCount = 0;

export function getRoaringUsedMemory(): number {
  return 0;
}

// ============================================================================
// Backing cell helpers
// ============================================================================

function createCell(
  bm: BitmapData | null,
  frozen: FrozenCellState | null = null,
): BitmapCell {
  return { bm, frozen, version: 0 };
}

function ensureMutableBm(cell: BitmapCell): BitmapData {
  const bm = cell.bm!;
  if (bm === EMPTY_BITMAP_DATA) {
    const fresh = createEmptyBitmapData(0);
    cell.bm = fresh;
    return fresh;
  }
  return bm;
}

function cellSize(cell: BitmapCell): number {
  if (cell.bm !== null) {
    return bitmapGetSize(cell.bm);
  }
  const f = cell.frozen;
  if (f === null) return 0;
  if (f.size < 0) {
    if (f.croaring !== null) {
      f.size = frozenSize(f.croaring, f.meta!);
    } else if (f.portable !== null) {
      f.size = portableSize(f.portable);
    } else {
      f.size = 0;
    }
  }
  return f.size;
}

function isCellEmptyFast(cell: BitmapCell): boolean {
  if (cell.bm !== null) {
    return cell.bm.len === 0;
  }
  const f = cell.frozen;
  if (f === null || f.size === 0) return true;
  if (f.croaring !== null) {
    return f.meta!.numC === 0;
  }
  if (f.portable !== null) {
    const fp = f.portable;
    return (
      fp === EMPTY_PORTABLE ||
      (fp.byteLength === 8 && fp[4] === 0 && fp[5] === 0 && fp[6] === 0 && fp[7] === 0)
    );
  }
  return true;
}

/**
 * Returns `BitmapData` for any cell. For live cells this is zero-cost (`cell.bm`).
 * For zero-container-build frozen views, materializes on-the-fly without retaining containers on the view.
 */
function cellAsBitmapData(cell: BitmapCell): BitmapData {
  if (cell.bm !== null) {
    return cell.bm;
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null) {
      const res = frozenCroaringToBitmapData(f.croaring, f.meta!);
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

function cellCloneToBitmapData(cell: BitmapCell): BitmapData {
  if (cell.bm !== null) {
    return cell.bm.len === 0 ? EMPTY_BITMAP_DATA : bitmapClone(cell.bm);
  }
  return cellAsBitmapData(cell);
}

function cellAnd(cellA: BitmapCell, cellB: BitmapCell): BitmapData {
  if (cellA.bm !== null && cellB.bm !== null) {
    return bitmapAnd(cellA.bm, cellB.bm);
  }
  const fA = cellA.frozen;
  const fB = cellB.frozen;
  return frozenAnd(
    cellA.bm,
    fA !== null ? fA.portable : null,
    fA !== null ? fA.croaring : null,
    fA !== null ? fA.meta : null,
    cellB.bm,
    fB !== null ? fB.portable : null,
    fB !== null ? fB.croaring : null,
    fB !== null ? fB.meta : null,
  );
}

function cellAndCard(cellA: BitmapCell, cellB: BitmapCell): number {
  if (cellA.bm !== null && cellB.bm !== null) {
    return bitmapAndCard(cellA.bm, cellB.bm);
  }
  const fA = cellA.frozen;
  const fB = cellB.frozen;
  return frozenAndCard(
    cellA.bm,
    fA !== null ? fA.portable : null,
    fA !== null ? fA.croaring : null,
    fA !== null ? fA.meta : null,
    cellB.bm,
    fB !== null ? fB.portable : null,
    fB !== null ? fB.croaring : null,
    fB !== null ? fB.meta : null,
  );
}

function cellIntersects(cellA: BitmapCell, cellB: BitmapCell): boolean {
  if (cellA.bm !== null && cellB.bm !== null) {
    return bitmapIntersects(cellA.bm, cellB.bm);
  }
  const fA = cellA.frozen;
  const fB = cellB.frozen;
  return frozenIntersects(
    cellA.bm,
    fA !== null ? fA.portable : null,
    fA !== null ? fA.croaring : null,
    fA !== null ? fA.meta : null,
    cellB.bm,
    fB !== null ? fB.portable : null,
    fB !== null ? fB.croaring : null,
    fB !== null ? fB.meta : null,
  );
}

function cellIsSubset(cellA: BitmapCell, cellB: BitmapCell): boolean {
  if (cellA.bm !== null && cellB.bm !== null) {
    return bitmapIsSubset(cellA.bm, cellB.bm);
  }
  const fA = cellA.frozen;
  const fB = cellB.frozen;
  return frozenIsSubset(
    cellA.bm,
    fA !== null ? fA.portable : null,
    fA !== null ? fA.croaring : null,
    fA !== null ? fA.meta : null,
    cellB.bm,
    fB !== null ? fB.portable : null,
    fB !== null ? fB.croaring : null,
    fB !== null ? fB.meta : null,
  );
}

// ============================================================================
// Prototype getter descriptors & freeze state guards
// ============================================================================

interface MutableBitmapProps {
  size: number;
  isEmpty: boolean;
  isFrozen: boolean;
}

function syncBitmapProps(bm: RoaringBitmap32Instance, cell: BitmapCell): void {
  const sz = cell.bm !== null ? bitmapGetSize(cell.bm) : cellSize(cell);
  const m = bm as unknown as MutableBitmapProps;
  m.size = sz;
  m.isEmpty = sz === 0;
}

const DESC_SIZE: PropertyDescriptor = {
  get(this: RoaringBitmap32Instance) {
    return cellSize(this[SYM_CELL]);
  },
  enumerable: true,
  configurable: true,
};

const DESC_IS_EMPTY: PropertyDescriptor = {
  get(this: RoaringBitmap32Instance) {
    return isCellEmptyFast(this[SYM_CELL]);
  },
  enumerable: true,
  configurable: true,
};

const DESC_IS_FROZEN: PropertyDescriptor = {
  get(this: RoaringBitmap32Instance) {
    return this[SYM_FROZEN] !== 0;
  },
  enumerable: true,
  configurable: true,
};

function defineOwnBitmapProps(bm: RoaringBitmap32Instance): void {
  Object.defineProperty(bm, "size", DESC_SIZE);
  Object.defineProperty(bm, "isEmpty", DESC_IS_EMPTY);
  Object.defineProperty(bm, "isFrozen", DESC_IS_FROZEN);
}

function checkNotFrozen(bm: RoaringBitmap32Instance): void {
  if (bm[SYM_FROZEN] !== 0) {
    throw new Error(FROZEN_ERROR_MSG);
  }
}

function checkNotFrozenHard(bm: RoaringBitmap32Instance): void {
  if (bm[SYM_FROZEN] === -2 || bm[SYM_FROZEN] > 0) {
    throw new Error(FROZEN_ERROR_MSG);
  }
}

function beginTempFreeze(bm: RoaringBitmap32Instance): boolean {
  if (bm[SYM_FROZEN] >= 0) {
    bm[SYM_FROZEN]++;
    (bm as unknown as MutableBitmapProps).isFrozen = true;
    return true;
  }
  return false;
}

function endTempFreeze(bm: RoaringBitmap32Instance, acquired: boolean): void {
  if (acquired && bm[SYM_FROZEN] > 0) {
    bm[SYM_FROZEN]--;
    (bm as unknown as MutableBitmapProps).isFrozen = bm[SYM_FROZEN] !== 0;
  }
}

// ============================================================================
// Coercion, range parsing, and bulk input helpers (exact `roaring@2.7.0` parity)
// ============================================================================

function toUint32Fast(val: unknown): number {
  if (typeof val === "number") {
    if ((val >>> 0) === val) return val === 0 ? 0 : val;
    if (!(val > -1 && val < UINT32_RANGE)) return -1;
    const t = Math.trunc(val);
    return t === 0 ? 0 : t;
  }
  if (val === null || val === undefined) return -1;
  const num = +(val as number); // Throws TypeError on Symbol and BigInt
  if (!(num > -1 && num < UINT32_RANGE)) return -1;
  const t = Math.trunc(num);
  return t === 0 ? 0 : t;
}

function toV8Integer(val: unknown): number {
  const n = +(val as number); // Throws TypeError on Symbol and BigInt
  if (Number.isNaN(n) || n === 0) return 0;
  if (!Number.isFinite(n)) return n;
  return Math.trunc(n);
}

function parseRangeParams(arg0: unknown, arg1: unknown): [number, number] | null {
  let min: number;
  if (arg0 === undefined) {
    min = 0;
  } else if (typeof arg0 === "number") {
    min = arg0;
  } else {
    return null;
  }

  let max: number;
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
  if (min < 0) min = 0;
  min = Math.ceil(min);
  max = Math.ceil(max);
  if (max > UINT32_RANGE) max = UINT32_RANGE;
  if (!(min < UINT32_RANGE && min < max)) return null;
  return [min, max];
}

function clampNonNegInt(val: unknown, fallback: number): number {
  if (typeof val !== "number" || Number.isNaN(val)) return fallback;
  if (val <= 0) return 0;
  if (val >= UINT32_RANGE) return UINT32_RANGE;
  return Math.floor(val);
}

function parseRangeU32LimitOrOffset(val: unknown, name: string): number {
  if (typeof val !== "number" || Number.isNaN(val)) {
    throw new Error(`RoaringBitmap32::rangeUint32Array - ${name} argument must be a valid integer`);
  }
  if (val <= 0) return 0;
  if (val >= UINT32_RANGE) return UINT32_RANGE;
  return Math.floor(val);
}

interface U32OutputInfo {
  output: Uint32Array | Int32Array | ArrayBuffer | SharedArrayBuffer;
  view: Uint32Array;
  isU32: boolean;
}

function extractU32OutputBuffer(out: unknown, methodName: string): U32OutputInfo {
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

function finalizeU32Output(info: U32OutputInfo, written: number): Uint32Array {
  if (info.isU32 && (info.output as Uint32Array).length === written) {
    return info.output as Uint32Array;
  }
  return new Uint32Array(info.view.buffer, info.view.byteOffset, written);
}

function normalizeBulkU32(
  values: unknown,
  allowArrayBuffer: boolean,
): Uint32Array | Int32Array | number[] | null {
  if (values instanceof Uint32Array || values instanceof Int32Array) {
    return values;
  }
  if (Array.isArray(values)) {
    // Coerce elements up front if needed? Wait: `Uint32Array.from` vs `>>> 0`:
    // Copy to Uint32Array only when we need safe throw before touching BUCKET_COUNT,
    // or verify elements cleanly. For pure-number arrays we pass directly!
    // Check if any element might throw on `>>> 0` (Symbol / BigInt / object with valueOf):
    // Actually `Uint32Array.from` matches native roaring, or fast loop for number arrays.
    const len = values.length;
    if (len === 0) return null;
    // Fast scan: if every element is a number (99.99% of calls), pass `values` directly with zero copy!
    for (let i = 0; i < len; i++) {
      if (typeof values[i] !== "number") {
        // Fallback: coerce into a fresh Uint32Array so any TypeError on Symbol/BigInt throws cleanly
        // BEFORE entering bitmapFromUnsortedU32 (keeping scratch bucket tables clean).
        const coerced = new Uint32Array(len);
        for (let j = 0; j < len; j++) {
          coerced[j] = (values[j] as number) >>> 0;
        }
        return coerced;
      }
    }
    return values as number[];
  }
  if (allowArrayBuffer && (isArrayBuffer(values) || isSharedArrayBuffer(values))) {
    const count = values.byteLength >>> 2;
    return count === 0 ? null : new Uint32Array(values, 0, count);
  }
  return Uint32Array.from(values as Iterable<number>);
}

function buildBitmapFromBulkU32(values: unknown, allowArrayBuffer: boolean): BitmapData {
  const arr = normalizeBulkU32(values, allowArrayBuffer);
  if (arr === null || arr.length === 0) {
    return EMPTY_BITMAP_DATA;
  }
  return bitmapFromUnsortedU32(arr, arr.length);
}

// ============================================================================
// Deserialization & Node `fs` helpers
// ============================================================================

interface DeserializedCellData {
  bm: BitmapData | null;
  frozen: FrozenCellState | null;
  hardFrozen: boolean;
}

function copyBytesClean(src: Uint8Array): Uint8Array {
  const out = allocOutputBuffer(src.byteLength, false);
  out.set(src);
  return new Uint8Array(out.buffer, out.byteOffset, src.byteLength);
}

function deserializeToCellData(arg1: unknown, arg2: unknown): DeserializedCellData {
  const { format, buffer } = parseFormatAndBufferArgs(arg1, arg2, DeserializationFormat, {
    allowBoolean: true,
    errorMessage: "RoaringBitmap32 deserialization format argument was invalid",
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
      hardFrozen: true,
    };
  }

  // format === "unsafe_frozen_croaring"
  const meta = parseFrozenCroaringMeta(u8);
  if (meta === null) {
    throw new Error("RoaringBitmap32 deserialization - failed to create a frozen view");
  }
  const copy = new Uint8Array(u8.byteLength);
  copy.set(u8);
  return {
    bm: null,
    frozen: { portable: null, croaring: copy, meta, size: -1 },
    hardFrozen: true,
  };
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
  // Check CJS local `require` safely without breaking ESM/Deno type-checking
  try {
    // eslint-disable-next-line no-new-func
    const req = (typeof g.require === "function" ? g.require : undefined);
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

function writeRawBytesOutput(
  src: Uint8Array,
  buffer: unknown,
  aligned: boolean,
): Uint8Array {
  const reqLen = src.byteLength;
  if (buffer !== undefined) {
    if (!isValidSerializeOutputBuffer(buffer)) {
      throw new Error("RoaringBitmap32 serialization buffer argument was invalid");
    }
    if (buffer.byteLength < reqLen) {
      throw new Error("RoaringBitmap32 serialization buffer is too small");
    }
    const dest = toUint8Array(buffer)!;
    dest.set(src, 0);
    return wrapOutputSlice(buffer, reqLen);
  }
  const out = allocOutputBuffer(reqLen, aligned);
  out.set(src);
  return out;
}

// ============================================================================
// Constructor (classic function for callable-without-new + `extends` support)
// ============================================================================

function RoaringBitmap32Impl(
  this: RoaringBitmap32Instance,
  arg0?: unknown,
  arg1?: unknown,
): RoaringBitmap32Instance {
  // Unified internal fast path: shares exact same V8 hidden class (Map) with `new RoaringBitmap32()`!
  if (arg0 === SYM_FAST) {
    const m = this as unknown as MutableBitmapProps;
    m.size = _fastSize;
    m.isEmpty = _fastSize === 0;
    m.isFrozen = _fastFrozen !== 0;
    this[SYM_CELL] = _fastCell!;
    this[SYM_FROZEN] = _fastFrozen;
    this[SYM_VIEW] = null;
    _fastCell = null;
    return this;
  }

  if (!new.target) {
    return arguments.length < 1
      ? new RoaringBitmap32()
      : new RoaringBitmap32(arg0);
  }

  // Fast path: `new RoaringBitmap32()` (0 args)
  if (arguments.length === 0) {
    const m = this as unknown as MutableBitmapProps;
    m.size = 0;
    m.isEmpty = true;
    m.isFrozen = false;
    this[SYM_CELL] = createCell(EMPTY_BITMAP_DATA);
    this[SYM_FROZEN] = 0;
    this[SYM_VIEW] = null;
    _instancesCount++;
    return this;
  }

  // Live readonly view overload: `new RoaringBitmap32(src, "readonly")`
  if (arguments.length >= 2 && typeof arg1 === "string" && arg1 === "readonly") {
    if (!(arg0 instanceof RoaringBitmap32)) {
      throw new Error("Invalid RoaringBitmap32 object");
    }
    this[SYM_CELL] = (arg0 as RoaringBitmap32Instance)[SYM_CELL];
    this[SYM_FROZEN] = -2; // Hard-frozen live view
    this[SYM_VIEW] = null;
    defineOwnBitmapProps(this);
    // Intentionally does NOT increment _instancesCount (matches native roaring@2.7.0)
    return this;
  }

  let initialBm: BitmapData;
  if (arg0 === undefined || arg0 === null || typeof arg0 === "number") {
    initialBm = EMPTY_BITMAP_DATA;
  } else if (arg0 instanceof RoaringBitmap32) {
    initialBm = cellCloneToBitmapData((arg0 as RoaringBitmap32Instance)[SYM_CELL]);
  } else if (typeof arg0 !== "object") {
    throw new TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected");
  } else {
    initialBm = buildBitmapFromBulkU32(arg0, true);
  }

  const sz = bitmapGetSize(initialBm);
  const m = this as unknown as MutableBitmapProps;
  m.size = sz;
  m.isEmpty = sz === 0;
  m.isFrozen = false;
  this[SYM_CELL] = createCell(initialBm);
  this[SYM_FROZEN] = 0;
  this[SYM_VIEW] = null;
  _instancesCount++;
  return this;
}

export const RoaringBitmap32 = RoaringBitmap32Impl as unknown as RoaringBitmap32Constructor;

function newFastBitmap(
  cell: BitmapCell,
  size: number,
  frozenState: number,
): RoaringBitmap32Instance {
  _fastCell = cell;
  _fastSize = size;
  _fastFrozen = frozenState;
  return new RoaringBitmap32(SYM_FAST);
}

function createFromCell(cell: BitmapCell, frozenState: number): RoaringBitmap32Instance {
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
      // Large run-compressed frozen CRoaring view: keep lazy size via own getters
      const bm = Object.create(RoaringBitmap32.prototype) as RoaringBitmap32Instance;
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

function createFromBitmapData(bmData: BitmapData): RoaringBitmap32Instance {
  _instancesCount++;
  return newFastBitmap(createCell(bmData), bitmapGetSize(bmData), 0);
}

// ============================================================================
// Iterators wired directly to `BitmapData` + zero-copy frozen views
// ============================================================================

function createChunkReader(
  bitmap: RoaringBitmap32Instance,
  chunk: Uint32Array,
  reverse: boolean,
): IteratorChunkReader32 {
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
      },
    };
  }
  const f = cell.frozen;
  if (f !== null && f.croaring !== null) {
    const fc = f.croaring;
    const meta = f.meta!;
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
  const fp = f !== null && f.portable !== null ? f.portable : EMPTY_PORTABLE;
  const state = portableCreateChunkState(fp, reverse);
  return {
    fill() {
      return portableReadChunk(fp, state, chunk, reverse);
    },
    close() {
      state.done = true;
    },
  };
}

const iterClasses = createIterator32Classes<RoaringBitmap32Instance>({
  getRoaringBitmap32: () => RoaringBitmap32,
  createChunkReader,
});

export const RoaringBitmap32Iterator: RoaringBitmap32IteratorConstructor =
  iterClasses.RoaringBitmap32Iterator;
export const RoaringBitmap32ReverseIterator: RoaringBitmap32IteratorConstructor =
  iterClasses.RoaringBitmap32ReverseIterator;

// ============================================================================
// Prototype Properties & Internal Helpers
// ============================================================================

const proto = RoaringBitmap32.prototype;

Object.defineProperty(proto, "_version", {
  get(this: RoaringBitmap32Instance) {
    return this[SYM_CELL].version;
  },
  enumerable: false,
  configurable: true,
});

proto._fillRangeU32 = function _fillRangeU32(
  this: RoaringBitmap32Instance,
  offset: number,
  limit: number,
  outView: Uint32Array,
): number {
  const maxWrite = limit < outView.length ? limit : outView.length;
  if (maxWrite <= 0 || offset >= UINT32_RANGE) return 0;
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapRangeUint32(cell.bm, offset, maxWrite, outView);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null) return frozenRangeUint32(f.croaring, f.meta!, offset, maxWrite, outView);
    if (f.portable !== null) return portableRangeUint32(f.portable, offset, maxWrite, outView);
  }
  return 0;
};

proto._fillReversedU32 = function _fillReversedU32(
  this: RoaringBitmap32Instance,
  skipFromEnd: number,
  limit: number,
  outView: Uint32Array,
): number {
  const maxWrite = limit < outView.length ? limit : outView.length;
  if (maxWrite <= 0 || skipFromEnd >= UINT32_RANGE) return 0;
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapToUint32Reversed(cell.bm, outView, maxWrite, skipFromEnd);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null) {
      return frozenToUint32Reversed(f.croaring, f.meta!, outView, maxWrite, skipFromEnd);
    }
    if (f.portable !== null) {
      return portableToUint32Reversed(f.portable, outView, maxWrite, skipFromEnd);
    }
  }
  return 0;
};

// ============================================================================
// Point Queries, Indexing, Rank & Select
// ============================================================================

function hasImpl(this: RoaringBitmap32Instance, val: unknown): boolean {
  if (!isStrictUint32(val)) return false;
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapHas(cell.bm, val);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null) return frozenHas(f.croaring, f.meta!, val);
    if (f.portable !== null) return portableHas(f.portable, val);
  }
  return false;
}

proto.has = hasImpl;
proto.contains = hasImpl;
proto.includes = hasImpl;

proto.minimum = function minimum(): number {
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapMinimum(cell.bm);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null) return frozenMinimum(f.croaring, f.meta!);
    if (f.portable !== null) return portableMinimum(f.portable);
  }
  return UINT32_MAX;
};

proto.maximum = function maximum(): number {
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapMaximum(cell.bm);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null) return frozenMaximum(f.croaring, f.meta!);
    if (f.portable !== null) return portableMaximum(f.portable);
  }
  return 0;
};

proto.rank = function rank(val: unknown): number {
  if (!isStrictUint32(val)) return 0;
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapRank(cell.bm, val);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null) return frozenRank(f.croaring, f.meta!, val);
    if (f.portable !== null) return portableRank(f.portable, val);
  }
  return 0;
};

proto.select = function select(rankVal: unknown): number | undefined {
  if (!isStrictUint32(rankVal)) return undefined;
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapSelect(cell.bm, rankVal);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null) return frozenSelect(f.croaring, f.meta!, rankVal);
    if (f.portable !== null) return portableSelect(f.portable, rankVal);
  }
  return undefined;
};

proto.at = function at(index?: unknown): number | undefined {
  if (arguments.length === 0 || index === null || index === undefined) return undefined;
  const fast = toUint32Fast(index);
  if (fast >= 0) {
    return this.select(fast);
  }
  const d = +(index as number);
  if (!Number.isFinite(d)) return undefined;
  let idx = Math.trunc(d);
  if (idx < 0) {
    idx += cellSize(this[SYM_CELL]);
  }
  if (idx < 0 || idx >= UINT32_RANGE) return undefined;
  return this.select(idx);
};

proto.indexOf = function indexOf(value: unknown, fromIndex?: unknown): number {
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

proto.lastIndexOf = function lastIndexOf(value: unknown, fromIndex?: unknown): number {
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

// ============================================================================
// Range Queries
// ============================================================================

function hasRangeImpl(this: RoaringBitmap32Instance, min: unknown, max: unknown): boolean {
  if (arguments.length < 2 || typeof min !== "number" || typeof max !== "number") {
    return false;
  }
  const s = Math.ceil(min);
  const e = Math.ceil(max);
  if (!(s >= 0 && e <= UINT32_RANGE && s < e)) return false;
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapHasRange(cell.bm, s, e);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null) return frozenHasRange(f.croaring, f.meta!, s, e);
    if (f.portable !== null) return portableHasRange(f.portable, s, e);
  }
  return false;
}

proto.hasRange = function hasRange(min: unknown, max: unknown): boolean {
  return arguments.length < 2 ? false : hasRangeImpl.call(this, min, max);
};
proto.containsRange = function containsRange(min: unknown, max: unknown): boolean {
  return arguments.length < 2 ? false : hasRangeImpl.call(this, min, max);
};

proto.rangeCardinality = function rangeCardinality(min?: unknown, max?: unknown): number {
  const params = parseRangeParams(min, max);
  if (params === null) return 0;
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapRangeCardinality(cell.bm, params[0], params[1]);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null) return frozenRangeCardinality(f.croaring, f.meta!, params[0], params[1]);
    if (f.portable !== null) return portableRangeCardinality(f.portable, params[0], params[1]);
  }
  return 0;
};

proto.intersectsWithRange = function intersectsWithRange(min?: unknown, max?: unknown): boolean {
  const params = parseRangeParams(min, max);
  if (params === null) return false;
  // Matches native roaring@2.7.0 exact semantics: tests half-open [ceil(min), ceil(max) - 1).
  const s = params[0];
  const e = params[1] - 1;
  if (e <= s) return false;
  const cell = this[SYM_CELL];
  if (cell.bm !== null) {
    return bitmapIntersectsWithRange(cell.bm, s, e);
  }
  const f = cell.frozen;
  if (f !== null) {
    if (f.croaring !== null) return frozenIntersectsWithRange(f.croaring, f.meta!, s, e);
    if (f.portable !== null) return portableIntersectsWithRange(f.portable, s, e);
  }
  return false;
};

// ============================================================================
// Mutators
// ============================================================================

proto.add = function add(this: RoaringBitmap32Instance): RoaringBitmap32Instance {
  checkNotFrozen(this);
  const len = arguments.length;
  if (len === 0) return this;
  const cell = this[SYM_CELL];
  let bm = cell.bm!;
  let mutated = false;
  for (let i = 0; i < len; i++) {
    const v = toUint32Fast(arguments[i]);
    if (v >= 0) {
      if (bm === EMPTY_BITMAP_DATA) bm = ensureMutableBm(cell);
      if (bitmapAdd(bm, v)) mutated = true;
    }
  }
  if (mutated) {
    cell.version++;
    const sz = bm.size >= 0 ? bm.size : bitmapGetSize(bm);
    const m = this as unknown as MutableBitmapProps;
    m.size = sz;
    m.isEmpty = sz === 0;
  }
  return this;
};

proto.tryAdd = function tryAdd(this: RoaringBitmap32Instance): boolean {
  checkNotFrozen(this);
  const len = arguments.length;
  if (len === 0) return false;
  const cell = this[SYM_CELL];
  let bm = cell.bm!;
  let added = false;
  for (let i = 0; i < len; i++) {
    const v = toUint32Fast(arguments[i]);
    if (v >= 0) {
      if (bm === EMPTY_BITMAP_DATA) bm = ensureMutableBm(cell);
      if (bitmapAdd(bm, v)) added = true;
    }
  }
  if (added) {
    cell.version++;
    const sz = bm.size >= 0 ? bm.size : bitmapGetSize(bm);
    const m = this as unknown as MutableBitmapProps;
    m.size = sz;
    m.isEmpty = sz === 0;
  }
  return added;
};

function removeImpl(this: RoaringBitmap32Instance, args: IArguments): boolean {
  checkNotFrozen(this);
  const len = args.length;
  if (len === 0) return false;
  const cell = this[SYM_CELL];
  const bm = cell.bm!;
  if (bm.len === 0) {
    // Still coerce arguments for TypeError parity on Symbol/BigInt
    for (let i = 0; i < len; i++) toUint32Fast(args[i]);
    return false;
  }
  let removed = false;
  for (let i = 0; i < len; i++) {
    const v = toUint32Fast(args[i]);
    if (v >= 0) {
      if (bitmapRemove(bm, v)) removed = true;
    }
  }
  if (removed) {
    cell.version++;
    const sz = bm.size >= 0 ? bm.size : bitmapGetSize(bm);
    const m = this as unknown as MutableBitmapProps;
    m.size = sz;
    m.isEmpty = sz === 0;
  }
  return removed;
}

proto.delete = function del(): boolean {
  return removeImpl.call(this, arguments);
};
proto.remove = function remove(): boolean {
  return removeImpl.call(this, arguments);
};

function addManyImpl(this: RoaringBitmap32Instance, values: unknown, argLen: number): RoaringBitmap32Instance {
  checkNotFrozen(this);
  if (argLen === 0) {
    throw new TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected");
  }
  if (values === null || values === undefined) {
    return this;
  }
  const cell = this[SYM_CELL];
  if (values instanceof RoaringBitmap32) {
    const otherCell = (values as RoaringBitmap32Instance)[SYM_CELL];
    if (otherCell === cell || isCellEmptyFast(otherCell)) return this;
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

proto.addMany = function addMany(values?: unknown): RoaringBitmap32Instance {
  return addManyImpl.call(this, values, arguments.length);
};
proto.orInPlace = function orInPlace(values?: unknown): RoaringBitmap32Instance {
  return addManyImpl.call(this, values, arguments.length);
};

function removeManyImpl(this: RoaringBitmap32Instance, values: unknown, argLen: number): RoaringBitmap32Instance {
  checkNotFrozen(this);
  if (argLen === 0) {
    throw new TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected");
  }
  const cell = this[SYM_CELL];
  if (values instanceof RoaringBitmap32) {
    const otherCell = (values as RoaringBitmap32Instance)[SYM_CELL];
    if (otherCell === cell) {
      this.clear();
      return this;
    }
    if (cell.bm!.len === 0 || isCellEmptyFast(otherCell)) return this;
    const otherBm = cellAsBitmapData(otherCell);
    bitmapAndNotInPlace(cell.bm!, otherBm);
    cell.version++;
    syncBitmapProps(this, cell);
    return this;
  }
  // Native removeMany fast-paths ONLY Uint32Array & Int32Array; everything else uses Uint32Array.from
  const arr = normalizeBulkU32(values, false);
  if (arr !== null && arr.length > 0 && cell.bm!.len > 0) {
    bitmapRemoveMany(cell.bm!, arr, arr.length);
    cell.version++;
    syncBitmapProps(this, cell);
  }
  return this;
}

proto.removeMany = function removeMany(values?: unknown): RoaringBitmap32Instance {
  return removeManyImpl.call(this, values, arguments.length);
};
proto.andNotInPlace = function andNotInPlace(values?: unknown): RoaringBitmap32Instance {
  return removeManyImpl.call(this, values, arguments.length);
};

proto.andInPlace = function andInPlace(this: RoaringBitmap32Instance, values?: unknown): RoaringBitmap32Instance {
  checkNotFrozen(this);
  if (arguments.length === 0) {
    throw new TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected");
  }
  const cell = this[SYM_CELL];
  if (values instanceof RoaringBitmap32) {
    const otherCell = (values as RoaringBitmap32Instance)[SYM_CELL];
    if (otherCell === cell || cell.bm!.len === 0) return this;
    if (isCellEmptyFast(otherCell)) {
      this.clear();
      return this;
    }
    const otherBm = cellAsBitmapData(otherCell);
    bitmapAndInPlace(cell.bm!, otherBm);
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
  if (cell.bm!.len > 0) {
    bitmapAndInPlace(cell.bm!, built);
    cell.version++;
    syncBitmapProps(this, cell);
  }
  return this;
};

proto.xorInPlace = function xorInPlace(this: RoaringBitmap32Instance, values?: unknown): RoaringBitmap32Instance {
  checkNotFrozen(this);
  if (arguments.length === 0) {
    throw new TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected");
  }
  const cell = this[SYM_CELL];
  if (values instanceof RoaringBitmap32) {
    const otherCell = (values as RoaringBitmap32Instance)[SYM_CELL];
    if (otherCell === cell) {
      this.clear();
      return this;
    }
    if (isCellEmptyFast(otherCell)) return this;
    const otherBm = cellAsBitmapData(otherCell);
    bitmapXorInPlace(ensureMutableBm(cell), otherBm);
    cell.version++;
    syncBitmapProps(this, cell);
    return this;
  }
  // Matches native roaring@2.7.0 quirk: non-object primitives leave `this` unchanged without throwing
  if (values === null || values === undefined || typeof values !== "object") {
    return this;
  }
  const built = buildBitmapFromBulkU32(values, true);
  if (built.len === 0) return this;
  bitmapXorInPlace(ensureMutableBm(cell), built);
  cell.version++;
  syncBitmapProps(this, cell);
  return this;
};

proto.copyFrom = function copyFrom(this: RoaringBitmap32Instance, values?: unknown): RoaringBitmap32Instance {
  checkNotFrozen(this);
  if (arguments.length === 0) {
    throw new Error(
      "RoaringBitmap32::copyFrom expects a RoaringBitmap32, an Uint32Array or an Iterable",
    );
  }
  const cell = this[SYM_CELL];
  if (values === null || values === undefined) {
    this.clear();
    return this;
  }
  if (values instanceof RoaringBitmap32) {
    const srcCell = (values as RoaringBitmap32Instance)[SYM_CELL];
    if (srcCell === cell) return this;
    cell.bm = cellCloneToBitmapData(srcCell);
    cell.frozen = null;
    cell.version++;
    syncBitmapProps(this, cell);
    return this;
  }
  if (typeof values !== "object") {
    throw new Error(
      "RoaringBitmap32::copyFrom expects a RoaringBitmap32, an Uint32Array or an Iterable",
    );
  }
  cell.bm = buildBitmapFromBulkU32(values, true);
  cell.frozen = null;
  cell.version++;
  syncBitmapProps(this, cell);
  return this;
};

proto.addRange = function addRange(this: RoaringBitmap32Instance, min?: unknown, max?: unknown): RoaringBitmap32Instance {
  checkNotFrozen(this);
  const params = parseRangeParams(min, max);
  if (params === null) return this;
  const cell = this[SYM_CELL];
  bitmapAddRange(ensureMutableBm(cell), params[0], params[1]);
  cell.version++;
  syncBitmapProps(this, cell);
  return this;
};

proto.removeRange = function removeRange(this: RoaringBitmap32Instance, min?: unknown, max?: unknown): RoaringBitmap32Instance {
  checkNotFrozen(this);
  const params = parseRangeParams(min, max);
  if (params === null) return this;
  const cell = this[SYM_CELL];
  if (cell.bm!.len === 0) return this;
  bitmapRemoveRange(cell.bm!, params[0], params[1]);
  cell.version++;
  syncBitmapProps(this, cell);
  return this;
};

proto.flipRange = function flipRange(this: RoaringBitmap32Instance, min?: unknown, max?: unknown): RoaringBitmap32Instance {
  checkNotFrozen(this);
  const params = parseRangeParams(min, max);
  if (params === null) return this;
  const cell = this[SYM_CELL];
  bitmapFlipRange(ensureMutableBm(cell), params[0], params[1]);
  cell.version++;
  syncBitmapProps(this, cell);
  return this;
};

proto.clear = function clear(this: RoaringBitmap32Instance): boolean {
  checkNotFrozen(this);
  const cell = this[SYM_CELL];
  const wasNonEmpty = cell.bm !== null ? cell.bm.len > 0 : cellSize(cell) > 0;
  cell.bm = EMPTY_BITMAP_DATA;
  cell.frozen = null;
  const m = this as unknown as MutableBitmapProps;
  m.size = 0;
  m.isEmpty = true;
  if (wasNonEmpty) {
    cell.version++;
  }
  return wasNonEmpty;
};

proto.dispose = function dispose(this: RoaringBitmap32Instance): void {
  this.clear();
};

const _symbolDispose: symbol | undefined = (Symbol as unknown as { dispose?: symbol }).dispose;
if (_symbolDispose !== undefined) {
  (proto as unknown as Record<PropertyKey, unknown>)[_symbolDispose] = proto.dispose;
}

proto.pop = function pop(this: RoaringBitmap32Instance): number | undefined {
  checkNotFrozen(this);
  const cell = this[SYM_CELL];
  if (cell.bm!.len === 0) return undefined;
  const v = bitmapPop(cell.bm!);
  if (v === undefined) return undefined;
  cell.version++;
  syncBitmapProps(this, cell);
  return v;
};

proto.shift = function shift(this: RoaringBitmap32Instance): number | undefined {
  checkNotFrozen(this);
  const cell = this[SYM_CELL];
  if (cell.bm!.len === 0) return undefined;
  const v = bitmapShift(cell.bm!);
  if (v === undefined) return undefined;
  cell.version++;
  syncBitmapProps(this, cell);
  return v;
};

// ============================================================================
// Optimization & Freeze
// ============================================================================

proto.runOptimize = function runOptimize(this: RoaringBitmap32Instance): boolean {
  checkNotFrozenHard(this);
  const cell = this[SYM_CELL];
  if (cell.bm === null || cell.bm.len === 0) return false;
  return bitmapRunOptimize(cell.bm);
};

proto.removeRunCompression = function removeRunCompression(this: RoaringBitmap32Instance): boolean {
  checkNotFrozenHard(this);
  const cell = this[SYM_CELL];
  if (cell.bm === null || cell.bm.len === 0) return false;
  return bitmapRemoveRunCompression(cell.bm);
};

proto.validate = function validate(this: RoaringBitmap32Instance): boolean {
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

proto.shrinkToFit = function shrinkToFit(this: RoaringBitmap32Instance): number {
  checkNotFrozenHard(this);
  const cell = this[SYM_CELL];
  if (cell.bm === null) return 0;
  return bitmapShrinkToFit(cell.bm);
};

proto.freeze = function freeze(this: RoaringBitmap32Instance): RoaringBitmap32Instance {
  if (this[SYM_FROZEN] === 0) {
    this[SYM_FROZEN] = -1; // Soft-frozen (mutations throw; runOptimize/shrinkToFit still allowed)
    (this as unknown as MutableBitmapProps).isFrozen = true;
  }
  return this;
};

proto.asReadonlyView = function asReadonlyView(this: RoaringBitmap32Instance): RoaringBitmap32Instance {
  if (this[SYM_VIEW] !== null) {
    return this[SYM_VIEW];
  }
  if (this[SYM_FROZEN] < 0) {
    return this;
  }
  this[SYM_VIEW] = new RoaringBitmap32(this, "readonly");
  return this[SYM_VIEW];
};

proto.clone = function clone(this: RoaringBitmap32Instance): RoaringBitmap32Instance {
  return createFromBitmapData(cellCloneToBitmapData(this[SYM_CELL]));
};

// ============================================================================
// Pairwise Comparisons, Cardinalities, Jaccard & Statistics
// ============================================================================

proto.isEqual = function isEqual(this: RoaringBitmap32Instance, other: unknown): boolean {
  if (!(other instanceof RoaringBitmap32)) return false;
  const cellA = this[SYM_CELL];
  const cellB = (other as RoaringBitmap32Instance)[SYM_CELL];
  if (cellA === cellB) return true;
  const szA = cellSize(cellA);
  if (szA !== cellSize(cellB)) return false;
  if (szA === 0) return true;
  if (cellA.bm !== null && cellB.bm !== null) {
    return bitmapIsEqual(cellA.bm, cellB.bm);
  }
  return cellIsSubset(cellA, cellB);
};

proto.isSubset = function isSubset(this: RoaringBitmap32Instance, other: unknown): boolean {
  if (!(other instanceof RoaringBitmap32)) return false;
  const cellA = this[SYM_CELL];
  const cellB = (other as RoaringBitmap32Instance)[SYM_CELL];
  if (cellA === cellB) return true;
  const szA = cellSize(cellA);
  if (szA === 0) return true;
  if (szA > cellSize(cellB)) return false;
  return cellIsSubset(cellA, cellB);
};

proto.isStrictSubset = function isStrictSubset(this: RoaringBitmap32Instance, other: unknown): boolean {
  if (!(other instanceof RoaringBitmap32)) return false;
  const cellA = this[SYM_CELL];
  const cellB = (other as RoaringBitmap32Instance)[SYM_CELL];
  if (cellA === cellB) return false;
  if (cellSize(cellA) >= cellSize(cellB)) return false;
  return cellIsSubset(cellA, cellB);
};

proto.isSuperset = function isSuperset(this: RoaringBitmap32Instance, other: unknown): boolean {
  if (!(other instanceof RoaringBitmap32)) return false;
  return (other as RoaringBitmap32Instance).isSubset(this);
};

proto.isStrictSuperset = function isStrictSuperset(this: RoaringBitmap32Instance, other: unknown): boolean {
  if (!(other instanceof RoaringBitmap32)) return false;
  return (other as RoaringBitmap32Instance).isStrictSubset(this);
};

proto.intersects = function intersects(this: RoaringBitmap32Instance, other: unknown): boolean {
  if (!(other instanceof RoaringBitmap32)) return false;
  const cellA = this[SYM_CELL];
  const cellB = (other as RoaringBitmap32Instance)[SYM_CELL];
  if (cellA === cellB) {
    return !isCellEmptyFast(cellA) && cellSize(cellA) > 0;
  }
  if (isCellEmptyFast(cellA) || isCellEmptyFast(cellB)) return false;
  return cellIntersects(cellA, cellB);
};

proto.andCardinality = function andCardinality(this: RoaringBitmap32Instance, other: unknown): number {
  if (!(other instanceof RoaringBitmap32)) return -1;
  const cellA = this[SYM_CELL];
  const cellB = (other as RoaringBitmap32Instance)[SYM_CELL];
  if (cellA === cellB) return cellSize(cellA);
  if (isCellEmptyFast(cellA) || isCellEmptyFast(cellB)) return 0;
  return cellAndCard(cellA, cellB);
};

proto.orCardinality = function orCardinality(this: RoaringBitmap32Instance, other: unknown): number {
  if (!(other instanceof RoaringBitmap32)) return -1;
  const cellA = this[SYM_CELL];
  const cellB = (other as RoaringBitmap32Instance)[SYM_CELL];
  if (cellA === cellB) return cellSize(cellA);
  if (isCellEmptyFast(cellA)) return cellSize(cellB);
  if (isCellEmptyFast(cellB)) return cellSize(cellA);
  if (cellA.bm !== null && cellB.bm !== null) {
    return bitmapOrCard(cellA.bm, cellB.bm);
  }
  return cellSize(cellA) + cellSize(cellB) - cellAndCard(cellA, cellB);
};

proto.andNotCardinality = function andNotCardinality(this: RoaringBitmap32Instance, other: unknown): number {
  if (!(other instanceof RoaringBitmap32)) return -1;
  const cellA = this[SYM_CELL];
  const cellB = (other as RoaringBitmap32Instance)[SYM_CELL];
  if (cellA === cellB) return 0;
  if (isCellEmptyFast(cellA)) return 0;
  if (isCellEmptyFast(cellB)) return cellSize(cellA);
  if (cellA.bm !== null && cellB.bm !== null) {
    return bitmapAndNotCard(cellA.bm, cellB.bm);
  }
  return cellSize(cellA) - cellAndCard(cellA, cellB);
};

proto.xorCardinality = function xorCardinality(this: RoaringBitmap32Instance, other: unknown): number {
  if (!(other instanceof RoaringBitmap32)) return -1;
  const cellA = this[SYM_CELL];
  const cellB = (other as RoaringBitmap32Instance)[SYM_CELL];
  if (cellA === cellB) return 0;
  if (isCellEmptyFast(cellA)) return cellSize(cellB);
  if (isCellEmptyFast(cellB)) return cellSize(cellA);
  if (cellA.bm !== null && cellB.bm !== null) {
    return bitmapXorCard(cellA.bm, cellB.bm);
  }
  return cellSize(cellA) + cellSize(cellB) - 2 * cellAndCard(cellA, cellB);
};

proto.jaccardIndex = function jaccardIndex(this: RoaringBitmap32Instance, other: unknown): number {
  if (!(other instanceof RoaringBitmap32)) return -1;
  const cellA = this[SYM_CELL];
  const cellB = (other as RoaringBitmap32Instance)[SYM_CELL];
  if (cellA === cellB) {
    return cellSize(cellA) === 0 ? Number.NaN : 1;
  }
  if (cellA.bm !== null && cellB.bm !== null) {
    return bitmapJaccardIndex(cellA.bm, cellB.bm);
  }
  const sa = cellSize(cellA);
  const sb = cellSize(cellB);
  if (sa === 0 && sb === 0) return Number.NaN;
  const inter = cellAndCard(cellA, cellB);
  return inter / (sa + sb - inter);
};

proto.statistics = function statistics(this: RoaringBitmap32Instance): BitmapStatistics {
  const cell = this[SYM_CELL];
  const isFrozen = this[SYM_FROZEN] !== 0;
  if (cell.bm !== null) {
    return bitmapStatistics(cell.bm, isFrozen);
  }
  const f = cell.frozen;
  if (f !== null && f.croaring !== null) {
    return frozenStatistics(f.croaring, f.meta!, isFrozen);
  }
  return portableStatistics(f !== null && f.portable !== null ? f.portable : EMPTY_PORTABLE, isFrozen);
};

// ============================================================================
// Extraction & String Methods
// ============================================================================

proto.toUint32Array = function toUint32Array(
  this: RoaringBitmap32Instance,
  outputOrMaxSize?: unknown,
): Uint32Array {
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

proto.rangeUint32Array = function rangeUint32Array(
  this: RoaringBitmap32Instance,
  arg0?: unknown,
  arg1?: unknown,
  arg2?: unknown,
): Uint32Array {
  if (arguments.length === 0) {
    throw new Error(
      "RoaringBitmap32::rangeUint32Array - output argument must be a UInt32Array, Int32Array or ArrayBuffer",
    );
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
    const written =
      info.view.length > 0 ? this._fillRangeU32(offset, info.view.length, info.view) : 0;
    return finalizeU32Output(info, written);
  }

  // (output, offset?, limit?)
  const info = extractU32OutputBuffer(arg0, "rangeUint32Array");
  const offset =
    arguments.length >= 2 && arg1 !== undefined ? parseRangeU32LimitOrOffset(arg1, "offset") : 0;
  const limit =
    arguments.length >= 3 && arg2 !== undefined
      ? Math.min(parseRangeU32LimitOrOffset(arg2, "limit"), info.view.length)
      : info.view.length;
  const written = limit > 0 ? this._fillRangeU32(offset, limit, info.view) : 0;
  return finalizeU32Output(info, written);
};

proto.toArray = function toArray(
  this: RoaringBitmap32Instance,
  maxLengthOrOutput?: unknown,
  maxLength?: unknown,
  offset?: unknown,
): number[] {
  const sz = cellSize(this[SYM_CELL]);
  if (arguments.length === 0 || maxLengthOrOutput === undefined) {
    if (sz === 0) return [];
    const u32 = this.toUint32Array();
    const arr = new Array<number>(u32.length);
    for (let i = 0; i < u32.length; i++) arr[i] = u32[i];
    return arr;
  }
  if (typeof maxLengthOrOutput === "number") {
    if (Number.isNaN(maxLengthOrOutput) || maxLengthOrOutput <= 0 || sz === 0) return [];
    const n = Math.min(Math.floor(maxLengthOrOutput), sz);
    const u32 = this.toUint32Array(n);
    const arr = new Array<number>(u32.length);
    for (let i = 0; i < u32.length; i++) arr[i] = u32[i];
    return arr;
  }
  if (!Array.isArray(maxLengthOrOutput)) {
    throw new TypeError("RoaringBitmap32::toArray - argument must be an array");
  }
  const out = maxLengthOrOutput as number[];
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

proto.toReversed = function toReversed(
  this: RoaringBitmap32Instance,
  arg0?: unknown,
  arg1?: unknown,
  arg2?: unknown,
  arg3?: unknown,
): number[] {
  const sz = cellSize(this[SYM_CELL]);
  if (arguments.length === 0 || arg0 === undefined) {
    if (sz === 0) return [];
    const u32 = new Uint32Array(sz);
    const n = this._fillReversedU32(0, sz, u32);
    const arr = new Array<number>(n);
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
    const arr = new Array<number>(n);
    for (let i = 0; i < n; i++) arr[i] = u32[i];
    return arr;
  }
  if (!Array.isArray(arg0)) {
    throw new TypeError("RoaringBitmap32::toReversed - argument must be an array");
  }
  const out = arg0 as number[];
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

proto.toSet = function toSet(
  this: RoaringBitmap32Instance,
  maxLengthOrOutput?: unknown,
  maxLength?: unknown,
): Set<number> {
  const sz = cellSize(this[SYM_CELL]);
  if (arguments.length === 0 || maxLengthOrOutput === undefined) {
    const s = new Set<number>();
    if (sz > 0) {
      const u32 = this.toUint32Array();
      for (let i = 0; i < u32.length; i++) s.add(u32[i]);
    }
    return s;
  }
  if (typeof maxLengthOrOutput === "number") {
    const s = new Set<number>();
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
  const out = maxLengthOrOutput as Set<number>;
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

proto.toSorted = function toSorted(
  this: RoaringBitmap32Instance,
  cmp?: (a: number, b: number) => number,
): number[] {
  if (cmp && typeof cmp !== "function") {
    throw new TypeError(`${String(cmp)} is not a function`);
  }
  const result = this.toArray();
  return cmp ? result.sort(cmp) : result;
};

proto.toJSON = function toJSON(this: RoaringBitmap32Instance): number[] {
  return this.toArray();
};

proto.toString = function toString(): string {
  return "RoaringBitmap32";
};

proto.contentToString = function contentToString(
  this: RoaringBitmap32Instance,
  maxLength?: unknown,
): string {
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

proto.join = function join(this: RoaringBitmap32Instance, separator?: unknown): string {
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

// ============================================================================
// Serialization & Deserialization (Instance)
// ============================================================================

proto.getSerializationSizeInBytes = function getSerializationSizeInBytes(
  this: RoaringBitmap32Instance,
  format: unknown,
): number {
  const parsed = tryParseFormat(format, SerializationFormat, true);
  if (parsed === null || parsed === "uint32_array") {
    throw new Error("RoaringBitmap32::getSerializationSizeInBytes format argument was invalid");
  }
  const cell = this[SYM_CELL];
  const f = cell.frozen;
  if (parsed === "portable") {
    if (cell.bm !== null) return getPortableSizeInBytes(cell.bm);
    if (f !== null && f.portable !== null) return f.portable.byteLength;
    return getPortableSizeInBytes(cellAsBitmapData(cell));
  }
  if (parsed === "croaring") {
    if (cell.bm !== null) return getCroaringSizeInBytes(cell.bm);
    if (f !== null && f.portable !== null) {
      const portSize = f.portable.byteLength;
      const sizeAsArray = cellSize(cell) * 4 + 4;
      return portSize < sizeAsArray || sizeAsArray >= 0x00fffffe ? portSize + 1 : sizeAsArray + 1;
    }
    return getCroaringSizeInBytes(cellAsBitmapData(cell));
  }
  // parsed === "unsafe_frozen_croaring"
  if (cell.bm !== null) return getFrozenCroaringSizeInBytes(cell.bm);
  if (f !== null && f.croaring !== null) return f.croaring.byteLength;
  return getFrozenCroaringSizeInBytes(cellAsBitmapData(cell));
};

proto.serialize = function serialize(
  this: RoaringBitmap32Instance,
  arg1?: unknown,
  arg2?: unknown,
): Uint8Array {
  // Fast path: 1-arg `serialize('portable')` / `serialize(true)` (zero wrapper object allocations)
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
    errorMessage: "RoaringBitmap32 serialization format argument was invalid",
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
    if (cell.bm !== null) return serializePortable(cell.bm, buffer);
    if (f !== null && f.portable !== null) {
      return writeRawBytesOutput(f.portable, buffer, false);
    }
    return serializePortable(cellAsBitmapData(cell), buffer);
  }

  if (format === "croaring") {
    if (cell.bm !== null) return serializeCroaring(cell.bm, buffer);
    if (f !== null && f.portable !== null) {
      const flat = f.portable;
      const portSize = flat.byteLength;
      const sizeAsArray = cellSize(cell) * 4 + 4;
      if (portSize < sizeAsArray || sizeAsArray >= 0x00fffffe) {
        const reqLen = portSize + 1;
        if (buffer !== undefined) {
          if (buffer.byteLength < reqLen) {
            throw new Error("RoaringBitmap32 serialization buffer is too small");
          }
          const dest = toUint8Array(buffer)!;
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

  // format === "unsafe_frozen_croaring" (newly allocated output is 32-byte aligned)
  if (cell.bm !== null) return serializeFrozenCroaring(cell.bm, buffer);
  if (f !== null && f.croaring !== null) {
    return writeRawBytesOutput(f.croaring, buffer, true);
  }
  return serializeFrozenCroaring(cellAsBitmapData(cell), buffer);
};

proto.deserialize = function deserialize(
  this: RoaringBitmap32Instance,
  arg1?: unknown,
  arg2?: unknown,
): RoaringBitmap32Instance {
  checkNotFrozen(this);
  if (arg1 instanceof Uint8Array && (arg2 === "portable" || arg2 === true)) {
    const bm = arg1.byteLength === 0 ? EMPTY_BITMAP_DATA : deserializePortable(arg1);
    const cell = this[SYM_CELL];
    cell.bm = bm;
    cell.frozen = null;
    cell.version++;
    const sz = bm.size;
    const m = this as unknown as MutableBitmapProps;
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
    (this as unknown as MutableBitmapProps).isFrozen = true;
  }
  return this;
};

// ============================================================================
// Async & File Instance Methods
// ============================================================================

proto.serializeAsync = function serializeAsync(
  this: RoaringBitmap32Instance,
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
  this: RoaringBitmap32Instance,
  filePath: unknown,
  format: unknown,
): Promise<RoaringBitmap32Instance> {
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

proto.toUint32ArrayAsync = function toUint32ArrayAsync(
  this: RoaringBitmap32Instance,
  maxSizeOrOut?: unknown,
): Promise<Uint32Array> {
  const argLen = arguments.length;
  const acquired = beginTempFreeze(this);
  return Promise.resolve()
    .then(() => (argLen === 0 ? this.toUint32Array() : this.toUint32Array(maxSizeOrOut)))
    .finally(() => {
      endTempFreeze(this, acquired);
    });
};

// ============================================================================
// Iteration Methods
// ============================================================================

function iteratorMethod(this: RoaringBitmap32Instance): RoaringBitmap32IteratorInstance {
  return new RoaringBitmap32Iterator(this);
}

proto[Symbol.iterator] = iteratorMethod;
proto.iterator = iteratorMethod;
proto.keys = iteratorMethod;
proto.values = iteratorMethod;

proto.reverseIterator = function reverseIterator(
  this: RoaringBitmap32Instance,
): RoaringBitmap32IteratorInstance {
  return new RoaringBitmap32ReverseIterator(this);
};

proto.entries = function* entries(
  this: RoaringBitmap32Instance,
): Generator<[number, number], void, undefined> {
  for (const v of this) {
    yield [v, v];
  }
};

// ============================================================================
// Higher-Order Collection Methods
// ============================================================================

proto.forEach = function forEach(
  this: RoaringBitmap32Instance,
  fn: (v: number, i: number, bm: RoaringBitmap32Instance) => void,
  thisArg?: unknown,
): RoaringBitmap32Instance {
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
  this: RoaringBitmap32Instance,
  fn: (v: number, i: number, bm: RoaringBitmap32Instance) => T,
  thisArg?: unknown,
  output?: T[],
): T[] {
  if (typeof fn !== "function") {
    throw new TypeError(`${String(fn)} is not a function`);
  }
  if (!output) {
    const result = new Array<T>(cellSize(this[SYM_CELL]));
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

proto.filter = function filter(
  this: RoaringBitmap32Instance,
  fn: (v: number, i: number, bm: RoaringBitmap32Instance) => unknown,
  thisArg?: unknown,
  output: number[] = [],
): number[] {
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
  this: RoaringBitmap32Instance,
  fn: (v: number, i: number, bm: RoaringBitmap32Instance) => unknown,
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
  this: RoaringBitmap32Instance,
  fn: (v: number, i: number, bm: RoaringBitmap32Instance) => unknown,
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
  this: RoaringBitmap32Instance,
  fn: (v: number, i: number, bm: RoaringBitmap32Instance) => unknown,
  thisArg?: unknown,
): number | undefined {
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
  this: RoaringBitmap32Instance,
  fn: (v: number, i: number, bm: RoaringBitmap32Instance) => unknown,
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

proto.reduce = function reduce<T = number>(
  this: RoaringBitmap32Instance,
  fn: (acc: T, v: number, i: number, bm: RoaringBitmap32Instance) => T,
  initialValue: T = 0 as unknown as T,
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

proto.reduceRight = function reduceRight<T = number>(
  this: RoaringBitmap32Instance,
  fn: (acc: T, v: number, i: number, bm: RoaringBitmap32Instance) => T,
  initialValue: T = 0 as unknown as T,
): T {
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

// ============================================================================
// ES2025 Set Methods
// ============================================================================

interface SetLike32 {
  size: number;
  has(v: number): boolean;
  keys(): Iterator<number>;
}

proto.union = function union(
  this: RoaringBitmap32Instance,
  other?: unknown,
): RoaringBitmap32Instance | Set<number> {
  if (other instanceof RoaringBitmap32) {
    return RoaringBitmap32.or(this, other);
  }
  const result = this.toSet();
  if (other) {
    const iter = (other as SetLike32).keys();
    let step: IteratorResult<number>;
    while (!(step = iter.next()).done) {
      result.add(step.value);
    }
  }
  return result;
};

proto.intersection = function intersection(
  this: RoaringBitmap32Instance,
  other?: unknown,
): RoaringBitmap32Instance | Set<number> {
  if (other instanceof RoaringBitmap32) {
    return RoaringBitmap32.and(this, other);
  }
  const result = new Set<number>();
  if (other) {
    const s = other as SetLike32;
    if (cellSize(this[SYM_CELL]) <= s.size) {
      for (const v of this) {
        if (s.has(v)) result.add(v);
      }
    } else {
      const iter = s.keys();
      let step: IteratorResult<number>;
      while (!(step = iter.next()).done) {
        if (hasImpl.call(this, step.value)) result.add(step.value);
      }
    }
  }
  return result;
};

proto.difference = function difference(
  this: RoaringBitmap32Instance,
  other?: unknown,
): RoaringBitmap32Instance | Set<number> {
  if (other instanceof RoaringBitmap32) {
    return RoaringBitmap32.andNot(this, other);
  }
  const result = new Set<number>();
  const s = other as SetLike32 | null | undefined;
  for (const v of this) {
    if (!s || !s.has(v)) result.add(v);
  }
  return result;
};

proto.symmetricDifference = function symmetricDifference(
  this: RoaringBitmap32Instance,
  other?: unknown,
): RoaringBitmap32Instance | Set<number> {
  if (other instanceof RoaringBitmap32) {
    return RoaringBitmap32.xor(this, other);
  }
  const result = this.toSet();
  if (other) {
    const iter = (other as SetLike32).keys();
    let step: IteratorResult<number>;
    while (!(step = iter.next()).done) {
      const v = step.value;
      if (result.has(v)) result.delete(v);
      else result.add(v);
    }
  }
  return result;
};

proto.isSupersetOf = function isSupersetOf(
  this: RoaringBitmap32Instance,
  other?: unknown,
): boolean {
  if (other instanceof RoaringBitmap32) {
    return this.isSuperset(other);
  }
  if (!other) return true;
  const s = other as SetLike32;
  if (cellSize(this[SYM_CELL]) < s.size) return false;
  const iter = s.keys();
  let step: IteratorResult<number>;
  while (!(step = iter.next()).done) {
    if (!hasImpl.call(this, step.value)) return false;
  }
  return true;
};

proto.isSubsetOf = function isSubsetOf(this: RoaringBitmap32Instance, other?: unknown): boolean {
  if (other instanceof RoaringBitmap32) {
    return this.isSubset(other);
  }
  if (!other) return cellSize(this[SYM_CELL]) === 0;
  const s = other as SetLike32;
  if (cellSize(this[SYM_CELL]) > s.size) return false;
  for (const v of this) {
    if (!s.has(v)) return false;
  }
  return true;
};

proto.isDisjointFrom = function isDisjointFrom(
  this: RoaringBitmap32Instance,
  other?: unknown,
): boolean {
  if (other instanceof RoaringBitmap32) {
    return !this.intersects(other);
  }
  if (!other) return true;
  const s = other as SetLike32;
  if (cellSize(this[SYM_CELL]) <= s.size) {
    for (const v of this) {
      if (s.has(v)) return false;
    }
  } else {
    const iter = s.keys();
    let step: IteratorResult<number>;
    while (!(step = iter.next()).done) {
      if (hasImpl.call(this, step.value)) return false;
    }
  }
  return true;
};

// ============================================================================
// Static Methods
// ============================================================================

RoaringBitmap32.from = RoaringBitmap32;

RoaringBitmap32.of = function of(): RoaringBitmap32Instance {
  const len = arguments.length;
  if (len === 0) return new RoaringBitmap32();
  const valid = new Uint32Array(len);
  let n = 0;
  for (let i = 0; i < len; i++) {
    const v = toUint32Fast(arguments[i]);
    if (v >= 0) valid[n++] = v;
  }
  if (n === 0) return new RoaringBitmap32();
  return createFromBitmapData(bitmapFromUnsortedU32(valid, n));
};

RoaringBitmap32.fromRange = function fromRange(
  start?: unknown,
  end?: unknown,
  step?: unknown,
): RoaringBitmap32Instance {
  const params = parseRangeParams(start, end);
  if (params === null) return new RoaringBitmap32();
  let stepU32 = 1;
  if (typeof step === "number") {
    stepU32 = step >>> 0;
    if (stepU32 === 0) stepU32 = 1;
  }
  return createFromBitmapData(bitmapFromRange(params[0], params[1], stepU32));
};

RoaringBitmap32.addOffset = function addOffset(
  bitmap: unknown,
  offset: unknown,
): RoaringBitmap32Instance {
  if (arguments.length < 2 || !(bitmap instanceof RoaringBitmap32)) {
    throw new TypeError("RoaringBitmap32::addOffset expects a RoaringBitmap32 and a number");
  }
  let off = +(offset as number);
  if (Number.isNaN(off)) {
    off = 0;
  } else if (off > UINT32_RANGE) {
    off = UINT32_RANGE;
  } else if (off < -UINT32_RANGE) {
    off = -UINT32_RANGE;
  } else {
    off = Math.trunc(off);
  }
  const bm = cellAsBitmapData((bitmap as RoaringBitmap32Instance)[SYM_CELL]);
  return createFromBitmapData(bitmapAddOffset(bm, off));
};

RoaringBitmap32.and = function and(a: unknown, b: unknown): RoaringBitmap32Instance {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap32) || !(b instanceof RoaringBitmap32)) {
    throw new TypeError("RoaringBitmap32::and expects two RoaringBitmap32 instances");
  }
  const cellA = (a as RoaringBitmap32Instance)[SYM_CELL];
  const cellB = (b as RoaringBitmap32Instance)[SYM_CELL];
  if (cellA === cellB) return createFromBitmapData(cellCloneToBitmapData(cellA));
  if (isCellEmptyFast(cellA) || isCellEmptyFast(cellB)) {
    return createFromBitmapData(createEmptyBitmapData(0));
  }
  return createFromBitmapData(cellAnd(cellA, cellB));
};

RoaringBitmap32.or = function or(a: unknown, b: unknown): RoaringBitmap32Instance {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap32) || !(b instanceof RoaringBitmap32)) {
    throw new TypeError("RoaringBitmap32::or expects two RoaringBitmap32 instances");
  }
  const cellA = (a as RoaringBitmap32Instance)[SYM_CELL];
  const cellB = (b as RoaringBitmap32Instance)[SYM_CELL];
  if (cellA === cellB) return createFromBitmapData(cellCloneToBitmapData(cellA));
  if (isCellEmptyFast(cellA)) return createFromBitmapData(cellCloneToBitmapData(cellB));
  if (isCellEmptyFast(cellB)) return createFromBitmapData(cellCloneToBitmapData(cellA));
  return createFromBitmapData(bitmapOr(cellAsBitmapData(cellA), cellAsBitmapData(cellB)));
};

RoaringBitmap32.andNot = function andNot(a: unknown, b: unknown): RoaringBitmap32Instance {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap32) || !(b instanceof RoaringBitmap32)) {
    throw new TypeError("RoaringBitmap32::andnot expects two RoaringBitmap32 instances");
  }
  const cellA = (a as RoaringBitmap32Instance)[SYM_CELL];
  const cellB = (b as RoaringBitmap32Instance)[SYM_CELL];
  if (cellA === cellB || isCellEmptyFast(cellA)) {
    return createFromBitmapData(createEmptyBitmapData(0));
  }
  if (isCellEmptyFast(cellB)) return createFromBitmapData(cellCloneToBitmapData(cellA));
  return createFromBitmapData(bitmapAndNot(cellAsBitmapData(cellA), cellAsBitmapData(cellB)));
};

RoaringBitmap32.xor = function xor(a: unknown, b: unknown): RoaringBitmap32Instance {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap32) || !(b instanceof RoaringBitmap32)) {
    throw new TypeError("RoaringBitmap32::xor expects two RoaringBitmap32 instances");
  }
  const cellA = (a as RoaringBitmap32Instance)[SYM_CELL];
  const cellB = (b as RoaringBitmap32Instance)[SYM_CELL];
  if (cellA === cellB) {
    return createFromBitmapData(createEmptyBitmapData(0));
  }
  if (isCellEmptyFast(cellA)) return createFromBitmapData(cellCloneToBitmapData(cellB));
  if (isCellEmptyFast(cellB)) return createFromBitmapData(cellCloneToBitmapData(cellA));
  return createFromBitmapData(bitmapXor(cellAsBitmapData(cellA), cellAsBitmapData(cellB)));
};

function runMany(isXor: boolean, args: IArguments): RoaringBitmap32Instance {
  const list: ArrayLike<unknown> = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
  const count = list.length;
  if (count === 0) return new RoaringBitmap32();
  if (count === 1) return new RoaringBitmap32(list[0]);

  const errMsg = isXor
    ? "RoaringBitmap32::xorMany accepts only RoaringBitmap32 instances"
    : "RoaringBitmap32::orMany accepts only RoaringBitmap32 instances";

  const activeBms: BitmapData[] = [];
  for (let i = 0; i < count; i++) {
    const bm = list[i];
    if (!(bm instanceof RoaringBitmap32)) {
      throw new TypeError(errMsg);
    }
    const cell = (bm as RoaringBitmap32Instance)[SYM_CELL];
    if ((!isXor || i >= 2) && isCellEmptyFast(cell)) {
      continue;
    }
    activeBms.push(cellAsBitmapData(cell));
  }

  if (activeBms.length === 0) return createFromBitmapData(createEmptyBitmapData(0));
  if (activeBms.length === 1) return createFromBitmapData(bitmapClone(activeBms[0]));
  return createFromBitmapData(isXor ? bitmapXorMany(activeBms) : bitmapOrMany(activeBms));
}

RoaringBitmap32.orMany = function orMany(): RoaringBitmap32Instance {
  return runMany(false, arguments);
};

RoaringBitmap32.xorMany = function xorMany(): RoaringBitmap32Instance {
  return runMany(true, arguments);
};

RoaringBitmap32.swap = function swap(a: unknown, b: unknown): void {
  if (arguments.length < 2 || !(a instanceof RoaringBitmap32) || !(b instanceof RoaringBitmap32)) {
    throw new TypeError("RoaringBitmap32::swap expects two RoaringBitmap32 instances");
  }
  const bmA = a as RoaringBitmap32Instance;
  const bmB = b as RoaringBitmap32Instance;
  if (bmA[SYM_FROZEN] !== 0 || bmB[SYM_FROZEN] !== 0) {
    throw new Error(FROZEN_ERROR_MSG);
  }
  if (bmA === bmB || bmA[SYM_CELL] === bmB[SYM_CELL]) return;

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

RoaringBitmap32.deserialize = function deserialize(
  arg1?: unknown,
  arg2?: unknown,
): RoaringBitmap32Instance {
  // Fast path: 99% common call `deserialize(u8, 'portable' | true)` or swapped order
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

RoaringBitmap32.unsafeFrozenView = function unsafeFrozenView(
  arg1?: unknown,
  arg2?: unknown,
): RoaringBitmap32Instance {
  // Fast path: `(Uint8Array, 'unsafe_frozen_portable' | 'unsafe_frozen_croaring')`
  if (arg1 instanceof Uint8Array) {
    if (arg2 === "unsafe_frozen_portable") {
      const hdr = validatePortableHeaderFast(arg1);
      if (hdr === null) {
        throw new Error("RoaringBitmap32::unsafeFrozenView failed to deserialize the input");
      }
      const viewBytes = hdr.consumed === arg1.byteLength ? arg1 : arg1.subarray(0, hdr.consumed);
      return createFromCell(
        createCell(null, { portable: viewBytes, croaring: null, meta: null, size: hdr.size }),
        -2,
      );
    }
    if (arg2 === "unsafe_frozen_croaring") {
      if ((arg1.byteOffset & 31) !== 0) {
        throw new Error(
          "RoaringBitmap32::unsafeFrozenView with format unsafe_frozen_croaring requires the buffer to be 32 bytes aligned. " +
            "You can use bufferAlignedAlloc, bufferAlignedAllocUnsafe or ensureBufferAligned exposed by the roaring library.",
        );
      }
      const meta = parseFrozenCroaringMeta(arg1);
      if (meta === null) {
        throw new Error("RoaringBitmap32::unsafeFrozenView failed to deserialize the input");
      }
      return createFromCell(
        createCell(null, { portable: null, croaring: arg1, meta, size: -1 }),
        -2,
      );
    }
  }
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
    return createFromCell(createCell(null, { portable: null, croaring: u8, meta, size: -1 }), -2);
  }

  // format === "unsafe_frozen_portable"
  const hdr = validatePortableHeaderFast(u8);
  if (hdr === null) {
    throw new Error("RoaringBitmap32::unsafeFrozenView failed to deserialize the input");
  }
  const viewBytes = hdr.consumed === u8.byteLength ? u8 : u8.subarray(0, hdr.consumed);
  // True zero-copy, zero-container-build hard-frozen view over caller's portable bytes
  return createFromCell(createCell(null, { portable: viewBytes, croaring: null, meta: null, size: hdr.size }), -2);
};

RoaringBitmap32.deserializeAsync = function deserializeAsync(
  arg1?: unknown,
  arg2?: unknown,
  cb?: unknown,
): Promise<RoaringBitmap32Instance> | undefined {
  const callback =
    typeof cb === "function"
      ? (cb as (err: unknown, res: RoaringBitmap32Instance | undefined) => void)
      : undefined;
  return dispatchCallbackOrPromise(callback, () => RoaringBitmap32.deserialize(arg1, arg2));
};

function normalizeFileReadError(err: unknown, filePath: string): unknown {
  if (err && typeof err === "object" && (err as { code?: unknown }).code === "ENOENT") {
    const e = err as { message: string; syscall?: string; path?: string };
    e.message = `ENOENT, No such file or directory, open '${filePath}'`;
    if (!e.syscall) e.syscall = "open";
    if (!e.path) e.path = filePath;
  }
  return err;
}

RoaringBitmap32.deserializeFile = function deserializeFile(
  filePath: unknown,
  format: unknown,
): RoaringBitmap32Instance {
  if (typeof filePath !== "string" || filePath.length === 0) {
    throw new TypeError("RoaringBitmap32::deserializeFile expects a valid file path");
  }
  const parsed = tryParseFormat(format, FileDeserializationFormat, true);
  if (parsed === null) {
    throw new Error("RoaringBitmap32::deserializeFile format argument was invalid");
  }
  const fs = getNodeFs();
  let buf: Uint8Array;
  try {
    buf = fs.readFileSync(filePath);
  } catch (err) {
    throw normalizeFileReadError(err, filePath);
  }
  return RoaringBitmap32.deserialize(buf, parsed);
};

RoaringBitmap32.deserializeFileAsync = function deserializeFileAsync(
  filePath: unknown,
  format: unknown,
  cb?: unknown,
): Promise<RoaringBitmap32Instance> | undefined {
  const callback =
    typeof cb === "function"
      ? (cb as (err: unknown, res: RoaringBitmap32Instance | undefined) => void)
      : undefined;
  return dispatchCallbackOrPromise(callback, async () => {
    if (typeof filePath !== "string" || filePath.length === 0) {
      throw new TypeError("RoaringBitmap32::deserializeFileAsync expects a valid file path");
    }
    const parsed = tryParseFormat(format, FileDeserializationFormat, true);
    if (parsed === null) {
      throw new Error("RoaringBitmap32::deserializeFileAsync format argument was invalid");
    }
    const fs = getNodeFs();
    let buf: Uint8Array;
    try {
      buf = await fs.promises.readFile(filePath);
    } catch (err) {
      throw normalizeFileReadError(err, filePath);
    }
    return RoaringBitmap32.deserialize(buf, parsed);
  });
};

RoaringBitmap32.deserializeParallelAsync = function deserializeParallelAsync(
  buffers: unknown,
  format: unknown,
  cb?: unknown,
): Promise<RoaringBitmap32Instance[]> | undefined {
  const callback =
    typeof cb === "function"
      ? (cb as (err: unknown, res: RoaringBitmap32Instance[] | undefined) => void)
      : undefined;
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
    const result = new Array<RoaringBitmap32Instance>(len);
    for (let i = 0; i < len; i++) {
      result[i] = RoaringBitmap32.deserialize(buffers[i], parsed);
    }
    return result;
  });
};

RoaringBitmap32.fromArrayAsync = function fromArrayAsync(
  values?: unknown,
  cb?: unknown,
): Promise<RoaringBitmap32Instance> | undefined {
  if (values instanceof RoaringBitmap32) {
    throw new TypeError(
      "RoaringBitmap32::fromArrayAsync cannot be called with a RoaringBitmap32 instance",
    );
  }
  let input = values;
  let callback =
    typeof cb === "function"
      ? (cb as (err: unknown, res: RoaringBitmap32Instance | undefined) => void)
      : undefined;
  if (typeof values === "function") {
    callback = values as (err: unknown, res: RoaringBitmap32Instance | undefined) => void;
    input = undefined;
  }
  return dispatchCallbackOrPromise(callback, () => {
    const bm = new RoaringBitmap32(input);
    bm.runOptimize();
    bm.shrinkToFit();
    return bm;
  });
};

RoaringBitmap32.getInstancesCount = function getInstancesCount(): number {
  return _instancesCount;
};

// Keep `bitmapToUint32Array` imported-check happy if needed
void bitmapToUint32Array;
