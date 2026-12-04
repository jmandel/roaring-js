/**
 * Core monomorphic data structures and constants
 * for the 100% Pure TypeScript Roaring Bitmap 32-bit engine.
 *
 * Uses strictly erasable TypeScript syntax (no `enum`, no `namespace`, no parameter properties)
 * so all modules execute directly in Node 24+, Bun, and Deno with zero transpilation.
 */

export const TYPE_ARRAY = 0 as const;
export const TYPE_BITSET = 1 as const;
export const TYPE_RUN = 2 as const;

export type ContainerType = typeof TYPE_ARRAY | typeof TYPE_BITSET | typeof TYPE_RUN;
export type ContainerData = Uint16Array | Int32Array;

export const MAX_ARRAY_CARD = 4096;
export const BITSET_WORDS = 2048; // 2048 x Int32 = 8192 bytes (65536 bits)
export const BITSET_BYTES = 8192;

export const SERIAL_COOKIE_NO_RUN = 12346;
export const SERIAL_COOKIE = 12347;
export const NO_OFFSET_THRESHOLD = 4;

export const CROARING_SERIALIZATION_ARRAY_UINT32 = 1;
export const CROARING_SERIALIZATION_CONTAINER = 2;
export const MAX_SERIALIZATION_ARRAY_SIZE_IN_BYTES = 0x00ffffff;

export const FROZEN_COOKIE = 13766; // 0x35C6
export const TYPECODE_BITSET = 1;
export const TYPECODE_ARRAY = 2;
export const TYPECODE_RUN = 3;

export const UINT32_MAX = 0xffffffff;
export const UINT32_RANGE = 4294967296;

/**
 * Monomorphic parallel-array container storage for a 32-bit Roaring bitmap.
 *
 * - `TYPE_ARRAY (0)`: `Uint16Array` of length `card` (sorted low 16-bit values, `1 <= card <= 4096`)
 * - `TYPE_BITSET (1)`: `Int32Array` of length `2048` (unboxed 32-bit machine words for V8 TurboFan)
 * - `TYPE_RUN (2)`: `Uint16Array` of length `2 * nRuns` (`[start0, lenMinus1_0, ...]`, `1 <= card <= 65536`)
 */
export interface BitmapData {
  keys: Uint16Array;
  types: Uint8Array;
  cards: Int32Array;
  data: ContainerData[];
  len: number; // active container count
  size: number; // total cardinality (0..=4294967296), or -1 if lazy
  // Inline 1-container fast storage (active when d0 !== null; then len === 1 and keys.length === 0)
  k0: number;
  t0: number;
  c0: number;
  d0: ContainerData | null;
  // Compact multi-container storage for small bitmaps (active when packed !== null; then len >= 2, no bitsets)
  packed: Uint16Array | null;
}

export interface BitmapStatistics {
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

/**
 * O(chunk) forward & reverse iteration cursor state for `BitmapData`,
 * frozen portable views, and frozen CRoaring views.
 */
export interface BitmapChunkState {
  done: boolean;
  numC: number;
  ci: number;
  cLoaded: boolean;
  type: number; // container type or frozen typecode
  hi: number; // key << 16
  cnt: number; // card (array/bitset) or nRuns (run)
  off: number; // byte offset for frozen views, unused (0) for BitmapData
  sub: number; // element/run/word index
  runOff: number; // offset inside current run
  word: number; // active int32 bitset word
  wordLoaded: boolean;
}

export interface PortableHeader {
  numContainers: number;
  hasRun: boolean;
  rbOff: number;
  descOff: number;
  hasOffsets: boolean;
  offsetsOff: number;
  dataStart: number;
  size: number;
}

export interface PortableFastValidation {
  size: number;
  consumed: number;
}

export interface FrozenCroaringMeta {
  numC: number;
  keysOff: number;
  countsOff: number;
  typecodesOff: number;
  bitsetZoneSize: number;
  runZoneSize: number;
  arrayZoneSize: number;
  nonRunCard: number;
  offsets: Uint32Array | null;
  runCards: Uint32Array | null;
}

export const EMPTY_KEYS = new Uint16Array(0);
export const EMPTY_TYPES = new Uint8Array(0);
export const EMPTY_CARDS = new Int32Array(0);
export const EMPTY_DATA: ContainerData[] = Object.freeze([]) as unknown as ContainerData[];

/**
 * Shared singleton for empty 0-container bitmaps.
 * Callers MUST copy-on-write before mutating.
 * Intentionally NOT Object.freeze()d so every BitmapData shares one monomorphic V8 hidden class.
 */
export const EMPTY_BITMAP_DATA: BitmapData = {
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
  packed: null,
};

export function createEmptyBitmapData(cap = 0): BitmapData {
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
      packed: null,
    };
  }
  return {
    keys: new Uint16Array(cap),
    types: new Uint8Array(cap),
    cards: new Int32Array(cap),
    data: new Array<ContainerData>(cap),
    len: 0,
    size: 0,
    k0: 0,
    t0: 0,
    c0: 0,
    d0: null,
    packed: null,
  };
}

export function createSingleContainerBitmapData(
  key: number,
  type: number,
  card: number,
  data: ContainerData,
): BitmapData {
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
    packed: null,
  };
}

export function createPackedBitmapData(
  len: number,
  size: number,
  packed: Uint16Array,
): BitmapData {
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
    packed,
  };
}

/**
 * Strict V8 `IsUint32` check matching `roaring@2.7.0`:
 * accepts integer numbers in `[0, 0xFFFFFFFF]` and rejects `-0`, floats, NaN, strings, etc.
 */
export function isStrictUint32(val: unknown): val is number {
  return typeof val === "number" && (val >>> 0) === val && (val !== 0 || 1 / val === Infinity);
}
