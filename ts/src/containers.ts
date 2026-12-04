/**
 * Ultra-optimized 100% Pure TypeScript Roaring Bitmap 32-bit container & bitmap kernels.
 *
 * Engineered for maximum V8 TurboFan speed:
 * - 16-word Harley-Seal CSA bitset kernels operating exclusively on unboxed Int32Array(2048) words
 * - 4x unrolled short-circuiting intersects / isSubset / equals bitset kernels
 * - Galloping & scatter-to-bitset array kernels
 * - Exact CRoaring 4.5.0 container-type parity across all binary, multi-way, range, and optimize ops
 * - O(E + K) bucketed key grouping for orMany/xorMany with lazy O(N log N) binary min-heap run-key resolution
 * - Bucketed counting-sort + bitset-scatter bitmapFromUnsortedU32
 * - 100% Pure TypeScript with zero Wasm/native dependencies
 */

import {
  BITSET_BYTES,
  BITSET_WORDS,
  EMPTY_CARDS,
  EMPTY_DATA,
  EMPTY_KEYS,
  EMPTY_TYPES,
  MAX_ARRAY_CARD,
  TYPE_ARRAY,
  TYPE_BITSET,
  TYPE_RUN,
  UINT32_MAX,
  UINT32_RANGE,
  createEmptyBitmapData,
  createPackedBitmapData,
  createSingleContainerBitmapData,
} from "./types.ts";
import type {
  BitmapChunkState,
  BitmapData,
  BitmapStatistics,
  ContainerData,
} from "./types.ts";
import { allocUninitArrayBuffer } from "./formats.ts";

// ============================================================================
// Reusable module-level scratch buffers & POP16 LUT (zero per-op alloc)
// ============================================================================

const EMPTY_U16 = new Uint16Array(0);
const SCRATCH_BS_I32 = new Int32Array(BITSET_WORDS);
const SCRATCH_ARR_U16 = new Uint16Array(MAX_ARRAY_CARD * 2);
const SCRATCH_RUNS_U16 = new Uint16Array(65536); // up to 32768 run pairs (start, len_m1)
const SCRATCH_RUNS2_U16 = new Uint16Array(65536);
const SCRATCH_U32 = new Uint32Array(65536);

// Single-slab bitset staging area: up to 64 bitset containers flushed in ONE allocUninitArrayBuffer
const BS_SLAB_CAP = 64;
const SCRATCH_BS_SLAB = new Int32Array(BS_SLAB_CAP * BITSET_WORDS);
const SCRATCH_BS_VIEWS: Int32Array[] = new Array<Int32Array>(BS_SLAB_CAP);
for (let i = 0; i < BS_SLAB_CAP; i++) {
  SCRATCH_BS_VIEWS[i] = SCRATCH_BS_SLAB.subarray(i * BITSET_WORDS, (i + 1) * BITSET_WORDS);
}
const SLAB_OUT_IDX = new Int32Array(BS_SLAB_CAP);

// Zero-alloc staging views for inline 1-container (`d0`) & compact multi-container (`packed`) bitmaps
let VIEW_KEYS_A = new Uint16Array(96);
let VIEW_TYPES_A = new Uint8Array(96);
let VIEW_CARDS_A = new Int32Array(96);
let VIEW_DATA_A: ContainerData[] = new Array<ContainerData>(96).fill(EMPTY_U16);

let VIEW_KEYS_B = new Uint16Array(96);
let VIEW_TYPES_B = new Uint8Array(96);
let VIEW_CARDS_B = new Int32Array(96);
let VIEW_DATA_B: ContainerData[] = new Array<ContainerData>(96).fill(EMPTY_U16);

function bindViewA(bm: BitmapData): void {
  if (bm.d0 !== null) {
    VIEW_KEYS_A[0] = bm.k0;
    VIEW_TYPES_A[0] = bm.t0;
    VIEW_CARDS_A[0] = bm.c0;
    VIEW_DATA_A[0] = bm.d0;
    return;
  }
  const p = bm.packed!;
  const nc = bm.len;
  if (VIEW_KEYS_A.length < nc) {
    VIEW_KEYS_A = new Uint16Array(nc);
    VIEW_TYPES_A = new Uint8Array(nc);
    VIEW_CARDS_A = new Int32Array(nc);
    VIEW_DATA_A = new Array<ContainerData>(nc).fill(EMPTY_U16);
  }
  const endSentinel = p[nc << 2];
  for (let i = 0; i < nc; i++) {
    const h = i << 2;
    VIEW_KEYS_A[i] = p[h];
    VIEW_TYPES_A[i] = p[h + 1];
    VIEW_CARDS_A[i] = p[h + 2] + 1;
    const off = p[h + 3];
    const end = i + 1 < nc ? p[((i + 1) << 2) + 3] : endSentinel;
    VIEW_DATA_A[i] = p.subarray(off, end);
  }
}

function clearViewA(bm: BitmapData): void {
  if (bm.d0 !== null) {
    VIEW_DATA_A[0] = EMPTY_U16;
  } else if (bm.packed !== null) {
    const nc = bm.len;
    for (let i = 0; i < nc; i++) VIEW_DATA_A[i] = EMPTY_U16;
  }
}

function bindViewB(bm: BitmapData): void {
  if (bm.d0 !== null) {
    VIEW_KEYS_B[0] = bm.k0;
    VIEW_TYPES_B[0] = bm.t0;
    VIEW_CARDS_B[0] = bm.c0;
    VIEW_DATA_B[0] = bm.d0;
    return;
  }
  const p = bm.packed!;
  const nc = bm.len;
  if (VIEW_KEYS_B.length < nc) {
    VIEW_KEYS_B = new Uint16Array(nc);
    VIEW_TYPES_B = new Uint8Array(nc);
    VIEW_CARDS_B = new Int32Array(nc);
    VIEW_DATA_B = new Array<ContainerData>(nc).fill(EMPTY_U16);
  }
  const endSentinel = p[nc << 2];
  for (let i = 0; i < nc; i++) {
    const h = i << 2;
    VIEW_KEYS_B[i] = p[h];
    VIEW_TYPES_B[i] = p[h + 1];
    VIEW_CARDS_B[i] = p[h + 2] + 1;
    const off = p[h + 3];
    const end = i + 1 < nc ? p[((i + 1) << 2) + 3] : endSentinel;
    VIEW_DATA_B[i] = p.subarray(off, end);
  }
}

function clearViewB(bm: BitmapData): void {
  if (bm.d0 !== null) {
    VIEW_DATA_B[0] = EMPTY_U16;
  } else if (bm.packed !== null) {
    const nc = bm.len;
    for (let i = 0; i < nc; i++) VIEW_DATA_B[i] = EMPTY_U16;
  }
}

// Reusable interval buffer & iterative quicksort stack for sparse interval-merge in `bitmapOrMany`
let OR_INTERVALS_U32 = new Uint32Array(2048);
const SORT_STACK_I32 = new Int32Array(128);

function ensureOrIntervalsCap(n: number): void {
  if (OR_INTERVALS_U32.length < n) {
    let cap = OR_INTERVALS_U32.length;
    while (cap < n) cap <<= 1;
    OR_INTERVALS_U32 = new Uint32Array(cap);
  }
}

function sortU32InPlace(arr: Uint32Array, n: number): void {
  if (n <= 1) return;
  if (n <= 24) {
    for (let i = 1; i < n; i++) {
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
      for (let i = lo + 1; i <= hi; i++) {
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
    const mid = (lo + hi) >>> 1;
    // Median-of-three pivot
    let a = arr[lo];
    let b = arr[mid];
    let c = arr[hi];
    if (a > b) { const t = a; a = b; b = t; }
    if (b > c) { const t = b; b = c; c = t; if (a > b) { const t2 = a; a = b; b = t2; } }
    arr[lo] = a;
    arr[mid] = b;
    arr[hi] = c;
    const pivot = b;

    let i = lo;
    let j = hi;
    for (;;) {
      while (arr[i] < pivot) i++;
      while (arr[j] > pivot) j--;
      if (i >= j) break;
      const t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
      i++;
      j--;
    }
    // Push larger partition first to bound stack depth to O(log n)
    if (j - lo > hi - (j + 1)) {
      if (lo < j) { stack[sp++] = lo; stack[sp++] = j; }
      if (j + 1 < hi) { stack[sp++] = j + 1; stack[sp++] = hi; }
    } else {
      if (j + 1 < hi) { stack[sp++] = j + 1; stack[sp++] = hi; }
      if (lo < j) { stack[sp++] = lo; stack[sp++] = j; }
    }
  }
}

// Reusable out-registers for zero-alloc run & container conversion helpers
let _runOutN = 0;
let _resType = 0;
let _resCard = 0;
let _resData: ContainerData = EMPTY_U16;

// Reusable per-slot metadata for single-pass direct-scatter multi-key `bitmapOrMany` (<= 64 keys)
const SLOT_KEY = new Uint16Array(BS_SLAB_CAP);
const SLOT_COUNT = new Int32Array(BS_SLAB_CAP);
const SLOT_BM0 = new Int32Array(BS_SLAB_CAP);
const SLOT_CI0 = new Int32Array(BS_SLAB_CAP);
const SLOT_BM1 = new Int32Array(BS_SLAB_CAP);
const SLOT_CI1 = new Int32Array(BS_SLAB_CAP);
const SLOT_FLAGS = new Uint8Array(BS_SLAB_CAP); // bit0=full, bit1=run, bit2=bitset, bit3=dstInit
const SLOT_NUM_ARR = new Int32Array(BS_SLAB_CAP);
const SLOT_ARR_CARD = new Int32Array(BS_SLAB_CAP);
const SLOT_ORDER = new Int32Array(BS_SLAB_CAP);
const SLOT_OUT_CARD = new Int32Array(BS_SLAB_CAP);
const SLOT_OUT_KIND = new Uint8Array(BS_SLAB_CAP); // 0=skip/special, 1=bitset, 2=array, 3=run, 4=full

// Reusable flat bump-arena & heap buffers for `orManyHeapRunKeys` (zero per-merge GC allocs)
let sumHeapSizes = new Int32Array(1024);
let sumHeapIds = new Int32Array(1024);
let sumSlotOff = new Int32Array(1024);
let sumSlotLen = new Int32Array(1024);
let sumArenaKeys = new Uint16Array(4096);
let sumArenaTypes = new Uint8Array(4096);
let sumArenaVals = new Int32Array(4096);

function ensureSumHeapCap(n: number): void {
  if (sumHeapSizes.length < n) {
    let cap = sumHeapSizes.length;
    while (cap < n) cap <<= 1;
    sumHeapSizes = new Int32Array(cap);
    sumHeapIds = new Int32Array(cap);
    sumSlotOff = new Int32Array(cap);
    sumSlotLen = new Int32Array(cap);
  }
}

function ensureSumArenaCap(n: number): void {
  if (sumArenaKeys.length < n) {
    let cap = sumArenaKeys.length;
    while (cap < n) cap <<= 1;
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

// 64 KiB 16-bit popcount lookup table (L2-resident, zero bounds check on `w & 0xffff` / `w >>> 16`)
const POP16 = new Uint8Array(65536);
for (let i = 1; i < 65536; i++) {
  POP16[i] = POP16[i >>> 1] + (i & 1);
}

// Bucket tables for O(E + K) grouping in orMany / xorMany / fromUnsortedU32.
// Always cleaned up O(nKeys) via touchedKeys — NEVER full 65536 clears.
const BUCKET_HEAD = new Int32Array(65536).fill(-1);
const BUCKET_COUNT = new Int32Array(65536);
const BUCKET_POS = new Int32Array(65536);
const BUCKET_START = new Int32Array(65536);
const TOUCHED_KEYS = new Uint16Array(65536);
const RADIX_C0 = new Int32Array(256);
const RADIX_C1 = new Int32Array(256);

let radixTmpA = new Uint32Array(65536);
let radixTmpB = new Uint32Array(65536);
let entryBm = new Int32Array(16384);
let entryCi = new Int32Array(16384);
let entryNext = new Int32Array(16384);

function ensureRadixTmp(n: number): void {
  if (radixTmpA.length < n) {
    let cap = radixTmpA.length;
    while (cap < n) cap <<= 1;
    radixTmpA = new Uint32Array(cap);
    radixTmpB = new Uint32Array(cap);
  }
}

function ensureEntryCapacity(n: number): void {
  if (entryBm.length < n) {
    let cap = entryBm.length;
    while (cap < n) cap <<= 1;
    entryBm = new Int32Array(cap);
    entryCi = new Int32Array(cap);
    entryNext = new Int32Array(cap);
  }
}

// ============================================================================
// Core 32-bit bit helpers (unboxed Int32 / SWAR)
// ============================================================================

export function pop32(v: number): number {
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

export function ctz32(v: number): number {
  return 31 - Math.clz32(v & -v);
}

/** Fast 4x-unrolled POP16 bitset popcount (for deserialization validation). */
export function bitsetPopcntPop16(bs: Int32Array): number {
  let total = 0;
  for (let i = 0; i < 2048; i += 4) {
    const w0 = bs[i];
    const w1 = bs[i + 1];
    const w2 = bs[i + 2];
    const w3 = bs[i + 3];
    total +=
      POP16[w0 & 0xffff] +
      POP16[w0 >>> 16] +
      POP16[w1 & 0xffff] +
      POP16[w1 >>> 16] +
      POP16[w2 & 0xffff] +
      POP16[w2 >>> 16] +
      POP16[w3 & 0xffff] +
      POP16[w3 >>> 16];
  }
  return total;
}

// ============================================================================
// 16-word Harley-Seal CSA Bitset Kernels (Int32Array of length 2048)
// ============================================================================

export function bitsetPopcnt(a: Int32Array): number {
  let total = 0;
  let ones = 0;
  let twos = 0;
  let fours = 0;
  let eights = 0;

  for (let i = 0; i < 2048; i += 16) {
    let u: number;
    let w0: number;
    let w1: number;

    // 0..3
    w0 = a[i];
    w1 = a[i + 1];
    u = ones ^ w0;
    let twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w0 = a[i + 2];
    w1 = a[i + 3];
    u = ones ^ w0;
    let twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    let foursA = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    // 4..7
    w0 = a[i + 4];
    w1 = a[i + 5];
    u = ones ^ w0;
    twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w0 = a[i + 6];
    w1 = a[i + 7];
    u = ones ^ w0;
    twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    let foursB = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    u = fours ^ foursA;
    const eightsA = (fours & foursA) | (u & foursB);
    fours = u ^ foursB;

    // 8..11
    w0 = a[i + 8];
    w1 = a[i + 9];
    u = ones ^ w0;
    twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w0 = a[i + 10];
    w1 = a[i + 11];
    u = ones ^ w0;
    twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    foursA = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    // 12..15
    w0 = a[i + 12];
    w1 = a[i + 13];
    u = ones ^ w0;
    twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w0 = a[i + 14];
    w1 = a[i + 15];
    u = ones ^ w0;
    twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    foursB = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    u = fours ^ foursA;
    const eightsB = (fours & foursA) | (u & foursB);
    fours = u ^ foursB;

    u = eights ^ eightsA;
    const sixteens = (eights & eightsA) | (u & eightsB);
    eights = u ^ eightsB;

    total += pop32(sixteens);
  }

  return (
    (total << 4) +
    (pop32(eights) << 3) +
    (pop32(fours) << 2) +
    (pop32(twos) << 1) +
    pop32(ones)
  );
}

export function bitsetAnd(a: Int32Array, b: Int32Array, out: Int32Array): number {
  let total = 0;
  let ones = 0;
  let twos = 0;
  let fours = 0;
  let eights = 0;

  for (let i = 0; i < 2048; i += 16) {
    let u: number;
    let w0: number;
    let w1: number;

    w0 = a[i] & b[i];
    out[i] = w0;
    w1 = a[i + 1] & b[i + 1];
    out[i + 1] = w1;
    u = ones ^ w0;
    let twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w0 = a[i + 2] & b[i + 2];
    out[i + 2] = w0;
    w1 = a[i + 3] & b[i + 3];
    out[i + 3] = w1;
    u = ones ^ w0;
    let twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    let foursA = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    w0 = a[i + 4] & b[i + 4];
    out[i + 4] = w0;
    w1 = a[i + 5] & b[i + 5];
    out[i + 5] = w1;
    u = ones ^ w0;
    twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w0 = a[i + 6] & b[i + 6];
    out[i + 6] = w0;
    w1 = a[i + 7] & b[i + 7];
    out[i + 7] = w1;
    u = ones ^ w0;
    twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    let foursB = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    u = fours ^ foursA;
    const eightsA = (fours & foursA) | (u & foursB);
    fours = u ^ foursB;

    w0 = a[i + 8] & b[i + 8];
    out[i + 8] = w0;
    w1 = a[i + 9] & b[i + 9];
    out[i + 9] = w1;
    u = ones ^ w0;
    twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w0 = a[i + 10] & b[i + 10];
    out[i + 10] = w0;
    w1 = a[i + 11] & b[i + 11];
    out[i + 11] = w1;
    u = ones ^ w0;
    twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    foursA = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    w0 = a[i + 12] & b[i + 12];
    out[i + 12] = w0;
    w1 = a[i + 13] & b[i + 13];
    out[i + 13] = w1;
    u = ones ^ w0;
    twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w0 = a[i + 14] & b[i + 14];
    out[i + 14] = w0;
    w1 = a[i + 15] & b[i + 15];
    out[i + 15] = w1;
    u = ones ^ w0;
    twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    foursB = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    u = fours ^ foursA;
    const eightsB = (fours & foursA) | (u & foursB);
    fours = u ^ foursB;

    u = eights ^ eightsA;
    const sixteens = (eights & eightsA) | (u & eightsB);
    eights = u ^ eightsB;

    total += pop32(sixteens);
  }

  return (
    (total << 4) +
    (pop32(eights) << 3) +
    (pop32(fours) << 2) +
    (pop32(twos) << 1) +
    pop32(ones)
  );
}

export function bitsetOr(a: Int32Array, b: Int32Array, out: Int32Array): number {
  let total = 0;
  let ones = 0;
  let twos = 0;
  let fours = 0;
  let eights = 0;

  for (let i = 0; i < 2048; i += 16) {
    let u: number;
    let w0: number;
    let w1: number;

    w0 = a[i] | b[i];
    out[i] = w0;
    w1 = a[i + 1] | b[i + 1];
    out[i + 1] = w1;
    u = ones ^ w0;
    let twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w0 = a[i + 2] | b[i + 2];
    out[i + 2] = w0;
    w1 = a[i + 3] | b[i + 3];
    out[i + 3] = w1;
    u = ones ^ w0;
    let twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    let foursA = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    w0 = a[i + 4] | b[i + 4];
    out[i + 4] = w0;
    w1 = a[i + 5] | b[i + 5];
    out[i + 5] = w1;
    u = ones ^ w0;
    twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w0 = a[i + 6] | b[i + 6];
    out[i + 6] = w0;
    w1 = a[i + 7] | b[i + 7];
    out[i + 7] = w1;
    u = ones ^ w0;
    twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    let foursB = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    u = fours ^ foursA;
    const eightsA = (fours & foursA) | (u & foursB);
    fours = u ^ foursB;

    w0 = a[i + 8] | b[i + 8];
    out[i + 8] = w0;
    w1 = a[i + 9] | b[i + 9];
    out[i + 9] = w1;
    u = ones ^ w0;
    twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w0 = a[i + 10] | b[i + 10];
    out[i + 10] = w0;
    w1 = a[i + 11] | b[i + 11];
    out[i + 11] = w1;
    u = ones ^ w0;
    twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    foursA = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    w0 = a[i + 12] | b[i + 12];
    out[i + 12] = w0;
    w1 = a[i + 13] | b[i + 13];
    out[i + 13] = w1;
    u = ones ^ w0;
    twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w0 = a[i + 14] | b[i + 14];
    out[i + 14] = w0;
    w1 = a[i + 15] | b[i + 15];
    out[i + 15] = w1;
    u = ones ^ w0;
    twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    foursB = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    u = fours ^ foursA;
    const eightsB = (fours & foursA) | (u & foursB);
    fours = u ^ foursB;

    u = eights ^ eightsA;
    const sixteens = (eights & eightsA) | (u & eightsB);
    eights = u ^ eightsB;

    total += pop32(sixteens);
  }

  return (
    (total << 4) +
    (pop32(eights) << 3) +
    (pop32(fours) << 2) +
    (pop32(twos) << 1) +
    pop32(ones)
  );
}

export function bitsetAndNot(a: Int32Array, b: Int32Array, out: Int32Array): number {
  let total = 0;
  let ones = 0;
  let twos = 0;
  let fours = 0;
  let eights = 0;

  for (let i = 0; i < 2048; i += 16) {
    let u: number;
    let w0: number;
    let w1: number;

    w0 = a[i] & ~b[i];
    out[i] = w0;
    w1 = a[i + 1] & ~b[i + 1];
    out[i + 1] = w1;
    u = ones ^ w0;
    let twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w0 = a[i + 2] & ~b[i + 2];
    out[i + 2] = w0;
    w1 = a[i + 3] & ~b[i + 3];
    out[i + 3] = w1;
    u = ones ^ w0;
    let twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    let foursA = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    w0 = a[i + 4] & ~b[i + 4];
    out[i + 4] = w0;
    w1 = a[i + 5] & ~b[i + 5];
    out[i + 5] = w1;
    u = ones ^ w0;
    twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w0 = a[i + 6] & ~b[i + 6];
    out[i + 6] = w0;
    w1 = a[i + 7] & ~b[i + 7];
    out[i + 7] = w1;
    u = ones ^ w0;
    twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    let foursB = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    u = fours ^ foursA;
    const eightsA = (fours & foursA) | (u & foursB);
    fours = u ^ foursB;

    w0 = a[i + 8] & ~b[i + 8];
    out[i + 8] = w0;
    w1 = a[i + 9] & ~b[i + 9];
    out[i + 9] = w1;
    u = ones ^ w0;
    twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w0 = a[i + 10] & ~b[i + 10];
    out[i + 10] = w0;
    w1 = a[i + 11] & ~b[i + 11];
    out[i + 11] = w1;
    u = ones ^ w0;
    twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    foursA = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    w0 = a[i + 12] & ~b[i + 12];
    out[i + 12] = w0;
    w1 = a[i + 13] & ~b[i + 13];
    out[i + 13] = w1;
    u = ones ^ w0;
    twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w0 = a[i + 14] & ~b[i + 14];
    out[i + 14] = w0;
    w1 = a[i + 15] & ~b[i + 15];
    out[i + 15] = w1;
    u = ones ^ w0;
    twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    foursB = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    u = fours ^ foursA;
    const eightsB = (fours & foursA) | (u & foursB);
    fours = u ^ foursB;

    u = eights ^ eightsA;
    const sixteens = (eights & eightsA) | (u & eightsB);
    eights = u ^ eightsB;

    total += pop32(sixteens);
  }

  return (
    (total << 4) +
    (pop32(eights) << 3) +
    (pop32(fours) << 2) +
    (pop32(twos) << 1) +
    pop32(ones)
  );
}

export function bitsetXor(a: Int32Array, b: Int32Array, out: Int32Array): number {
  let total = 0;
  let ones = 0;
  let twos = 0;
  let fours = 0;
  let eights = 0;

  for (let i = 0; i < 2048; i += 16) {
    let u: number;
    let w0: number;
    let w1: number;

    w0 = a[i] ^ b[i];
    out[i] = w0;
    w1 = a[i + 1] ^ b[i + 1];
    out[i + 1] = w1;
    u = ones ^ w0;
    let twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w0 = a[i + 2] ^ b[i + 2];
    out[i + 2] = w0;
    w1 = a[i + 3] ^ b[i + 3];
    out[i + 3] = w1;
    u = ones ^ w0;
    let twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    let foursA = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    w0 = a[i + 4] ^ b[i + 4];
    out[i + 4] = w0;
    w1 = a[i + 5] ^ b[i + 5];
    out[i + 5] = w1;
    u = ones ^ w0;
    twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w0 = a[i + 6] ^ b[i + 6];
    out[i + 6] = w0;
    w1 = a[i + 7] ^ b[i + 7];
    out[i + 7] = w1;
    u = ones ^ w0;
    twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    let foursB = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    u = fours ^ foursA;
    const eightsA = (fours & foursA) | (u & foursB);
    fours = u ^ foursB;

    w0 = a[i + 8] ^ b[i + 8];
    out[i + 8] = w0;
    w1 = a[i + 9] ^ b[i + 9];
    out[i + 9] = w1;
    u = ones ^ w0;
    twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w0 = a[i + 10] ^ b[i + 10];
    out[i + 10] = w0;
    w1 = a[i + 11] ^ b[i + 11];
    out[i + 11] = w1;
    u = ones ^ w0;
    twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    foursA = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    w0 = a[i + 12] ^ b[i + 12];
    out[i + 12] = w0;
    w1 = a[i + 13] ^ b[i + 13];
    out[i + 13] = w1;
    u = ones ^ w0;
    twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w0 = a[i + 14] ^ b[i + 14];
    out[i + 14] = w0;
    w1 = a[i + 15] ^ b[i + 15];
    out[i + 15] = w1;
    u = ones ^ w0;
    twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    foursB = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    u = fours ^ foursA;
    const eightsB = (fours & foursA) | (u & foursB);
    fours = u ^ foursB;

    u = eights ^ eightsA;
    const sixteens = (eights & eightsA) | (u & eightsB);
    eights = u ^ eightsB;

    total += pop32(sixteens);
  }

  return (
    (total << 4) +
    (pop32(eights) << 3) +
    (pop32(fours) << 2) +
    (pop32(twos) << 1) +
    pop32(ones)
  );
}

export function bitsetAndCard(a: Int32Array, b: Int32Array): number {
  let total = 0;
  for (let i = 0; i < 2048; i += 4) {
    const w0 = a[i] & b[i];
    const w1 = a[i + 1] & b[i + 1];
    const w2 = a[i + 2] & b[i + 2];
    const w3 = a[i + 3] & b[i + 3];
    total +=
      POP16[w0 & 0xffff] +
      POP16[w0 >>> 16] +
      POP16[w1 & 0xffff] +
      POP16[w1 >>> 16] +
      POP16[w2 & 0xffff] +
      POP16[w2 >>> 16] +
      POP16[w3 & 0xffff] +
      POP16[w3 >>> 16];
  }
  return total;
}

export function bitsetOrInPlaceNoCard(dst: Int32Array, src: Int32Array): void {
  for (let i = 0; i < 2048; i += 4) {
    dst[i] |= src[i];
    dst[i + 1] |= src[i + 1];
    dst[i + 2] |= src[i + 2];
    dst[i + 3] |= src[i + 3];
  }
}

export function bitsetXorInPlaceNoCard(dst: Int32Array, src: Int32Array): void {
  for (let i = 0; i < 2048; i += 4) {
    dst[i] ^= src[i];
    dst[i + 1] ^= src[i + 1];
    dst[i + 2] ^= src[i + 2];
    dst[i + 3] ^= src[i + 3];
  }
}

export function bitsetIntersects(a: Int32Array, b: Int32Array): boolean {
  for (let i = 0; i < 2048; i += 4) {
    if (
      ((a[i] & b[i]) |
        (a[i + 1] & b[i + 1]) |
        (a[i + 2] & b[i + 2]) |
        (a[i + 3] & b[i + 3])) !== 0
    ) {
      return true;
    }
  }
  return false;
}

export function bitsetIsSubset(a: Int32Array, b: Int32Array): boolean {
  for (let i = 0; i < 2048; i += 4) {
    if (
      ((a[i] & ~b[i]) |
        (a[i + 1] & ~b[i + 1]) |
        (a[i + 2] & ~b[i + 2]) |
        (a[i + 3] & ~b[i + 3])) !== 0
    ) {
      return false;
    }
  }
  return true;
}

export function bitsetEquals(a: Int32Array, b: Int32Array): boolean {
  for (let i = 0; i < 2048; i += 4) {
    if (
      ((a[i] ^ b[i]) |
        (a[i + 1] ^ b[i + 1]) |
        (a[i + 2] ^ b[i + 2]) |
        (a[i + 3] ^ b[i + 3])) !== 0
    ) {
      return false;
    }
  }
  return true;
}

export function bitsetToArray(bs: Int32Array, card: number): Uint16Array {
  let pos = 0;
  for (let w = 0; w < 2048; w++) {
    let word = bs[w];
    const lowBit = word & -word;
    const rest = word ^ lowBit;
    const base = w << 5;
    SCRATCH_ARR_U16[pos] = base | (31 - Math.clz32(lowBit));
    pos += (word | -word) >>> 31;
    if (rest !== 0) {
      word = rest;
      do {
        const lb = word & -word;
        SCRATCH_ARR_U16[pos++] = base | (31 - Math.clz32(lb));
        word ^= lb;
      } while (word !== 0);
    }
  }
  return SCRATCH_ARR_U16.slice(0, card);
}

export function bitsetCountRuns(bs: Int32Array): number {
  let total = 0;
  let ones = 0;
  let twos = 0;
  let fours = 0;
  let eights = 0;
  let prevHi = 0;

  for (let i = 0; i < 2048; i += 16) {
    let u: number;
    let w: number;
    let w0: number;
    let w1: number;

    w = bs[i];
    w0 = w & ~((w << 1) | prevHi);
    prevHi = w >>> 31;
    w = bs[i + 1];
    w1 = w & ~((w << 1) | prevHi);
    prevHi = w >>> 31;
    u = ones ^ w0;
    let twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w = bs[i + 2];
    w0 = w & ~((w << 1) | prevHi);
    prevHi = w >>> 31;
    w = bs[i + 3];
    w1 = w & ~((w << 1) | prevHi);
    prevHi = w >>> 31;
    u = ones ^ w0;
    let twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    let foursA = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    w = bs[i + 4];
    w0 = w & ~((w << 1) | prevHi);
    prevHi = w >>> 31;
    w = bs[i + 5];
    w1 = w & ~((w << 1) | prevHi);
    prevHi = w >>> 31;
    u = ones ^ w0;
    twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w = bs[i + 6];
    w0 = w & ~((w << 1) | prevHi);
    prevHi = w >>> 31;
    w = bs[i + 7];
    w1 = w & ~((w << 1) | prevHi);
    prevHi = w >>> 31;
    u = ones ^ w0;
    twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    let foursB = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    u = fours ^ foursA;
    const eightsA = (fours & foursA) | (u & foursB);
    fours = u ^ foursB;

    w = bs[i + 8];
    w0 = w & ~((w << 1) | prevHi);
    prevHi = w >>> 31;
    w = bs[i + 9];
    w1 = w & ~((w << 1) | prevHi);
    prevHi = w >>> 31;
    u = ones ^ w0;
    twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w = bs[i + 10];
    w0 = w & ~((w << 1) | prevHi);
    prevHi = w >>> 31;
    w = bs[i + 11];
    w1 = w & ~((w << 1) | prevHi);
    prevHi = w >>> 31;
    u = ones ^ w0;
    twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    foursA = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    w = bs[i + 12];
    w0 = w & ~((w << 1) | prevHi);
    prevHi = w >>> 31;
    w = bs[i + 13];
    w1 = w & ~((w << 1) | prevHi);
    prevHi = w >>> 31;
    u = ones ^ w0;
    twosA = (ones & w0) | (u & w1);
    ones = u ^ w1;

    w = bs[i + 14];
    w0 = w & ~((w << 1) | prevHi);
    prevHi = w >>> 31;
    w = bs[i + 15];
    w1 = w & ~((w << 1) | prevHi);
    prevHi = w >>> 31;
    u = ones ^ w0;
    twosB = (ones & w0) | (u & w1);
    ones = u ^ w1;

    u = twos ^ twosA;
    foursB = (twos & twosA) | (u & twosB);
    twos = u ^ twosB;

    u = fours ^ foursA;
    const eightsB = (fours & foursA) | (u & foursB);
    fours = u ^ foursB;

    u = eights ^ eightsA;
    const sixteens = (eights & eightsA) | (u & eightsB);
    eights = u ^ eightsB;

    total += pop32(sixteens);
  }

  return (
    (total << 4) +
    (pop32(eights) << 3) +
    (pop32(fours) << 2) +
    (pop32(twos) << 1) +
    pop32(ones)
  );
}

export function bitsetToRuns(bs: Int32Array): Uint16Array {
  let outLen = 0;
  let inRun = false;
  let runStart = 0;

  for (let wi = 0; wi < 2048; wi++) {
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

/** Sets inclusive low-16 range `[s, e]` in `bs`. */
export function bitsetSetRange(bs: Int32Array, s: number, e: number): void {
  const firstWord = s >>> 5;
  const lastWord = e >>> 5;
  const firstMask = -1 << (s & 31);
  const lastMask = (-1 >>> (31 - (e & 31))) | 0;
  if (firstWord === lastWord) {
    bs[firstWord] |= firstMask & lastMask;
  } else {
    bs[firstWord] |= firstMask;
    for (let wi = firstWord + 1; wi < lastWord; wi++) {
      bs[wi] = -1;
    }
    bs[lastWord] |= lastMask;
  }
}

/** Sets inclusive `[s, e]` and returns number of newly added bits. */
export function bitsetSetRangeCountAdded(bs: Int32Array, s: number, e: number): number {
  const firstWord = s >>> 5;
  const lastWord = e >>> 5;
  const firstMask = -1 << (s & 31);
  const lastMask = (-1 >>> (31 - (e & 31))) | 0;
  if (firstWord === lastWord) {
    const m = firstMask & lastMask;
    const old = bs[firstWord];
    bs[firstWord] = old | m;
    const d = m & ~old;
    return POP16[d & 0xffff] + POP16[d >>> 16];
  }
  const oldF = bs[firstWord];
  const dF = firstMask & ~oldF;
  let added = POP16[dF & 0xffff] + POP16[dF >>> 16];
  bs[firstWord] = oldF | firstMask;
  let wi = firstWord + 1;
  const lim = lastWord - 3;
  for (; wi < lim; wi += 4) {
    const w0 = ~bs[wi];
    const w1 = ~bs[wi + 1];
    const w2 = ~bs[wi + 2];
    const w3 = ~bs[wi + 3];
    bs[wi] = -1;
    bs[wi + 1] = -1;
    bs[wi + 2] = -1;
    bs[wi + 3] = -1;
    added +=
      POP16[w0 & 0xffff] + POP16[w0 >>> 16] +
      POP16[w1 & 0xffff] + POP16[w1 >>> 16] +
      POP16[w2 & 0xffff] + POP16[w2 >>> 16] +
      POP16[w3 & 0xffff] + POP16[w3 >>> 16];
  }
  for (; wi < lastWord; wi++) {
    const w = ~bs[wi];
    bs[wi] = -1;
    added += POP16[w & 0xffff] + POP16[w >>> 16];
  }
  const oldL = bs[lastWord];
  const dL = lastMask & ~oldL;
  added += POP16[dL & 0xffff] + POP16[dL >>> 16];
  bs[lastWord] = oldL | lastMask;
  return added;
}

/** Clears inclusive `[s, e]` and returns number of removed bits. */
export function bitsetClearRangeCountRemoved(bs: Int32Array, s: number, e: number): number {
  const firstWord = s >>> 5;
  const lastWord = e >>> 5;
  const firstMask = -1 << (s & 31);
  const lastMask = (-1 >>> (31 - (e & 31))) | 0;
  if (firstWord === lastWord) {
    const m = firstMask & lastMask;
    const old = bs[firstWord];
    bs[firstWord] = old & ~m;
    const d = old & m;
    return POP16[d & 0xffff] + POP16[d >>> 16];
  }
  const oldF = bs[firstWord];
  const dF = oldF & firstMask;
  let removed = POP16[dF & 0xffff] + POP16[dF >>> 16];
  bs[firstWord] = oldF & ~firstMask;
  let wi = firstWord + 1;
  const lim = lastWord - 3;
  for (; wi < lim; wi += 4) {
    const w0 = bs[wi];
    const w1 = bs[wi + 1];
    const w2 = bs[wi + 2];
    const w3 = bs[wi + 3];
    bs[wi] = 0;
    bs[wi + 1] = 0;
    bs[wi + 2] = 0;
    bs[wi + 3] = 0;
    removed +=
      POP16[w0 & 0xffff] + POP16[w0 >>> 16] +
      POP16[w1 & 0xffff] + POP16[w1 >>> 16] +
      POP16[w2 & 0xffff] + POP16[w2 >>> 16] +
      POP16[w3 & 0xffff] + POP16[w3 >>> 16];
  }
  for (; wi < lastWord; wi++) {
    const w = bs[wi];
    if (w !== 0) {
      removed += POP16[w & 0xffff] + POP16[w >>> 16];
      bs[wi] = 0;
    }
  }
  const oldL = bs[lastWord];
  const dL = oldL & lastMask;
  removed += POP16[dL & 0xffff] + POP16[dL >>> 16];
  bs[lastWord] = oldL & ~lastMask;
  return removed;
}

/** Flips inclusive `[s, e]` in `bs`. */
export function bitsetFlipRange(bs: Int32Array, s: number, e: number): void {
  const firstWord = s >>> 5;
  const lastWord = e >>> 5;
  const firstMask = -1 << (s & 31);
  const lastMask = (-1 >>> (31 - (e & 31))) | 0;
  if (firstWord === lastWord) {
    bs[firstWord] ^= firstMask & lastMask;
  } else {
    bs[firstWord] ^= firstMask;
    for (let wi = firstWord + 1; wi < lastWord; wi++) {
      bs[wi] = ~bs[wi];
    }
    bs[lastWord] ^= lastMask;
  }
}

/** Flips inclusive `[s, e]` and returns signed cardinality delta. */
export function bitsetFlipRangeDelta(bs: Int32Array, s: number, e: number): number {
  const firstWord = s >>> 5;
  const lastWord = e >>> 5;
  const firstMask = -1 << (s & 31);
  const lastMask = (-1 >>> (31 - (e & 31))) | 0;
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
  for (let wi = firstWord + 1; wi < lastWord; wi++) {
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

/** Returns true iff every bit in inclusive `[s, e]` is set in `bs`. */
export function bitsetHasRange(bs: Int32Array, s: number, e: number): boolean {
  const firstWord = s >>> 5;
  const lastWord = e >>> 5;
  const firstMask = -1 << (s & 31);
  const lastMask = (-1 >>> (31 - (e & 31))) | 0;
  if (firstWord === lastWord) {
    const m = firstMask & lastMask;
    return (bs[firstWord] & m) === m;
  }
  if ((bs[firstWord] & firstMask) !== firstMask) return false;
  for (let wi = firstWord + 1; wi < lastWord; wi++) {
    if (bs[wi] !== -1) return false;
  }
  return (bs[lastWord] & lastMask) === lastMask;
}

/** Returns true iff any bit in inclusive `[s, e]` is set in `bs`. */
export function bitsetIntersectsRange(bs: Int32Array, s: number, e: number): boolean {
  const firstWord = s >>> 5;
  const lastWord = e >>> 5;
  const firstMask = -1 << (s & 31);
  const lastMask = (-1 >>> (31 - (e & 31))) | 0;
  if (firstWord === lastWord) {
    return (bs[firstWord] & firstMask & lastMask) !== 0;
  }
  if ((bs[firstWord] & firstMask) !== 0) return true;
  for (let wi = firstWord + 1; wi < lastWord; wi++) {
    if (bs[wi] !== 0) return true;
  }
  return (bs[lastWord] & lastMask) !== 0;
}

/** Counts set bits in inclusive `[s, e]`. */
export function bitsetCountRange(bs: Int32Array, s: number, e: number): number {
  const firstWord = s >>> 5;
  const lastWord = e >>> 5;
  const firstMask = -1 << (s & 31);
  const lastMask = (-1 >>> (31 - (e & 31))) | 0;
  if (firstWord === lastWord) {
    const w = bs[firstWord] & firstMask & lastMask;
    return POP16[w & 0xffff] + POP16[w >>> 16];
  }
  const wF = bs[firstWord] & firstMask;
  let cnt = POP16[wF & 0xffff] + POP16[wF >>> 16];
  let wi = firstWord + 1;
  const lim = lastWord - 3;
  for (; wi < lim; wi += 4) {
    const w0 = bs[wi];
    const w1 = bs[wi + 1];
    const w2 = bs[wi + 2];
    const w3 = bs[wi + 3];
    cnt +=
      POP16[w0 & 0xffff] + POP16[w0 >>> 16] +
      POP16[w1 & 0xffff] + POP16[w1 >>> 16] +
      POP16[w2 & 0xffff] + POP16[w2 >>> 16] +
      POP16[w3 & 0xffff] + POP16[w3 >>> 16];
  }
  for (; wi < lastWord; wi++) {
    const w = bs[wi];
    cnt += POP16[w & 0xffff] + POP16[w >>> 16];
  }
  const wL = bs[lastWord] & lastMask;
  return cnt + POP16[wL & 0xffff] + POP16[wL >>> 16];
}

/** Copies masked inclusive range `[s, e]` from `src` (optionally inverted) OR'd into `dst`, returning set bits copied. */
function bitsetCopyMaskedRange(
  src: Int32Array,
  dst: Int32Array,
  s: number,
  e: number,
  invertSrc: boolean,
): number {
  const firstWord = s >>> 5;
  const lastWord = e >>> 5;
  const firstMask = -1 << (s & 31);
  const lastMask = (-1 >>> (31 - (e & 31))) | 0;
  if (firstWord === lastWord) {
    const m = firstMask & lastMask;
    const raw = invertSrc ? ~src[firstWord] : src[firstWord];
    const bits = raw & m;
    dst[firstWord] |= bits;
    return POP16[bits & 0xffff] + POP16[bits >>> 16];
  }
  const rawF = invertSrc ? ~src[firstWord] : src[firstWord];
  const bf = rawF & firstMask;
  dst[firstWord] |= bf;
  let cnt = POP16[bf & 0xffff] + POP16[bf >>> 16];
  let wi = firstWord + 1;
  const lim = lastWord - 3;
  if (invertSrc) {
    for (; wi < lim; wi += 4) {
      const b0 = ~src[wi];
      const b1 = ~src[wi + 1];
      const b2 = ~src[wi + 2];
      const b3 = ~src[wi + 3];
      dst[wi] = b0;
      dst[wi + 1] = b1;
      dst[wi + 2] = b2;
      dst[wi + 3] = b3;
      cnt +=
        POP16[b0 & 0xffff] + POP16[b0 >>> 16] +
        POP16[b1 & 0xffff] + POP16[b1 >>> 16] +
        POP16[b2 & 0xffff] + POP16[b2 >>> 16] +
        POP16[b3 & 0xffff] + POP16[b3 >>> 16];
    }
    for (; wi < lastWord; wi++) {
      const b = ~src[wi];
      dst[wi] = b;
      cnt += POP16[b & 0xffff] + POP16[b >>> 16];
    }
  } else {
    for (; wi < lim; wi += 4) {
      const b0 = src[wi];
      const b1 = src[wi + 1];
      const b2 = src[wi + 2];
      const b3 = src[wi + 3];
      dst[wi] = b0;
      dst[wi + 1] = b1;
      dst[wi + 2] = b2;
      dst[wi + 3] = b3;
      cnt +=
        POP16[b0 & 0xffff] + POP16[b0 >>> 16] +
        POP16[b1 & 0xffff] + POP16[b1 >>> 16] +
        POP16[b2 & 0xffff] + POP16[b2 >>> 16] +
        POP16[b3 & 0xffff] + POP16[b3 >>> 16];
    }
    for (; wi < lastWord; wi++) {
      const b = src[wi];
      dst[wi] = b;
      cnt += POP16[b & 0xffff] + POP16[b >>> 16];
    }
  }
  const rawL = invertSrc ? ~src[lastWord] : src[lastWord];
  const bl = rawL & lastMask;
  dst[lastWord] |= bl;
  return cnt + POP16[bl & 0xffff] + POP16[bl >>> 16];
}

export function bitsetRank(bs: Int32Array, lo: number, card?: number): number {
  const fullWords = lo >>> 5;
  if (card !== undefined && fullWords >= 1024) {
    // Count bits strictly above `lo` and subtract from `card` (scans <= 1024 words!)
    const bit = lo & 31;
    let above = 0;
    if (bit < 31) {
      const hiMask = -1 << (bit + 1);
      const mw = bs[fullWords] & hiMask;
      above += POP16[mw & 0xffff] + POP16[mw >>> 16];
    }
    let w = fullWords + 1;
    const lim = 2045;
    for (; w < lim; w += 4) {
      const w0 = bs[w];
      const w1 = bs[w + 1];
      const w2 = bs[w + 2];
      const w3 = bs[w + 3];
      above +=
        POP16[w0 & 0xffff] +
        POP16[w0 >>> 16] +
        POP16[w1 & 0xffff] +
        POP16[w1 >>> 16] +
        POP16[w2 & 0xffff] +
        POP16[w2 >>> 16] +
        POP16[w3 & 0xffff] +
        POP16[w3 >>> 16];
    }
    for (; w < 2048; w++) {
      const v = bs[w];
      above += POP16[v & 0xffff] + POP16[v >>> 16];
    }
    return card - above;
  }

  let total = 0;
  let w = 0;
  const lim = fullWords - 3;
  for (; w < lim; w += 4) {
    const w0 = bs[w];
    const w1 = bs[w + 1];
    const w2 = bs[w + 2];
    const w3 = bs[w + 3];
    total +=
      POP16[w0 & 0xffff] +
      POP16[w0 >>> 16] +
      POP16[w1 & 0xffff] +
      POP16[w1 >>> 16] +
      POP16[w2 & 0xffff] +
      POP16[w2 >>> 16] +
      POP16[w3 & 0xffff] +
      POP16[w3 >>> 16];
  }
  for (; w < fullWords; w++) {
    const v = bs[w];
    total += POP16[v & 0xffff] + POP16[v >>> 16];
  }
  const mask = (-1 >>> (31 - (lo & 31))) | 0;
  const last = bs[fullWords] & mask;
  return total + POP16[last & 0xffff] + POP16[last >>> 16];
}

export function bitsetSelect(bs: Int32Array, k: number, card?: number): number {
  if (card !== undefined && k > (card >>> 1)) {
    // Scan backwards from word 2047 (cuts average words scanned in half!)
    let rem = card - 1 - k;
    for (let w = 2047; w >= 0; w--) {
      let word = bs[w];
      if (word === 0) continue;
      const hiCnt = POP16[word >>> 16];
      const cnt = hiCnt + POP16[word & 0xffff];
      if (rem < cnt) {
        let base = w << 5;
        if (rem < hiCnt) {
          word >>>= 16;
          base += 16;
        } else {
          rem -= hiCnt;
          word &= 0xffff;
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
  for (let w = 0; w < 2048; w++) {
    let word = bs[w];
    if (word === 0) continue;
    const loCnt = POP16[word & 0xffff];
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

export function bitsetMin(bs: Int32Array): number {
  for (let w = 0; w < 2048; w++) {
    const word = bs[w];
    if (word !== 0) {
      return (w << 5) + ctz32(word);
    }
  }
  return 0;
}

export function bitsetMax(bs: Int32Array): number {
  for (let w = 2047; w >= 0; w--) {
    const word = bs[w];
    if (word !== 0) {
      return (w << 5) + (31 - Math.clz32(word));
    }
  }
  return 0;
}

// ============================================================================
// Array Container Kernels (sorted Uint16Array)
// ============================================================================

export function gallopU16(arr: Uint16Array, len: number, pos: number, target: number): number {
  if (pos >= len || arr[pos] >= target) return pos;
  let step = 1;
  while (pos + step < len && arr[pos + step] < target) {
    pos += step;
    step <<= 1;
  }
  let hi = pos + step + 1;
  if (hi > len) hi = len;
  let lo = pos + 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function arrayHas(a: Uint16Array, len: number, lo: number): boolean {
  let l = 0;
  let r = len;
  while (l < r) {
    const mid = (l + r) >>> 1;
    const v = a[mid];
    if (v < lo) l = mid + 1;
    else if (v > lo) r = mid;
    else return true;
  }
  return false;
}

export function arrayRank(a: Uint16Array, len: number, lo: number): number {
  let l = 0;
  let r = len;
  while (l < r) {
    const mid = (l + r) >>> 1;
    if (a[mid] <= lo) l = mid + 1;
    else r = mid;
  }
  return l;
}

export function arrayRangeCardinality(
  a: Uint16Array,
  len: number,
  loStart: number,
  loEnd: number,
): number {
  let l = 0;
  let r = len;
  while (l < r) {
    const mid = (l + r) >>> 1;
    if (a[mid] < loStart) l = mid + 1;
    else r = mid;
  }
  const startIdx = l;
  let l2 = startIdx;
  let r2 = len;
  while (l2 < r2) {
    const mid = (l2 + r2) >>> 1;
    if (a[mid] <= loEnd) l2 = mid + 1;
    else r2 = mid;
  }
  return l2 - startIdx;
}

export function arrayHasRange(
  a: Uint16Array,
  len: number,
  loStart: number,
  loEnd: number,
): boolean {
  const needed = loEnd - loStart + 1;
  if (len < needed) return false;
  let l = 0;
  let r = len;
  while (l < r) {
    const mid = (l + r) >>> 1;
    if (a[mid] < loStart) l = mid + 1;
    else r = mid;
  }
  const endIdx = l + (loEnd - loStart);
  return endIdx < len && a[l] === loStart && a[endIdx] === loEnd;
}

export function arrayIntersectsRange(
  a: Uint16Array,
  len: number,
  loStart: number,
  loEnd: number,
): boolean {
  let l = 0;
  let r = len;
  while (l < r) {
    const mid = (l + r) >>> 1;
    if (a[mid] < loStart) l = mid + 1;
    else r = mid;
  }
  return l < len && a[l] <= loEnd;
}

export function arrayCountRuns(a: Uint16Array, len: number): number {
  if (len === 0) return 0;
  let prev = a[0];
  let runs = 1;
  for (let i = 1; i < len; i++) {
    const cur = a[i];
    if (cur !== prev + 1) runs++;
    prev = cur;
  }
  return runs;
}

export function arrayToRuns(a: Uint16Array, len: number): Uint16Array {
  if (len === 0) return EMPTY_U16;
  let outLen = 0;
  let start = a[0];
  let prev = start;
  for (let i = 1; i < len; i++) {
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

export function arrayEquals(a: Uint16Array, lenA: number, b: Uint16Array, lenB: number): boolean {
  if (lenA !== lenB) return false;
  for (let i = 0; i < lenA; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function arrayIsSubset(
  a: Uint16Array,
  lenA: number,
  b: Uint16Array,
  lenB: number,
): boolean {
  if (lenA > lenB) return false;
  if (lenA === 0) return true;
  if (a[0] < b[0] || a[lenA - 1] > b[lenB - 1]) return false;
  let ib = 0;
  for (let ia = 0; ia < lenA; ia++) {
    const v = a[ia];
    ib = gallopU16(b, lenB, ib, v);
    if (ib >= lenB || b[ib] !== v) return false;
    ib++;
  }
  return true;
}

export function arrayIntersects(
  a: Uint16Array,
  lenA: number,
  b: Uint16Array,
  lenB: number,
): boolean {
  if (lenA === 0 || lenB === 0) return false;
  if (a[lenA - 1] < b[0] || b[lenB - 1] < a[0]) return false;
  if (lenB >= (lenA << 4)) {
    let pos = 0;
    for (let i = 0; i < lenA; i++) {
      const v = a[i];
      pos = gallopU16(b, lenB, pos, v);
      if (pos >= lenB) return false;
      if (b[pos] === v) return true;
    }
    return false;
  }
  if (lenA >= (lenB << 4)) {
    let pos = 0;
    for (let i = 0; i < lenB; i++) {
      const v = b[i];
      pos = gallopU16(a, lenA, pos, v);
      if (pos >= lenA) return false;
      if (a[pos] === v) return true;
    }
    return false;
  }
  let ia = 0;
  let ib = 0;
  while (ia < lenA && ib < lenB) {
    const va = a[ia];
    const vb = b[ib];
    if (va < vb) ia++;
    else if (vb < va) ib++;
    else return true;
  }
  return false;
}

export function arrayAndCard(
  a: Uint16Array,
  lenA: number,
  b: Uint16Array,
  lenB: number,
): number {
  if (lenA === 0 || lenB === 0) return 0;
  if (a[lenA - 1] < b[0] || b[lenB - 1] < a[0]) return 0;
  if (lenB >= (lenA << 4)) {
    let pos = 0;
    let cnt = 0;
    for (let i = 0; i < lenA; i++) {
      const v = a[i];
      pos = gallopU16(b, lenB, pos, v);
      if (pos >= lenB) break;
      if (b[pos] === v) {
        cnt++;
        pos++;
      }
    }
    return cnt;
  }
  if (lenA >= (lenB << 4)) {
    let pos = 0;
    let cnt = 0;
    for (let i = 0; i < lenB; i++) {
      const v = b[i];
      pos = gallopU16(a, lenA, pos, v);
      if (pos >= lenA) break;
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
    if (va < vb) ia++;
    else if (vb < va) ib++;
    else {
      cnt++;
      ia++;
      ib++;
    }
  }
  return cnt;
}

export function arrayAnd(
  a: Uint16Array,
  lenA: number,
  b: Uint16Array,
  lenB: number,
): Uint16Array {
  if (lenA === 0 || lenB === 0) return EMPTY_U16;
  if (a[lenA - 1] < b[0] || b[lenB - 1] < a[0]) return EMPTY_U16;

  let outLen = 0;
  if (lenB >= (lenA << 4)) {
    let pos = 0;
    for (let i = 0; i < lenA; i++) {
      const v = a[i];
      pos = gallopU16(b, lenB, pos, v);
      if (pos >= lenB) break;
      if (b[pos] === v) {
        SCRATCH_ARR_U16[outLen++] = v;
        pos++;
      }
    }
  } else if (lenA >= (lenB << 4)) {
    let pos = 0;
    for (let i = 0; i < lenB; i++) {
      const v = b[i];
      pos = gallopU16(a, lenA, pos, v);
      if (pos >= lenA) break;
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
    for (;;) {
      if (va < vb) {
        if (++ia === lenA) break;
        va = a[ia];
      } else if (vb < va) {
        if (++ib === lenB) break;
        vb = b[ib];
      } else {
        SCRATCH_ARR_U16[outLen++] = va;
        ia++;
        ib++;
        if (ia === lenA || ib === lenB) break;
        va = a[ia];
        vb = b[ib];
      }
    }
  }
  return outLen === 0 ? EMPTY_U16 : SCRATCH_ARR_U16.slice(0, outLen);
}


/**
 * Zero-wrapper union of two sorted `Uint16Array` containers when `lenA + lenB <= MAX_ARRAY_CARD`.
 */
function arrayOrSmall(
  a: Uint16Array,
  lenA: number,
  b: Uint16Array,
  lenB: number,
): Uint16Array {
  if (lenA === 0) return b.slice(0, lenB);
  if (lenB === 0) return a.slice(0, lenA);

  // Fast disjoint concatenation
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
  for (;;) {
    if (va < vb) {
      out[outLen++] = va;
      if (++ia === lenA) break;
      va = a[ia];
    } else if (vb < va) {
      out[outLen++] = vb;
      if (++ib === lenB) break;
      vb = b[ib];
    } else {
      out[outLen++] = va;
      ia++;
      ib++;
      if (ia === lenA || ib === lenB) break;
      va = a[ia];
      vb = b[ib];
    }
  }
  while (ia < lenA) out[outLen++] = a[ia++];
  while (ib < lenB) out[outLen++] = b[ib++];
  if (maxLen >= 64) {
    return outLen === maxLen
      ? out
      : outLen >= ((maxLen * 3) >>> 2)
        ? out.subarray(0, outLen)
        : out.slice(0, outLen);
  }
  return SCRATCH_ARR_U16.slice(0, outLen);
}

/**
 * Union of two sorted `Uint16Array` containers.
 * Returns `{ type, card, data }` — scattering directly to bitset when `lenA + lenB > 4096`.
 */
export function arrayOr(
  a: Uint16Array,
  lenA: number,
  b: Uint16Array,
  lenB: number,
): { type: number; card: number; data: ContainerData } {
  if (lenA + lenB > MAX_ARRAY_CARD) {
    SCRATCH_BS_I32.fill(0);
    for (let i = 0; i < lenA; i++) {
      const v = a[i];
      SCRATCH_BS_I32[v >>> 5] |= 1 << (v & 31);
    }
    for (let i = 0; i < lenB; i++) {
      const v = b[i];
      SCRATCH_BS_I32[v >>> 5] |= 1 << (v & 31);
    }
    const card = bitsetPopcnt(SCRATCH_BS_I32);
    if (card <= MAX_ARRAY_CARD) {
      return { type: TYPE_ARRAY, card, data: bitsetToArray(SCRATCH_BS_I32, card) };
    }
    const bs = new Int32Array(allocUninitArrayBuffer(BITSET_BYTES));
    bs.set(SCRATCH_BS_I32);
    return { type: TYPE_BITSET, card, data: bs };
  }
  const data = arrayOrSmall(a, lenA, b, lenB);
  return { type: TYPE_ARRAY, card: data.length, data };
}

export function arrayAndNot(
  a: Uint16Array,
  lenA: number,
  b: Uint16Array,
  lenB: number,
): Uint16Array {
  if (lenA === 0) return EMPTY_U16;
  if (lenB === 0 || a[lenA - 1] < b[0] || b[lenB - 1] < a[0]) {
    return a.slice(0, lenA);
  }
  let outLen = 0;
  if (lenB >= (lenA << 4)) {
    let pos = 0;
    for (let i = 0; i < lenA; i++) {
      const v = a[i];
      pos = gallopU16(b, lenB, pos, v);
      if (pos >= lenB) {
        for (let k = i; k < lenA; k++) SCRATCH_ARR_U16[outLen++] = a[k];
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
    for (;;) {
      if (va < vb) {
        SCRATCH_ARR_U16[outLen++] = va;
        if (++ia === lenA) break;
        va = a[ia];
      } else if (vb < va) {
        if (++ib === lenB) break;
        vb = b[ib];
      } else {
        ia++;
        ib++;
        if (ia === lenA || ib === lenB) break;
        va = a[ia];
        vb = b[ib];
      }
    }
    while (ia < lenA) SCRATCH_ARR_U16[outLen++] = a[ia++];
  }
  return outLen === 0 ? EMPTY_U16 : SCRATCH_ARR_U16.slice(0, outLen);
}

/**
 * Zero-alloc in-place `a \ b` mutating `a[0..lenA-1]` directly. Returns new cardinality.
 * Fast-paths disjoint ranges and sparse RHS (`lenB * 8 < lenA`) via galloping with zero writes if nothing matches!
 */
export function arrayAndNotInPlace(
  a: Uint16Array,
  lenA: number,
  b: Uint16Array,
  lenB: number,
): number {
  if (lenA === 0 || lenB === 0 || a[lenA - 1] < b[0] || b[lenB - 1] < a[0]) {
    return lenA;
  }
  if ((lenB << 3) < lenA) {
    let ia = 0;
    let ib = 0;
    while (ib < lenB) {
      const vb = b[ib];
      ia = gallopU16(a, lenA, ia, vb);
      if (ia >= lenA) return lenA;
      if (a[ia] === vb) break;
      ib++;
    }
    if (ib >= lenB) return lenA;
    let w = ia;
    ia++;
    ib++;
    while (ia < lenA && ib < lenB) {
      const vb = b[ib];
      const nextMatch = gallopU16(a, lenA, ia, vb);
      const copyLen = nextMatch - ia;
      if (copyLen > 0) {
        for (let k = 0; k < copyLen; k++) a[w++] = a[ia + k];
        ia = nextMatch;
      }
      if (ia >= lenA) return w;
      if (a[ia] === vb) ia++;
      ib++;
    }
    while (ia < lenA) a[w++] = a[ia++];
    return w;
  }
  if (lenB >= (lenA << 4)) {
    let pos = 0;
    let w = 0;
    for (let i = 0; i < lenA; i++) {
      const v = a[i];
      pos = gallopU16(b, lenB, pos, v);
      if (pos >= lenB) {
        if (w === i) return lenA;
        for (let k = i; k < lenA; k++) a[w++] = a[k];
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
  for (;;) {
    if (va < vb) {
      a[w++] = va;
      if (++ia === lenA) break;
      va = a[ia];
    } else if (vb < va) {
      if (++ib === lenB) break;
      vb = b[ib];
    } else {
      ia++;
      ib++;
      if (ia === lenA || ib === lenB) break;
      va = a[ia];
      vb = b[ib];
    }
  }
  if (w === ia) return lenA;
  while (ia < lenA) a[w++] = a[ia++];
  return w;
}

export function arrayXor(
  a: Uint16Array,
  lenA: number,
  b: Uint16Array,
  lenB: number,
): { type: number; card: number; data: ContainerData } | null {
  if (lenA === 0) {
    return lenB === 0 ? null : { type: TYPE_ARRAY, card: lenB, data: b.slice(0, lenB) };
  }
  if (lenB === 0) {
    return { type: TYPE_ARRAY, card: lenA, data: a.slice(0, lenA) };
  }
  if (lenA + lenB > MAX_ARRAY_CARD) {
    SCRATCH_BS_I32.fill(0);
    for (let i = 0; i < lenA; i++) {
      const v = a[i];
      SCRATCH_BS_I32[v >>> 5] |= 1 << (v & 31);
    }
    for (let i = 0; i < lenB; i++) {
      const v = b[i];
      SCRATCH_BS_I32[v >>> 5] ^= 1 << (v & 31);
    }
    const card = bitsetPopcnt(SCRATCH_BS_I32);
    if (card === 0) return null;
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
  for (;;) {
    if (va < vb) {
      SCRATCH_ARR_U16[outLen++] = va;
      if (++ia === lenA) break;
      va = a[ia];
    } else if (vb < va) {
      SCRATCH_ARR_U16[outLen++] = vb;
      if (++ib === lenB) break;
      vb = b[ib];
    } else {
      ia++;
      ib++;
      if (ia === lenA || ib === lenB) break;
      va = a[ia];
      vb = b[ib];
    }
  }
  while (ia < lenA) SCRATCH_ARR_U16[outLen++] = a[ia++];
  while (ib < lenB) SCRATCH_ARR_U16[outLen++] = b[ib++];
  if (outLen === 0) return null;
  return { type: TYPE_ARRAY, card: outLen, data: SCRATCH_ARR_U16.slice(0, outLen) };
}

// ============================================================================
// Array-Bitset Kernels
// ============================================================================

export function arrayAndBitset(arr: Uint16Array, len: number, bs: Int32Array): Uint16Array {
  const out = SCRATCH_ARR_U16;
  let n = 0;
  let i = 0;
  const lim = len - 3;
  for (; i < lim; i += 4) {
    const v0 = arr[i];
    const v1 = arr[i + 1];
    const v2 = arr[i + 2];
    const v3 = arr[i + 3];
    out[n] = v0; n += (bs[v0 >>> 5] >>> (v0 & 31)) & 1;
    out[n] = v1; n += (bs[v1 >>> 5] >>> (v1 & 31)) & 1;
    out[n] = v2; n += (bs[v2 >>> 5] >>> (v2 & 31)) & 1;
    out[n] = v3; n += (bs[v3 >>> 5] >>> (v3 & 31)) & 1;
  }
  for (; i < len; i++) {
    const v = arr[i];
    out[n] = v; n += (bs[v >>> 5] >>> (v & 31)) & 1;
  }
  return n === 0 ? EMPTY_U16 : out.slice(0, n);
}

export function arrayAndBitsetCard(arr: Uint16Array, len: number, bs: Int32Array): number {
  let cnt = 0;
  let i = 0;
  const lim = len - 3;
  for (; i < lim; i += 4) {
    const v0 = arr[i];
    const v1 = arr[i + 1];
    const v2 = arr[i + 2];
    const v3 = arr[i + 3];
    cnt +=
      ((bs[v0 >>> 5] >>> (v0 & 31)) & 1) +
      ((bs[v1 >>> 5] >>> (v1 & 31)) & 1) +
      ((bs[v2 >>> 5] >>> (v2 & 31)) & 1) +
      ((bs[v3 >>> 5] >>> (v3 & 31)) & 1);
  }
  for (; i < len; i++) {
    const v = arr[i];
    cnt += (bs[v >>> 5] >>> (v & 31)) & 1;
  }
  return cnt;
}

export function arrayIntersectsBitset(arr: Uint16Array, len: number, bs: Int32Array): boolean {
  for (let i = 0; i < len; i++) {
    const v = arr[i];
    if (((bs[v >>> 5] >>> (v & 31)) & 1) !== 0) return true;
  }
  return false;
}

export function arrayIsSubsetBitset(arr: Uint16Array, len: number, bs: Int32Array): boolean {
  for (let i = 0; i < len; i++) {
    const v = arr[i];
    if (((bs[v >>> 5] >>> (v & 31)) & 1) === 0) return false;
  }
  return true;
}

export function arrayAndNotBitset(arr: Uint16Array, len: number, bs: Int32Array): Uint16Array {
  const out = SCRATCH_ARR_U16;
  let n = 0;
  let i = 0;
  const lim = len - 3;
  for (; i < lim; i += 4) {
    const v0 = arr[i];
    const v1 = arr[i + 1];
    const v2 = arr[i + 2];
    const v3 = arr[i + 3];
    out[n] = v0; n += ((bs[v0 >>> 5] >>> (v0 & 31)) & 1) ^ 1;
    out[n] = v1; n += ((bs[v1 >>> 5] >>> (v1 & 31)) & 1) ^ 1;
    out[n] = v2; n += ((bs[v2 >>> 5] >>> (v2 & 31)) & 1) ^ 1;
    out[n] = v3; n += ((bs[v3 >>> 5] >>> (v3 & 31)) & 1) ^ 1;
  }
  for (; i < len; i++) {
    const v = arr[i];
    out[n] = v; n += ((bs[v >>> 5] >>> (v & 31)) & 1) ^ 1;
  }
  return n === 0 ? EMPTY_U16 : out.slice(0, n);
}

export function arrayAndNotBitsetInPlace(arr: Uint16Array, len: number, bs: Int32Array): number {
  let n = 0;
  let i = 0;
  const lim = len - 3;
  for (; i < lim; i += 4) {
    const v0 = arr[i];
    const v1 = arr[i + 1];
    const v2 = arr[i + 2];
    const v3 = arr[i + 3];
    arr[n] = v0; n += ((bs[v0 >>> 5] >>> (v0 & 31)) & 1) ^ 1;
    arr[n] = v1; n += ((bs[v1 >>> 5] >>> (v1 & 31)) & 1) ^ 1;
    arr[n] = v2; n += ((bs[v2 >>> 5] >>> (v2 & 31)) & 1) ^ 1;
    arr[n] = v3; n += ((bs[v3 >>> 5] >>> (v3 & 31)) & 1) ^ 1;
  }
  for (; i < len; i++) {
    const v = arr[i];
    arr[n] = v; n += ((bs[v >>> 5] >>> (v & 31)) & 1) ^ 1;
  }
  return n;
}


export function bitsetOrArrayInPlace(bs: Int32Array, bsCard: number, arr: Uint16Array, len: number): number {
  let card = bsCard;
  for (let i = 0; i < len; i++) {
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

export function bitsetAndNotArrayInPlace(
  bs: Int32Array,
  bsCard: number,
  arr: Uint16Array,
  len: number,
): number {
  let card = bsCard;
  for (let i = 0; i < len; i++) {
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

export function bitsetXorArrayInPlace(
  bs: Int32Array,
  bsCard: number,
  arr: Uint16Array,
  len: number,
): number {
  let card = bsCard;
  for (let i = 0; i < len; i++) {
    const v = arr[i];
    const wi = v >>> 5;
    const mask = 1 << (v & 31);
    const old = bs[wi];
    card += (old & mask) === 0 ? 1 : -1;
    bs[wi] = old ^ mask;
  }
  return card;
}

// ============================================================================
// Run Container Kernels (`Uint16Array` pairs `[start0, lenM1_0, ...]`)
// ============================================================================

function pushRunMerged(buf: Uint16Array, len: number, s: number, e: number): number {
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

export function runHas(runs: Uint16Array, lo: number): boolean {
  let l = 0;
  let r = runs.length >>> 1;
  while (l < r) {
    const mid = (l + r) >>> 1;
    const s = runs[mid << 1];
    const e = s + runs[(mid << 1) + 1];
    if (lo < s) r = mid;
    else if (lo > e) l = mid + 1;
    else return true;
  }
  return false;
}

export function runRank(runs: Uint16Array, lo: number): number {
  const nRuns = runs.length >>> 1;
  let total = 0;
  for (let r = 0; r < nRuns; r++) {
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

export function runSelect(runs: Uint16Array, k: number): number {
  const nRuns = runs.length >>> 1;
  let rem = k;
  for (let r = 0; r < nRuns; r++) {
    const s = runs[r << 1];
    const rlen = runs[(r << 1) + 1] + 1;
    if (rem < rlen) return s + rem;
    rem -= rlen;
  }
  return 0;
}

export function runHasRange(runs: Uint16Array, loStart: number, loEnd: number): boolean {
  let l = 0;
  let r = runs.length >>> 1;
  while (l < r) {
    const mid = (l + r) >>> 1;
    const s = runs[mid << 1];
    const e = s + runs[(mid << 1) + 1];
    if (loStart < s) r = mid;
    else if (loStart > e) l = mid + 1;
    else return e >= loEnd;
  }
  return false;
}

export function runIntersectsRange(runs: Uint16Array, loStart: number, loEnd: number): boolean {
  const nRuns = runs.length >>> 1;
  let l = 0;
  let r = nRuns;
  while (l < r) {
    const mid = (l + r) >>> 1;
    const e = runs[mid << 1] + runs[(mid << 1) + 1];
    if (e < loStart) l = mid + 1;
    else r = mid;
  }
  return l < nRuns && runs[l << 1] <= loEnd;
}

export function runRangeCardinality(runs: Uint16Array, loStart: number, loEnd: number): number {
  const nRuns = runs.length >>> 1;
  let cnt = 0;
  for (let r = 0; r < nRuns; r++) {
    const s = runs[r << 1];
    const e = s + runs[(r << 1) + 1];
    if (e < loStart) continue;
    if (s > loEnd) break;
    const lo = s > loStart ? s : loStart;
    const hi = e < loEnd ? e : loEnd;
    cnt += hi - lo + 1;
  }
  return cnt;
}

export function runEquals(a: Uint16Array, b: Uint16Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function runToArray(runs: Uint16Array, nRuns: number, card: number): Uint16Array {
  const out = new Uint16Array(card);
  let pos = 0;
  for (let r = 0; r < nRuns; r++) {
    const s = runs[r << 1];
    const e = s + runs[(r << 1) + 1];
    for (let v = s; v <= e; v++) {
      out[pos++] = v;
    }
  }
  return out;
}

export function runToBitset(runs: Uint16Array, nRuns: number, out: Int32Array): void {
  out.fill(0);
  for (let r = 0; r < nRuns; r++) {
    const s = runs[r << 1];
    bitsetSetRange(out, s, s + runs[(r << 1) + 1]);
  }
}

/**
 * Zero-alloc conversion of run buffer `runs[0..2*nRuns)` to its most efficient CRoaring 4.5.0
 * representation, writing into `_resType`, `_resCard`, `_resData`.
 */
function runToEfficientReg(runs: Uint16Array, nRuns: number, card: number): boolean {
  if (card === 0) return false;
  const runBytes = 2 + (nRuns << 2);
  _resCard = card;
  if (card <= MAX_ARRAY_CARD) {
    if ((card << 1) < runBytes) {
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

function runToArrayOrBitsetReg(runs: Uint16Array, nRuns: number, card: number): boolean {
  if (card === 0) return false;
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

export function runAndRun(a: Uint16Array, b: Uint16Array): number {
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
    if (ea < sb) ia++;
    else if (eb < sa) ib++;
    else {
      const s = sa > sb ? sa : sb;
      const e = ea < eb ? ea : eb;
      SCRATCH_RUNS_U16[outLen++] = s;
      SCRATCH_RUNS_U16[outLen++] = e - s;
      card += e - s + 1;
      if (ea <= eb) ia++;
      if (eb <= ea) ib++;
    }
  }
  _runOutN = outLen >>> 1;
  return card;
}

export function runAndRunCard(a: Uint16Array, b: Uint16Array): number {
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
    if (ea < sb) ia++;
    else if (eb < sa) ib++;
    else {
      const s = sa > sb ? sa : sb;
      const e = ea < eb ? ea : eb;
      card += e - s + 1;
      if (ea <= eb) ia++;
      if (eb <= ea) ib++;
    }
  }
  return card;
}

export function runIntersectsRun(a: Uint16Array, b: Uint16Array): boolean {
  const na = a.length >>> 1;
  const nb = b.length >>> 1;
  let ia = 0;
  let ib = 0;
  while (ia < na && ib < nb) {
    const sa = a[ia << 1];
    const ea = sa + a[(ia << 1) + 1];
    const sb = b[ib << 1];
    const eb = sb + b[(ib << 1) + 1];
    if (ea < sb) ia++;
    else if (eb < sa) ib++;
    else return true;
  }
  return false;
}

export function runIsSubsetRun(a: Uint16Array, b: Uint16Array): boolean {
  const na = a.length >>> 1;
  const nb = b.length >>> 1;
  let ib = 0;
  for (let ia = 0; ia < na; ia++) {
    const sa = a[ia << 1];
    const ea = sa + a[(ia << 1) + 1];
    while (ib < nb && b[ib << 1] + b[(ib << 1) + 1] < sa) ib++;
    if (ib >= nb) return false;
    const sb = b[ib << 1];
    const eb = sb + b[(ib << 1) + 1];
    if (sa < sb || ea > eb) return false;
  }
  return true;
}

export function runOrRun(a: Uint16Array, b: Uint16Array): number {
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
  for (let i = 1; i < outLen; i += 2) card += SCRATCH_RUNS_U16[i] + 1;
  _runOutN = outLen >>> 1;
  return card;
}

export function runAndNotRun(a: Uint16Array, b: Uint16Array): number {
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
      if (sb > ea) break;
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

export function runXorRun(a: Uint16Array, b: Uint16Array): number {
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
      if (sa < sb) outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, sa, sb - 1);
      else if (sb < sa) outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, sb, sa - 1);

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
  for (let i = 1; i < outLen; i += 2) card += SCRATCH_RUNS_U16[i] + 1;
  _runOutN = outLen >>> 1;
  return card;
}

export function arrayAndRun(arr: Uint16Array, la: number, run: Uint16Array): Uint16Array {
  const nr = run.length >>> 1;
  if (la === 0 || nr === 0) return EMPTY_U16;
  let ia = 0;
  let ir = 0;
  let outLen = 0;
  if (la < (nr << 3)) {
    let sr = run[0];
    let er = sr + run[1];
    let v = arr[0];
    for (;;) {
      if (v < sr) {
        if (++ia === la) break;
        v = arr[ia];
      } else if (v > er) {
        if (++ir === nr) break;
        sr = run[ir << 1];
        er = sr + run[(ir << 1) + 1];
      } else {
        SCRATCH_ARR_U16[outLen++] = v;
        if (++ia === la) break;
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

export function arrayAndRunCard(arr: Uint16Array, la: number, run: Uint16Array): number {
  const nr = run.length >>> 1;
  if (la === 0 || nr === 0) return 0;
  let ia = 0;
  let ir = 0;
  let cnt = 0;
  if (la < (nr << 3)) {
    let sr = run[0];
    let er = sr + run[1];
    let v = arr[0];
    for (;;) {
      if (v < sr) {
        if (++ia === la) break;
        v = arr[ia];
      } else if (v > er) {
        if (++ir === nr) break;
        sr = run[ir << 1];
        er = sr + run[(ir << 1) + 1];
      } else {
        cnt++;
        if (++ia === la) break;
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

export function arrayIntersectsRun(arr: Uint16Array, la: number, run: Uint16Array): boolean {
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

export function arrayIsSubsetRun(arr: Uint16Array, la: number, run: Uint16Array): boolean {
  const nr = run.length >>> 1;
  let ir = 0;
  for (let ia = 0; ia < la; ia++) {
    const v = arr[ia];
    while (ir < nr) {
      const sr = run[ir << 1];
      const er = sr + run[(ir << 1) + 1];
      if (v < sr) return false;
      if (v <= er) break;
      ir++;
    }
    if (ir >= nr) return false;
  }
  return true;
}

export function arrayAndNotRun(arr: Uint16Array, la: number, run: Uint16Array): Uint16Array {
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
  while (ia < la) SCRATCH_ARR_U16[outLen++] = arr[ia++];
  return outLen === 0 ? EMPTY_U16 : SCRATCH_ARR_U16.slice(0, outLen);
}

export function arrayAndNotRunInPlace(arr: Uint16Array, la: number, run: Uint16Array): number {
  const nr = run.length >>> 1;
  if (la === 0 || nr === 0) return la;
  if (arr[la - 1] < run[0] || arr[0] > run[(nr - 1) << 1] + run[((nr - 1) << 1) + 1]) {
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
  if (w === ia) return la;
  while (ia < la) arr[w++] = arr[ia++];
  return w;
}


export function runOrArray(run: Uint16Array, arr: Uint16Array, la: number): number {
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
  for (let i = 1; i < outLen; i += 2) card += SCRATCH_RUNS_U16[i] + 1;
  _runOutN = outLen >>> 1;
  return card;
}

export function runAndNotArray(run: Uint16Array, arr: Uint16Array, la: number): number {
  const nr = run.length >>> 1;
  let ia = 0;
  let outLen = 0;
  let card = 0;
  for (let ir = 0; ir < nr; ir++) {
    let sr = run[ir << 1];
    const er = sr + run[(ir << 1) + 1];
    while (ia < la) {
      const v = arr[ia];
      if (v < sr) {
        ia++;
        continue;
      }
      if (v > er) break;
      if (v > sr) {
        const end = v - 1;
        SCRATCH_RUNS_U16[outLen++] = sr;
        SCRATCH_RUNS_U16[outLen++] = end - sr;
        card += end - sr + 1;
      }
      sr = v + 1;
      ia++;
      if (sr > er) break;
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

export function runXorArray(run: Uint16Array, arr: Uint16Array, la: number): number {
  const nr = run.length >>> 1;
  let ia = 0;
  let outLen = 0;
  for (let ir = 0; ir < nr; ir++) {
    let sr = run[ir << 1];
    const er = sr + run[(ir << 1) + 1];
    while (ia < la) {
      const v = arr[ia];
      if (v < sr) {
        outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, v, v);
        ia++;
      } else if (v <= er) {
        if (v > sr) outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, sr, v - 1);
        sr = v + 1;
        ia++;
        if (sr > er) break;
      } else {
        break;
      }
    }
    if (sr <= er) outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, sr, er);
  }
  while (ia < la) {
    const v = arr[ia++];
    outLen = pushRunMerged(SCRATCH_RUNS_U16, outLen, v, v);
  }
  let card = 0;
  for (let i = 1; i < outLen; i += 2) card += SCRATCH_RUNS_U16[i] + 1;
  _runOutN = outLen >>> 1;
  return card;
}

/**
 * Direct `RUN & BITSET` emitter to `Uint16Array` when `runCard <= MAX_ARRAY_CARD (4096)`.
 * Zero 8 KiB fill(0) and zero 2,048-word scans!
 */
function runAndBitsetToArray(
  run: Uint16Array,
  nr: number,
  bs: Int32Array,
  out: Uint16Array,
): number {
  let pos = 0;
  for (let ir = 0; ir < nr; ir++) {
    const s = run[ir << 1];
    const lm1 = run[(ir << 1) + 1];
    if (lm1 === 0) {
      if (((bs[s >>> 5] >>> (s & 31)) & 1) !== 0) {
        out[pos++] = s;
      }
      continue;
    }
    const e = s + lm1;
    const w0 = s >>> 5;
    const w1 = e >>> 5;
    const firstMask = -1 << (s & 31);
    const lastMask = (-1 >>> (31 - (e & 31))) | 0;
    if (w0 === w1) {
      let w = bs[w0] & firstMask & lastMask;
      const base = w0 << 5;
      while (w !== 0) {
        const t = w & -w;
        out[pos++] = base | (31 - Math.clz32(t));
        w ^= t;
      }
    } else {
      let w = bs[w0] & firstMask;
      let base = w0 << 5;
      while (w !== 0) {
        const t = w & -w;
        out[pos++] = base | (31 - Math.clz32(t));
        w ^= t;
      }
      for (let wi = w0 + 1; wi < w1; wi++) {
        w = bs[wi];
        if (w !== 0) {
          base = wi << 5;
          while (w !== 0) {
            const t = w & -w;
            out[pos++] = base | (31 - Math.clz32(t));
            w ^= t;
          }
        }
      }
      w = bs[w1] & lastMask;
      base = w1 << 5;
      while (w !== 0) {
        const t = w & -w;
        out[pos++] = base | (31 - Math.clz32(t));
        w ^= t;
      }
    }
  }
  return pos;
}

/**
 * Direct `RUN & ~BITSET` emitter to `Uint16Array` when `runCard <= MAX_ARRAY_CARD (4096)`.
 * Zero 8 KiB fill(0) and zero 2,048-word scans!
 */
function runAndNotBitsetToArray(
  run: Uint16Array,
  nr: number,
  bs: Int32Array,
  out: Uint16Array,
): number {
  let pos = 0;
  for (let ir = 0; ir < nr; ir++) {
    const s = run[ir << 1];
    const lm1 = run[(ir << 1) + 1];
    if (lm1 === 0) {
      if (((bs[s >>> 5] >>> (s & 31)) & 1) === 0) {
        out[pos++] = s;
      }
      continue;
    }
    const e = s + lm1;
    const w0 = s >>> 5;
    const w1 = e >>> 5;
    const firstMask = -1 << (s & 31);
    const lastMask = (-1 >>> (31 - (e & 31))) | 0;
    if (w0 === w1) {
      let w = ~bs[w0] & firstMask & lastMask;
      const base = w0 << 5;
      while (w !== 0) {
        const t = w & -w;
        out[pos++] = base | (31 - Math.clz32(t));
        w ^= t;
      }
    } else {
      let w = ~bs[w0] & firstMask;
      let base = w0 << 5;
      while (w !== 0) {
        const t = w & -w;
        out[pos++] = base | (31 - Math.clz32(t));
        w ^= t;
      }
      for (let wi = w0 + 1; wi < w1; wi++) {
        w = ~bs[wi];
        if (w !== 0) {
          base = wi << 5;
          while (w !== 0) {
            const t = w & -w;
            out[pos++] = base | (31 - Math.clz32(t));
            w ^= t;
          }
        }
      }
      w = ~bs[w1] & lastMask;
      base = w1 << 5;
      while (w !== 0) {
        const t = w & -w;
        out[pos++] = base | (31 - Math.clz32(t));
        w ^= t;
      }
    }
  }
  return pos;
}

export function bitsetAndRunCard(bs: Int32Array, run: Uint16Array): number {
  const nr = run.length >>> 1;
  let card = 0;
  for (let ir = 0; ir < nr; ir++) {
    const s = run[ir << 1];
    card += bitsetCountRange(bs, s, s + run[(ir << 1) + 1]);
  }
  return card;
}

export function bitsetIntersectsRun(bs: Int32Array, run: Uint16Array): boolean {
  const nr = run.length >>> 1;
  for (let ir = 0; ir < nr; ir++) {
    const s = run[ir << 1];
    if (bitsetIntersectsRange(bs, s, s + run[(ir << 1) + 1])) return true;
  }
  return false;
}

export function runIsSubsetBitset(run: Uint16Array, bs: Int32Array): boolean {
  const nr = run.length >>> 1;
  for (let ir = 0; ir < nr; ir++) {
    const s = run[ir << 1];
    if (!bitsetHasRange(bs, s, s + run[(ir << 1) + 1])) return false;
  }
  return true;
}

export function bitsetAndRun(bs: Int32Array, run: Uint16Array, dst: Int32Array): number {
  dst.fill(0);
  const nr = run.length >>> 1;
  let card = 0;
  for (let ir = 0; ir < nr; ir++) {
    const s = run[ir << 1];
    card += bitsetCopyMaskedRange(bs, dst, s, s + run[(ir << 1) + 1], false);
  }
  return card;
}

export function runAndNotBitset(run: Uint16Array, bs: Int32Array, dst: Int32Array): number {
  dst.fill(0);
  const nr = run.length >>> 1;
  let card = 0;
  for (let ir = 0; ir < nr; ir++) {
    const s = run[ir << 1];
    card += bitsetCopyMaskedRange(bs, dst, s, s + run[(ir << 1) + 1], true);
  }
  return card;
}

export function bitsetOrRunInPlace(bs: Int32Array, bsCard: number, run: Uint16Array): number {
  const nr = run.length >>> 1;
  let card = bsCard;
  for (let ir = 0; ir < nr; ir++) {
    const s = run[ir << 1];
    card += bitsetSetRangeCountAdded(bs, s, s + run[(ir << 1) + 1]);
  }
  return card;
}

export function bitsetAndNotRunInPlace(bs: Int32Array, bsCard: number, run: Uint16Array): number {
  const nr = run.length >>> 1;
  let card = bsCard;
  for (let ir = 0; ir < nr; ir++) {
    const s = run[ir << 1];
    card -= bitsetClearRangeCountRemoved(bs, s, s + run[(ir << 1) + 1]);
  }
  return card;
}

export function bitsetXorRunInPlace(bs: Int32Array, bsCard: number, run: Uint16Array): number {
  const nr = run.length >>> 1;
  let card = bsCard;
  for (let ir = 0; ir < nr; ir++) {
    const s = run[ir << 1];
    card += bitsetFlipRangeDelta(bs, s, s + run[(ir << 1) + 1]);
  }
  return card;
}

// ============================================================================
// BitmapData Container Management & Helpers
// ============================================================================

function cloneContainerData(type: number, data: ContainerData, card: number): ContainerData {
  if (type === TYPE_BITSET) {
    const out = new Int32Array(BITSET_WORDS);
    out.set(data as Int32Array);
    return out;
  }
  if (type === TYPE_ARRAY) {
    const a = data as Uint16Array;
    return a.slice(0, card);
  }
  return (data as Uint16Array).slice();
}

function makeFullRun(): Uint16Array {
  const out = new Uint16Array(2);
  out[0] = 0;
  out[1] = 65535;
  return out;
}

function promoteInlineToArrays(bm: BitmapData, minCap = 4): void {
  if (bm.d0 === null) return;
  const cap = minCap < 4 ? 4 : minCap;
  const nk = new Uint16Array(cap);
  const nt = new Uint8Array(cap);
  const nc = new Int32Array(cap);
  const nd = new Array<ContainerData>(cap);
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

export function unpackBitmapData(bm: BitmapData): void {
  const packed = bm.packed;
  if (packed === null) return;
  const nc = bm.len;
  const keys = new Uint16Array(nc);
  const types = new Uint8Array(nc);
  const cards = new Int32Array(nc);
  const data = new Array<ContainerData>(nc);
  const endSentinel = packed[nc << 2];
  for (let i = 0; i < nc; i++) {
    const h = i << 2;
    keys[i] = packed[h];
    types[i] = packed[h + 1];
    cards[i] = packed[h + 2] + 1;
    const off = packed[h + 3];
    const end = i + 1 < nc ? packed[((i + 1) << 2) + 3] : endSentinel;
    data[i] = packed.slice(off, end);
  }
  bm.keys = keys;
  bm.types = types;
  bm.cards = cards;
  bm.data = data;
  bm.packed = null;
}

function resetBitmapToEmpty(bm: BitmapData): void {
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

function ensureBitmapCapacity(bm: BitmapData, needed: number): void {
  if (bm.d0 !== null) {
    if (needed <= 1) return;
    let cap = 4;
    while (cap < needed) cap <<= 1;
    promoteInlineToArrays(bm, cap);
    return;
  }
  if (bm.keys.length >= needed) return;
  let cap = bm.keys.length < 4 ? 4 : bm.keys.length;
  while (cap < needed) cap <<= 1;
  const nk = new Uint16Array(cap);
  const nt = new Uint8Array(cap);
  const nc = new Int32Array(cap);
  const nd = new Array<ContainerData>(cap);
  const len = bm.len;
  if (len > 0) {
    nk.set(bm.keys.subarray(0, len));
    nt.set(bm.types.subarray(0, len));
    nc.set(bm.cards.subarray(0, len));
    for (let i = 0; i < len; i++) nd[i] = bm.data[i];
  }
  bm.keys = nk;
  bm.types = nt;
  bm.cards = nc;
  bm.data = nd;
}

function pushContainer(
  bm: BitmapData,
  key: number,
  type: number,
  card: number,
  data: ContainerData,
): void {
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

function insertContainerAt(
  bm: BitmapData,
  idx: number,
  key: number,
  type: number,
  card: number,
  data: ContainerData,
): void {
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
  for (let i = len; i > idx; i--) {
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

function removeContainerAt(bm: BitmapData, idx: number): void {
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
  for (let i = idx; i < last; i++) {
    bm.keys[i] = bm.keys[i + 1];
    bm.types[i] = bm.types[i + 1];
    bm.cards[i] = bm.cards[i + 1];
    bm.data[i] = bm.data[i + 1];
  }
  bm.data[last] = EMPTY_U16;
  bm.len = last;
}

function findKey(bm: BitmapData, key: number): number {
  if (bm.d0 !== null) {
    const k = bm.k0;
    return k === key ? 0 : k < key ? ~1 : ~0;
  }
  if (bm.packed !== null) {
    const p = bm.packed;
    const nc = bm.len;
    if (key < nc && p[key << 2] === key) return key;
    if (nc <= 8) {
      for (let i = 0; i < nc; i++) {
        const k = p[i << 2];
        if (k === key) return i;
        if (k > key) return ~i;
      }
      return ~nc;
    }
    let l = 0;
    let r = nc;
    while (l < r) {
      const mid = (l + r) >>> 1;
      const k = p[mid << 2];
      if (k < key) l = mid + 1;
      else if (k > key) r = mid;
      else return mid;
    }
    return ~l;
  }
  const keys = bm.keys;
  const r0 = bm.len;
  if (key < r0 && keys[key] === key) return key;
  let l = 0;
  let r = r0;
  while (l < r) {
    const mid = (l + r) >>> 1;
    const k = keys[mid];
    if (k < key) l = mid + 1;
    else if (k > key) r = mid;
    else return mid;
  }
  return ~l;
}

function lowerBoundKey(bm: BitmapData, key: number): number {
  if (bm.d0 !== null) {
    return bm.k0 < key ? 1 : 0;
  }
  if (bm.packed !== null) {
    const p = bm.packed;
    const nc = bm.len;
    if (key < nc && p[key << 2] === key) return key;
    let l = 0;
    let r = nc;
    while (l < r) {
      const mid = (l + r) >>> 1;
      if (p[mid << 2] < key) l = mid + 1;
      else r = mid;
    }
    return l;
  }
  const keys = bm.keys;
  const r0 = bm.len;
  if (key < r0 && keys[key] === key) return key;
  let l = 0;
  let r = r0;
  while (l < r) {
    const mid = (l + r) >>> 1;
    if (keys[mid] < key) l = mid + 1;
    else r = mid;
  }
  return l;
}

export function bitmapGetSize(bm: BitmapData): number {
  if (bm.size >= 0) return bm.size;
  if (bm.d0 !== null) {
    bm.size = bm.c0;
    return bm.c0;
  }
  if (bm.packed !== null) {
    const p = bm.packed;
    const len = bm.len;
    let total = 0;
    for (let i = 0; i < len; i++) total += p[(i << 2) + 2] + 1;
    bm.size = total;
    return total;
  }
  let total = 0;
  const cards = bm.cards;
  const len = bm.len;
  for (let i = 0; i < len; i++) total += cards[i];
  bm.size = total;
  return total;
}

export function bitmapClone(bm: BitmapData): BitmapData {
  const len = bm.len;
  if (len === 0) return createEmptyBitmapData(0);
  if (bm.d0 !== null) {
    return createSingleContainerBitmapData(
      bm.k0,
      bm.t0,
      bm.c0,
      cloneContainerData(bm.t0, bm.d0, bm.c0),
    );
  }
  if (bm.packed !== null) {
    return createPackedBitmapData(len, bitmapGetSize(bm), bm.packed.slice());
  }
  if (len === 1) {
    return createSingleContainerBitmapData(
      bm.keys[0],
      bm.types[0],
      bm.cards[0],
      cloneContainerData(bm.types[0], bm.data[0], bm.cards[0]),
    );
  }
  const out = createEmptyBitmapData(len);
  out.keys.set(bm.keys.subarray(0, len));
  out.types.set(bm.types.subarray(0, len));
  out.cards.set(bm.cards.subarray(0, len));
  let nBitsets = 0;
  for (let i = 0; i < len; i++) {
    if (bm.types[i] === TYPE_BITSET) nBitsets++;
  }
  if (nBitsets > 0) {
    const slab = allocUninitArrayBuffer(nBitsets * BITSET_BYTES);
    let bsOff = 0;
    for (let i = 0; i < len; i++) {
      const t = bm.types[i];
      if (t === TYPE_BITSET) {
        const dst = new Int32Array(slab, bsOff, BITSET_WORDS);
        dst.set(bm.data[i] as Int32Array);
        out.data[i] = dst;
        bsOff += BITSET_BYTES;
      } else {
        out.data[i] = cloneContainerData(t, bm.data[i], bm.cards[i]);
      }
    }
  } else {
    for (let i = 0; i < len; i++) {
      out.data[i] = cloneContainerData(bm.types[i], bm.data[i], bm.cards[i]);
    }
  }
  out.len = len;
  out.size = bitmapGetSize(bm);
  return out;
}

// ============================================================================
// Unified Container-Pair Dispatch (Exact CRoaring 4.5.0 Container-Type Parity)
// ============================================================================

export function opContainerAndCard(
  ta: number,
  ca: number,
  da: ContainerData,
  tb: number,
  _cb: number,
  db: ContainerData,
): number {
  if (ta === TYPE_BITSET) {
    if (tb === TYPE_BITSET) return bitsetAndCard(da as Int32Array, db as Int32Array);
    if (tb === TYPE_ARRAY) return arrayAndBitsetCard(db as Uint16Array, _cb, da as Int32Array);
    return bitsetAndRunCard(da as Int32Array, db as Uint16Array);
  }
  if (ta === TYPE_ARRAY) {
    if (tb === TYPE_ARRAY) return arrayAndCard(da as Uint16Array, ca, db as Uint16Array, _cb);
    if (tb === TYPE_BITSET) return arrayAndBitsetCard(da as Uint16Array, ca, db as Int32Array);
    return arrayAndRunCard(da as Uint16Array, ca, db as Uint16Array);
  }
  // ta === TYPE_RUN
  if (tb === TYPE_RUN) return runAndRunCard(da as Uint16Array, db as Uint16Array);
  if (tb === TYPE_ARRAY) return arrayAndRunCard(db as Uint16Array, _cb, da as Uint16Array);
  return bitsetAndRunCard(db as Int32Array, da as Uint16Array);
}

export function opContainerIntersects(
  ta: number,
  ca: number,
  da: ContainerData,
  tb: number,
  cb: number,
  db: ContainerData,
): boolean {
  if (ta === TYPE_BITSET) {
    if (tb === TYPE_BITSET) return bitsetIntersects(da as Int32Array, db as Int32Array);
    if (tb === TYPE_ARRAY) return arrayIntersectsBitset(db as Uint16Array, cb, da as Int32Array);
    return bitsetIntersectsRun(da as Int32Array, db as Uint16Array);
  }
  if (ta === TYPE_ARRAY) {
    if (tb === TYPE_ARRAY) return arrayIntersects(da as Uint16Array, ca, db as Uint16Array, cb);
    if (tb === TYPE_BITSET) return arrayIntersectsBitset(da as Uint16Array, ca, db as Int32Array);
    return arrayIntersectsRun(da as Uint16Array, ca, db as Uint16Array);
  }
  if (tb === TYPE_RUN) return runIntersectsRun(da as Uint16Array, db as Uint16Array);
  if (tb === TYPE_ARRAY) return arrayIntersectsRun(db as Uint16Array, cb, da as Uint16Array);
  return bitsetIntersectsRun(db as Int32Array, da as Uint16Array);
}

function opContainerEquals(
  ta: number,
  ca: number,
  da: ContainerData,
  tb: number,
  cb: number,
  db: ContainerData,
): boolean {
  if (ca !== cb) return false;
  if (ta === tb) {
    if (ta === TYPE_ARRAY) return arrayEquals(da as Uint16Array, ca, db as Uint16Array, cb);
    if (ta === TYPE_BITSET) return bitsetEquals(da as Int32Array, db as Int32Array);
    return runEquals(da as Uint16Array, db as Uint16Array);
  }
  return opContainerAndCard(ta, ca, da, tb, cb, db) === ca;
}

export function opContainerIsSubset(
  ta: number,
  ca: number,
  da: ContainerData,
  tb: number,
  cb: number,
  db: ContainerData,
): boolean {
  if (ca > cb) return false;
  if (cb === 65536) return true;
  if (ta === TYPE_BITSET) {
    if (tb === TYPE_BITSET) return bitsetIsSubset(da as Int32Array, db as Int32Array);
    if (tb === TYPE_ARRAY) return false;
    return opContainerAndCard(ta, ca, da, tb, cb, db) === ca;
  }
  if (ta === TYPE_ARRAY) {
    if (tb === TYPE_BITSET) return arrayIsSubsetBitset(da as Uint16Array, ca, db as Int32Array);
    if (tb === TYPE_ARRAY) return arrayIsSubset(da as Uint16Array, ca, db as Uint16Array, cb);
    return arrayIsSubsetRun(da as Uint16Array, ca, db as Uint16Array);
  }
  // ta === TYPE_RUN
  if (tb === TYPE_RUN) return runIsSubsetRun(da as Uint16Array, db as Uint16Array);
  if (tb === TYPE_BITSET) return runIsSubsetBitset(da as Uint16Array, db as Int32Array);
  return opContainerAndCard(ta, ca, da, tb, cb, db) === ca;
}

// Single-slab uninitialized bitset staging pool for out-of-place binary & multi-way ops.
// When `directMax` is small (`1..16`), writes directly into a pre-sized `allocUninitArrayBuffer`
// slab (eliminating the redundant 2nd 8 KiB copy in `flushBitsetPool`!), reusing the active
// view whenever a result shrinks to array/empty, and seamlessly falling back to `SCRATCH_BS_SLAB`
// if more bitsets are needed than `directMax`.
export interface BitsetPool {
  count: number;
  directSlab: ArrayBuffer | null;
  directUsed: number;
  directMax: number;
  directView: Int32Array | null;
}

export function createBitsetPool(directMax = 0): BitsetPool {
  if (directMax > 0 && directMax <= 16) {
    return {
      count: 0,
      directSlab: allocUninitArrayBuffer(directMax * BITSET_BYTES),
      directUsed: 0,
      directMax,
      directView: null,
    };
  }
  return { count: 0, directSlab: null, directUsed: 0, directMax: 0, directView: null };
}

export function flushBitsetPool(out: BitmapData, pool: BitsetPool): void {
  const n = pool.count;
  if (n === 0) return;
  pool.count = 0;
  const slab = allocUninitArrayBuffer(n * BITSET_BYTES);
  const totalWords = n * BITSET_WORDS;
  new Int32Array(slab, 0, totalWords).set(SCRATCH_BS_SLAB.subarray(0, totalWords));
  if (out.d0 !== null) {
    out.d0 = new Int32Array(slab, 0, BITSET_WORDS);
    return;
  }
  const data = out.data;
  for (let i = 0; i < n; i++) {
    data[SLAB_OUT_IDX[i]] = new Int32Array(slab, i * BITSET_BYTES, BITSET_WORDS);
  }
}

function takeBitset(pool: BitsetPool): Int32Array {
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

function commitPooledBitset(
  out: BitmapData,
  key: number,
  card: number,
  pool: BitsetPool,
): void {
  if (card === 0) return;
  if (pool.directSlab !== null && pool.directUsed < pool.directMax) {
    const bs = pool.directView!;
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

function commitOrBitset(
  out: BitmapData,
  key: number,
  dst: Int32Array,
  card: number,
  pool: BitsetPool | null,
): void {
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

function pushClonedContainer(
  out: BitmapData,
  key: number,
  type: number,
  card: number,
  data: ContainerData,
  pool: BitsetPool,
): void {
  if (type === TYPE_BITSET) {
    const dst = takeBitset(pool);
    dst.set(data as Int32Array);
    commitPooledBitset(out, key, card, pool);
  } else {
    pushContainer(out, key, type, card, cloneContainerData(type, data, card));
  }
}

export function emitContainerAnd(
  out: BitmapData,
  key: number,
  ta: number,
  ca: number,
  da: ContainerData,
  tb: number,
  cb: number,
  db: ContainerData,
  pool: BitsetPool,
): void {
  if (ta === TYPE_BITSET && tb === TYPE_BITSET) {
    const dst = takeBitset(pool);
    const card = bitsetAnd(da as Int32Array, db as Int32Array, dst);
    commitPooledBitset(out, key, card, pool);
    return;
  }
  if (ta === TYPE_ARRAY && tb === TYPE_ARRAY) {
    const res = arrayAnd(da as Uint16Array, ca, db as Uint16Array, cb);
    if (res.length > 0) pushContainer(out, key, TYPE_ARRAY, res.length, res);
    return;
  }
  if (ta === TYPE_ARRAY && tb === TYPE_BITSET) {
    const res = arrayAndBitset(da as Uint16Array, ca, db as Int32Array);
    if (res.length > 0) pushContainer(out, key, TYPE_ARRAY, res.length, res);
    return;
  }
  if (ta === TYPE_BITSET && tb === TYPE_ARRAY) {
    const res = arrayAndBitset(db as Uint16Array, cb, da as Int32Array);
    if (res.length > 0) pushContainer(out, key, TYPE_ARRAY, res.length, res);
    return;
  }
  if (ta === TYPE_RUN && tb === TYPE_RUN) {
    const card = runAndRun(da as Uint16Array, db as Uint16Array);
    if (card > 0 && runToEfficientReg(SCRATCH_RUNS_U16, _runOutN, card)) {
      pushContainer(out, key, _resType, _resCard, _resData);
      _resData = EMPTY_U16;
    }
    return;
  }
  if (ta === TYPE_ARRAY && tb === TYPE_RUN) {
    const res = arrayAndRun(da as Uint16Array, ca, db as Uint16Array);
    if (res.length > 0) pushContainer(out, key, TYPE_ARRAY, res.length, res);
    return;
  }
  if (ta === TYPE_RUN && tb === TYPE_ARRAY) {
    const res = arrayAndRun(db as Uint16Array, cb, da as Uint16Array);
    if (res.length > 0) pushContainer(out, key, TYPE_ARRAY, res.length, res);
    return;
  }
  // Bitset & Run
  const bs = (ta === TYPE_BITSET ? da : db) as Int32Array;
  const run = (ta === TYPE_RUN ? da : db) as Uint16Array;
  const runCard = ta === TYPE_RUN ? ca : cb;
  if (runCard <= MAX_ARRAY_CARD) {
    const outLen = runAndBitsetToArray(run, run.length >>> 1, bs, SCRATCH_ARR_U16);
    if (outLen > 0) pushContainer(out, key, TYPE_ARRAY, outLen, SCRATCH_ARR_U16.slice(0, outLen));
    return;
  }
  const dst = takeBitset(pool);
  const card = bitsetAndRun(bs, run, dst);
  commitPooledBitset(out, key, card, pool);
}

function emitContainerOr(
  out: BitmapData,
  key: number,
  ta: number,
  ca: number,
  da: ContainerData,
  tb: number,
  cb: number,
  db: ContainerData,
  pool: BitsetPool | null,
): void {
  if (ta === TYPE_BITSET && tb === TYPE_BITSET) {
    const dst = pool !== null ? takeBitset(pool) : SCRATCH_BS_I32;
    const card = bitsetOr(da as Int32Array, db as Int32Array, dst);
    commitOrBitset(out, key, dst, card, pool);
    return;
  }
  if (ta === TYPE_ARRAY && tb === TYPE_ARRAY) {
    if (ca + cb > MAX_ARRAY_CARD) {
      const dst = pool !== null ? takeBitset(pool) : SCRATCH_BS_I32;
      dst.fill(0);
      const a = da as Uint16Array;
      const b = db as Uint16Array;
      for (let i = 0; i < ca; i++) {
        const v = a[i];
        dst[v >>> 5] |= 1 << (v & 31);
      }
      for (let i = 0; i < cb; i++) {
        const v = b[i];
        dst[v >>> 5] |= 1 << (v & 31);
      }
      commitOrBitset(out, key, dst, bitsetPopcnt(dst), pool);
    } else {
      const arr = arrayOrSmall(da as Uint16Array, ca, db as Uint16Array, cb);
      pushContainer(out, key, TYPE_ARRAY, arr.length, arr);
    }
    return;
  }
  if ((ta === TYPE_BITSET && tb === TYPE_ARRAY) || (ta === TYPE_ARRAY && tb === TYPE_BITSET)) {
    const bs = (ta === TYPE_BITSET ? da : db) as Int32Array;
    const bsCard = ta === TYPE_BITSET ? ca : cb;
    const arr = (ta === TYPE_ARRAY ? da : db) as Uint16Array;
    const arrLen = ta === TYPE_ARRAY ? ca : cb;
    const dst = pool !== null ? takeBitset(pool) : SCRATCH_BS_I32;
    dst.set(bs);
    commitOrBitset(out, key, dst, bitsetOrArrayInPlace(dst, bsCard, arr, arrLen), pool);
    return;
  }
  if (ta === TYPE_RUN && tb === TYPE_RUN) {
    const card = runOrRun(da as Uint16Array, db as Uint16Array);
    if (card === 65536) {
      pushContainer(out, key, TYPE_RUN, 65536, makeFullRun());
    } else if (runToEfficientReg(SCRATCH_RUNS_U16, _runOutN, card)) {
      pushContainer(out, key, _resType, _resCard, _resData);
      _resData = EMPTY_U16;
    }
    return;
  }
  if ((ta === TYPE_RUN && tb === TYPE_ARRAY) || (ta === TYPE_ARRAY && tb === TYPE_RUN)) {
    const run = (ta === TYPE_RUN ? da : db) as Uint16Array;
    const arr = (ta === TYPE_ARRAY ? da : db) as Uint16Array;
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
  // Bitset | Run
  const bs = (ta === TYPE_BITSET ? da : db) as Int32Array;
  const bsCard = ta === TYPE_BITSET ? ca : cb;
  const run = (ta === TYPE_RUN ? da : db) as Uint16Array;
  const dst = pool !== null ? takeBitset(pool) : SCRATCH_BS_I32;
  dst.set(bs);
  const card = bitsetOrRunInPlace(dst, bsCard, run);
  if (card === 65536) {
    pushContainer(out, key, TYPE_RUN, 65536, makeFullRun());
  } else {
    commitOrBitset(out, key, dst, card, pool);
  }
}

function emitContainerAndNot(
  out: BitmapData,
  key: number,
  ta: number,
  ca: number,
  da: ContainerData,
  tb: number,
  cb: number,
  db: ContainerData,
  pool: BitsetPool,
): void {
  if (ta === TYPE_BITSET && tb === TYPE_BITSET) {
    const dst = takeBitset(pool);
    const card = bitsetAndNot(da as Int32Array, db as Int32Array, dst);
    commitPooledBitset(out, key, card, pool);
    return;
  }
  if (ta === TYPE_ARRAY && tb === TYPE_ARRAY) {
    const res = arrayAndNot(da as Uint16Array, ca, db as Uint16Array, cb);
    if (res.length > 0) pushContainer(out, key, TYPE_ARRAY, res.length, res);
    return;
  }
  if (ta === TYPE_ARRAY && tb === TYPE_BITSET) {
    const res = arrayAndNotBitset(da as Uint16Array, ca, db as Int32Array);
    if (res.length > 0) pushContainer(out, key, TYPE_ARRAY, res.length, res);
    return;
  }
  if (ta === TYPE_BITSET && tb === TYPE_ARRAY) {
    const dst = takeBitset(pool);
    dst.set(da as Int32Array);
    const card = bitsetAndNotArrayInPlace(dst, ca, db as Uint16Array, cb);
    commitPooledBitset(out, key, card, pool);
    return;
  }
  if (ta === TYPE_RUN && tb === TYPE_RUN) {
    const card = runAndNotRun(da as Uint16Array, db as Uint16Array);
    if (card > 0 && runToEfficientReg(SCRATCH_RUNS_U16, _runOutN, card)) {
      pushContainer(out, key, _resType, _resCard, _resData);
      _resData = EMPTY_U16;
    }
    return;
  }
  if (ta === TYPE_ARRAY && tb === TYPE_RUN) {
    const res = arrayAndNotRun(da as Uint16Array, ca, db as Uint16Array);
    if (res.length > 0) pushContainer(out, key, TYPE_ARRAY, res.length, res);
    return;
  }
  if (ta === TYPE_RUN && tb === TYPE_ARRAY) {
    const card = runAndNotArray(da as Uint16Array, db as Uint16Array, cb);
    if (card > 0) {
      const ok =
        ca <= 32
          ? runToEfficientReg(SCRATCH_RUNS_U16, _runOutN, card)
          : runToArrayOrBitsetReg(SCRATCH_RUNS_U16, _runOutN, card);
      if (ok) {
        pushContainer(out, key, _resType, _resCard, _resData);
        _resData = EMPTY_U16;
      }
    }
    return;
  }
  if (ta === TYPE_BITSET && tb === TYPE_RUN) {
    const dst = takeBitset(pool);
    dst.set(da as Int32Array);
    const card = bitsetAndNotRunInPlace(dst, ca, db as Uint16Array);
    commitPooledBitset(out, key, card, pool);
    return;
  }
  // Run & ~Bitset
  if (ca <= MAX_ARRAY_CARD) {
    const run = da as Uint16Array;
    const outLen = runAndNotBitsetToArray(run, run.length >>> 1, db as Int32Array, SCRATCH_ARR_U16);
    if (outLen > 0) pushContainer(out, key, TYPE_ARRAY, outLen, SCRATCH_ARR_U16.slice(0, outLen));
    return;
  }
  const dst = takeBitset(pool);
  const card = runAndNotBitset(da as Uint16Array, db as Int32Array, dst);
  commitPooledBitset(out, key, card, pool);
}

function emitContainerXor(
  out: BitmapData,
  key: number,
  ta: number,
  ca: number,
  da: ContainerData,
  tb: number,
  cb: number,
  db: ContainerData,
  pool: BitsetPool,
  isLazyRunArray = false,
): void {
  if (ta === TYPE_BITSET && tb === TYPE_BITSET) {
    const dst = takeBitset(pool);
    const card = bitsetXor(da as Int32Array, db as Int32Array, dst);
    commitPooledBitset(out, key, card, pool);
    return;
  }
  if (ta === TYPE_ARRAY && tb === TYPE_ARRAY) {
    const r = arrayXor(da as Uint16Array, ca, db as Uint16Array, cb);
    if (r !== null) pushContainer(out, key, r.type, r.card, r.data);
    return;
  }
  if ((ta === TYPE_BITSET && tb === TYPE_ARRAY) || (ta === TYPE_ARRAY && tb === TYPE_BITSET)) {
    const bs = (ta === TYPE_BITSET ? da : db) as Int32Array;
    const bsCard = ta === TYPE_BITSET ? ca : cb;
    const arr = (ta === TYPE_ARRAY ? da : db) as Uint16Array;
    const arrLen = ta === TYPE_ARRAY ? ca : cb;
    const dst = takeBitset(pool);
    dst.set(bs);
    const card = bitsetXorArrayInPlace(dst, bsCard, arr, arrLen);
    commitPooledBitset(out, key, card, pool);
    return;
  }
  if (ta === TYPE_RUN && tb === TYPE_RUN) {
    const card = runXorRun(da as Uint16Array, db as Uint16Array);
    if (card > 0 && runToEfficientReg(SCRATCH_RUNS_U16, _runOutN, card)) {
      pushContainer(out, key, _resType, _resCard, _resData);
      _resData = EMPTY_U16;
    }
    return;
  }
  if ((ta === TYPE_RUN && tb === TYPE_ARRAY) || (ta === TYPE_ARRAY && tb === TYPE_RUN)) {
    const run = (ta === TYPE_RUN ? da : db) as Uint16Array;
    const arr = (ta === TYPE_ARRAY ? da : db) as Uint16Array;
    const arrLen = ta === TYPE_ARRAY ? ca : cb;
    const card = runXorArray(run, arr, arrLen);
    if (card > 0) {
      const ok =
        isLazyRunArray || arrLen < 32
          ? runToEfficientReg(SCRATCH_RUNS_U16, _runOutN, card)
          : runToArrayOrBitsetReg(SCRATCH_RUNS_U16, _runOutN, card);
      if (ok) {
        pushContainer(out, key, _resType, _resCard, _resData);
        _resData = EMPTY_U16;
      }
    }
    return;
  }
  // Bitset ^ Run
  const bs = (ta === TYPE_BITSET ? da : db) as Int32Array;
  const bsCard = ta === TYPE_BITSET ? ca : cb;
  const run = (ta === TYPE_RUN ? da : db) as Uint16Array;
  const dst = takeBitset(pool);
  dst.set(bs);
  const card = bitsetXorRunInPlace(dst, bsCard, run);
  commitPooledBitset(out, key, card, pool);
}

// ============================================================================
// Bitmap-Level Binary Operations (Out-of-Place & Zero-Alloc In-Place)
// ============================================================================

export function bitmapAnd(a: BitmapData, b: BitmapData): BitmapData {
  const na = a.len;
  const nb = b.len;
  if (na === 0 || nb === 0) return createEmptyBitmapData(0);

  let kaArr = a.keys, taArr = a.types, caArr = a.cards, daArr = a.data;
  if (a.d0 !== null || a.packed !== null) {
    bindViewA(a);
    kaArr = VIEW_KEYS_A; taArr = VIEW_TYPES_A; caArr = VIEW_CARDS_A; daArr = VIEW_DATA_A;
  }
  let kbArr = b.keys, tbArr = b.types, cbArr = b.cards, dbArr = b.data;
  if (b.d0 !== null || b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B; tbArr = VIEW_TYPES_B; cbArr = VIEW_CARDS_B; dbArr = VIEW_DATA_B;
  }

  let directMax = 0;
  if (na <= 16 && nb <= 16) {
    let pa = 0;
    let pb = 0;
    while (pa < na && pb < nb) {
      const ka = kaArr[pa];
      const kb = kbArr[pb];
      if (ka < kb) pa++;
      else if (kb < ka) pb++;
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
    if (ka < kb) ia++;
    else if (kb < ka) ib++;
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

export function bitmapOr(a: BitmapData, b: BitmapData): BitmapData {
  const na = a.len;
  const nb = b.len;
  if (na === 0) return bitmapClone(b);
  if (nb === 0) return bitmapClone(a);

  let kaArr = a.keys, taArr = a.types, caArr = a.cards, daArr = a.data;
  if (a.d0 !== null || a.packed !== null) {
    bindViewA(a);
    kaArr = VIEW_KEYS_A; taArr = VIEW_TYPES_A; caArr = VIEW_CARDS_A; daArr = VIEW_DATA_A;
  }
  let kbArr = b.keys, tbArr = b.types, cbArr = b.cards, dbArr = b.data;
  if (b.d0 !== null || b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B; tbArr = VIEW_TYPES_B; cbArr = VIEW_CARDS_B; dbArr = VIEW_DATA_B;
  }

  let directMax = 0;
  if (na <= 16 && nb <= 16) {
    let pa = 0;
    let pb = 0;
    while (pa < na && pb < nb) {
      const ka = kaArr[pa];
      const kb = kbArr[pb];
      if (ka < kb) {
        if (taArr[pa] === TYPE_BITSET) directMax++;
        pa++;
      } else if (kb < ka) {
        if (tbArr[pb] === TYPE_BITSET) directMax++;
        pb++;
      } else {
        if (taArr[pa] === TYPE_BITSET || tbArr[pb] === TYPE_BITSET) directMax++;
        pa++;
        pb++;
      }
    }
    while (pa < na) { if (taArr[pa++] === TYPE_BITSET) directMax++; }
    while (pb < nb) { if (tbArr[pb++] === TYPE_BITSET) directMax++; }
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

export function bitmapAndNot(a: BitmapData, b: BitmapData): BitmapData {
  const na = a.len;
  const nb = b.len;
  if (na === 0) return createEmptyBitmapData(0);
  if (nb === 0) return bitmapClone(a);

  // Sparse RHS fast path: clone `a` ONCE (single bitset memcpy) and apply O(nb log na) in-place diff!
  if ((nb << 2) < na) {
    const out = bitmapClone(a);
    bitmapAndNotInPlace(out, b);
    return out;
  }

  let kaArr = a.keys, taArr = a.types, caArr = a.cards, daArr = a.data;
  if (a.d0 !== null || a.packed !== null) {
    bindViewA(a);
    kaArr = VIEW_KEYS_A; taArr = VIEW_TYPES_A; caArr = VIEW_CARDS_A; daArr = VIEW_DATA_A;
  }
  let kbArr = b.keys, tbArr = b.types, cbArr = b.cards, dbArr = b.data;
  if (b.d0 !== null || b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B; tbArr = VIEW_TYPES_B; cbArr = VIEW_CARDS_B; dbArr = VIEW_DATA_B;
  }

  let directMax = 0;
  if (na <= 16) {
    for (let i = 0; i < na; i++) {
      if (taArr[i] === TYPE_BITSET) directMax++;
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

export function bitmapXor(a: BitmapData, b: BitmapData): BitmapData {
  const na = a.len;
  const nb = b.len;
  if (na === 0) return bitmapClone(b);
  if (nb === 0) return bitmapClone(a);

  let kaArr = a.keys, taArr = a.types, caArr = a.cards, daArr = a.data;
  if (a.d0 !== null || a.packed !== null) {
    bindViewA(a);
    kaArr = VIEW_KEYS_A; taArr = VIEW_TYPES_A; caArr = VIEW_CARDS_A; daArr = VIEW_DATA_A;
  }
  let kbArr = b.keys, tbArr = b.types, cbArr = b.cards, dbArr = b.data;
  if (b.d0 !== null || b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B; tbArr = VIEW_TYPES_B; cbArr = VIEW_CARDS_B; dbArr = VIEW_DATA_B;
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

function replaceBitmapData(dst: BitmapData, src: BitmapData): void {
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

/**
 * In-place intersection `a &= b`, reusing existing `Int32Array(2048)` buffers in `a` whenever possible.
 */
export function bitmapAndInPlace(a: BitmapData, b: BitmapData): void {
  if (a === b) return;
  const na = a.len;
  const nb = b.len;
  if (na === 0) return;
  if (nb === 0) {
    resetBitmapToEmpty(a);
    return;
  }

  if (a.packed !== null) unpackBitmapData(a);

  if (a.d0 !== null) {
    const ib = findKey(b, a.k0);
    if (ib < 0) {
      resetBitmapToEmpty(a);
      return;
    }
    let tb: number;
    let cb: number;
    let db: ContainerData;
    if (b.d0 !== null) {
      tb = b.t0; cb = b.c0; db = b.d0;
    } else if (b.packed !== null) {
      const p = b.packed;
      const h = ib << 2;
      tb = p[h + 1];
      cb = p[h + 2] + 1;
      const off = p[h + 3];
      const end = ib + 1 < nb ? p[((ib + 1) << 2) + 3] : p[nb << 2];
      db = p.subarray(off, end);
    } else {
      tb = b.types[ib]; cb = b.cards[ib]; db = b.data[ib];
    }
    const out = createEmptyBitmapData(1);
    const pool = createBitsetPool(0);
    emitContainerAnd(out, a.k0, a.t0, a.c0, a.d0, tb, cb, db, pool);
    flushBitsetPool(out, pool);
    replaceBitmapData(a, out);
    return;
  }

  let kbArr = b.keys, tbArr = b.types, cbArr = b.cards, dbArr = b.data;
  if (b.d0 !== null || b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B; tbArr = VIEW_TYPES_B; cbArr = VIEW_CARDS_B; dbArr = VIEW_DATA_B;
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
        const bs = da as Int32Array;
        const card = bitsetAnd(bs, db as Int32Array, bs);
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
        const res = arrayAnd(da as Uint16Array, ca, db as Uint16Array, cb);
        if (res.length > 0) {
          kaArr[w] = ka;
          taArr[w] = TYPE_ARRAY;
          caArr[w] = res.length;
          daArr[w] = res;
          w++;
          totalSize += res.length;
        }
      } else if (ta === TYPE_ARRAY && tb === TYPE_BITSET) {
        const res = arrayAndBitset(da as Uint16Array, ca, db as Int32Array);
        if (res.length > 0) {
          kaArr[w] = ka;
          taArr[w] = TYPE_ARRAY;
          caArr[w] = res.length;
          daArr[w] = res;
          w++;
          totalSize += res.length;
        }
      } else if (ta === TYPE_BITSET && tb === TYPE_ARRAY) {
        const res = arrayAndBitset(db as Uint16Array, cb, da as Int32Array);
        if (res.length > 0) {
          kaArr[w] = ka;
          taArr[w] = TYPE_ARRAY;
          caArr[w] = res.length;
          daArr[w] = res;
          w++;
          totalSize += res.length;
        }
      } else if (ta === TYPE_RUN && tb === TYPE_RUN) {
        const card = runAndRun(da as Uint16Array, db as Uint16Array);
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
        const res = arrayAndRun(da as Uint16Array, ca, db as Uint16Array);
        if (res.length > 0) {
          kaArr[w] = ka;
          taArr[w] = TYPE_ARRAY;
          caArr[w] = res.length;
          daArr[w] = res;
          w++;
          totalSize += res.length;
        }
      } else if (ta === TYPE_RUN && tb === TYPE_ARRAY) {
        const res = arrayAndRun(db as Uint16Array, cb, da as Uint16Array);
        if (res.length > 0) {
          kaArr[w] = ka;
          taArr[w] = TYPE_ARRAY;
          caArr[w] = res.length;
          daArr[w] = res;
          w++;
          totalSize += res.length;
        }
      } else {
        const bs = (ta === TYPE_BITSET ? da : db) as Int32Array;
        const run = (ta === TYPE_RUN ? da : db) as Uint16Array;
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
    for (let i = w; i < na; i++) daArr[i] = EMPTY_U16;
    a.len = w;
    a.size = totalSize;
  }
}

// Reusable out-registers for zero-alloc `andNotContainerInPlace`
let _ipType = 0;
let _ipCard = 0;
let _ipData: ContainerData = EMPTY_U16;

function andNotBitsetPackedInPlace(
  bs: Int32Array,
  bsCard: number,
  p: Uint16Array,
  tb: number,
  off: number,
  end: number,
): number {
  let card = bsCard;
  if (tb === TYPE_ARRAY) {
    for (let j = off; j < end; j++) {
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
    for (let j = off; j < end; j += 2) {
      const s = p[j];
      card -= bitsetClearRangeCountRemoved(bs, s, s + p[j + 1]);
    }
  }
  return card;
}

function andNotContainerInPlace(
  ta: number,
  ca: number,
  da: ContainerData,
  tb: number,
  cb: number,
  db: ContainerData,
  keepRun: boolean,
): void {
  if (ta === TYPE_BITSET) {
    const bs = da as Int32Array;
    let card: number;
    if (tb === TYPE_ARRAY) {
      card = bitsetAndNotArrayInPlace(bs, ca, db as Uint16Array, cb);
    } else if (tb === TYPE_RUN) {
      card = bitsetAndNotRunInPlace(bs, ca, db as Uint16Array);
    } else {
      card = bitsetAndNot(bs, db as Int32Array, bs);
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
    const arr = da as Uint16Array;
    let newLen: number;
    if (tb === TYPE_ARRAY) {
      newLen = arrayAndNotInPlace(arr, ca, db as Uint16Array, cb);
    } else if (tb === TYPE_RUN) {
      newLen = arrayAndNotRunInPlace(arr, ca, db as Uint16Array);
    } else {
      newLen = arrayAndNotBitsetInPlace(arr, ca, db as Int32Array);
    }
    _ipType = TYPE_ARRAY;
    _ipCard = newLen;
    _ipData = arr;
    return;
  }

  // ta === TYPE_RUN
  if (tb === TYPE_RUN) {
    const card = runAndNotRun(da as Uint16Array, db as Uint16Array);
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
    const card = runAndNotArray(da as Uint16Array, db as Uint16Array, cb);
    if (card > 0) {
      if (keepRun) {
        _ipType = TYPE_RUN;
        _ipCard = card;
        _ipData = SCRATCH_RUNS_U16.slice(0, _runOutN << 1);
        return;
      }
      const ok =
        ca <= 32
          ? runToEfficientReg(SCRATCH_RUNS_U16, _runOutN, card)
          : runToArrayOrBitsetReg(SCRATCH_RUNS_U16, _runOutN, card);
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
  // Run & ~Bitset
  if (!keepRun && ca <= MAX_ARRAY_CARD) {
    const run = da as Uint16Array;
    const outLen = runAndNotBitsetToArray(run, run.length >>> 1, db as Int32Array, SCRATCH_ARR_U16);
    if (outLen === 0) {
      _ipCard = 0;
    } else {
      _ipType = TYPE_ARRAY;
      _ipCard = outLen;
      _ipData = SCRATCH_ARR_U16.slice(0, outLen);
    }
    return;
  }
  const card = runAndNotBitset(da as Uint16Array, db as Int32Array, SCRATCH_BS_I32);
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

/**
 * In-place difference `a &= ~b`, reusing existing buffers in `a` with O(nb log na) sparse-RHS binary search
 * and zero-alloc direct packed-RHS reads.
 */
export function bitmapAndNotInPlace(a: BitmapData, b: BitmapData, keepRun = false): void {
  if (a === b) {
    resetBitmapToEmpty(a);
    return;
  }
  const na = a.len;
  const nb = b.len;
  if (na === 0 || nb === 0) return;

  if (a.packed !== null) unpackBitmapData(a);

  // Fast path: inline 1-container LHS
  if (a.d0 !== null) {
    const ib = findKey(b, a.k0);
    if (ib < 0) return;
    if (b.packed !== null) {
      const bp = b.packed;
      const h = ib << 2;
      const tb = bp[h + 1];
      const cb = bp[h + 2] + 1;
      const off = bp[h + 3];
      const end = ib + 1 < nb ? bp[((ib + 1) << 2) + 3] : bp[nb << 2];
      if (a.t0 === TYPE_BITSET) {
        const bs = a.d0 as Int32Array;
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

  // Dedicated zero-alloc direct packed-RHS path (crucial for R4: 32k packed exclusions on 340k!)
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
        const end = ib + 1 < nb ? bp[((ib + 1) << 2) + 3] : endSentinel;
        ia++;
        ib++;
        if (ta === TYPE_BITSET) {
          const bs = da as Int32Array;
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
      for (let i = w; i < na; i++) daArr[i] = EMPTY_U16;
      a.len = w;
      a.size = totalSize;
    }
    return;
  }

  // Fast path: sparse RHS (`nb * 8 < na`) -> binary search each key of `b` in `a` (`O(nb log na)`)!
  if ((nb << 3) < na) {
    let kbArr = b.keys, tbArr = b.types, cbArr = b.cards, dbArr = b.data;
    if (b.d0 !== null) {
      bindViewB(b);
      kbArr = VIEW_KEYS_B; tbArr = VIEW_TYPES_B; cbArr = VIEW_CARDS_B; dbArr = VIEW_DATA_B;
    }

    let loIdx = 0;
    let totalDelta = 0;
    let anyEmpty = false;

    for (let ib = 0; ib < nb; ib++) {
      const kb = kbArr[ib];
      if (loIdx >= na || kb > kaArr[na - 1]) break;
      let l = loIdx;
      let r = na;
      while (l < r) {
        const mid = (l + r) >>> 1;
        const k = kaArr[mid];
        if (k < kb) l = mid + 1;
        else if (k > kb) r = mid;
        else {
          l = mid;
          break;
        }
      }
      loIdx = l;
      if (l >= na || kaArr[l] !== kb) continue;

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
    if (a.size >= 0) a.size += totalDelta;

    if (anyEmpty) {
      let w = 0;
      for (let i = 0; i < na; i++) {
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
        for (let i = w; i < na; i++) daArr[i] = EMPTY_U16;
        a.len = w;
      }
    }
    return;
  }

  let kbArr = b.keys, tbArr = b.types, cbArr = b.cards, dbArr = b.data;
  if (b.d0 !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B; tbArr = VIEW_TYPES_B; cbArr = VIEW_CARDS_B; dbArr = VIEW_DATA_B;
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
    for (let i = w; i < na; i++) daArr[i] = EMPTY_U16;
    a.len = w;
    a.size = totalSize;
  }
}

/**
 * In-place union `a |= b`, reusing existing container buffers in `a` whenever possible.
 */
export function bitmapOrInPlace(a: BitmapData, b: BitmapData, keepRunForAddMany = false): void {
  if (a === b || b.len === 0) return;
  if (a.len === 0) {
    replaceBitmapData(a, bitmapClone(b));
    return;
  }

  if (a.packed !== null) unpackBitmapData(a);

  const na = a.len;
  const nb = b.len;
  let kaArr = a.keys, taArr = a.types, caArr = a.cards, daArr = a.data;
  if (a.d0 !== null) {
    bindViewA(a);
    kaArr = VIEW_KEYS_A; taArr = VIEW_TYPES_A; caArr = VIEW_CARDS_A; daArr = VIEW_DATA_A;
  }
  let kbArr = b.keys, tbArr = b.types, cbArr = b.cards, dbArr = b.data;
  if (b.d0 !== null || b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B; tbArr = VIEW_TYPES_B; cbArr = VIEW_CARDS_B; dbArr = VIEW_DATA_B;
  }
  const out = createEmptyBitmapData(na + nb);
  const pool = createBitsetPool(0);

  let ia = 0;
  let ib = 0;
  while (ia < na && ib < nb) {
    const ka = kaArr[ia];
    const kb = kbArr[ib];
    if (ka < kb) {
      // Transfer ownership from `a` with ZERO copy!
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
        const bs = da as Int32Array;
        const card = bitsetOr(bs, db as Int32Array, bs);
        pushContainer(out, ka, TYPE_BITSET, card, bs);
      } else if (ta === TYPE_BITSET && tb === TYPE_ARRAY) {
        const bs = da as Int32Array;
        const card = bitsetOrArrayInPlace(bs, ca, db as Uint16Array, cb);
        pushContainer(out, ka, TYPE_BITSET, card, bs);
      } else if (ta === TYPE_BITSET && tb === TYPE_RUN) {
        const bs = da as Int32Array;
        const card = bitsetOrRunInPlace(bs, ca, db as Uint16Array);
        if (card === 65536) pushContainer(out, ka, TYPE_RUN, 65536, makeFullRun());
        else pushContainer(out, ka, TYPE_BITSET, card, bs);
      } else if (keepRunForAddMany && ta === TYPE_RUN && tb === TYPE_ARRAY) {
        const card = runOrArray(da as Uint16Array, db as Uint16Array, cb);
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

/**
 * In-place symmetric difference `a ^= b`, reusing existing container buffers in `a` whenever possible.
 */
export function bitmapXorInPlace(a: BitmapData, b: BitmapData): void {
  if (b.len === 0) return;
  if (a === b) {
    resetBitmapToEmpty(a);
    return;
  }
  if (a.len === 0) {
    replaceBitmapData(a, bitmapClone(b));
    return;
  }

  if (a.packed !== null) unpackBitmapData(a);

  const na = a.len;
  const nb = b.len;
  let kaArr = a.keys, taArr = a.types, caArr = a.cards, daArr = a.data;
  if (a.d0 !== null) {
    bindViewA(a);
    kaArr = VIEW_KEYS_A; taArr = VIEW_TYPES_A; caArr = VIEW_CARDS_A; daArr = VIEW_DATA_A;
  }
  let kbArr = b.keys, tbArr = b.types, cbArr = b.cards, dbArr = b.data;
  if (b.d0 !== null || b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B; tbArr = VIEW_TYPES_B; cbArr = VIEW_CARDS_B; dbArr = VIEW_DATA_B;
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
        const bs = da as Int32Array;
        const card = bitsetXor(bs, db as Int32Array, bs);
        if (card > MAX_ARRAY_CARD) pushContainer(out, ka, TYPE_BITSET, card, bs);
        else if (card > 0) pushContainer(out, ka, TYPE_ARRAY, card, bitsetToArray(bs, card));
      } else if (ta === TYPE_BITSET && tb === TYPE_ARRAY) {
        const bs = da as Int32Array;
        const card = bitsetXorArrayInPlace(bs, ca, db as Uint16Array, cb);
        if (card > MAX_ARRAY_CARD) pushContainer(out, ka, TYPE_BITSET, card, bs);
        else if (card > 0) pushContainer(out, ka, TYPE_ARRAY, card, bitsetToArray(bs, card));
      } else if (ta === TYPE_BITSET && tb === TYPE_RUN) {
        const bs = da as Int32Array;
        const card = bitsetXorRunInPlace(bs, ca, db as Uint16Array);
        if (card > MAX_ARRAY_CARD) pushContainer(out, ka, TYPE_BITSET, card, bs);
        else if (card > 0) pushContainer(out, ka, TYPE_ARRAY, card, bitsetToArray(bs, card));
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

// ============================================================================
// Multi-way Union (`bitmapOrMany`) & Symmetric Difference (`bitmapXorMany`)
// ============================================================================

function computeLazyPortableSize(types: Uint8Array, vals: Int32Array, off: number, nc: number): number {
  if (nc === 0) return 8;
  let hasRun = false;
  let payload = 0;
  const end = off + nc;
  for (let i = off; i < end; i++) {
    const t = types[i];
    if (t === 1) payload += vals[i] << 1;
    else if (t === 2) {
      hasRun = true;
      payload += 2 + vals[i];
    } else {
      payload += BITSET_BYTES;
    }
  }
  const hdr = hasRun
    ? 4 + ((nc + 7) >> 3) + (nc << 2) + (nc >= 4 ? nc << 2 : 0)
    : 8 + (nc << 3);
  return hdr + payload;
}

function heapPushFlat(
  heapSizes: Int32Array,
  heapIds: Int32Array,
  heapLen: number,
  sz: number,
  id: number,
): number {
  let idx = heapLen;
  while (idx > 0) {
    const parent = (idx - 1) >>> 1;
    const ps = heapSizes[parent];
    const pi = heapIds[parent];
    if (sz < ps || (sz === ps && id < pi)) {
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

function heapPopFlat(heapSizes: Int32Array, heapIds: Int32Array, newLen: number): number {
  const topId = heapIds[0];
  if (newLen > 0) {
    const lastSz = heapSizes[newLen];
    const lastId = heapIds[newLen];
    let idx = 0;
    for (;;) {
      const left = (idx << 1) + 1;
      if (left >= newLen) break;
      const right = left + 1;
      let smallest = left;
      if (
        right < newLen &&
        (heapSizes[right] < heapSizes[left] ||
          (heapSizes[right] === heapSizes[left] && heapIds[right] < heapIds[left]))
      ) {
        smallest = right;
      }
      const ss = heapSizes[smallest];
      const si = heapIds[smallest];
      if (ss < lastSz || (ss === lastSz && si < lastId)) {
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

/**
 * Simulates CRoaring's `roaring_bitmap_or_many_heap` merge tree in O(N log N) using a flat
 * reusable bump-arena + Int32Array binary min-heap (ZERO per-merge GC allocations!).
 * Called ONLY lazily when a Run container could actually be emitted!
 */
function orManyHeapRunKeys(list: readonly BitmapData[], nKeys: number): Set<number> {
  const n = list.length;
  let nonEmpty = 0;
  let totalEntries = 0;
  for (let bi = 0; bi < n; bi++) {
    const nc = list[bi].len;
    if (nc > 0) {
      nonEmpty++;
      totalEntries += nc;
    }
  }
  const runKeys = new Set<number>();
  if (nonEmpty === 0) return runKeys;

  ensureSumHeapCap(nonEmpty);
  const heapSizes = sumHeapSizes;
  const heapIds = sumHeapIds;
  let heapLen = 0;

  // Ultra-fast flat-array path when all bitmaps share a single 16-bit key
  if (nKeys === 1) {
    ensureSumArenaCap(nonEmpty);
    const slotTypes = sumArenaTypes;
    const slotVals = sumArenaVals;
    let sharedKey = 0;
    let id = 0;
    for (let bi = 0; bi < n; bi++) {
      const bm = list[bi];
      if (bm.len === 0) continue;
      const inline = bm.d0 !== null;
      sharedKey = inline ? bm.k0 : bm.keys[0];
      const t = inline ? bm.t0 : bm.types[0];
      let sz: number;
      if (t === TYPE_ARRAY) {
        const card = inline ? bm.c0 : bm.cards[0];
        slotTypes[id] = 1;
        slotVals[id] = card;
        sz = 16 + (card << 1);
      } else if (t === TYPE_RUN) {
        const bytes = ((inline ? bm.d0 : bm.data[0]) as Uint16Array).length << 1;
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
      let nt: number;
      let nv: number;
      let nsz: number;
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

  // Multi-key flat bump-arena path: zero per-merge objects or TypedArray allocations!
  ensureSumArenaCap(totalEntries);
  const slotOff = sumSlotOff;
  const slotLen = sumSlotLen;
  let arenaPos = 0;
  let id = 0;

  for (let bi = 0; bi < n; bi++) {
    const bm = list[bi];
    const nc = bm.len;
    if (nc === 0) continue;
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
        sumArenaVals[base] = (bm.d0 as Uint16Array).length << 1;
      } else {
        sumArenaTypes[base] = 3;
        sumArenaVals[base] = BITSET_BYTES;
      }
    } else if (bm.packed !== null) {
      const bp = bm.packed;
      const endSentinel = bp[nc << 2];
      for (let ci = 0; ci < nc; ci++) {
        const p = base + ci;
        const h = ci << 2;
        sumArenaKeys[p] = bp[h];
        const t = bp[h + 1];
        if (t === TYPE_ARRAY) {
          sumArenaTypes[p] = 1;
          sumArenaVals[p] = bp[h + 2] + 1;
        } else {
          const off = bp[h + 3];
          const end = ci + 1 < nc ? bp[((ci + 1) << 2) + 3] : endSentinel;
          sumArenaTypes[p] = 2;
          sumArenaVals[p] = (end - off) << 1;
        }
      }
    } else {
      const bmKeys = bm.keys;
      const bmTypes = bm.types;
      const bmCards = bm.cards;
      const bmData = bm.data;
      for (let ci = 0; ci < nc; ci++) {
        const p = base + ci;
        sumArenaKeys[p] = bmKeys[ci];
        const t = bmTypes[ci];
        if (t === TYPE_ARRAY) {
          sumArenaTypes[p] = 1;
          sumArenaVals[p] = bmCards[ci];
        } else if (t === TYPE_RUN) {
          sumArenaTypes[p] = 2;
          sumArenaVals[p] = (bmData[ci] as Uint16Array).length << 1;
        } else {
          sumArenaTypes[p] = 3;
          sumArenaVals[p] = BITSET_BYTES;
        }
      }
    }
    arenaPos += nc;
    heapLen = heapPushFlat(
      heapSizes,
      heapIds,
      heapLen,
      computeLazyPortableSize(sumArenaTypes, sumArenaVals, base, nc),
      id,
    );
    id++;
  }

  while (heapLen > 1) {
    const id1 = heapPopFlat(heapSizes, heapIds, --heapLen);
    const id2 = heapPopFlat(heapSizes, heapIds, --heapLen);
    const offA = slotOff[id1];
    const la = slotLen[id1];
    const offB = slotOff[id2];
    const lb = slotLen[id2];

    // Fast in-place merge when both slots have identical keys (very common near top of tree!)
    let mergedOff = offA;
    let mergedLen = la;
    let hasRun = false;
    let payload = 0;

    let sameKeys = la === lb;
    if (sameKeys) {
      for (let i = 0; i < la; i++) {
        if (sumArenaKeys[offA + i] !== sumArenaKeys[offB + i]) {
          sameKeys = false;
          break;
        }
      }
    }

    if (sameKeys) {
      for (let i = 0; i < la; i++) {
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
          if (t === 1) payload += v << 1;
          else if (t === 2) { hasRun = true; payload += 2 + v; }
          else payload += BITSET_BYTES;
          w++;
          pa++;
        } else if (kb < ka) {
          const t = aTypes[pb];
          const v = aVals[pb];
          aKeys[w] = kb;
          aTypes[w] = t;
          aVals[w] = v;
          if (t === 1) payload += v << 1;
          else if (t === 2) { hasRun = true; payload += 2 + v; }
          else payload += BITSET_BYTES;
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
        if (t === 1) payload += v << 1;
        else if (t === 2) { hasRun = true; payload += 2 + v; }
        else payload += BITSET_BYTES;
        w++;
        pa++;
      }
      while (pb < endB) {
        const t = aTypes[pb];
        const v = aVals[pb];
        aKeys[w] = aKeys[pb];
        aTypes[w] = t;
        aVals[w] = v;
        if (t === 1) payload += v << 1;
        else if (t === 2) { hasRun = true; payload += 2 + v; }
        else payload += BITSET_BYTES;
        w++;
        pb++;
      }
      mergedLen = w - mergedOff;
      arenaPos = w;
      slotOff[id1] = mergedOff;
      slotLen[id1] = mergedLen;
    }

    const hdr = hasRun
      ? 4 + ((mergedLen + 7) >> 3) + (mergedLen << 2) + (mergedLen >= 4 ? mergedLen << 2 : 0)
      : 8 + (mergedLen << 3);
    heapLen = heapPushFlat(heapSizes, heapIds, heapLen, hdr + payload, id1);
  }

  if (heapLen === 1) {
    const lastId = heapIds[0];
    const off = slotOff[lastId];
    const end = off + slotLen[lastId];
    for (let i = off; i < end; i++) {
      if (sumArenaTypes[i] === 2) runKeys.add(sumArenaKeys[i]);
    }
  }
  return runKeys;
}

function sortKeysInPlace(arr: Uint16Array, n: number): void {
  if (n <= 1) return;
  if (n <= 32) {
    for (let i = 1; i < n; i++) {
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

function scatterContainerIntoSlot(
  slot: number,
  t: number,
  card: number,
  d: ContainerData,
): void {
  let flags = SLOT_FLAGS[slot];
  if ((flags & 1) !== 0) return;
  if (card === 65536) {
    SLOT_FLAGS[slot] = flags | 1;
    return;
  }
  const dst = SCRATCH_BS_VIEWS[slot];
  const init = (flags & 8) !== 0;
  if (t === TYPE_BITSET) {
    flags |= 4 | 8;
    if (!init) dst.set(d as Int32Array);
    else bitsetOrInPlaceNoCard(dst, d as Int32Array);
  } else if (t === TYPE_ARRAY) {
    SLOT_NUM_ARR[slot]++;
    SLOT_ARR_CARD[slot] += card;
    if (!init) {
      dst.fill(0);
      flags |= 8;
    }
    const arr = d as Uint16Array;
    for (let j = 0; j < card; j++) {
      const v = arr[j];
      dst[v >>> 5] |= 1 << (v & 31);
    }
  } else {
    flags |= 2;
    if (!init) {
      dst.fill(0);
      flags |= 8;
    }
    const runs = d as Uint16Array;
    const nr = runs.length >>> 1;
    for (let r = 0; r < nr; r++) {
      const s = runs[r << 1];
      bitsetSetRange(dst, s, s + runs[(r << 1) + 1]);
    }
  }
  SLOT_FLAGS[slot] = flags;
}

function scatterPackedIntoSlot(
  slot: number,
  bp: Uint16Array,
  t: number,
  card: number,
  off: number,
  end: number,
): void {
  let flags = SLOT_FLAGS[slot];
  if ((flags & 1) !== 0) return;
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
    for (let j = off; j < end; j++) {
      const v = bp[j];
      dst[v >>> 5] |= 1 << (v & 31);
    }
  } else {
    flags |= 2;
    for (let j = off; j < end; j += 2) {
      const s = bp[j];
      bitsetSetRange(dst, s, s + bp[j + 1]);
    }
  }
  SLOT_FLAGS[slot] = flags;
}

function scatterBmEntryIntoSlot(slot: number, bm: BitmapData, ci: number): void {
  if (bm.d0 !== null) {
    scatterContainerIntoSlot(slot, bm.t0, bm.c0, bm.d0);
  } else if (bm.packed !== null) {
    const bp = bm.packed;
    const h = ci << 2;
    const off = bp[h + 3];
    const end = ci + 1 < bm.len ? bp[((ci + 1) << 2) + 3] : bp[bm.len << 2];
    scatterPackedIntoSlot(slot, bp, bp[h + 1], bp[h + 2] + 1, off, end);
  } else {
    scatterContainerIntoSlot(slot, bm.types[ci], bm.cards[ci], bm.data[ci]);
  }
}

function isRunSmaller(dst: Int32Array, card: number): boolean {
  if (card === 65536) return true;
  const nRuns = bitsetCountRuns(dst);
  return card <= MAX_ARRAY_CARD
    ? 2 + (nRuns << 2) <= (card << 1)
    : 2 + (nRuns << 2) < BITSET_BYTES;
}

function addDirectOrEntry(
  list: readonly BitmapData[],
  bi: number,
  ci: number,
  k: number,
  t: number,
  card: number,
  d: ContainerData,
  directNKeys: number,
): number {
  let slot = BUCKET_HEAD[k];
  if (slot === -1) {
    if (directNKeys === BS_SLAB_CAP) return -1;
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

function addDirectOrPackedEntry(
  list: readonly BitmapData[],
  bi: number,
  ci: number,
  k: number,
  bp: Uint16Array,
  t: number,
  card: number,
  off: number,
  end: number,
  directNKeys: number,
): number {
  let slot = BUCKET_HEAD[k];
  if (slot === -1) {
    if (directNKeys === BS_SLAB_CAP) return -1;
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

function getBmContainerView(bm: BitmapData, ci: number): ContainerData {
  if (bm.d0 !== null) return bm.d0;
  if (bm.packed !== null) {
    const bp = bm.packed;
    const off = bp[(ci << 2) + 3];
    const end = ci + 1 < bm.len ? bp[((ci + 1) << 2) + 3] : bp[bm.len << 2];
    return bp.subarray(off, end);
  }
  return bm.data[ci];
}

function coalesceSortedIntervals(nInt: number): number {
  const first = OR_INTERVALS_U32[0];
  let curS = first >>> 16;
  let curE = first & 0xffff;
  let outLen = 0;
  let card = 0;
  for (let i = 1; i < nInt; i++) {
    const iv = OR_INTERVALS_U32[i];
    const s = iv >>> 16;
    const e = iv & 0xffff;
    if (s <= curE + 1) {
      if (e > curE) curE = e;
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

export function bitmapOrMany(list: readonly BitmapData[]): BitmapData {
  const n = list.length;
  if (n === 0) return createEmptyBitmapData(0);

  // Skip empties & count total container entries in one fast scan; also detect single-key fast path
  let nonEmptyCount = 0;
  let lastNonEmptyIdx = -1;
  let totalEntries = 0;
  let singleKey = -1;
  let allSameSingleKey = true;
  for (let bi = 0; bi < n; bi++) {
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
          if (singleKey === -1) singleKey = k;
          else if (k !== singleKey) allSameSingleKey = false;
        }
      }
    }
  }
  if (nonEmptyCount === 0) return createEmptyBitmapData(0);
  if (nonEmptyCount === 1) return bitmapClone(list[lastNonEmptyIdx]);
  if (nonEmptyCount === 2) {
    let firstIdx = -1;
    for (let bi = 0; bi < n; bi++) {
      if (list[bi].len > 0) {
        firstIdx = bi;
        break;
      }
    }
    return bitmapOr(list[firstIdx], list[lastNonEmptyIdx]);
  }

  // Fast sequential single-key path: skips bucket arrays completely + O(1) run-preservation theorem!
  if (allSameSingleKey) {
    const key = singleKey;
    // Sparse interval-merge fast path for small single-key unions (zero 8 KiB fill(0) / 2048-word scan!)
    if (nonEmptyCount <= 256) {
      let anyFull = false;
      let anyRun = false;
      let anyBitset = false;
      let numArrays = 0;
      let totalArrayCard = 0;
      let minRunBytes = 0x7fffffff;
      let minArrayCard = 0x7fffffff;
      let sumCard = 0;
      let sumIntervals = 0;
      for (let bi = 0; bi < n; bi++) {
        const bm = list[bi];
        if (bm.len === 0) continue;
        const inline = bm.d0 !== null;
        const card = inline ? bm.c0 : bm.cards[0];
        if (card === 65536) { anyFull = true; break; }
        const t = inline ? bm.t0 : bm.types[0];
        if (t === TYPE_BITSET) { anyBitset = true; break; }
        sumCard += card;
        if (t === TYPE_ARRAY) {
          numArrays++;
          totalArrayCard += card;
          if (card < minArrayCard) minArrayCard = card;
          sumIntervals += card;
        } else {
          anyRun = true;
          const u16Len = ((inline ? bm.d0 : bm.data[0]) as Uint16Array).length;
          const rBytes = u16Len << 1;
          if (rBytes < minRunBytes) minRunBytes = rBytes;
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
        for (let bi = 0; bi < n; bi++) {
          const bm = list[bi];
          if (bm.len === 0) continue;
          const inline = bm.d0 !== null;
          const t = inline ? bm.t0 : bm.types[0];
          const d = (inline ? bm.d0! : bm.data[0]) as Uint16Array;
          if (t === TYPE_ARRAY) {
            const card = inline ? bm.c0 : bm.cards[0];
            for (let j = 0; j < card; j++) {
              const v = d[j];
              ivs[nInt++] = ((v << 16) | v) >>> 0;
            }
          } else {
            const nr = d.length >>> 1;
            for (let r = 0; r < nr; r++) {
              const s = d[r << 1];
              ivs[nInt++] = ((s << 16) | (s + d[(r << 1) + 1])) >>> 0;
            }
          }
        }
        sortU32InPlace(ivs, nInt);
        const card = coalesceSortedIntervals(nInt);
        const nrOut = _runOutN;
        if (anyRun) {
          const runIsSmaller =
            card === 65536 ||
            (card <= MAX_ARRAY_CARD
              ? 2 + (nrOut << 2) <= (card << 1)
              : 2 + (nrOut << 2) < BITSET_BYTES);
          if (runIsSmaller) {
            const staysRun =
              numArrays < 2 ||
              totalArrayCard <= 1024 ||
              11 + minRunBytes < 16 + (minArrayCard << 1) ||
              orManyHeapRunKeys(list, 1).has(key);
            if (staysRun) {
              return createSingleContainerBitmapData(
                key,
                TYPE_RUN,
                card,
                card === 65536 ? makeFullRun() : SCRATCH_RUNS_U16.slice(0, nrOut << 1),
              );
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
    let minRunBytes = 0x7fffffff;
    let minArrayCard = 0x7fffffff;

    for (let bi = 0; bi < n; bi++) {
      const bm = list[bi];
      if (bm.len === 0) continue;
      const inline = bm.d0 !== null;
      const card = inline ? bm.c0 : bm.cards[0];
      if (card === 65536) {
        anyFull = true;
        break;
      }
      const t = inline ? bm.t0 : bm.types[0];
      const d = inline ? bm.d0! : bm.data[0];
      if (t === TYPE_BITSET) {
        anyBitset = true;
        if (!dstInit) {
          dst.set(d as Int32Array);
          dstInit = true;
        } else {
          bitsetOrInPlaceNoCard(dst, d as Int32Array);
        }
      } else if (t === TYPE_ARRAY) {
        numArrays++;
        totalArrayCard += card;
        if (card < minArrayCard) minArrayCard = card;
        if (!dstInit) {
          dst.fill(0);
          dstInit = true;
        }
        const arr = d as Uint16Array;
        for (let j = 0; j < card; j++) {
          const v = arr[j];
          dst[v >>> 5] |= 1 << (v & 31);
        }
      } else {
        anyRun = true;
        const runs = d as Uint16Array;
        const rBytes = runs.length << 1;
        if (rBytes < minRunBytes) minRunBytes = rBytes;
        if (!dstInit) {
          dst.fill(0);
          dstInit = true;
        }
        const nr = runs.length >>> 1;
        for (let r = 0; r < nr; r++) {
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
      const staysRun =
        numArrays < 2 ||
        totalArrayCard <= 1024 ||
        11 + minRunBytes < 16 + (minArrayCard << 1) ||
        orManyHeapRunKeys(list, 1).has(key);
      if (staysRun) {
        return createSingleContainerBitmapData(
          key,
          TYPE_RUN,
          card,
          card === 65536 ? makeFullRun() : bitsetToRuns(dst),
        );
      }
    }

    if (card <= MAX_ARRAY_CARD) {
      return createSingleContainerBitmapData(key, TYPE_ARRAY, card, bitsetToArray(dst, card));
    }
    const outBs = new Int32Array(allocUninitArrayBuffer(BITSET_BYTES));
    outBs.set(dst);
    return createSingleContainerBitmapData(key, TYPE_BITSET, card, outBs);
  }

  // Fast single-pass direct-scatter path when totalEntries > 256 and distinct keys <= BS_SLAB_CAP (64 keys):
  // Zero bucketing arrays, zero linked-list pointer chasing, linear L1-friendly pass over `list`!
  // For smaller multi-key batches (totalEntries <= 256), go directly to the flat-bucket path so
  // sparse groups (`cnt >= 3`, `!anyBitset`) use the zero-bitset interval-merge fast path!
  if (totalEntries > 256) {
    let directNKeys = 0;
    let directOverflow = false;
    for (let bi = 0; bi < n; bi++) {
      const bm = list[bi];
      const nc = bm.len;
      if (nc === 0) continue;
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
        for (let ci = 0; ci < nc; ci++) {
          const h = ci << 2;
          const off = bp[h + 3];
          const end = ci + 1 < nc ? bp[((ci + 1) << 2) + 3] : endSentinel;
          const nextN = addDirectOrPackedEntry(
            list,
            bi,
            ci,
            bp[h],
            bp,
            bp[h + 1],
            bp[h + 2] + 1,
            off,
            end,
            directNKeys,
          );
          if (nextN < 0) {
            directOverflow = true;
            break;
          }
          directNKeys = nextN;
        }
        if (directOverflow) break;
        continue;
      }
      const keys = bm.keys;
      const types = bm.types;
      const cards = bm.cards;
      const data = bm.data;
      for (let ci = 0; ci < nc; ci++) {
        const nextN = addDirectOrEntry(list, bi, ci, keys[ci], types[ci], cards[ci], data[ci], directNKeys);
        if (nextN < 0) {
          directOverflow = true;
          break;
        }
        directNKeys = nextN;
      }
      if (directOverflow) break;
    }

    // O(directNKeys) cleanup of BUCKET_HEAD
    for (let s = 0; s < directNKeys; s++) {
      BUCKET_HEAD[SLOT_KEY[s]] = -1;
    }

    if (!directOverflow) {
      for (let s = 0; s < directNKeys; s++) {
        const k = SLOT_KEY[s];
        let j = s - 1;
        while (j >= 0 && SLOT_KEY[SLOT_ORDER[j]] > k) {
          SLOT_ORDER[j + 1] = SLOT_ORDER[j];
          j--;
        }
        SLOT_ORDER[j + 1] = s;
      }

      let heapRunKeys: Set<number> | null = null;
      let nOutBitsets = 0;
      for (let ki = 0; ki < directNKeys; ki++) {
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
          const staysRun =
            SLOT_NUM_ARR[slot] < 2 ||
            SLOT_ARR_CARD[slot] <= 1024 ||
            (heapRunKeys ?? (heapRunKeys = orManyHeapRunKeys(list, directNKeys))).has(SLOT_KEY[slot]);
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

      for (let ki = 0; ki < directNKeys; ki++) {
        const slot = SLOT_ORDER[ki];
        const key = SLOT_KEY[slot];
        const cnt = SLOT_COUNT[slot];
        if (cnt === 1) {
          const bm = list[SLOT_BM0[slot]];
          const ci = SLOT_CI0[slot];
          let t: number;
          let c: number;
          let d: ContainerData;
          if (bm.d0 !== null) {
            t = bm.t0; c = bm.c0; d = bm.d0;
          } else if (bm.packed !== null) {
            const bp = bm.packed;
            const h = ci << 2;
            t = bp[h + 1];
            c = bp[h + 2] + 1;
            const off = bp[h + 3];
            const end = ci + 1 < bm.len ? bp[((ci + 1) << 2) + 3] : bp[bm.len << 2];
            d = bp.subarray(off, end);
          } else {
            t = bm.types[ci]; c = bm.cards[ci]; d = bm.data[ci];
          }
          if (t === TYPE_RUN) {
            const runs = d as Uint16Array;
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
          const dst = new Int32Array(outSlab!, bsOff, BITSET_WORDS);
          dst.set(SCRATCH_BS_VIEWS[slot]);
          bsOff += BITSET_BYTES;
          pushContainer(out, key, TYPE_BITSET, card, dst);
        }
      }
      return out;
    }
  }

  // Flat counting-sort bucketing path (used for small/medium multi-key batches & > 64 keys):
  // Zero linked-list chasing, zero per-call allocs, plus sparse interval-merge fast path!
  ensureEntryCapacity(totalEntries);
  let nKeys = 0;
  for (let bi = 0; bi < n; bi++) {
    const bm = list[bi];
    const nc = bm.len;
    if (nc === 0) continue;
    if (bm.d0 !== null) {
      const k = bm.k0;
      const c = BUCKET_COUNT[k];
      if (c === 0) TOUCHED_KEYS[nKeys++] = k;
      BUCKET_COUNT[k] = c + 1;
    } else if (bm.packed !== null) {
      const bp = bm.packed;
      for (let ci = 0; ci < nc; ci++) {
        const k = bp[ci << 2];
        const c = BUCKET_COUNT[k];
        if (c === 0) TOUCHED_KEYS[nKeys++] = k;
        BUCKET_COUNT[k] = c + 1;
      }
    } else {
      const keys = bm.keys;
      for (let ci = 0; ci < nc; ci++) {
        const k = keys[ci];
        const c = BUCKET_COUNT[k];
        if (c === 0) TOUCHED_KEYS[nKeys++] = k;
        BUCKET_COUNT[k] = c + 1;
      }
    }
  }

  sortKeysInPlace(TOUCHED_KEYS, nKeys);

  let prefix = 0;
  for (let ki = 0; ki < nKeys; ki++) {
    const k = TOUCHED_KEYS[ki];
    BUCKET_START[k] = prefix;
    BUCKET_POS[k] = prefix;
    prefix += BUCKET_COUNT[k];
    BUCKET_COUNT[k] = 0; // O(nKeys) cleanup!
  }

  for (let bi = 0; bi < n; bi++) {
    const bm = list[bi];
    const nc = bm.len;
    if (nc === 0) continue;
    if (bm.d0 !== null) {
      const k = bm.k0;
      const p = BUCKET_POS[k]++;
      entryBm[p] = bi;
      entryCi[p] = 0;
    } else if (bm.packed !== null) {
      const bp = bm.packed;
      for (let ci = 0; ci < nc; ci++) {
        const k = bp[ci << 2];
        const p = BUCKET_POS[k]++;
        entryBm[p] = bi;
        entryCi[p] = ci;
      }
    } else {
      const keys = bm.keys;
      for (let ci = 0; ci < nc; ci++) {
        const k = keys[ci];
        const p = BUCKET_POS[k]++;
        entryBm[p] = bi;
        entryCi[p] = ci;
      }
    }
  }

  const out = createEmptyBitmapData(nKeys);
  const pool = createBitsetPool(0);
  let heapRunKeys: Set<number> | null = null;

  for (let ki = 0; ki < nKeys; ki++) {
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
        const runs = d as Uint16Array;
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

    // 3+ containers for this key: quick metadata scan for sparse interval-merge fast path!
    let anyFull = false;
    let anyRun = false;
    let anyBitset = false;
    let numArrays = 0;
    let totalArrayCard = 0;
    let sumCard = 0;
    let sumIntervals = 0;

    for (let e = start; e < end; e++) {
      const bm = list[entryBm[e]];
      const ci = entryCi[e];
      let t: number;
      let card: number;
      let nr = 0;
      if (bm.d0 !== null) {
        t = bm.t0;
        card = bm.c0;
        if (t === TYPE_RUN) nr = (bm.d0 as Uint16Array).length >>> 1;
      } else if (bm.packed !== null) {
        const bp = bm.packed;
        const h = ci << 2;
        t = bp[h + 1];
        card = bp[h + 2] + 1;
        if (t === TYPE_RUN) {
          const off = bp[h + 3];
          const pEnd = ci + 1 < bm.len ? bp[((ci + 1) << 2) + 3] : bp[bm.len << 2];
          nr = (pEnd - off) >>> 1;
        }
      } else {
        t = bm.types[ci];
        card = bm.cards[ci];
        if (t === TYPE_RUN) nr = (bm.data[ci] as Uint16Array).length >>> 1;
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

    // Win 1: Sparse interval-merge fast path (ZERO 8 KiB fill(0) and ZERO 2,048-word scans!)
    if (!anyBitset && (sumCard <= 2048 || sumIntervals <= 1024)) {
      ensureOrIntervalsCap(sumIntervals);
      const ivs = OR_INTERVALS_U32;
      let nInt = 0;
      for (let e = start; e < end; e++) {
        const bm = list[entryBm[e]];
        const ci = entryCi[e];
        if (bm.packed !== null) {
          const bp = bm.packed;
          const h = ci << 2;
          const t = bp[h + 1];
          const off = bp[h + 3];
          const pEnd = ci + 1 < bm.len ? bp[((ci + 1) << 2) + 3] : bp[bm.len << 2];
          if (t === TYPE_ARRAY) {
            for (let j = off; j < pEnd; j++) {
              const v = bp[j];
              ivs[nInt++] = ((v << 16) | v) >>> 0;
            }
          } else {
            for (let j = off; j < pEnd; j += 2) {
              const s = bp[j];
              ivs[nInt++] = ((s << 16) | (s + bp[j + 1])) >>> 0;
            }
          }
        } else {
          const inl = bm.d0 !== null;
          const t = inl ? bm.t0 : bm.types[ci];
          const d = (inl ? bm.d0! : bm.data[ci]) as Uint16Array;
          if (t === TYPE_ARRAY) {
            const card = inl ? bm.c0 : bm.cards[ci];
            for (let j = 0; j < card; j++) {
              const v = d[j];
              ivs[nInt++] = ((v << 16) | v) >>> 0;
            }
          } else {
            const nr = d.length >>> 1;
            for (let r = 0; r < nr; r++) {
              const s = d[r << 1];
              ivs[nInt++] = ((s << 16) | (s + d[(r << 1) + 1])) >>> 0;
            }
          }
        }
      }
      sortU32InPlace(ivs, nInt);
      const card = coalesceSortedIntervals(nInt);
      const nrOut = _runOutN;
      if (anyRun) {
        const runIsSmaller =
          card === 65536 ||
          (card <= MAX_ARRAY_CARD
            ? 2 + (nrOut << 2) <= (card << 1)
            : 2 + (nrOut << 2) < BITSET_BYTES);
        if (runIsSmaller) {
          let staysRun: boolean;
          if (numArrays < 2 || totalArrayCard <= 1024) {
            staysRun = true;
          } else {
            if (heapRunKeys === null) heapRunKeys = orManyHeapRunKeys(list, nKeys);
            staysRun = heapRunKeys.has(key);
          }
          if (staysRun) {
            pushContainer(
              out,
              key,
              TYPE_RUN,
              card,
              card === 65536 ? makeFullRun() : SCRATCH_RUNS_U16.slice(0, nrOut << 1),
            );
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

    // Dense or bitset present: sequential scatter over [start..end) into pooled slab slot!
    const dst = takeBitset(pool);
    let dstInit = false;
    anyFull = false;
    anyRun = false;
    anyBitset = false;
    numArrays = 0;
    totalArrayCard = 0;

    for (let e = start; e < end; e++) {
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
        const pEnd = ci + 1 < bm.len ? bp[((ci + 1) << 2) + 3] : bp[bm.len << 2];
        if (!dstInit) {
          dst.fill(0);
          dstInit = true;
        }
        if (t === TYPE_ARRAY) {
          numArrays++;
          totalArrayCard += card;
          for (let j = off; j < pEnd; j++) {
            const v = bp[j];
            dst[v >>> 5] |= 1 << (v & 31);
          }
        } else {
          anyRun = true;
          for (let j = off; j < pEnd; j += 2) {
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
      const d = inl ? bm.d0! : bm.data[ci];
      if (t === TYPE_BITSET) {
        anyBitset = true;
        if (!dstInit) {
          dst.set(d as Int32Array);
          dstInit = true;
        } else {
          bitsetOrInPlaceNoCard(dst, d as Int32Array);
        }
      } else if (t === TYPE_ARRAY) {
        numArrays++;
        totalArrayCard += card;
        if (!dstInit) {
          dst.fill(0);
          dstInit = true;
        }
        const arr = d as Uint16Array;
        for (let j = 0; j < card; j++) {
          const v = arr[j];
          dst[v >>> 5] |= 1 << (v & 31);
        }
      } else {
        anyRun = true;
        if (!dstInit) {
          dst.fill(0);
          dstInit = true;
        }
        const runs = d as Uint16Array;
        const nr = runs.length >>> 1;
        for (let r = 0; r < nr; r++) {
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
      let staysRun: boolean;
      if (numArrays < 2 || totalArrayCard <= 1024) {
        staysRun = true;
      } else {
        if (heapRunKeys === null) heapRunKeys = orManyHeapRunKeys(list, nKeys);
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

export function bitmapXorMany(list: readonly BitmapData[]): BitmapData {
  const n = list.length;
  if (n === 0) return createEmptyBitmapData(0);
  if (n === 1) return bitmapClone(list[0]);

  let totalEntries = 0;
  for (let bi = 0; bi < n; bi++) totalEntries += list[bi].len;
  if (totalEntries === 0) return createEmptyBitmapData(0);

  // Build per-key linked lists in reverse `bi` order so walking forward visits ascending `bi`!
  ensureEntryCapacity(totalEntries);
  let nKeys = 0;
  let eIdx = 0;
  for (let bi = n - 1; bi >= 0; bi--) {
    const bm = list[bi];
    const nc = bm.len;
    if (nc === 0) continue;
    if (bm.d0 !== null) {
      const k = bm.k0;
      const head = BUCKET_HEAD[k];
      if (head === -1) TOUCHED_KEYS[nKeys++] = k;
      entryBm[eIdx] = bi;
      entryCi[eIdx] = 0;
      entryNext[eIdx] = head;
      BUCKET_HEAD[k] = eIdx++;
    } else if (bm.packed !== null) {
      const bp = bm.packed;
      for (let ci = 0; ci < nc; ci++) {
        const k = bp[ci << 2];
        const head = BUCKET_HEAD[k];
        if (head === -1) TOUCHED_KEYS[nKeys++] = k;
        entryBm[eIdx] = bi;
        entryCi[eIdx] = ci;
        entryNext[eIdx] = head;
        BUCKET_HEAD[k] = eIdx++;
      }
    } else {
      const keys = bm.keys;
      for (let ci = 0; ci < nc; ci++) {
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

  for (let ki = 0; ki < nKeys; ki++) {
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
        const runs = d as Uint16Array;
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

    // 3+ containers for this key: bitset-first O(N)
    let anyRun = false;
    let anyBitset = false;
    let firstBsEntry = -1;
    for (let e = head; e !== -1; e = entryNext[e]) {
      const bm = list[entryBm[e]];
      const ci = entryCi[e];
      const t = bm.d0 !== null ? bm.t0 : bm.packed !== null ? bm.packed[(ci << 2) + 1] : bm.types[ci];
      if (t === TYPE_RUN) anyRun = true;
      else if (t === TYPE_BITSET) {
        if (!anyBitset) firstBsEntry = e;
        anyBitset = true;
      }
    }

    if (firstBsEntry !== -1) {
      const bm = list[entryBm[firstBsEntry]];
      SCRATCH_BS_I32.set((bm.d0 !== null ? bm.d0 : bm.data[entryCi[firstBsEntry]]) as Int32Array);
    } else {
      SCRATCH_BS_I32.fill(0);
    }

    for (let e = head; e !== -1; e = entryNext[e]) {
      if (e === firstBsEntry) continue;
      const bm = list[entryBm[e]];
      const ci = entryCi[e];
      if (bm.packed !== null) {
        const bp = bm.packed;
        const h = ci << 2;
        const t = bp[h + 1];
        const off = bp[h + 3];
        const pEnd = ci + 1 < bm.len ? bp[((ci + 1) << 2) + 3] : bp[bm.len << 2];
        if (t === TYPE_ARRAY) {
          for (let j = off; j < pEnd; j++) {
            const v = bp[j];
            SCRATCH_BS_I32[v >>> 5] ^= 1 << (v & 31);
          }
        } else {
          for (let j = off; j < pEnd; j += 2) {
            const s = bp[j];
            bitsetFlipRange(SCRATCH_BS_I32, s, s + bp[j + 1]);
          }
        }
        continue;
      }
      const inl = bm.d0 !== null;
      const t = inl ? bm.t0 : bm.types[ci];
      const d = inl ? bm.d0! : bm.data[ci];
      if (t === TYPE_BITSET) {
        bitsetXorInPlaceNoCard(SCRATCH_BS_I32, d as Int32Array);
      } else if (t === TYPE_ARRAY) {
        const arr = d as Uint16Array;
        const card = inl ? bm.c0 : bm.cards[ci];
        for (let j = 0; j < card; j++) {
          const v = arr[j];
          SCRATCH_BS_I32[v >>> 5] ^= 1 << (v & 31);
        }
      } else {
        const runs = d as Uint16Array;
        const nr = runs.length >>> 1;
        for (let r = 0; r < nr; r++) {
          const s = runs[r << 1];
          bitsetFlipRange(SCRATCH_BS_I32, s, s + runs[(r << 1) + 1]);
        }
      }
    }

    const card = bitsetPopcnt(SCRATCH_BS_I32);
    if (card === 0) continue;

    if (anyRun && !anyBitset) {
      const runIsSmaller = isRunSmaller(SCRATCH_BS_I32, card);
      if (runIsSmaller) {
        // Track CRoaring's exact left-to-right container type transition
        const bFirst = entryBm[head];
        const bmFirst = list[bFirst];
        const ciFirst = entryCi[head];
        const tFirst = bmFirst.d0 !== null ? bmFirst.t0 : bmFirst.packed !== null ? bmFirst.packed[(ciFirst << 2) + 1] : bmFirst.types[ciFirst];
        let curType = 0;
        let curArrLen = 0;
        let curArr: Uint16Array = EMPTY_U16;
        if (tFirst === TYPE_ARRAY) {
          curType = 0;
          curArrLen = bmFirst.d0 !== null ? bmFirst.c0 : bmFirst.packed !== null ? bmFirst.packed[(ciFirst << 2) + 2] + 1 : bmFirst.cards[ciFirst];
          curArr = (getBmContainerView(bmFirst, ciFirst) as Uint16Array).slice(0, curArrLen);
        } else {
          curType = 1;
        }

        let step = 0;
        for (let e = entryNext[head]; e !== -1; e = entryNext[e]) {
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
              curArr = (dK as Uint16Array).slice(0, curArrLen);
            } else {
              curType = 1;
            }
          } else if (curType === 0) {
            if (tk === TYPE_ARRAY) {
              const r = arrayXor(curArr, curArrLen, dK as Uint16Array, cK);
              if (r === null) {
                curType = 3;
                curArrLen = 0;
              } else if (r.type === TYPE_BITSET) {
                curType = 2;
                break;
              } else {
                curArr = r.data as Uint16Array;
                curArrLen = r.card;
              }
            } else {
              if (isLazyPair || curArrLen < 32) curType = 1;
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
          if (card === 65536) pushContainer(out, key, TYPE_RUN, 65536, makeFullRun());
          else pushContainer(out, key, TYPE_RUN, card, bitsetToRuns(SCRATCH_BS_I32));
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

// ============================================================================
// Fast Unsorted & Sorted U32 Bulk Construction (`bitmapFromUnsortedU32`)
// ============================================================================

function emitSortedU32(arr: ArrayLike<number>, len: number): BitmapData {
  if (len === 0) return createEmptyBitmapData(0);
  const out = createEmptyBitmapData(0);
  let i = 0;
  while (i < len) {
    const first = arr[i] >>> 0;
    const hi = first >>> 16;
    let count = 0;
    let prevLo = -1;
    let bs: Int32Array | null = null;

    while (i < len) {
      const v = arr[i] >>> 0;
      if (v >>> 16 !== hi) break;
      i++;
      const lo = v & 0xffff;
      if (lo === prevLo) continue;
      prevLo = lo;
      if (bs === null) {
        if (count < MAX_ARRAY_CARD) {
          SCRATCH_ARR_U16[count++] = lo;
        } else {
          bs = new Int32Array(BITSET_WORDS);
          for (let j = 0; j < MAX_ARRAY_CARD; j++) {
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

/**
 * Super-fast pure-TS Roaring bitmap builder from unsorted (or sorted) 32-bit integers.
 *
 * Uses:
 * - Inline insertion sort fast path for tiny inputs (`len <= 64`)
 * - Single-pass sortedness check -> zero-sort direct emission if already sorted
 * - Branchless 2-pass 8-bit LSD radix sort on low 16 bits + stable 16-bit high-key bucket scatter
 *   with inline deduplication into a single `Uint16Array` slab (or direct bitset scatter when bucket > 4096)
 */
export function bitmapFromUnsortedU32(arr: ArrayLike<number>, len = arr.length): BitmapData {
  if (len <= 0) return createEmptyBitmapData(0);

  if (len <= 64) {
    for (let i = 0; i < len; i++) SCRATCH_U32[i] = arr[i] >>> 0;
    for (let i = 1; i < len; i++) {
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

  // Pass 0: simultaneously detect sorted input & compute histograms for bits 0..7, 8..15, and 16..31
  RADIX_C0.fill(0);
  RADIX_C1.fill(0);
  let nKeys = 0;
  let sorted = true;
  let prev = arr[0] >>> 0;
  for (let i = 0; i < len; i++) {
    const v = arr[i] >>> 0;
    if (v < prev) sorted = false;
    prev = v;
    RADIX_C0[v & 0xff]++;
    RADIX_C1[(v >>> 8) & 0xff]++;
    const hi = v >>> 16;
    const c = BUCKET_COUNT[hi];
    if (c === 0) TOUCHED_KEYS[nKeys++] = hi;
    BUCKET_COUNT[hi] = c + 1;
  }

  if (sorted) {
    for (let i = 0; i < nKeys; i++) BUCKET_COUNT[TOUCHED_KEYS[i]] = 0;
    return emitSortedU32(arr, len);
  }

  // Prefix sums for 2-pass 8-bit LSD radix sort on low 16 bits
  let s0 = 0;
  let s1 = 0;
  for (let b = 0; b < 256; b++) {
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

  // Pass 1: stable scatter by bits 0..7
  for (let i = 0; i < len; i++) {
    const v = arr[i] >>> 0;
    const b = v & 0xff;
    const idx = RADIX_C0[b];
    RADIX_C0[b] = idx + 1;
    tmpA[idx] = v;
  }

  // Pass 2: stable scatter by bits 8..15 -> tmpB is now globally sorted by low 16 bits!
  for (let i = 0; i < len; i++) {
    const v = tmpA[i];
    const b = (v >>> 8) & 0xff;
    const idx = RADIX_C1[b];
    RADIX_C1[b] = idx + 1;
    tmpB[idx] = v;
  }

  sortKeysInPlace(TOUCHED_KEYS, nKeys);

  // Assign each key either a direct bitset (count > 4096) or a contiguous slice of sparseSlab
  const denseBitsets: Int32Array[] = [];
  let sparseTotal = 0;
  for (let ki = 0; ki < nKeys; ki++) {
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

  // Pass 3: scatter tmpB by high 16 bits — elements arrive in ascending `lo` order, dedup inline!
  for (let i = 0; i < len; i++) {
    const v = tmpB[i];
    const hi = v >>> 16;
    const lo = v & 0xffff;
    const p = BUCKET_POS[hi];
    if (p < 0) {
      const bs = denseBitsets[-p - 1];
      bs[lo >>> 5] |= 1 << (lo & 31);
    } else if (p === BUCKET_START[hi] || sparseSlab[p - 1] !== lo) {
      sparseSlab[p] = lo;
      BUCKET_POS[hi] = p + 1;
    }
  }

  // Fast inline 1-container emission (avoids empty-array bug in createEmptyBitmapData(1)
  // AND keeps single-container bulk-built bitmaps in compact inline k0/t0/c0/d0 storage!)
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

  // Emit containers in ascending key order & O(nKeys) bucket table cleanup (nKeys >= 2)
  const out = createEmptyBitmapData(nKeys);
  const outKeys = out.keys;
  const outTypes = out.types;
  const outCards = out.cards;
  const outData = out.data;
  let totalSize = 0;

  for (let ki = 0; ki < nKeys; ki++) {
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

// ============================================================================
// Range Construction (`bitmapFromRange`) & Offset Shift (`bitmapAddOffset`)
// ============================================================================

export function bitmapFromRange(start: number, end: number, step = 1): BitmapData {
  if (start >= end || start >= UINT32_RANGE) return createEmptyBitmapData(0);
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e) return createEmptyBitmapData(0);
  const st = step <= 0 ? 1 : step;

  if (st === 1) {
    const last = e - 1;
    const firstHi = s >>> 16;
    const lastHi = last >>> 16;
    const out = createEmptyBitmapData(lastHi - firstHi + 1);
    for (let hi = firstHi; hi <= lastHi; hi++) {
      const loS = hi === firstHi ? s & 0xffff : 0;
      const loE = hi === lastHi ? last & 0xffff : 65535;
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
        arr[pos++] = cur & 0xffff;
        cur += st;
      }
      pushContainer(out, hi, TYPE_ARRAY, pos, pos === count ? arr : arr.subarray(0, pos));
    } else {
      const bs = new Int32Array(BITSET_WORDS);
      let written = 0;
      while (cur < hiLimit) {
        const lo = cur & 0xffff;
        bs[lo >>> 5] |= 1 << (lo & 31);
        written++;
        cur += st;
      }
      pushContainer(out, hi, TYPE_BITSET, written, bs);
    }
  }
  return out;
}

interface ShiftedPart {
  type: number; // -1 = empty, 0 = array, 1 = bitset, 2 = run
  card: number;
  data: ContainerData;
}

const EMPTY_PART: ShiftedPart = { type: -1, card: 0, data: EMPTY_U16 };

function splitShiftContainer(
  type: number,
  card: number,
  data: ContainerData,
  loShift: number,
): [ShiftedPart, ShiftedPart] {
  const split = 65536 - loShift;
  if (type === TYPE_ARRAY) {
    const arr = data as Uint16Array;
    let l = 0;
    let r = card;
    while (l < r) {
      const mid = (l + r) >>> 1;
      if (arr[mid] < split) l = mid + 1;
      else r = mid;
    }
    let low = EMPTY_PART;
    if (l > 0) {
      const out = new Uint16Array(l);
      for (let i = 0; i < l; i++) out[i] = arr[i] + loShift;
      low = { type: TYPE_ARRAY, card: l, data: out };
    }
    let high = EMPTY_PART;
    if (l < card) {
      const hLen = card - l;
      const out = new Uint16Array(hLen);
      for (let i = 0; i < hLen; i++) out[i] = arr[l + i] - split;
      high = { type: TYPE_ARRAY, card: hLen, data: out };
    }
    return [low, high];
  }

  if (type === TYPE_RUN) {
    const runs = data as Uint16Array;
    const nr = runs.length >>> 1;
    let loLen = 0;
    let loCard = 0;
    let hiLen = 0;
    let hiCard = 0;
    for (let i = 0; i < nr; i++) {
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
    const low =
      loCard === 0
        ? EMPTY_PART
        : { type: TYPE_RUN, card: loCard, data: SCRATCH_RUNS_U16.slice(0, loLen) };
    const high =
      hiCard === 0
        ? EMPTY_PART
        : { type: TYPE_RUN, card: hiCard, data: SCRATCH_RUNS2_U16.slice(0, hiLen) };
    return [low, high];
  }

  // TYPE_BITSET
  const bs = data as Int32Array;
  const lowBs = new Int32Array(BITSET_WORDS);
  const highBs = new Int32Array(BITSET_WORDS);
  const wordShift = loShift >>> 5;
  const bitShift = loShift & 31;

  if (bitShift === 0) {
    const splitW = BITSET_WORDS - wordShift;
    for (let w = 0; w < splitW; w++) lowBs[w + wordShift] = bs[w];
    for (let w = splitW; w < BITSET_WORDS; w++) highBs[w - splitW] = bs[w];
  } else {
    const rshift = 32 - bitShift;
    for (let w = 0; w < BITSET_WORDS; w++) {
      const v = bs[w];
      if (v === 0) continue;
      const loBits = v << bitShift;
      const hiBits = v >>> rshift;
      const dstLo = w + wordShift;
      if (dstLo < BITSET_WORDS) lowBs[dstLo] |= loBits;
      else highBs[dstLo - BITSET_WORDS] |= loBits;
      const dstHi = dstLo + 1;
      if (dstHi < BITSET_WORDS) lowBs[dstHi] |= hiBits;
      else highBs[dstHi - BITSET_WORDS] |= hiBits;
    }
  }

  const makeBsPart = (b: Int32Array): ShiftedPart => {
    const c = bitsetPopcnt(b);
    if (c === 0) return EMPTY_PART;
    if (c <= MAX_ARRAY_CARD) return { type: TYPE_ARRAY, card: c, data: bitsetToArray(b, c) };
    return { type: TYPE_BITSET, card: c, data: b };
  };
  return [makeBsPart(lowBs), makeBsPart(highBs)];
}

export function bitmapAddOffset(bm: BitmapData, offset: number): BitmapData {
  const nc = bm.len;
  if (nc === 0 || offset >= UINT32_RANGE || offset <= -UINT32_RANGE) {
    return createEmptyBitmapData(0);
  }
  if (offset === 0) return bitmapClone(bm);

  let bmKeys = bm.keys, bmTypes = bm.types, bmCards = bm.cards, bmData = bm.data;
  if (bm.d0 !== null || bm.packed !== null) {
    bindViewA(bm);
    bmKeys = VIEW_KEYS_A; bmTypes = VIEW_TYPES_A; bmCards = VIEW_CARDS_A; bmData = VIEW_DATA_A;
  }

  const keyShift = Math.floor(offset / 65536);
  const loShift = offset - keyShift * 65536; // 0..65535

  if (loShift === 0) {
    const out = createEmptyBitmapData(nc);
    for (let i = 0; i < nc; i++) {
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
  let carryPart: ShiftedPart = EMPTY_PART;

  const emitShifted = (k: number, part: ShiftedPart): void => {
    if (part.type === -1) return;
    if (part.type === TYPE_RUN) {
      const runs = part.data as Uint16Array;
      if (runToEfficientReg(runs, runs.length >>> 1, part.card)) {
        pushContainer(out, k, _resType, _resCard, _resData);
        _resData = EMPTY_U16;
      }
    } else {
      pushContainer(out, k, part.type, part.card, part.data);
    }
  };

  for (let i = 0; i < nc; i++) {
    const k0 = bmKeys[i] + keyShift;
    const k1 = k0 + 1;
    if (k1 < 0) continue;
    if (k0 > 65535) break;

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

  if (carryKey !== -1) emitShifted(carryKey, carryPart);
  flushBitsetPool(out, pool);
  clearViewA(bm);
  return out;
}

// ============================================================================
// Single-Element & Bulk Mutators (`add`, `remove`, `pop`, `shift`, `addMany`, `removeMany`)
// ============================================================================

export function bitmapAdd(bm: BitmapData, val: number): boolean {
  if (bm.packed !== null) unpackBitmapData(bm);
  const hi = val >>> 16;
  const lo = val & 0xffff;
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
  const d = inline ? bm.d0! : bm.data[idx];

  if (t === TYPE_BITSET) {
    const bs = d as Int32Array;
    const wi = lo >>> 5;
    const mask = 1 << (lo & 31);
    if ((bs[wi] & mask) !== 0) return false;
    bs[wi] |= mask;
    if (inline) bm.c0 = card + 1;
    else bm.cards[idx] = card + 1;
    if (bm.size >= 0) bm.size++;
    return true;
  }

  if (t === TYPE_ARRAY) {
    const arr = d as Uint16Array;
    let l = 0;
    let r = card;
    while (l < r) {
      const mid = (l + r) >>> 1;
      const v = arr[mid];
      if (v < lo) l = mid + 1;
      else if (v > lo) r = mid;
      else return false;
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
        if (inline) bm.d0 = next;
        else bm.data[idx] = next;
      }
      if (inline) bm.c0 = card + 1;
      else bm.cards[idx] = card + 1;
    } else {
      const bs = new Int32Array(BITSET_WORDS);
      for (let i = 0; i < MAX_ARRAY_CARD; i++) {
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
    if (bm.size >= 0) bm.size++;
    return true;
  }

  // TYPE_RUN
  const runs = d as Uint16Array;
  const nr = runs.length >>> 1;
  let l = 0;
  let r = nr;
  while (l < r) {
    const mid = (l + r) >>> 1;
    if (runs[mid << 1] <= lo) l = mid + 1;
    else r = mid;
  }
  if (l > 0) {
    const prevS = runs[(l - 1) << 1];
    const prevE = prevS + runs[((l - 1) << 1) + 1];
    if (lo <= prevE) return false;
    if (lo === prevE + 1) {
      if (l < nr && runs[l << 1] === lo + 1) {
        const nextE = runs[l << 1] + runs[(l << 1) + 1];
        const next = new Uint16Array((nr - 1) << 1);
        next.set(runs.subarray(0, l << 1), 0);
        next[((l - 1) << 1) + 1] = nextE - prevS;
        next.set(runs.subarray((l + 1) << 1), l << 1);
        if (inline) bm.d0 = next;
        else bm.data[idx] = next;
      } else {
        runs[((l - 1) << 1) + 1]++;
      }
      if (inline) bm.c0 = card + 1;
      else bm.cards[idx] = card + 1;
      if (bm.size >= 0) bm.size++;
      return true;
    }
  }
  if (l < nr && runs[l << 1] === lo + 1) {
    runs[l << 1]--;
    runs[(l << 1) + 1]++;
    if (inline) bm.c0 = card + 1;
    else bm.cards[idx] = card + 1;
    if (bm.size >= 0) bm.size++;
    return true;
  }
  const next = new Uint16Array((nr + 1) << 1);
  next.set(runs.subarray(0, l << 1), 0);
  next[l << 1] = lo;
  next[(l << 1) + 1] = 0;
  next.set(runs.subarray(l << 1), (l + 1) << 1);
  if (inline) {
    bm.d0 = next;
    bm.c0 = card + 1;
  } else {
    bm.data[idx] = next;
    bm.cards[idx] = card + 1;
  }
  if (bm.size >= 0) bm.size++;
  return true;
}

export function bitmapRemove(bm: BitmapData, val: number): boolean {
  if (bm.packed !== null) unpackBitmapData(bm);
  const hi = val >>> 16;
  const lo = val & 0xffff;
  const idx = findKey(bm, hi);
  if (idx < 0) return false;

  const inline = bm.d0 !== null;
  const t = inline ? bm.t0 : bm.types[idx];
  const card = inline ? bm.c0 : bm.cards[idx];
  const d = inline ? bm.d0! : bm.data[idx];

  if (t === TYPE_BITSET) {
    const bs = d as Int32Array;
    const wi = lo >>> 5;
    const mask = 1 << (lo & 31);
    if ((bs[wi] & mask) === 0) return false;
    bs[wi] &= ~mask;
    const newCard = card - 1;
    if (newCard <= MAX_ARRAY_CARD) {
      const arr = bitsetToArray(bs, newCard);
      if (inline) { bm.t0 = TYPE_ARRAY; bm.c0 = newCard; bm.d0 = arr; }
      else { bm.types[idx] = TYPE_ARRAY; bm.cards[idx] = newCard; bm.data[idx] = arr; }
    } else {
      if (inline) bm.c0 = newCard;
      else bm.cards[idx] = newCard;
    }
    if (bm.size >= 0) bm.size--;
    return true;
  }

  if (t === TYPE_ARRAY) {
    const arr = d as Uint16Array;
    let l = 0;
    let r = card;
    while (l < r) {
      const mid = (l + r) >>> 1;
      const v = arr[mid];
      if (v < lo) l = mid + 1;
      else if (v > lo) r = mid;
      else {
        const newCard = card - 1;
        if (newCard === 0) {
          removeContainerAt(bm, idx);
        } else {
          arr.copyWithin(mid, mid + 1, card);
          if (inline) bm.c0 = newCard;
          else bm.cards[idx] = newCard;
        }
        if (bm.size >= 0) bm.size--;
        return true;
      }
    }
    return false;
  }

  // TYPE_RUN
  const runs = d as Uint16Array;
  const nr = runs.length >>> 1;
  let l = 0;
  let r = nr;
  while (l < r) {
    const mid = (l + r) >>> 1;
    const s = runs[mid << 1];
    const e = s + runs[(mid << 1) + 1];
    if (lo < s) r = mid;
    else if (lo > e) l = mid + 1;
    else {
      const newCard = card - 1;
      if (newCard === 0) {
        removeContainerAt(bm, idx);
      } else if (s === e) {
        const next = new Uint16Array((nr - 1) << 1);
        next.set(runs.subarray(0, mid << 1), 0);
        next.set(runs.subarray((mid + 1) << 1), mid << 1);
        if (inline) { bm.d0 = next; bm.c0 = newCard; }
        else { bm.data[idx] = next; bm.cards[idx] = newCard; }
      } else if (lo === s) {
        runs[mid << 1] = s + 1;
        runs[(mid << 1) + 1]--;
        if (inline) bm.c0 = newCard;
        else bm.cards[idx] = newCard;
      } else if (lo === e) {
        runs[(mid << 1) + 1]--;
        if (inline) bm.c0 = newCard;
        else bm.cards[idx] = newCard;
      } else {
        const next = new Uint16Array((nr + 1) << 1);
        next.set(runs.subarray(0, (mid + 1) << 1), 0);
        next[(mid << 1) + 1] = lo - 1 - s;
        next[(mid + 1) << 1] = lo + 1;
        next[((mid + 1) << 1) + 1] = e - (lo + 1);
        next.set(runs.subarray((mid + 1) << 1), (mid + 2) << 1);
        if (inline) { bm.d0 = next; bm.c0 = newCard; }
        else { bm.data[idx] = next; bm.cards[idx] = newCard; }
      }
      if (bm.size >= 0) bm.size--;
      return true;
    }
  }
  return false;
}

export function bitmapAddMany(bm: BitmapData, arr: ArrayLike<number>, len = arr.length): void {
  if (len <= 0) return;
  if (bm.len === 0) {
    replaceBitmapData(bm, bitmapFromUnsortedU32(arr, len));
    return;
  }
  if (len <= 16) {
    for (let i = 0; i < len; i++) bitmapAdd(bm, arr[i] >>> 0);
    return;
  }
  const tmp = bitmapFromUnsortedU32(arr, len);
  bitmapOrInPlace(bm, tmp, true);
}

export function bitmapRemoveMany(bm: BitmapData, arr: ArrayLike<number>, len = arr.length): void {
  if (len <= 0 || bm.len === 0) return;
  if (len <= 16) {
    for (let i = 0; i < len; i++) bitmapRemove(bm, arr[i] >>> 0);
    return;
  }
  const tmp = bitmapFromUnsortedU32(arr, len);
  bitmapAndNotInPlace(bm, tmp, true);
}

export function bitmapPop(bm: BitmapData): number | undefined {
  if (bm.len === 0) return undefined;
  if (bm.packed !== null) unpackBitmapData(bm);
  const inline = bm.d0 !== null;
  const lastIdx = bm.len - 1;
  const hi = (inline ? bm.k0 : bm.keys[lastIdx]) << 16;
  const t = inline ? bm.t0 : bm.types[lastIdx];
  const card = inline ? bm.c0 : bm.cards[lastIdx];
  const d = inline ? bm.d0! : bm.data[lastIdx];
  let lo: number;

  if (t === TYPE_ARRAY) {
    const arr = d as Uint16Array;
    lo = arr[card - 1];
    if (card === 1) removeContainerAt(bm, lastIdx);
    else if (inline) bm.c0 = card - 1;
    else bm.cards[lastIdx] = card - 1;
  } else if (t === TYPE_BITSET) {
    const bs = d as Int32Array;
    lo = bitsetMax(bs);
    bs[lo >>> 5] &= ~(1 << (lo & 31));
    const newCard = card - 1;
    if (newCard <= MAX_ARRAY_CARD) {
      const arr = bitsetToArray(bs, newCard);
      if (inline) { bm.t0 = TYPE_ARRAY; bm.c0 = newCard; bm.d0 = arr; }
      else { bm.types[lastIdx] = TYPE_ARRAY; bm.cards[lastIdx] = newCard; bm.data[lastIdx] = arr; }
    } else if (inline) {
      bm.c0 = newCard;
    } else {
      bm.cards[lastIdx] = newCard;
    }
  } else {
    const runs = d as Uint16Array;
    const nr = runs.length >>> 1;
    const lastR = (nr - 1) << 1;
    lo = runs[lastR] + runs[lastR + 1];
    const newCard = card - 1;
    if (newCard === 0) {
      removeContainerAt(bm, lastIdx);
    } else if (runs[lastR + 1] === 0) {
      const next = runs.slice(0, lastR);
      if (inline) { bm.d0 = next; bm.c0 = newCard; }
      else { bm.data[lastIdx] = next; bm.cards[lastIdx] = newCard; }
    } else {
      runs[lastR + 1]--;
      if (inline) bm.c0 = newCard;
      else bm.cards[lastIdx] = newCard;
    }
  }
  if (bm.size >= 0) bm.size--;
  return (hi | lo) >>> 0;
}

export function bitmapShift(bm: BitmapData): number | undefined {
  if (bm.len === 0) return undefined;
  if (bm.packed !== null) unpackBitmapData(bm);
  const inline = bm.d0 !== null;
  const hi = (inline ? bm.k0 : bm.keys[0]) << 16;
  const t = inline ? bm.t0 : bm.types[0];
  const card = inline ? bm.c0 : bm.cards[0];
  const d = inline ? bm.d0! : bm.data[0];
  let lo: number;

  if (t === TYPE_ARRAY) {
    const arr = d as Uint16Array;
    lo = arr[0];
    if (card === 1) removeContainerAt(bm, 0);
    else {
      arr.copyWithin(0, 1, card);
      if (inline) bm.c0 = card - 1;
      else bm.cards[0] = card - 1;
    }
  } else if (t === TYPE_BITSET) {
    const bs = d as Int32Array;
    lo = bitsetMin(bs);
    bs[lo >>> 5] &= ~(1 << (lo & 31));
    const newCard = card - 1;
    if (newCard <= MAX_ARRAY_CARD) {
      const arr = bitsetToArray(bs, newCard);
      if (inline) { bm.t0 = TYPE_ARRAY; bm.c0 = newCard; bm.d0 = arr; }
      else { bm.types[0] = TYPE_ARRAY; bm.cards[0] = newCard; bm.data[0] = arr; }
    } else if (inline) {
      bm.c0 = newCard;
    } else {
      bm.cards[0] = newCard;
    }
  } else {
    const runs = d as Uint16Array;
    lo = runs[0];
    const newCard = card - 1;
    if (newCard === 0) {
      removeContainerAt(bm, 0);
    } else if (runs[1] === 0) {
      const next = runs.slice(2);
      if (inline) { bm.d0 = next; bm.c0 = newCard; }
      else { bm.data[0] = next; bm.cards[0] = newCard; }
    } else {
      runs[0]++;
      runs[1]--;
      if (inline) bm.c0 = newCard;
      else bm.cards[0] = newCard;
    }
  }
  if (bm.size >= 0) bm.size--;
  return (hi | lo) >>> 0;
}

// ============================================================================
// Range Mutators (`addRange`, `removeRange`, `flipRange`) — Exact CRoaring Parity
// ============================================================================

const SINGLE_RUN = new Uint16Array(2);

function addRangeOnExisting(
  out: BitmapData,
  hi: number,
  t: number,
  card: number,
  data: ContainerData,
  loS: number,
  loE: number,
): void {
  if (loS === 0 && loE === 65535) {
    pushContainer(out, hi, TYPE_RUN, 65536, makeFullRun());
    return;
  }
  SINGLE_RUN[0] = loS;
  SINGLE_RUN[1] = loE - loS;
  if (t === TYPE_ARRAY) {
    const nc = runOrArray(SINGLE_RUN, data as Uint16Array, card);
    if (nc === 65536) {
      pushContainer(out, hi, TYPE_RUN, 65536, makeFullRun());
    } else if (runToArrayOrBitsetReg(SCRATCH_RUNS_U16, _runOutN, nc)) {
      pushContainer(out, hi, _resType, _resCard, _resData);
      _resData = EMPTY_U16;
    }
  } else if (t === TYPE_BITSET) {
    const bs = data as Int32Array;
    const nc = card + bitsetSetRangeCountAdded(bs, loS, loE);
    if (nc === 65536) pushContainer(out, hi, TYPE_RUN, 65536, makeFullRun());
    else pushContainer(out, hi, TYPE_BITSET, nc, bs);
  } else {
    const nc = runOrRun(data as Uint16Array, SINGLE_RUN);
    if (nc === 65536) pushContainer(out, hi, TYPE_RUN, 65536, makeFullRun());
    else pushContainer(out, hi, TYPE_RUN, nc, SCRATCH_RUNS_U16.slice(0, _runOutN << 1));
  }
}

export function bitmapAddRange(bm: BitmapData, start: number, end: number): void {
  if (start >= end || start >= UINT32_RANGE) return;
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e) return;
  if (bm.packed !== null) unpackBitmapData(bm);

  const last = e - 1;
  const firstHi = s >>> 16;
  const lastHi = last >>> 16;

  if (firstHi === lastHi) {
    const loS = s & 0xffff;
    const loE = last & 0xffff;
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
      addRangeOnExisting(tmp, firstHi, inline ? bm.t0 : bm.types[idx], oldCard, inline ? bm.d0! : bm.data[idx], loS, loE);
      if (inline) {
        bm.t0 = tmp.t0;
        bm.c0 = tmp.c0;
        bm.d0 = tmp.d0;
      } else {
        bm.types[idx] = tmp.t0;
        bm.cards[idx] = tmp.c0;
        bm.data[idx] = tmp.d0!;
      }
      if (bm.size >= 0) bm.size += tmp.c0 - oldCard;
    }
    return;
  }

  const nc = bm.len;
  let bmKeys = bm.keys, bmTypes = bm.types, bmCards = bm.cards, bmData = bm.data;
  if (bm.d0 !== null) {
    bindViewA(bm);
    bmKeys = VIEW_KEYS_A; bmTypes = VIEW_TYPES_A; bmCards = VIEW_CARDS_A; bmData = VIEW_DATA_A;
  }
  const out = createEmptyBitmapData(nc + (lastHi - firstHi + 1));
  let i = 0;
  while (i < nc && bmKeys[i] < firstHi) {
    pushContainer(out, bmKeys[i], bmTypes[i], bmCards[i], bmData[i]);
    i++;
  }
  for (let hi = firstHi; hi <= lastHi; hi++) {
    const loS = hi === firstHi ? s & 0xffff : 0;
    const loE = hi === lastHi ? last & 0xffff : 65535;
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

export function bitmapRemoveRange(bm: BitmapData, start: number, end: number): void {
  const nc = bm.len;
  if (nc === 0 || start >= end || start >= UINT32_RANGE) return;
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e) return;
  if (bm.packed !== null) unpackBitmapData(bm);

  const last = e - 1;
  const firstHi = s >>> 16;
  const lastHi = last >>> 16;
  const startIdx = lowerBoundKey(bm, firstHi);
  const startKey = bm.d0 !== null ? bm.k0 : bm.keys[startIdx];
  if (startIdx >= nc || startKey > lastHi) return;

  let bmKeys = bm.keys, bmTypes = bm.types, bmCards = bm.cards, bmData = bm.data;
  if (bm.d0 !== null) {
    bindViewA(bm);
    bmKeys = VIEW_KEYS_A; bmTypes = VIEW_TYPES_A; bmCards = VIEW_CARDS_A; bmData = VIEW_DATA_A;
  }

  const out = createEmptyBitmapData(nc);
  const pool = createBitsetPool(0);
  for (let i = 0; i < nc; i++) {
    const k = bmKeys[i];
    if (k < firstHi || k > lastHi) {
      pushContainer(out, k, bmTypes[i], bmCards[i], bmData[i]);
      continue;
    }
    const loS = k === firstHi ? s & 0xffff : 0;
    const loE = k === lastHi ? last & 0xffff : 65535;
    if (loS === 0 && loE === 65535) continue;
    SINGLE_RUN[0] = loS;
    SINGLE_RUN[1] = loE - loS;
    const t = bmTypes[i];
    if (t === TYPE_BITSET) {
      const bs = bmData[i] as Int32Array;
      const newCard = bmCards[i] - bitsetClearRangeCountRemoved(bs, loS, loE);
      if (newCard > MAX_ARRAY_CARD) pushContainer(out, k, TYPE_BITSET, newCard, bs);
      else if (newCard > 0) pushContainer(out, k, TYPE_ARRAY, newCard, bitsetToArray(bs, newCard));
    } else {
      emitContainerAndNot(out, k, t, bmCards[i], bmData[i], TYPE_RUN, loE - loS + 1, SINGLE_RUN, pool);
    }
  }
  flushBitsetPool(out, pool);
  clearViewA(bm);
  replaceBitmapData(bm, out);
}

export function bitmapFlipRange(bm: BitmapData, start: number, end: number): void {
  if (start >= end || start >= UINT32_RANGE) return;
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e) return;
  if (bm.packed !== null) unpackBitmapData(bm);

  const last = e - 1;
  const firstHi = s >>> 16;
  const lastHi = last >>> 16;
  const nc = bm.len;
  let bmKeys = bm.keys, bmTypes = bm.types, bmCards = bm.cards, bmData = bm.data;
  if (bm.d0 !== null) {
    bindViewA(bm);
    bmKeys = VIEW_KEYS_A; bmTypes = VIEW_TYPES_A; bmCards = VIEW_CARDS_A; bmData = VIEW_DATA_A;
  }
  const out = createEmptyBitmapData(nc + (lastHi - firstHi + 1));

  let i = 0;
  while (i < nc && bmKeys[i] < firstHi) {
    pushContainer(out, bmKeys[i], bmTypes[i], bmCards[i], bmData[i]);
    i++;
  }
  for (let hi = firstHi; hi <= lastHi; hi++) {
    const loS = hi === firstHi ? s & 0xffff : 0;
    const loE = hi === lastHi ? last & 0xffff : 65535;
    if (i < nc && bmKeys[i] === hi) {
      const t = bmTypes[i];
      const card = bmCards[i];
      const d = bmData[i];
      i++;
      SINGLE_RUN[0] = loS;
      SINGLE_RUN[1] = loE - loS;
      if (t === TYPE_ARRAY) {
        const newCard = runXorArray(SINGLE_RUN, d as Uint16Array, card);
        if (newCard > 0 && runToArrayOrBitsetReg(SCRATCH_RUNS_U16, _runOutN, newCard)) {
          pushContainer(out, hi, _resType, _resCard, _resData);
          _resData = EMPTY_U16;
        }
      } else if (t === TYPE_BITSET) {
        const bs = d as Int32Array;
        const newCard = card + bitsetFlipRangeDelta(bs, loS, loE);
        if (newCard > MAX_ARRAY_CARD) pushContainer(out, hi, TYPE_BITSET, newCard, bs);
        else if (newCard > 0) pushContainer(out, hi, TYPE_ARRAY, newCard, bitsetToArray(bs, newCard));
      } else {
        const newCard = runXorRun(d as Uint16Array, SINGLE_RUN);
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

// ============================================================================
// Optimization (`runOptimize`, `removeRunCompression`, `shrinkToFit`)
// ============================================================================

function optimizeContainerInPlace(t: number, card: number, d: ContainerData): boolean {
  if (t === TYPE_ARRAY) {
    const arr = d as Uint16Array;
    const nRuns = arrayCountRuns(arr, card);
    if (2 + (nRuns << 2) < (card << 1)) {
      _ipType = TYPE_RUN;
      _ipData = arrayToRuns(arr, card);
      return true;
    }
    _ipType = t;
    _ipData = d;
    return false;
  }
  if (t === TYPE_BITSET) {
    const bs = d as Int32Array;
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
  const runs = d as Uint16Array;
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

export function bitmapRunOptimize(bm: BitmapData): boolean {
  const len = bm.len;
  if (len === 0) return false;
  if (bm.packed !== null) unpackBitmapData(bm);
  if (bm.d0 !== null) {
    const hasRun = optimizeContainerInPlace(bm.t0, bm.c0, bm.d0);
    bm.t0 = _ipType;
    bm.d0 = _ipData;
    _ipData = EMPTY_U16;
    return hasRun;
  }
  let hasRun = false;
  for (let i = 0; i < len; i++) {
    if (optimizeContainerInPlace(bm.types[i], bm.cards[i], bm.data[i])) hasRun = true;
    bm.types[i] = _ipType;
    bm.data[i] = _ipData;
  }
  _ipData = EMPTY_U16;
  return hasRun;
}

export function bitmapRemoveRunCompression(bm: BitmapData): boolean {
  const len = bm.len;
  if (len === 0) return false;
  if (bm.packed !== null) unpackBitmapData(bm);
  const uncompress = (runs: Uint16Array, card: number): [number, ContainerData] => {
    const nRuns = runs.length >>> 1;
    if (card <= MAX_ARRAY_CARD) return [TYPE_ARRAY, runToArray(runs, nRuns, card)];
    const bs = new Int32Array(allocUninitArrayBuffer(BITSET_BYTES));
    runToBitset(runs, nRuns, bs);
    return [TYPE_BITSET, bs];
  };
  if (bm.d0 !== null) {
    if (bm.t0 !== TYPE_RUN) return false;
    const [nt, nd] = uncompress(bm.d0 as Uint16Array, bm.c0);
    bm.t0 = nt;
    bm.d0 = nd;
    return true;
  }
  let converted = false;
  for (let i = 0; i < len; i++) {
    if (bm.types[i] === TYPE_RUN) {
      const [nt, nd] = uncompress(bm.data[i] as Uint16Array, bm.cards[i]);
      bm.types[i] = nt;
      bm.data[i] = nd;
      converted = true;
    }
  }
  return converted;
}

export function bitmapShrinkToFit(bm: BitmapData): number {
  if (bm.packed !== null) return 0;
  let saved = 0;
  const len = bm.len;
  if (bm.d0 !== null) {
    if (bm.t0 === TYPE_ARRAY) {
      const arr = bm.d0 as Uint16Array;
      if (arr.length > bm.c0) {
        saved += (arr.length - bm.c0) * 2;
        bm.d0 = arr.slice(0, bm.c0);
      }
    }
    return saved;
  }
  if (len === 0 && bm.keys.length === 0 && bm.data.length > 0) {
    for (let i = 0; i < bm.data.length; i++) {
      saved += bm.data[i].byteLength;
    }
    bm.data = EMPTY_DATA;
    return saved;
  }
  if (bm.keys.length > len) {
    saved += (bm.keys.length - len) * 7; // 2 (key) + 1 (type) + 4 (card)
    if (len === 0) {
      resetBitmapToEmpty(bm);
      return saved;
    }
    if (len === 1) {
      const k = bm.keys[0];
      const t = bm.types[0];
      const c = bm.cards[0];
      let d = bm.data[0];
      if (t === TYPE_ARRAY && (d as Uint16Array).length > c) {
        saved += ((d as Uint16Array).length - c) * 2;
        d = (d as Uint16Array).slice(0, c);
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
  for (let i = 0; i < len; i++) {
    if (bm.types[i] === TYPE_ARRAY) {
      const arr = bm.data[i] as Uint16Array;
      const card = bm.cards[i];
      if (arr.length > card) {
        saved += (arr.length - card) * 2;
        bm.data[i] = arr.slice(0, card);
      }
    }
  }
  return saved;
}

// ============================================================================
// Queries, Comparisons, Cardinalities, Statistics & Extraction
// ============================================================================

export function bitmapHas(bm: BitmapData, val: number): boolean {
  if (bm.len === 0) return false;
  const hi = val >>> 16;
  const lo = val & 0xffff;
  if (bm.d0 !== null) {
    if (bm.k0 !== hi) return false;
    const t = bm.t0;
    if (t === TYPE_BITSET) return (((bm.d0 as Int32Array)[lo >>> 5] >>> (lo & 31)) & 1) !== 0;
    if (t === TYPE_ARRAY) return arrayHas(bm.d0 as Uint16Array, bm.c0, lo);
    return runHas(bm.d0 as Uint16Array, lo);
  }
  if (bm.packed !== null) {
    const idx = findKey(bm, hi);
    if (idx < 0) return false;
    const bp = bm.packed;
    const h = idx << 2;
    const t = bp[h + 1];
    const off = bp[h + 3];
    const end = idx + 1 < bm.len ? bp[((idx + 1) << 2) + 3] : bp[bm.len << 2];
    if (t === TYPE_ARRAY) {
      let l = off;
      let r = end;
      while (l < r) {
        const mid = (l + r) >>> 1;
        const v = bp[mid];
        if (v < lo) l = mid + 1;
        else if (v > lo) r = mid;
        else return true;
      }
      return false;
    }
    let l = 0;
    let r = (end - off) >>> 1;
    while (l < r) {
      const mid = (l + r) >>> 1;
      const p = off + (mid << 1);
      const s = bp[p];
      const e = s + bp[p + 1];
      if (lo < s) r = mid;
      else if (lo > e) l = mid + 1;
      else return true;
    }
    return false;
  }
  const idx = findKey(bm, hi);
  if (idx < 0) return false;
  const t = bm.types[idx];
  if (t === TYPE_BITSET) {
    const bs = bm.data[idx] as Int32Array;
    return ((bs[lo >>> 5] >>> (lo & 31)) & 1) !== 0;
  }
  if (t === TYPE_ARRAY) {
    return arrayHas(bm.data[idx] as Uint16Array, bm.cards[idx], lo);
  }
  return runHas(bm.data[idx] as Uint16Array, lo);
}

export function bitmapMinimum(bm: BitmapData): number {
  if (bm.len === 0) return UINT32_MAX;
  if (bm.d0 !== null) {
    const hi = bm.k0 << 16;
    const t = bm.t0;
    if (t === TYPE_ARRAY || t === TYPE_RUN) return (hi | (bm.d0 as Uint16Array)[0]) >>> 0;
    return (hi | bitsetMin(bm.d0 as Int32Array)) >>> 0;
  }
  if (bm.packed !== null) {
    const bp = bm.packed;
    return ((bp[0] << 16) | bp[bp[3]]) >>> 0;
  }
  const hi = bm.keys[0] << 16;
  const t = bm.types[0];
  const d = bm.data[0];
  if (t === TYPE_ARRAY || t === TYPE_RUN) return (hi | (d as Uint16Array)[0]) >>> 0;
  return (hi | bitsetMin(d as Int32Array)) >>> 0;
}

export function bitmapMaximum(bm: BitmapData): number {
  const len = bm.len;
  if (len === 0) return 0;
  if (bm.d0 !== null) {
    const hi = bm.k0 << 16;
    const t = bm.t0;
    if (t === TYPE_ARRAY) return (hi | (bm.d0 as Uint16Array)[bm.c0 - 1]) >>> 0;
    if (t === TYPE_RUN) {
      const runs = bm.d0 as Uint16Array;
      const base = runs.length - 2;
      return (hi | (runs[base] + runs[base + 1])) >>> 0;
    }
    return (hi | bitsetMax(bm.d0 as Int32Array)) >>> 0;
  }
  const last = len - 1;
  if (bm.packed !== null) {
    const bp = bm.packed;
    const h = last << 2;
    const hi = bp[h] << 16;
    const end = bp[len << 2];
    if (bp[h + 1] === TYPE_ARRAY) return (hi | bp[end - 1]) >>> 0;
    return (hi | (bp[end - 2] + bp[end - 1])) >>> 0;
  }
  const hi = bm.keys[last] << 16;
  const t = bm.types[last];
  const d = bm.data[last];
  if (t === TYPE_ARRAY) return (hi | (d as Uint16Array)[bm.cards[last] - 1]) >>> 0;
  if (t === TYPE_RUN) {
    const runs = d as Uint16Array;
    const base = runs.length - 2;
    return (hi | (runs[base] + runs[base + 1])) >>> 0;
  }
  return (hi | bitsetMax(d as Int32Array)) >>> 0;
}

export function bitmapRank(bm: BitmapData, val: number): number {
  if (bm.len === 0) return 0;
  const hi = val >>> 16;
  const lo = val & 0xffff;
  if (bm.d0 !== null) {
    const k = bm.k0;
    if (k < hi) return bm.c0;
    if (k > hi) return 0;
    if (lo === 0xffff) return bm.c0;
    const t = bm.t0;
    if (t === TYPE_ARRAY) return arrayRank(bm.d0 as Uint16Array, bm.c0, lo);
    if (t === TYPE_BITSET) return bitsetRank(bm.d0 as Int32Array, lo, bm.c0);
    return runRank(bm.d0 as Uint16Array, lo);
  }
  const len = bm.len;
  if (bm.packed !== null) {
    const bp = bm.packed;
    const endSentinel = bp[len << 2];
    let total = 0;
    for (let i = 0; i < len; i++) {
      const h = i << 2;
      const k = bp[h];
      const card = bp[h + 2] + 1;
      if (k < hi) {
        total += card;
      } else if (k === hi) {
        if (lo === 0xffff) {
          total += card;
        } else {
          const off = bp[h + 3];
          const end = i + 1 < len ? bp[((i + 1) << 2) + 3] : endSentinel;
          if (bp[h + 1] === TYPE_ARRAY) {
            let l = off;
            let r = end;
            while (l < r) {
              const mid = (l + r) >>> 1;
              if (bp[mid] <= lo) l = mid + 1;
              else r = mid;
            }
            total += l - off;
          } else {
            for (let p = off; p < end; p += 2) {
              const s = bp[p];
              const e = s + bp[p + 1];
              if (e <= lo) total += e - s + 1;
              else if (s <= lo) { total += lo - s + 1; break; }
              else break;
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
  for (let i = 0; i < len; i++) {
    const k = keys[i];
    if (k < hi) {
      total += cards[i];
    } else if (k === hi) {
      if (lo === 0xffff) {
        total += cards[i];
      } else {
        const t = bm.types[i];
        if (t === TYPE_ARRAY) total += arrayRank(bm.data[i] as Uint16Array, cards[i], lo);
        else if (t === TYPE_BITSET) total += bitsetRank(bm.data[i] as Int32Array, lo, cards[i]);
        else total += runRank(bm.data[i] as Uint16Array, lo);
      }
      break;
    } else {
      break;
    }
  }
  return total;
}

export function bitmapSelect(bm: BitmapData, rank: number): number | undefined {
  if (bm.len === 0) return undefined;
  if (bm.d0 !== null) {
    if (rank >= bm.c0) return undefined;
    const hi = bm.k0 << 16;
    const t = bm.t0;
    const lo =
      t === TYPE_ARRAY
        ? (bm.d0 as Uint16Array)[rank]
        : t === TYPE_BITSET
          ? bitsetSelect(bm.d0 as Int32Array, rank, bm.c0)
          : runSelect(bm.d0 as Uint16Array, rank);
    return (hi | lo) >>> 0;
  }
  let rem = rank;
  const len = bm.len;
  if (bm.packed !== null) {
    const bp = bm.packed;
    const endSentinel = bp[len << 2];
    for (let i = 0; i < len; i++) {
      const h = i << 2;
      const card = bp[h + 2] + 1;
      if (rem < card) {
        const hi = bp[h] << 16;
        const off = bp[h + 3];
        if (bp[h + 1] === TYPE_ARRAY) return (hi | bp[off + rem]) >>> 0;
        const end = i + 1 < len ? bp[((i + 1) << 2) + 3] : endSentinel;
        for (let p = off; p < end; p += 2) {
          const rlen = bp[p + 1] + 1;
          if (rem < rlen) return (hi | (bp[p] + rem)) >>> 0;
          rem -= rlen;
        }
        return undefined;
      }
      rem -= card;
    }
    return undefined;
  }
  const keys = bm.keys;
  const cards = bm.cards;
  for (let i = 0; i < len; i++) {
    const card = cards[i];
    if (rem < card) {
      const hi = keys[i] << 16;
      const t = bm.types[i];
      let lo: number;
      if (t === TYPE_ARRAY) lo = (bm.data[i] as Uint16Array)[rem];
      else if (t === TYPE_BITSET) lo = bitsetSelect(bm.data[i] as Int32Array, rem, card);
      else lo = runSelect(bm.data[i] as Uint16Array, rem);
      return (hi | lo) >>> 0;
    }
    rem -= card;
  }
  return undefined;
}

export function bitmapHasRange(bm: BitmapData, start: number, end: number): boolean {
  if (!(start >= 0 && end <= UINT32_RANGE && start < end) || bm.len === 0) return false;
  const last = end - 1;
  const firstHi = start >>> 16;
  const lastHi = last >>> 16;
  let idx = findKey(bm, firstHi);
  if (idx < 0) return false;
  const nc = bm.len;
  let bmKeys = bm.keys, bmTypes = bm.types, bmCards = bm.cards, bmData = bm.data;
  if (bm.d0 !== null || bm.packed !== null) {
    bindViewA(bm);
    bmKeys = VIEW_KEYS_A; bmTypes = VIEW_TYPES_A; bmCards = VIEW_CARDS_A; bmData = VIEW_DATA_A;
  }
  let ok = true;
  for (let hi = firstHi; hi <= lastHi; hi++) {
    if (idx >= nc || bmKeys[idx] !== hi) { ok = false; break; }
    const loS = hi === firstHi ? start & 0xffff : 0;
    const loE = hi === lastHi ? last & 0xffff : 65535;
    const card = bmCards[idx];
    if (loS === 0 && loE === 65535) {
      if (card !== 65536) { ok = false; break; }
    } else if (card < loE - loS + 1) {
      ok = false; break;
    } else if (card < 65536) {
      const t = bmTypes[idx];
      if (t === TYPE_ARRAY) {
        if (!arrayHasRange(bmData[idx] as Uint16Array, card, loS, loE)) { ok = false; break; }
      } else if (t === TYPE_BITSET) {
        if (!bitsetHasRange(bmData[idx] as Int32Array, loS, loE)) { ok = false; break; }
      } else {
        if (!runHasRange(bmData[idx] as Uint16Array, loS, loE)) { ok = false; break; }
      }
    }
    idx++;
  }
  clearViewA(bm);
  return ok;
}

export function bitmapIntersectsWithRange(bm: BitmapData, start: number, end: number): boolean {
  if (!(start < end && end > 0 && start < UINT32_RANGE) || bm.len === 0) return false;
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e) return false;

  const last = e - 1;
  const firstHi = s >>> 16;
  const lastHi = last >>> 16;
  const nc = bm.len;
  const startIdx = lowerBoundKey(bm, firstHi);
  let bmKeys = bm.keys, bmTypes = bm.types, bmCards = bm.cards, bmData = bm.data;
  if (bm.d0 !== null || bm.packed !== null) {
    bindViewA(bm);
    bmKeys = VIEW_KEYS_A; bmTypes = VIEW_TYPES_A; bmCards = VIEW_CARDS_A; bmData = VIEW_DATA_A;
  }
  let hit = false;
  for (let idx = startIdx; idx < nc; idx++) {
    const hi = bmKeys[idx];
    if (hi > lastHi) break;
    if (hi > firstHi && hi < lastHi) { hit = true; break; }
    const loS = hi === firstHi ? s & 0xffff : 0;
    const loE = hi === lastHi ? last & 0xffff : 65535;
    if (loS === 0 && loE === 65535) { hit = true; break; }
    const t = bmTypes[idx];
    if (t === TYPE_ARRAY) {
      if (arrayIntersectsRange(bmData[idx] as Uint16Array, bmCards[idx], loS, loE)) { hit = true; break; }
    } else if (t === TYPE_BITSET) {
      if (bitsetIntersectsRange(bmData[idx] as Int32Array, loS, loE)) { hit = true; break; }
    } else {
      if (runIntersectsRange(bmData[idx] as Uint16Array, loS, loE)) { hit = true; break; }
    }
  }
  clearViewA(bm);
  return hit;
}

export function bitmapRangeCardinality(bm: BitmapData, start: number, end: number): number {
  if (!(start < end && end > 0 && start < UINT32_RANGE) || bm.len === 0) return 0;
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e) return 0;

  const last = e - 1;
  const firstHi = s >>> 16;
  const lastHi = last >>> 16;
  const nc = bm.len;
  const startIdx = lowerBoundKey(bm, firstHi);
  let bmKeys = bm.keys, bmTypes = bm.types, bmCards = bm.cards, bmData = bm.data;
  if (bm.d0 !== null || bm.packed !== null) {
    bindViewA(bm);
    bmKeys = VIEW_KEYS_A; bmTypes = VIEW_TYPES_A; bmCards = VIEW_CARDS_A; bmData = VIEW_DATA_A;
  }
  let total = 0;
  for (let idx = startIdx; idx < nc; idx++) {
    const hi = bmKeys[idx];
    if (hi > lastHi) break;
    const loS = hi === firstHi ? s & 0xffff : 0;
    const loE = hi === lastHi ? last & 0xffff : 65535;
    if (loS === 0 && loE === 65535) {
      total += bmCards[idx];
    } else {
      const t = bmTypes[idx];
      if (t === TYPE_ARRAY) {
        total += arrayRangeCardinality(bmData[idx] as Uint16Array, bmCards[idx], loS, loE);
      } else if (t === TYPE_BITSET) {
        total += bitsetCountRange(bmData[idx] as Int32Array, loS, loE);
      } else {
        total += runRangeCardinality(bmData[idx] as Uint16Array, loS, loE);
      }
    }
  }
  clearViewA(bm);
  return total;
}

export function bitmapIntersects(a: BitmapData, b: BitmapData): boolean {
  const na = a.len;
  const nb = b.len;
  if (na === 0 || nb === 0) return false;
  let kaArr = a.keys, taArr = a.types, caArr = a.cards, daArr = a.data;
  if (a.d0 !== null || a.packed !== null) {
    bindViewA(a);
    kaArr = VIEW_KEYS_A; taArr = VIEW_TYPES_A; caArr = VIEW_CARDS_A; daArr = VIEW_DATA_A;
  }
  let kbArr = b.keys, tbArr = b.types, cbArr = b.cards, dbArr = b.data;
  if (b.d0 !== null || b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B; tbArr = VIEW_TYPES_B; cbArr = VIEW_CARDS_B; dbArr = VIEW_DATA_B;
  }
  let ia = 0;
  let ib = 0;
  let hit = false;
  while (ia < na && ib < nb) {
    const ka = kaArr[ia];
    const kb = kbArr[ib];
    if (ka < kb) ia++;
    else if (kb < ka) ib++;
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

export function bitmapIsEqual(a: BitmapData, b: BitmapData): boolean {
  if (a === b) return true;
  const na = a.len;
  if (na !== b.len) return false;
  if (na === 0) return true;
  if (a.size >= 0 && b.size >= 0 && a.size !== b.size) return false;
  if (na === 1) {
    const ka = a.d0 !== null ? a.k0 : a.keys[0];
    const kb = b.d0 !== null ? b.k0 : b.keys[0];
    if (ka !== kb) return false;
    const ca = a.d0 !== null ? a.c0 : a.cards[0];
    const cb = b.d0 !== null ? b.c0 : b.cards[0];
    if (ca !== cb) return false;
    return opContainerEquals(
      a.d0 !== null ? a.t0 : a.types[0],
      ca,
      a.d0 !== null ? a.d0 : a.data[0],
      b.d0 !== null ? b.t0 : b.types[0],
      cb,
      b.d0 !== null ? b.d0 : b.data[0],
    );
  }
  let kaArr = a.keys, taArr = a.types, caArr = a.cards, daArr = a.data;
  if (a.packed !== null) {
    bindViewA(a);
    kaArr = VIEW_KEYS_A; taArr = VIEW_TYPES_A; caArr = VIEW_CARDS_A; daArr = VIEW_DATA_A;
  }
  let kbArr = b.keys, tbArr = b.types, cbArr = b.cards, dbArr = b.data;
  if (b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B; tbArr = VIEW_TYPES_B; cbArr = VIEW_CARDS_B; dbArr = VIEW_DATA_B;
  }
  let eq = true;
  for (let i = 0; i < na; i++) {
    if (kaArr[i] !== kbArr[i] || caArr[i] !== cbArr[i]) { eq = false; break; }
  }
  if (eq) {
    for (let i = 0; i < na; i++) {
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

export function bitmapIsSubset(a: BitmapData, b: BitmapData): boolean {
  if (a === b) return true;
  const na = a.len;
  const nb = b.len;
  if (na > nb) return false;
  if (na === 0) return true;
  if (a.size >= 0 && b.size >= 0 && a.size > b.size) return false;
  let kaArr = a.keys, taArr = a.types, caArr = a.cards, daArr = a.data;
  if (a.d0 !== null || a.packed !== null) {
    bindViewA(a);
    kaArr = VIEW_KEYS_A; taArr = VIEW_TYPES_A; caArr = VIEW_CARDS_A; daArr = VIEW_DATA_A;
  }
  let kbArr = b.keys, tbArr = b.types, cbArr = b.cards, dbArr = b.data;
  if (b.d0 !== null || b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B; tbArr = VIEW_TYPES_B; cbArr = VIEW_CARDS_B; dbArr = VIEW_DATA_B;
  }
  let ia = 0;
  let ib = 0;
  let ok = true;
  while (ia < na) {
    if (ib >= nb) { ok = false; break; }
    const ka = kaArr[ia];
    const kb = kbArr[ib];
    if (ka < kb) { ok = false; break; }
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

export function bitmapAndCard(a: BitmapData, b: BitmapData): number {
  const na = a.len;
  const nb = b.len;
  if (na === 0 || nb === 0) return 0;
  let kaArr = a.keys, taArr = a.types, caArr = a.cards, daArr = a.data;
  if (a.d0 !== null || a.packed !== null) {
    bindViewA(a);
    kaArr = VIEW_KEYS_A; taArr = VIEW_TYPES_A; caArr = VIEW_CARDS_A; daArr = VIEW_DATA_A;
  }
  let kbArr = b.keys, tbArr = b.types, cbArr = b.cards, dbArr = b.data;
  if (b.d0 !== null || b.packed !== null) {
    bindViewB(b);
    kbArr = VIEW_KEYS_B; tbArr = VIEW_TYPES_B; cbArr = VIEW_CARDS_B; dbArr = VIEW_DATA_B;
  }
  let ia = 0;
  let ib = 0;
  let total = 0;
  while (ia < na && ib < nb) {
    const ka = kaArr[ia];
    const kb = kbArr[ib];
    if (ka < kb) ia++;
    else if (kb < ka) ib++;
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

export function bitmapOrCard(a: BitmapData, b: BitmapData): number {
  return bitmapGetSize(a) + bitmapGetSize(b) - bitmapAndCard(a, b);
}

export function bitmapAndNotCard(a: BitmapData, b: BitmapData): number {
  return bitmapGetSize(a) - bitmapAndCard(a, b);
}

export function bitmapXorCard(a: BitmapData, b: BitmapData): number {
  return bitmapGetSize(a) + bitmapGetSize(b) - 2 * bitmapAndCard(a, b);
}

export function bitmapJaccardIndex(a: BitmapData, b: BitmapData): number {
  const sa = bitmapGetSize(a);
  const sb = bitmapGetSize(b);
  if (sa === 0 && sb === 0) return Number.NaN;
  const inter = bitmapAndCard(a, b);
  return inter / (sa + sb - inter);
}

export function bitmapStatistics(bm: BitmapData, isFrozen = false): BitmapStatistics {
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
    for (let i = 0; i < nc; i++) {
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
        const end = i + 1 < nc ? bp[((i + 1) << 2) + 3] : endSentinel;
        const nRuns = (end - off) >>> 1;
        runContainers++;
        valuesInRunContainers += card;
        bytesInRunContainers += 2 + nRuns * 4;
      }
    }
  } else {
    let bmTypes = bm.types, bmCards = bm.cards, bmData = bm.data;
    if (bm.d0 !== null) {
      bindViewA(bm);
      bmTypes = VIEW_TYPES_A; bmCards = VIEW_CARDS_A; bmData = VIEW_DATA_A;
    }

    for (let i = 0; i < nc; i++) {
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
        const nRuns = (bmData[i] as Uint16Array).length >>> 1;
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
    isFrozen: Boolean(isFrozen),
  };
}

export function bitmapRangeUint32(
  bm: BitmapData,
  offset: number,
  limit: number,
  out: Uint32Array,
): number {
  const maxWrite = limit < out.length ? limit : out.length;
  if (maxWrite <= 0 || offset >= UINT32_RANGE || bm.len === 0) return 0;

  const nc = bm.len;
  let bmKeys = bm.keys, bmTypes = bm.types, bmCards = bm.cards, bmData = bm.data;
  if (bm.d0 !== null || bm.packed !== null) {
    bindViewA(bm);
    bmKeys = VIEW_KEYS_A; bmTypes = VIEW_TYPES_A; bmCards = VIEW_CARDS_A; bmData = VIEW_DATA_A;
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
  for (let ci = startCi; ci < nc && written < maxWrite; ci++) {
    const hi = bmKeys[ci] << 16;
    const t = bmTypes[ci];
    const card = bmCards[ci];
    if (t === TYPE_ARRAY) {
      const arr = bmData[ci] as Uint16Array;
      const avail = card - skip;
      const need = maxWrite - written;
      const take = avail < need ? avail : need;
      for (let j = 0; j < take; j++) {
        out[written++] = (hi | arr[skip + j]) >>> 0;
      }
      skip = 0;
    } else if (t === TYPE_RUN) {
      const runs = bmData[ci] as Uint16Array;
      const nr = runs.length >>> 1;
      for (let ri = 0; ri < nr && written < maxWrite; ri++) {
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
        for (let j = 0; j < take; j++) {
          out[written++] = (hi | (s + j)) >>> 0;
        }
      }
    } else {
      const bs = bmData[ci] as Int32Array;
      for (let w = 0; w < 2048 && written < maxWrite; w++) {
        let word = bs[w];
        if (word === 0) continue;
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
        const baseHi = hi | (w << 5);
        while (word !== 0 && written < maxWrite) {
          const lowBit = word & -word;
          out[written++] = (baseHi | (31 - Math.clz32(lowBit))) >>> 0;
          word ^= lowBit;
        }
      }
    }
  }
  clearViewA(bm);
  return written;
}

export function bitmapToUint32Array(bm: BitmapData, maxLen?: number): Uint32Array {
  const total = bitmapGetSize(bm);
  const count = maxLen === undefined || maxLen >= total ? total : maxLen <= 0 ? 0 : Math.floor(maxLen);
  const out = new Uint32Array(count);
  if (count > 0) bitmapRangeUint32(bm, 0, count, out);
  return out;
}

export function bitmapToUint32Reversed(
  bm: BitmapData,
  out: Uint32Array,
  maxLen?: number,
  skipFromEnd = 0,
): number {
  const cap = maxLen === undefined ? out.length : maxLen < out.length ? maxLen : out.length;
  if (cap <= 0 || skipFromEnd >= UINT32_RANGE || bm.len === 0) return 0;

  const nc = bm.len;
  let bmKeys = bm.keys, bmTypes = bm.types, bmCards = bm.cards, bmData = bm.data;
  if (bm.d0 !== null || bm.packed !== null) {
    bindViewA(bm);
    bmKeys = VIEW_KEYS_A; bmTypes = VIEW_TYPES_A; bmCards = VIEW_CARDS_A; bmData = VIEW_DATA_A;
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
  for (let ci = startCi; ci >= 0 && written < cap; ci--) {
    const hi = bmKeys[ci] << 16;
    const t = bmTypes[ci];
    const card = bmCards[ci];
    if (t === TYPE_ARRAY) {
      const arr = bmData[ci] as Uint16Array;
      const avail = card - skip;
      const need = cap - written;
      const take = avail < need ? avail : need;
      let idx = card - 1 - skip;
      skip = 0;
      for (let j = 0; j < take; j++) {
        out[written++] = (hi | arr[idx--]) >>> 0;
      }
    } else if (t === TYPE_RUN) {
      const runs = bmData[ci] as Uint16Array;
      const nr = runs.length >>> 1;
      for (let ri = nr - 1; ri >= 0 && written < cap; ri--) {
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
        for (let j = 0; j < take; j++) {
          out[written++] = (hi | (curVal - j)) >>> 0;
        }
      }
    } else {
      const bs = bmData[ci] as Int32Array;
      for (let w = 2047; w >= 0 && written < cap; w--) {
        let word = bs[w];
        if (word === 0) continue;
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
        const baseHi = hi | (w << 5);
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

export function bitmapCreateChunkState(bm: BitmapData, reverse = false): BitmapChunkState {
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
    wordLoaded: false,
  };
}

/**
 * O(chunk) forward & reverse chunked iterator over `BitmapData` (supports inline `d0` & `packed` with zero allocs).
 */
export function bitmapReadChunk(
  bm: BitmapData,
  state: BitmapChunkState,
  out: Uint32Array,
  reverse = false,
): number {
  if (state.done) return 0;
  const cap = out.length;
  if (cap === 0) return 0;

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
          const end = ci + 1 < numC ? packed[((ci + 1) << 2) + 3] : packed[numC << 2];
          state.type = t;
          state.hi = packed[h] << 16;
          state.off = off;
          state.cnt = t === TYPE_RUN ? (end - off) >>> 1 : packed[h + 2] + 1;
        } else {
          const t = inline ? bm.t0 : bm.types[ci];
          state.type = t;
          state.hi = (inline ? bm.k0 : bm.keys[ci]) << 16;
          state.off = 0;
          state.cnt =
            t === TYPE_RUN
              ? ((inline ? bm.d0 : bm.data[ci]) as Uint16Array).length >>> 1
              : inline
                ? bm.c0
                : bm.cards[ci];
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
      const d = packed !== null ? packed : inline ? bm.d0! : bm.data[ci];

      if (t === TYPE_ARRAY) {
        const arr = d as Uint16Array;
        const card = state.cnt;
        let idx = state.sub;
        const avail = card - idx;
        const need = cap - written;
        const take = avail < need ? avail : need;
        const base = off + idx;
        for (let j = 0; j < take; j++) {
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
        const runs = d as Uint16Array;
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
          for (let j = 0; j < take; j++) {
            out[written++] = (hi | (startVal + j)) >>> 0;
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
        const bs = d as Int32Array;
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
          const baseHi = hi | (w << 5);
          while (word !== 0 && written < cap) {
            const lowBit = word & -word;
            out[written++] = (baseHi | (31 - Math.clz32(lowBit))) >>> 0;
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
          const end = ci + 1 < numC ? packed[((ci + 1) << 2) + 3] : packed[numC << 2];
          state.type = t;
          state.hi = packed[h] << 16;
          state.off = off;
          if (t === TYPE_ARRAY) {
            const card = packed[h + 2] + 1;
            state.cnt = card;
            state.sub = card - 1;
          } else {
            const nr = (end - off) >>> 1;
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
            const nr = ((inline ? bm.d0 : bm.data[ci]) as Uint16Array).length >>> 1;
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
      const d = packed !== null ? packed : inline ? bm.d0! : bm.data[ci];

      if (t === TYPE_ARRAY) {
        const arr = d as Uint16Array;
        let idx = state.sub;
        const avail = idx + 1;
        const need = cap - written;
        const take = avail < need ? avail : need;
        for (let j = 0; j < take; j++) {
          out[written++] = (hi | arr[off + idx--]) >>> 0;
        }
        if (idx < 0) {
          state.ci--;
          state.cLoaded = false;
        } else {
          state.sub = idx;
        }
      } else if (t === TYPE_RUN) {
        const runs = d as Uint16Array;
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
          for (let j = 0; j < take; j++) {
            out[written++] = (hi | (curVal - j)) >>> 0;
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
        const bs = d as Int32Array;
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
          const baseHi = hi | (w << 5);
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

/**
 * Full internal consistency check matching CRoaring's `roaring_bitmap_internal_validate`.
 *
 * Verifies:
 * - strictly ascending container keys
 * - array containers: `1 <= card <= 4096`, strictly ascending elements
 * - bitset containers: `4097 <= card <= 65536`, exact popcount `=== card`
 * - run containers: `nRuns > 0`, non-overlapping & non-touching runs, `start + lenM1 <= 65535`, exact sum `=== card`
 * - total cardinality matches `bm.size` (when cached)
 */
function validateContainer(type: number, card: number, data: ContainerData): boolean {
  if (type === TYPE_ARRAY) {
    if (card < 1 || card > MAX_ARRAY_CARD) return false;
    const arr = data as Uint16Array;
    if (arr.length < card) return false;
    let prev = arr[0];
    for (let j = 1; j < card; j++) {
      const v = arr[j];
      if (v <= prev) return false;
      prev = v;
    }
    return true;
  }
  if (type === TYPE_BITSET) {
    if (card <= MAX_ARRAY_CARD || card > 65536) return false;
    const bs = data as Int32Array;
    if (bs.length !== BITSET_WORDS) return false;
    return bitsetPopcnt(bs) === card;
  }
  if (type === TYPE_RUN) {
    if (card < 1 || card > 65536) return false;
    const runs = data as Uint16Array;
    const rlen = runs.length;
    if (rlen < 2 || (rlen & 1) !== 0) return false;
    const nRuns = rlen >>> 1;
    let sumCard = 0;
    let prevEnd = -2;
    for (let r = 0; r < nRuns; r++) {
      const s = runs[r << 1];
      const lm1 = runs[(r << 1) + 1];
      const e = s + lm1;
      if (e > 65535) return false;
      if (r > 0 && s <= prevEnd + 1) return false;
      prevEnd = e;
      sumCard += lm1 + 1;
    }
    return sumCard === card;
  }
  return false;
}

export function bitmapValidate(bm: BitmapData): boolean {
  const nc = bm.len;
  if (nc === 0) {
    return bm.size <= 0;
  }
  if (bm.d0 !== null) {
    if (nc !== 1) return false;
    if (bm.size >= 0 && bm.size !== bm.c0) return false;
    return validateContainer(bm.t0, bm.c0, bm.d0);
  }
  const bp = bm.packed;
  if (bp !== null) {
    if (nc < 2) return false;
    let prevKey = -1;
    let totalCard = 0;
    for (let i = 0; i < nc; i++) {
      const h = i << 2;
      const key = bp[h];
      if (key <= prevKey) return false;
      prevKey = key;
      const t = bp[h + 1];
      const card = bp[h + 2] + 1;
      const off = bp[h + 3];
      const end = i + 1 < nc ? bp[((i + 1) << 2) + 3] : bp[nc << 2];
      totalCard += card;
      if (t === TYPE_ARRAY) {
        if (card < 1 || card > MAX_ARRAY_CARD || end - off !== card) return false;
        let prev = bp[off];
        for (let p = off + 1; p < end; p++) {
          const v = bp[p];
          if (v <= prev) return false;
          prev = v;
        }
      } else if (t === TYPE_RUN) {
        const span = end - off;
        if (span < 2 || (span & 1) !== 0) return false;
        let sumCard = 0;
        let prevEnd = -2;
        for (let p = off; p < end; p += 2) {
          const s = bp[p];
          const lm1 = bp[p + 1];
          const e = s + lm1;
          if (e > 65535) return false;
          if (p > off && s <= prevEnd + 1) return false;
          prevEnd = e;
          sumCard += lm1 + 1;
        }
        if (sumCard !== card) return false;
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
  for (let i = 0; i < nc; i++) {
    const key = keys[i];
    if (key <= prevKey) return false;
    prevKey = key;
    const card = cards[i];
    totalCard += card;
    if (!validateContainer(types[i], card, data[i])) return false;
  }
  return bm.size < 0 || totalCard === bm.size;
}
