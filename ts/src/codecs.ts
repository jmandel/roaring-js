/**
 * Exact byte-for-byte CRoaring 4.5.0 wire codecs (`portable`, `croaring`,
 * `unsafe_frozen_croaring`, `unsafe_frozen_portable`, `uint32_array`, and text formats)
 * plus zero-container-build frozen view query suites.
 *
 * Performance highlights:
 * - Single-slab aligned allocation in `deserializePortable` and `frozenCroaringToBitmapData`
 *   (ONE ArrayBuffer via `Buffer.allocUnsafeSlow` when > 4 KiB, zero zero-fill, direct memcpy)
 * - Direct bulk `Uint8Array.set` serialization on little-endian hosts
 * - Zero-container-build query & chunked iterator suites for both frozen portable and frozen croaring
 */

import {
  BITSET_BYTES,
  BITSET_WORDS,
  CROARING_SERIALIZATION_ARRAY_UINT32,
  CROARING_SERIALIZATION_CONTAINER,
  FROZEN_COOKIE,
  MAX_ARRAY_CARD,
  MAX_SERIALIZATION_ARRAY_SIZE_IN_BYTES,
  NO_OFFSET_THRESHOLD,
  SERIAL_COOKIE,
  SERIAL_COOKIE_NO_RUN,
  TYPECODE_ARRAY,
  TYPECODE_BITSET,
  TYPECODE_RUN,
  TYPE_ARRAY,
  TYPE_BITSET,
  TYPE_RUN,
  UINT32_MAX,
  UINT32_RANGE,
  EMPTY_BITMAP_DATA,
  createEmptyBitmapData,
  createPackedBitmapData,
  createSingleContainerBitmapData,
  isStrictUint32,
} from "./types.ts";
import type {
  BitmapChunkState,
  BitmapData,
  BitmapStatistics,
  ContainerData,
  FrozenCroaringMeta,
  PortableFastValidation,
  PortableHeader,
} from "./types.ts";
import {
  IS_LITTLE_ENDIAN,
  NodeBuffer,
  allocOutputBuffer,
  allocUninitArrayBuffer,
  isTextFormat,
  isValidSerializeOutputBuffer,
  toUint8Array,
  wrapOutputSlice,
} from "./formats.ts";
import type { TextFormatValue } from "./formats.ts";
import {
  bitmapFromUnsortedU32,
  bitmapGetSize,
  bitmapToUint32Array,
  bitsetPopcnt,
  createBitsetPool,
  ctz32,
  emitContainerAnd,
  flushBitsetPool,
  opContainerAndCard,
  opContainerIntersects,
  opContainerIsSubset,
  pop32,
} from "./containers.ts";

export const EMPTY_PORTABLE = new Uint8Array([0x3a, 0x30, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
export const EMPTY_FROZEN_CROARING = new Uint8Array([0xc6, 0x35, 0x00, 0x00]);

// Reusable scratch offset/runCount arrays for single-slab deserialization (up to 65536 containers)
const DESER_OFFSETS = new Uint32Array(65536);
const DESER_NRUNS = new Uint16Array(65536);

function readU16(b: Uint8Array, off: number): number {
  return b[off] | (b[off + 1] << 8);
}

function readI32(b: Uint8Array, off: number): number {
  return b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24);
}

function readU32(b: Uint8Array, off: number): number {
  return (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0;
}

function writeU16(b: Uint8Array, off: number, val: number): void {
  b[off] = val & 0xff;
  b[off + 1] = (val >>> 8) & 0xff;
}

function writeU32(b: Uint8Array, off: number, val: number): void {
  b[off] = val & 0xff;
  b[off + 1] = (val >>> 8) & 0xff;
  b[off + 2] = (val >>> 16) & 0xff;
  b[off + 3] = (val >>> 24) & 0xff;
}

function prepareSerializeOut(
  reqBytes: number,
  outBuf: unknown,
  aligned: boolean,
): { destU8: Uint8Array; result: Uint8Array } {
  if (outBuf !== undefined) {
    if (!isValidSerializeOutputBuffer(outBuf)) {
      throw new Error("RoaringBitmap32 serialization buffer argument was invalid");
    }
    if (outBuf.byteLength < reqBytes) {
      throw new Error("RoaringBitmap32 serialization buffer is too small");
    }
    return {
      destU8: toUint8Array(outBuf)!,
      result: wrapOutputSlice(outBuf, reqBytes),
    };
  }
  const result = allocOutputBuffer(reqBytes, aligned);
  return { destU8: toUint8Array(result)!, result };
}

// ============================================================================
// Portable Format Serialization & Single-Slab Aligned Deserialization
// ============================================================================

/**
 * Exact byte length of `bm` in CRoaring standard `portable` format.
 */
export function getPortableSizeInBytes(bm: BitmapData): number {
  const nc = bm.len;
  if (nc === 0) return 8;
  if (bm.d0 !== null) {
    const t = bm.t0;
    if (t === TYPE_ARRAY) return 16 + (bm.c0 << 1);
    if (t === TYPE_BITSET) return 16 + BITSET_BYTES;
    return 11 + ((bm.d0 as Uint16Array).length << 1);
  }
  if (bm.packed !== null) {
    const bp = bm.packed;
    const endSentinel = bp[nc << 2];
    let hasRun = false;
    let payloadBytes = 0;
    for (let i = 0; i < nc; i++) {
      const h = i << 2;
      if (bp[h + 1] === TYPE_ARRAY) {
        payloadBytes += (bp[h + 2] + 1) << 1;
      } else {
        hasRun = true;
        const off = bp[h + 3];
        const end = i + 1 < nc ? bp[((i + 1) << 2) + 3] : endSentinel;
        payloadBytes += 2 + ((end - off) << 1);
      }
    }
    const headerBytes = hasRun
      ? 4 + ((nc + 7) >> 3) + 4 * nc + (nc >= NO_OFFSET_THRESHOLD ? 4 * nc : 0)
      : 8 + 8 * nc;
    return headerBytes + payloadBytes;
  }
  let hasRun = false;
  let payloadBytes = 0;
  const types = bm.types;
  const cards = bm.cards;
  const data = bm.data;
  for (let i = 0; i < nc; i++) {
    const t = types[i];
    if (t === TYPE_ARRAY) {
      payloadBytes += cards[i] * 2;
    } else if (t === TYPE_BITSET) {
      payloadBytes += BITSET_BYTES;
    } else {
      hasRun = true;
      payloadBytes += 2 + (data[i] as Uint16Array).length * 2;
    }
  }
  const headerBytes = hasRun
    ? 4 + ((nc + 7) >> 3) + 4 * nc + (nc >= NO_OFFSET_THRESHOLD ? 4 * nc : 0)
    : 8 + 8 * nc;
  return headerBytes + payloadBytes;
}

function writePortableAt(bm: BitmapData, dest: Uint8Array, prefixOff: number): number {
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
      const runs = d as Uint16Array;
      const runLen = runs.length;
      const nRuns = runLen >>> 1;
      writeU16(dest, pos, nRuns);
      pos += 2;
      if (IS_LITTLE_ENDIAN && runLen > 32) {
        dest.set(new Uint8Array(runs.buffer, runs.byteOffset, runs.byteLength), pos);
        pos += runs.byteLength;
      } else {
        for (let j = 0; j < runLen; j++) {
          const v = runs[j];
          dest[pos] = v & 0xff;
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
        const arr = d as Uint16Array;
        for (let j = 0; j < card; j++) {
          const v = arr[j];
          dest[pos] = v & 0xff;
          dest[pos + 1] = v >>> 8;
          pos += 2;
        }
      }
    } else {
      if (IS_LITTLE_ENDIAN) {
        dest.set(new Uint8Array(d.buffer, d.byteOffset, BITSET_BYTES), pos);
        pos += BITSET_BYTES;
      } else {
        const bs = d as Int32Array;
        for (let w = 0; w < BITSET_WORDS; w++) {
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
    for (let i = 0; i < nc; i++) {
      if (bp[(i << 2) + 1] === TYPE_RUN) {
        hasRun = true;
        break;
      }
    }
    const hasOffsets = !hasRun || nc >= NO_OFFSET_THRESHOLD;
    const rbLen = hasRun ? (nc + 7) >> 3 : 0;
    const headerBytes = hasRun
      ? 4 + rbLen + 4 * nc + (hasOffsets ? 4 * nc : 0)
      : 8 + 8 * nc;
    let pos = prefixOff;
    if (hasRun) {
      writeU32(dest, pos, (SERIAL_COOKIE | ((nc - 1) << 16)) >>> 0);
      pos += 4;
      dest.fill(0, pos, pos + rbLen);
      for (let i = 0; i < nc; i++) {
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
    for (let i = 0; i < nc; i++) {
      const h = i << 2;
      writeU16(dest, pos, bp[h]);
      writeU16(dest, pos + 2, bp[h + 2]);
      pos += 4;
    }
    if (hasOffsets) {
      let relOff = headerBytes;
      for (let i = 0; i < nc; i++) {
        writeU32(dest, pos, relOff);
        pos += 4;
        const h = i << 2;
        if (bp[h + 1] === TYPE_ARRAY) {
          relOff += (bp[h + 2] + 1) << 1;
        } else {
          const off = bp[h + 3];
          const end = i + 1 < nc ? bp[((i + 1) << 2) + 3] : endSentinel;
          relOff += 2 + ((end - off) << 1);
        }
      }
    }
    for (let i = 0; i < nc; i++) {
      const h = i << 2;
      const off = bp[h + 3];
      const end = i + 1 < nc ? bp[((i + 1) << 2) + 3] : endSentinel;
      if (bp[h + 1] === TYPE_RUN) {
        writeU16(dest, pos, (end - off) >>> 1);
        pos += 2;
      }
      for (let j = off; j < end; j++) {
        const v = bp[j];
        dest[pos] = v & 0xff;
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
  for (let i = 0; i < nc; i++) {
    if (types[i] === TYPE_RUN) {
      hasRun = true;
      break;
    }
  }

  const hasOffsets = !hasRun || nc >= NO_OFFSET_THRESHOLD;
  const rbLen = hasRun ? (nc + 7) >> 3 : 0;
  const headerBytes = hasRun
    ? 4 + rbLen + 4 * nc + (hasOffsets ? 4 * nc : 0)
    : 8 + 8 * nc;

  let pos = prefixOff;
  if (hasRun) {
    writeU32(dest, pos, (SERIAL_COOKIE | ((nc - 1) << 16)) >>> 0);
    pos += 4;
    dest.fill(0, pos, pos + rbLen);
    for (let i = 0; i < nc; i++) {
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

  for (let i = 0; i < nc; i++) {
    writeU16(dest, pos, keys[i]);
    writeU16(dest, pos + 2, cards[i] - 1);
    pos += 4;
  }

  if (hasOffsets) {
    let relOff = headerBytes;
    for (let i = 0; i < nc; i++) {
      writeU32(dest, pos, relOff);
      pos += 4;
      const t = types[i];
      if (t === TYPE_ARRAY) relOff += cards[i] * 2;
      else if (t === TYPE_BITSET) relOff += BITSET_BYTES;
      else relOff += 2 + (data[i] as Uint16Array).length * 2;
    }
  }

  if (IS_LITTLE_ENDIAN) {
    for (let i = 0; i < nc; i++) {
      const t = types[i];
      const d = data[i];
      if (t === TYPE_ARRAY) {
        const card = cards[i];
        if (card <= 32) {
          const arr = d as Uint16Array;
          for (let j = 0; j < card; j++) {
            const v = arr[j];
            dest[pos] = v & 0xff;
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
        const runs = d as Uint16Array;
        const runLen = runs.length;
        const nRuns = runLen >>> 1;
        writeU16(dest, pos, nRuns);
        pos += 2;
        if (runLen <= 32) {
          for (let j = 0; j < runLen; j++) {
            const v = runs[j];
            dest[pos] = v & 0xff;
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
    for (let i = 0; i < nc; i++) {
      const t = types[i];
      if (t === TYPE_ARRAY) {
        const arr = data[i] as Uint16Array;
        const card = cards[i];
        for (let j = 0; j < card; j++) {
          writeU16(dest, pos, arr[j]);
          pos += 2;
        }
      } else if (t === TYPE_BITSET) {
        const bs = data[i] as Int32Array;
        for (let w = 0; w < BITSET_WORDS; w++) {
          writeU32(dest, pos, bs[w] >>> 0);
          pos += 4;
        }
      } else {
        const runs = data[i] as Uint16Array;
        const nRuns = runs.length >>> 1;
        writeU16(dest, pos, nRuns);
        pos += 2;
        for (let j = 0; j < runs.length; j++) {
          writeU16(dest, pos, runs[j]);
          pos += 2;
        }
      }
    }
  }

  return pos;
}

export function serializePortableDirect(bm: BitmapData): Uint8Array {
  const nc = bm.len;
  if (nc === 0) {
    const out = allocOutputBuffer(8, false);
    out[0] = 0x3a;
    out[1] = 0x30;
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
      out[0] = 0x3a;
      out[1] = 0x30;
      out[2] = 0;
      out[3] = 0;
      out[4] = 1;
      out[5] = 0;
      out[6] = 0;
      out[7] = 0;
      out[8] = key & 0xff;
      out[9] = key >>> 8;
      const cm1 = card - 1;
      out[10] = cm1 & 0xff;
      out[11] = cm1 >>> 8;
      out[12] = 16;
      out[13] = 0;
      out[14] = 0;
      out[15] = 0;
      if (IS_LITTLE_ENDIAN && card > 32) {
        out.set(new Uint8Array(d.buffer, d.byteOffset, card << 1), 16);
      } else {
        const arr = d as Uint16Array;
        let pos = 16;
        for (let j = 0; j < card; j++) {
          const v = arr[j];
          out[pos] = v & 0xff;
          out[pos + 1] = v >>> 8;
          pos += 2;
        }
      }
      return out;
    }
    if (t === TYPE_RUN) {
      const runs = d as Uint16Array;
      const runLen = runs.length;
      const out = allocOutputBuffer(11 + (runLen << 1), false);
      out[0] = 0x3b;
      out[1] = 0x30;
      out[2] = 0;
      out[3] = 0;
      out[4] = 1;
      out[5] = key & 0xff;
      out[6] = key >>> 8;
      const cm1 = card - 1;
      out[7] = cm1 & 0xff;
      out[8] = cm1 >>> 8;
      const nRuns = runLen >>> 1;
      out[9] = nRuns & 0xff;
      out[10] = nRuns >>> 8;
      if (IS_LITTLE_ENDIAN && runLen > 32) {
        out.set(new Uint8Array(runs.buffer, runs.byteOffset, runs.byteLength), 11);
      } else {
        let pos = 11;
        for (let j = 0; j < runLen; j++) {
          const v = runs[j];
          out[pos] = v & 0xff;
          out[pos + 1] = v >>> 8;
          pos += 2;
        }
      }
      return out;
    }
    // Single bitset container
    const out = allocOutputBuffer(16 + BITSET_BYTES, false);
    writePortableAt(bm, out, 0);
    return out;
  }
  const reqBytes = getPortableSizeInBytes(bm);
  const out = allocOutputBuffer(reqBytes, false);
  writePortableAt(bm, out, 0);
  return out;
}

export function serializePortable(bm: BitmapData, outBuf?: unknown): Uint8Array {
  if (outBuf === undefined) {
    return serializePortableDirect(bm);
  }
  const reqBytes = getPortableSizeInBytes(bm);
  const { destU8, result } = prepareSerializeOut(reqBytes, outBuf, false);
  writePortableAt(bm, destU8, 0);
  return result;
}

/**
 * Structurally validates and deserializes a CRoaring `portable` buffer into a `BitmapData`
 * using a single aligned slab `ArrayBuffer` (1 allocation for all bitsets + arrays + runs).
 *
 * Matches CRoaring's `roaring_bitmap_portable_deserialize_safe` (used by native `roaring@2.7.0`):
 * enforces all structural invariants (cookie, container count, strictly ascending keys, exact
 * offset table, payload byte bounds, array/bitset cardinality thresholds, and run container
 * validity), while skipping per-element array-ascending scans and bitset popcount recounts on
 * the hot path. Call `bitmap.validate()` on untrusted inputs for full content verification.
 *
 * Returns `null` on structurally invalid/corrupt input.
 */
export function tryDeserializePortable(u8: Uint8Array): BitmapData | null {
  const len = u8.length;
  if (len < 4) return null;
  const cookieWord = readU32(u8, 0);
  const low16 = cookieWord & 0xffff;

  let numC: number;
  let hasRun: boolean;
  let rbOff: number;
  let descOff: number;
  let hasOffsets: boolean;
  let offsetsOff: number;
  let dataStart: number;

  if (low16 === SERIAL_COOKIE_NO_RUN) {
    if (cookieWord !== SERIAL_COOKIE_NO_RUN || len < 8) return null;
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
    const rbLen = (numC + 7) >> 3;
    descOff = 4 + rbLen;
    hasOffsets = numC >= NO_OFFSET_THRESHOLD;
    offsetsOff = descOff + 4 * numC;
    dataStart = offsetsOff + (hasOffsets ? 4 * numC : 0);
  } else {
    return null;
  }

  if (numC > 65536 || dataStart > len) return null;
  if (numC === 0) return EMPTY_BITMAP_DATA;

  // Compact 1-container fast path: zero keys/types/cards/data allocations, zero slab sharing!
  if (numC === 1) {
    const key = u8[descOff] | (u8[descOff + 1] << 8);
    const card = (u8[descOff + 2] | (u8[descOff + 3] << 8)) + 1;
    if (hasOffsets && readU32(u8, offsetsOff) !== dataStart) return null;
    const isRun = hasRun && (u8[rbOff] & 1) !== 0;
    if (isRun) {
      if (dataStart + 2 > len) return null;
      const nRuns = u8[dataStart] | (u8[dataStart + 1] << 8);
      const sz = 2 + (nRuns << 2);
      if (nRuns === 0 || dataStart + sz > len) return null;
      const runs = new Uint16Array(nRuns << 1);
      if (IS_LITTLE_ENDIAN && nRuns > 16) {
        new Uint8Array(runs.buffer).set(u8.subarray(dataStart + 2, dataStart + sz));
        let sumCard = 0;
        let prevEnd = -2;
        for (let r = 0; r < nRuns; r++) {
          const s = runs[r << 1];
          const lm1 = runs[(r << 1) + 1];
          const e = s + lm1;
          if (e > 65535) return null;
          if (r > 0 && s <= prevEnd + 1) return null;
          prevEnd = e;
          sumCard += lm1 + 1;
        }
        if (sumCard !== card) return null;
      } else {
        // Single-pass direct read + structural run check (keeps tiny Uint16Array on-heap in V8!)
        let sumCard = 0;
        let prevEnd = -2;
        let p = dataStart + 2;
        for (let r = 0; r < nRuns; r++) {
          const s = u8[p] | (u8[p + 1] << 8);
          const lm1 = u8[p + 2] | (u8[p + 3] << 8);
          p += 4;
          const e = s + lm1;
          if (e > 65535) return null;
          if (r > 0 && s <= prevEnd + 1) return null;
          prevEnd = e;
          sumCard += lm1 + 1;
          runs[r << 1] = s;
          runs[(r << 1) + 1] = lm1;
        }
        if (sumCard !== card) return null;
      }
      return createSingleContainerBitmapData(key, TYPE_RUN, card, runs);
    }
    if (card <= MAX_ARRAY_CARD) {
      const sz = card << 1;
      if (dataStart + sz > len) return null;
      const arr = new Uint16Array(card);
      if (IS_LITTLE_ENDIAN && card > 32) {
        new Uint8Array(arr.buffer).set(u8.subarray(dataStart, dataStart + sz));
      } else {
        // Keeps small Uint16Array on-heap in V8 without materializing an ArrayBuffer
        let p = dataStart;
        for (let j = 0; j < card; j++) {
          arr[j] = u8[p] | (u8[p + 1] << 8);
          p += 2;
        }
      }
      return createSingleContainerBitmapData(key, TYPE_ARRAY, card, arr);
    }
    if (dataStart + BITSET_BYTES > len) return null;
    const bs = new Int32Array(allocUninitArrayBuffer(BITSET_BYTES));
    if (IS_LITTLE_ENDIAN) {
      new Uint8Array(bs.buffer).set(u8.subarray(dataStart, dataStart + BITSET_BYTES));
    } else {
      for (let w = 0; w < BITSET_WORDS; w++) bs[w] = readI32(u8, dataStart + (w << 2));
    }
    return createSingleContainerBitmapData(key, TYPE_BITSET, card, bs);
  }

  // Compact packed multi-container fast path for small buffers (len <= 512 => zero bitset containers).
  // Stores ALL container headers + u16 payloads in ONE single on-heap V8 Uint16Array (2 objects total
  // instead of 8-10!), dramatically cutting Serving Peak RSS & GC pause time across R1/R2/R4/R5/R8!
  if (len <= 512) {
    let totalCard = 0;
    let totalPayloadU16 = 0;
    let cur = dataStart;
    let prevKey = -1;

    // Pass 1: validate header, ascending keys, offsets, and payload byte bounds; tally exact u16 size
    for (let i = 0; i < numC; i++) {
      const dOff = descOff + (i << 2);
      const key = u8[dOff] | (u8[dOff + 1] << 8);
      if (key <= prevKey) return null;
      prevKey = key;

      const card = (u8[dOff + 2] | (u8[dOff + 3] << 8)) + 1;
      totalCard += card;

      if (hasOffsets) {
        if (readU32(u8, offsetsOff + (i << 2)) !== cur) return null;
      }

      const isRun = hasRun && ((u8[rbOff + (i >> 3)] >> (i & 7)) & 1) !== 0;
      if (isRun) {
        if (cur + 2 > len) return null;
        const nRuns = u8[cur] | (u8[cur + 1] << 8);
        const sz = 2 + (nRuns << 2);
        if (nRuns === 0 || cur + sz > len) return null;
        totalPayloadU16 += nRuns << 1;
        cur += sz;
      } else if (card <= MAX_ARRAY_CARD) {
        const sz = card << 1;
        if (cur + sz > len) return null;
        totalPayloadU16 += card;
        cur += sz;
      } else {
        // Bitset requires 8192 bytes, impossible inside len <= 512
        return null;
      }
    }

    const hdrU16 = (numC << 2) + 1;
    const totalU16 = hdrU16 + totalPayloadU16;
    const packed = new Uint16Array(totalU16);
    packed[numC << 2] = totalU16;

    let u16Pos = hdrU16;
    cur = dataStart;

    // Pass 2: populate packed headers + payloads (structural run validation, direct array copy)
    for (let i = 0; i < numC; i++) {
      const dOff = descOff + (i << 2);
      const key = u8[dOff] | (u8[dOff + 1] << 8);
      const cardM1 = u8[dOff + 2] | (u8[dOff + 3] << 8);
      const card = cardM1 + 1;
      const h = i << 2;
      packed[h] = key;
      packed[h + 2] = cardM1;
      packed[h + 3] = u16Pos;

      const isRun = hasRun && ((u8[rbOff + (i >> 3)] >> (i & 7)) & 1) !== 0;
      if (isRun) {
        packed[h + 1] = TYPE_RUN;
        const nRuns = u8[cur] | (u8[cur + 1] << 8);
        let sumCard = 0;
        let prevEnd = -2;
        let p = cur + 2;
        for (let r = 0; r < nRuns; r++) {
          const s = u8[p] | (u8[p + 1] << 8);
          const lm1 = u8[p + 2] | (u8[p + 3] << 8);
          p += 4;
          const e = s + lm1;
          if (e > 65535) return null;
          if (r > 0 && s <= prevEnd + 1) return null;
          prevEnd = e;
          sumCard += lm1 + 1;
          packed[u16Pos++] = s;
          packed[u16Pos++] = lm1;
        }
        if (sumCard !== card) return null;
        cur = p;
      } else {
        packed[h + 1] = TYPE_ARRAY;
        let p = cur;
        for (let j = 0; j < card; j++) {
          packed[u16Pos++] = u8[p] | (u8[p + 1] << 8);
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
  const data = new Array<Uint16Array | Int32Array>(numC);

  let totalCard = 0;
  let cur = dataStart;
  let prevKey = -1;
  let totalBitsetBytes = 0;
  let totalU16Bytes = 0;

  // Pass 1: validate header, keys, offsets, bounds, and tally slab sizes
  for (let i = 0; i < numC; i++) {
    const key = readU16(u8, descOff + (i << 2));
    if (key <= prevKey) return null;
    prevKey = key;
    keys[i] = key;

    const card = readU16(u8, descOff + (i << 2) + 2) + 1;
    cards[i] = card;
    totalCard += card;

    if (hasOffsets) {
      const off = readU32(u8, offsetsOff + (i << 2));
      if (off !== cur) return null;
    }

    DESER_OFFSETS[i] = cur;
    const isRun = hasRun && ((u8[rbOff + (i >> 3)] >> (i & 7)) & 1) !== 0;
    if (isRun) {
      if (cur + 2 > len) return null;
      const nRuns = readU16(u8, cur);
      const sz = 2 + (nRuns << 2);
      if (nRuns === 0 || cur + sz > len) return null;
      types[i] = TYPE_RUN;
      DESER_NRUNS[i] = nRuns;
      totalU16Bytes += nRuns << 2;
      cur += sz;
    } else if (card <= MAX_ARRAY_CARD) {
      const sz = card << 1;
      if (cur + sz > len) return null;
      types[i] = TYPE_ARRAY;
      totalU16Bytes += sz;
      cur += sz;
    } else {
      if (cur + BITSET_BYTES > len) return null;
      types[i] = TYPE_BITSET;
      totalBitsetBytes += BITSET_BYTES;
      cur += BITSET_BYTES;
    }
  }

  // Separate bitset slab vs u16 slab so small array/run containers never pin giant bitset slabs!
  const bsSlab = totalBitsetBytes > 0 ? allocUninitArrayBuffer(totalBitsetBytes) : null;
  const bsSlabU8 = bsSlab !== null ? new Uint8Array(bsSlab, 0, totalBitsetBytes) : null;
  const u16Slab = totalU16Bytes > 0 ? allocUninitArrayBuffer(totalU16Bytes) : null;
  const u16SlabU8 = u16Slab !== null ? new Uint8Array(u16Slab, 0, totalU16Bytes) : null;
  let bsPos = 0;
  let u16Pos = 0;

  if (IS_LITTLE_ENDIAN) {
    for (let i = 0; i < numC; i++) {
      const t = types[i];
      const off = DESER_OFFSETS[i];
      const card = cards[i];

      if (t === TYPE_BITSET) {
        bsSlabU8!.set(u8.subarray(off, off + BITSET_BYTES), bsPos);
        data[i] = new Int32Array(bsSlab!, bsPos, BITSET_WORDS);
        bsPos += BITSET_BYTES;
      } else if (t === TYPE_ARRAY) {
        const sz = card << 1;
        u16SlabU8!.set(u8.subarray(off, off + sz), u16Pos);
        data[i] = new Uint16Array(u16Slab!, u16Pos, card);
        u16Pos += sz;
      } else {
        const nRuns = DESER_NRUNS[i];
        const sz = nRuns << 2;
        u16SlabU8!.set(u8.subarray(off + 2, off + 2 + sz), u16Pos);
        const runs = new Uint16Array(u16Slab!, u16Pos, nRuns << 1);
        u16Pos += sz;
        // Validate non-overlapping, non-touching, in-range, exact cardinality
        let sumCard = 0;
        let prevEnd = -2;
        for (let r = 0; r < nRuns; r++) {
          const s = runs[r << 1];
          const lm1 = runs[(r << 1) + 1];
          const e = s + lm1;
          if (e > 65535) return null;
          if (r > 0 && s <= prevEnd + 1) return null;
          prevEnd = e;
          sumCard += lm1 + 1;
        }
        if (sumCard !== card) return null;
        data[i] = runs;
      }
    }
  } else {
    for (let i = 0; i < numC; i++) {
      const t = types[i];
      const off = DESER_OFFSETS[i];
      const card = cards[i];

      if (t === TYPE_BITSET) {
        const bs = new Int32Array(bsSlab!, bsPos, BITSET_WORDS);
        bsPos += BITSET_BYTES;
        for (let w = 0; w < BITSET_WORDS; w++) {
          bs[w] = readI32(u8, off + (w << 2));
        }
        data[i] = bs;
      } else if (t === TYPE_ARRAY) {
        const arr = new Uint16Array(u16Slab!, u16Pos, card);
        u16Pos += card << 1;
        for (let j = 0; j < card; j++) {
          arr[j] = readU16(u8, off + (j << 1));
        }
        data[i] = arr;
      } else {
        const nRuns = DESER_NRUNS[i];
        const runs = new Uint16Array(u16Slab!, u16Pos, nRuns << 1);
        u16Pos += nRuns << 2;
        let sumCard = 0;
        let prevEnd = -2;
        const base = off + 2;
        for (let r = 0; r < nRuns; r++) {
          const s = readU16(u8, base + (r << 2));
          const lm1 = readU16(u8, base + (r << 2) + 2);
          const e = s + lm1;
          if (e > 65535) return null;
          if (r > 0 && s <= prevEnd + 1) return null;
          prevEnd = e;
          sumCard += lm1 + 1;
          runs[r << 1] = s;
          runs[(r << 1) + 1] = lm1;
        }
        if (sumCard !== card) return null;
        data[i] = runs;
      }
    }
  }

  return { keys, types, cards, data, len: numC, size: totalCard, k0: 0, t0: 0, c0: 0, d0: null, packed: null };
}

export function deserializePortable(u8: Uint8Array): BitmapData {
  const res = tryDeserializePortable(u8);
  if (res === null) {
    throw new Error("RoaringBitmap32 deserialization - invalid portable roaring bitmap");
  }
  return res;
}

function rawBitsetPopcnt(b: Uint8Array, off: number): number {
  if (IS_LITTLE_ENDIAN && ((b.byteOffset + off) & 3) === 0) {
    return bitsetPopcnt(new Int32Array(b.buffer, b.byteOffset + off, BITSET_WORDS));
  }
  let total = 0;
  for (let w = 0; w < BITSET_WORDS; w++) {
    total += pop32(readI32(b, off + (w << 2)));
  }
  return total;
}

/**
 * Full structural + content validation of a raw `portable` roaring bitmap buffer
 * (including strictly-ascending array checks, exact bitset popcount checks, and
 * non-overlapping/non-touching run checks).
 */
export function validateFrozenPortable(b: Uint8Array): boolean {
  const hdr = portableParseHeader(b, false);
  if (hdr === null) return false;
  const numC = hdr.numContainers;
  if (numC === 0) return true;
  const len = b.length;
  let cur = hdr.dataStart;
  let prevKey = -1;

  for (let i = 0; i < numC; i++) {
    const key = readU16(b, hdr.descOff + (i << 2));
    if (key <= prevKey) return false;
    prevKey = key;
    const card = readU16(b, hdr.descOff + (i << 2) + 2) + 1;
    if (hdr.hasOffsets && readU32(b, hdr.offsetsOff + (i << 2)) !== cur) return false;

    const isRun = hdr.hasRun && ((b[hdr.rbOff + (i >> 3)] >> (i & 7)) & 1) !== 0;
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

/**
 * Full structural + content validation of a `unsafe_frozen_croaring` buffer
 * (including strictly-ascending array checks, exact bitset popcount checks, and
 * non-overlapping/non-touching run checks).
 */
export function validateFrozenCroaring(b: Uint8Array, metaIn?: FrozenCroaringMeta | null): boolean {
  const meta = metaIn ?? parseFrozenCroaringMeta(b);
  if (meta === null) return false;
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

// ============================================================================
// CRoaring (`croaring` / `false`) Codec — Byte-for-Byte Parity
// ============================================================================

export function getCroaringSizeInBytes(bm: BitmapData): number {
  const card = bitmapGetSize(bm);
  const sizeAsArray = card * 4 + 4;
  const portableSize = getPortableSizeInBytes(bm);
  if (portableSize < sizeAsArray || sizeAsArray >= MAX_SERIALIZATION_ARRAY_SIZE_IN_BYTES - 1) {
    return portableSize + 1;
  }
  return sizeAsArray + 1;
}

export function serializeCroaring(bm: BitmapData, outBuf?: unknown): Uint8Array {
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
      for (let i = 0; i < card; i++) {
        writeU32(destU8, 5 + i * 4, vals[i]);
      }
    }
  }
  return result;
}

export function tryDeserializeCroaring(u8: Uint8Array): BitmapData | null {
  if (u8.length === 0) return null;
  const tag = u8[0];
  if (tag === CROARING_SERIALIZATION_ARRAY_UINT32) {
    if (u8.length < 5) return null;
    const card = readU32(u8, 1);
    if (card * 4 + 5 !== u8.length) return null;
    if (card === 0) return EMPTY_BITMAP_DATA;
    const vals = new Uint32Array(card);
    if (IS_LITTLE_ENDIAN) {
      new Uint8Array(vals.buffer).set(u8.subarray(5));
    } else {
      for (let i = 0; i < card; i++) {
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

export function deserializeCroaring(u8: Uint8Array): BitmapData {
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

// ============================================================================
// Frozen CRoaring (`unsafe_frozen_croaring`) Codec
// ============================================================================

export function getFrozenCroaringSizeInBytes(bm: BitmapData): number {
  const nc = bm.len;
  if (nc === 0) return 4;
  if (bm.d0 !== null) {
    const t = bm.t0;
    const payload =
      t === TYPE_BITSET
        ? BITSET_BYTES
        : t === TYPE_RUN
          ? (bm.d0 as Uint16Array).length * 2
          : bm.c0 * 2;
    return payload + 9;
  }
  if (bm.packed !== null) {
    const bp = bm.packed;
    const hdrU16 = (nc << 2) + 1;
    const payloadBytes = (bp[nc << 2] - hdrU16) << 1;
    return payloadBytes + 5 * nc + 4;
  }
  let bytes = 0;
  const types = bm.types;
  const cards = bm.cards;
  const data = bm.data;
  for (let i = 0; i < nc; i++) {
    const t = types[i];
    if (t === TYPE_BITSET) bytes += BITSET_BYTES;
    else if (t === TYPE_RUN) bytes += (data[i] as Uint16Array).length * 2;
    else bytes += cards[i] * 2;
  }
  return bytes + 5 * nc + 4;
}

export function serializeFrozenCroaring(bm: BitmapData, outBuf?: unknown): Uint8Array {
  const nc = bm.len;
  if (bm.d0 !== null) {
    const t = bm.t0;
    const d = bm.d0;
    const card = bm.c0;
    const payload =
      t === TYPE_BITSET
        ? BITSET_BYTES
        : t === TYPE_RUN
          ? (d as Uint16Array).byteLength
          : card * 2;
    const { destU8, result } = prepareSerializeOut(payload + 9, outBuf, true);
    if (t === TYPE_BITSET) {
      if (IS_LITTLE_ENDIAN) {
        destU8.set(new Uint8Array(d.buffer, d.byteOffset, BITSET_BYTES), 0);
      } else {
        const bs = d as Int32Array;
        for (let w = 0; w < BITSET_WORDS; w++) writeU32(destU8, w << 2, bs[w] >>> 0);
      }
      writeU16(destU8, payload + 2, card - 1);
      destU8[payload + 4] = TYPECODE_BITSET;
    } else if (t === TYPE_RUN) {
      const runs = d as Uint16Array;
      if (IS_LITTLE_ENDIAN) {
        destU8.set(new Uint8Array(runs.buffer, runs.byteOffset, runs.byteLength), 0);
      } else {
        for (let j = 0; j < runs.length; j++) writeU16(destU8, j << 1, runs[j]);
      }
      writeU16(destU8, payload + 2, runs.length >>> 1);
      destU8[payload + 4] = TYPECODE_RUN;
    } else {
      if (IS_LITTLE_ENDIAN) {
        destU8.set(new Uint8Array(d.buffer, d.byteOffset, payload), 0);
      } else {
        const arr = d as Uint16Array;
        for (let j = 0; j < card; j++) writeU16(destU8, j << 1, arr[j]);
      }
      writeU16(destU8, payload + 2, card - 1);
      destU8[payload + 4] = TYPECODE_ARRAY;
    }
    writeU16(destU8, payload, bm.k0);
    writeU32(destU8, payload + 5, ((1 << 15) | FROZEN_COOKIE) >>> 0);
    return result;
  }
  if (bm.packed !== null) {
    const bp = bm.packed;
    const endSentinel = bp[nc << 2];
    let runZoneSize = 0;
    let arrayZoneSize = 0;
    for (let i = 0; i < nc; i++) {
      const h = i << 2;
      const off = bp[h + 3];
      const end = i + 1 < nc ? bp[((i + 1) << 2) + 3] : endSentinel;
      const byteLen = (end - off) << 1;
      if (bp[h + 1] === TYPE_RUN) runZoneSize += byteLen;
      else arrayZoneSize += byteLen;
    }
    const total = runZoneSize + arrayZoneSize + 5 * nc + 4;
    const { destU8, result } = prepareSerializeOut(total, outBuf, true);
    let runPos = 0;
    let arrPos = runZoneSize;
    const keyOff = runZoneSize + arrayZoneSize;
    const cntOff = keyOff + nc * 2;
    const tcOff = cntOff + nc * 2;
    const hdrOff = tcOff + nc;
    for (let i = 0; i < nc; i++) {
      const h = i << 2;
      writeU16(destU8, keyOff + i * 2, bp[h]);
      const off = bp[h + 3];
      const end = i + 1 < nc ? bp[((i + 1) << 2) + 3] : endSentinel;
      if (bp[h + 1] === TYPE_RUN) {
        for (let j = off; j < end; j++) {
          const v = bp[j];
          destU8[runPos] = v & 0xff;
          destU8[runPos + 1] = v >>> 8;
          runPos += 2;
        }
        writeU16(destU8, cntOff + i * 2, (end - off) >>> 1);
        destU8[tcOff + i] = TYPECODE_RUN;
      } else {
        for (let j = off; j < end; j++) {
          const v = bp[j];
          destU8[arrPos] = v & 0xff;
          destU8[arrPos + 1] = v >>> 8;
          arrPos += 2;
        }
        writeU16(destU8, cntOff + i * 2, bp[h + 2]);
        destU8[tcOff + i] = TYPECODE_ARRAY;
      }
    }
    writeU32(destU8, hdrOff, ((nc << 15) | FROZEN_COOKIE) >>> 0);
    return result;
  }
  const types = bm.types;
  const keys = bm.keys;
  const cards = bm.cards;
  const data = bm.data;

  let bitsetZoneSize = 0;
  let runZoneSize = 0;
  let arrayZoneSize = 0;

  for (let i = 0; i < nc; i++) {
    const t = types[i];
    if (t === TYPE_BITSET) bitsetZoneSize += BITSET_BYTES;
    else if (t === TYPE_RUN) runZoneSize += (data[i] as Uint16Array).length * 2;
    else arrayZoneSize += cards[i] * 2;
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

  for (let i = 0; i < nc; i++) {
    writeU16(destU8, keyOff + i * 2, keys[i]);
    const t = types[i];
    const d = data[i];
    if (t === TYPE_BITSET) {
      if (IS_LITTLE_ENDIAN) {
        destU8.set(new Uint8Array(d.buffer, d.byteOffset, BITSET_BYTES), bsPos);
      } else {
        const bs = d as Int32Array;
        for (let w = 0; w < BITSET_WORDS; w++) writeU32(destU8, bsPos + (w << 2), bs[w] >>> 0);
      }
      bsPos += BITSET_BYTES;
      writeU16(destU8, cntOff + i * 2, cards[i] - 1);
      destU8[tcOff + i] = TYPECODE_BITSET;
    } else if (t === TYPE_RUN) {
      const runs = d as Uint16Array;
      const byteLen = runs.byteLength;
      if (IS_LITTLE_ENDIAN) {
        destU8.set(new Uint8Array(runs.buffer, runs.byteOffset, byteLen), runPos);
      } else {
        for (let j = 0; j < runs.length; j++) writeU16(destU8, runPos + (j << 1), runs[j]);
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
        const arr = d as Uint16Array;
        for (let j = 0; j < card; j++) writeU16(destU8, arrPos + (j << 1), arr[j]);
      }
      arrPos += byteLen;
      writeU16(destU8, cntOff + i * 2, card - 1);
      destU8[tcOff + i] = TYPECODE_ARRAY;
    }
  }

  writeU32(destU8, hdrOff, ((nc << 15) | FROZEN_COOKIE) >>> 0);
  return result;
}

// ============================================================================
// Zero-Container-Build Portable Frozen View Reader
// ============================================================================

function getPortableContainerOffset(
  b: Uint8Array,
  idx: number,
  hasRun: boolean,
  rbOff: number,
  descOff: number,
  hasOffsets: boolean,
  offsetsOff: number,
): number {
  if (hasOffsets) {
    return readU32(b, offsetsOff + 4 * idx);
  }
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

export function portableParseHeader(b: Uint8Array, computeSize = false): PortableHeader | null {
  const len = b.length;
  if (len < 4) return null;
  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;

  let numContainers: number;
  let hasRun: boolean;
  let rbOff: number;
  let descOff: number;
  let hasOffsets: boolean;
  let offsetsOff: number;
  let dataStart: number;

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

  return { numContainers, hasRun, rbOff, descOff, hasOffsets, offsetsOff, dataStart, size };
}

/**
 * Fast O(num_containers) validation of a CRoaring portable buffer for `unsafe_frozen_portable`.
 * Checks cookie, container count, header bounds, strictly ascending keys, exact offsets,
 * non-empty run counts, and payload byte bounds WITHOUT scanning array/bitset payloads.
 */
export function validatePortableHeaderFast(b: Uint8Array): PortableFastValidation | null {
  const len = b.length;
  if (len < 4) return null;
  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;

  let numC: number;
  let hasRun: boolean;
  let rbOff: number;
  let descOff: number;
  let hasOffsets: boolean;
  let offsetsOff: number;
  let dataStart: number;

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

export function frozenPortableToBitmapData(u8: Uint8Array): BitmapData {
  return deserializePortable(u8);
}

// ============================================================================
// Shared Raw-Byte Container Query & Chunk-Iteration Primitives
// (Used by both `unsafe_frozen_portable` and `unsafe_frozen_croaring` zero-copy views)
// ============================================================================

function emptyStats(isFrozen: boolean): BitmapStatistics {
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

function makeChunkState(numC: number, reverse: boolean): BitmapChunkState {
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

function rawContainerHas(b: Uint8Array, type: number, off: number, cnt: number, lo: number): boolean {
  if (type === TYPE_RUN) {
    let l = 0;
    let r = cnt;
    while (l < r) {
      const mid = (l + r) >>> 1;
      const s = readU16(b, off + (mid << 2));
      const e = s + readU16(b, off + (mid << 2) + 2);
      if (lo < s) r = mid;
      else if (lo > e) l = mid + 1;
      else return true;
    }
    return false;
  }
  if (type === TYPE_ARRAY) {
    let l = 0;
    let r = cnt;
    while (l < r) {
      const mid = (l + r) >>> 1;
      const v = readU16(b, off + (mid << 1));
      if (v < lo) l = mid + 1;
      else if (v > lo) r = mid;
      else return true;
    }
    return false;
  }
  return ((b[off + (lo >>> 3)] >> (lo & 7)) & 1) !== 0;
}

function rawContainerMin(b: Uint8Array, type: number, off: number, hi: number): number {
  if (type === TYPE_ARRAY || type === TYPE_RUN) return (hi | readU16(b, off)) >>> 0;
  for (let w = 0; w < 2048; w++) {
    const word = readI32(b, off + (w << 2));
    if (word !== 0) return (hi | ((w << 5) + ctz32(word))) >>> 0;
  }
  return UINT32_MAX;
}

function rawContainerMax(b: Uint8Array, type: number, off: number, cnt: number, hi: number): number {
  if (type === TYPE_RUN) {
    const p = off + ((cnt - 1) << 2);
    return (hi | (readU16(b, p) + readU16(b, p + 2))) >>> 0;
  }
  if (type === TYPE_ARRAY) return (hi | readU16(b, off + ((cnt - 1) << 1))) >>> 0;
  for (let w = 2047; w >= 0; w--) {
    const word = readI32(b, off + (w << 2));
    if (word !== 0) return (hi | ((w << 5) + (31 - Math.clz32(word)))) >>> 0;
  }
  return 0;
}

function rawContainerRank(
  b: Uint8Array,
  type: number,
  off: number,
  cnt: number,
  card: number,
  lo: number,
): number {
  if (lo >= 0xffff) return card;
  if (type === TYPE_RUN) {
    let total = 0;
    for (let r = 0; r < cnt; r++) {
      const s = readU16(b, off + (r << 2));
      const e = s + readU16(b, off + (r << 2) + 2);
      if (e <= lo) total += e - s + 1;
      else if (s <= lo) {
        total += lo - s + 1;
        break;
      } else break;
    }
    return total;
  }
  if (type === TYPE_ARRAY) {
    let l = 0;
    let r = cnt;
    while (l < r) {
      const mid = (l + r) >>> 1;
      if (readU16(b, off + (mid << 1)) <= lo) l = mid + 1;
      else r = mid;
    }
    return l;
  }
  const fullWords = lo >>> 5;
  let total = 0;
  let p = off;
  for (let w = 0; w < fullWords; w++) {
    total += pop32(readI32(b, p));
    p += 4;
  }
  const mask = (-1 >>> (31 - (lo & 31))) | 0;
  return total + pop32(readI32(b, p) & mask);
}

function rawContainerSelect(
  b: Uint8Array,
  type: number,
  off: number,
  cnt: number,
  hi: number,
  rem: number,
): number | undefined {
  if (type === TYPE_RUN) {
    for (let r = 0; r < cnt; r++) {
      const s = readU16(b, off + (r << 2));
      const rlen = readU16(b, off + (r << 2) + 2) + 1;
      if (rem < rlen) return (hi | (s + rem)) >>> 0;
      rem -= rlen;
    }
    return undefined;
  }
  if (type === TYPE_ARRAY) return (hi | readU16(b, off + (rem << 1))) >>> 0;
  let p = off;
  for (let w = 0; w < 2048; w++) {
    let word = readI32(b, p);
    p += 4;
    if (word === 0) continue;
    const c = pop32(word);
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

function rawContainerHasRange(
  b: Uint8Array,
  type: number,
  off: number,
  cnt: number,
  lo0: number,
  lo1: number,
): boolean {
  if (type === TYPE_RUN) {
    let rl = 0;
    let rr = cnt;
    while (rl < rr) {
      const mid = (rl + rr) >>> 1;
      const s = readU16(b, off + (mid << 2));
      const e = s + readU16(b, off + (mid << 2) + 2);
      if (lo0 < s) rr = mid;
      else if (lo0 > e) rl = mid + 1;
      else return lo1 <= e;
    }
    return false;
  }
  if (type === TYPE_ARRAY) {
    let al = 0;
    let ar = cnt;
    while (al < ar) {
      const mid = (al + ar) >>> 1;
      const v = readU16(b, off + (mid << 1));
      if (v < lo0) al = mid + 1;
      else if (v > lo0) ar = mid;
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
  const lastMask = (-1 >>> (31 - (lo1 & 31))) | 0;
  if (wStart === wEnd) {
    const m = firstMask & lastMask;
    return (readI32(b, off + (wStart << 2)) & m) === m;
  }
  if ((readI32(b, off + (wStart << 2)) & firstMask) !== firstMask) return false;
  for (let w = wStart + 1; w < wEnd; w++) {
    if (readI32(b, off + (w << 2)) !== -1) return false;
  }
  return (readI32(b, off + (wEnd << 2)) & lastMask) === lastMask;
}

function rawContainerIntersectsRange(
  b: Uint8Array,
  type: number,
  off: number,
  cnt: number,
  lo0: number,
  lo1: number,
): boolean {
  if (type === TYPE_RUN) {
    let rl = 0;
    let rr = cnt;
    while (rl < rr) {
      const mid = (rl + rr) >>> 1;
      const rs = readU16(b, off + (mid << 2));
      const re = rs + readU16(b, off + (mid << 2) + 2);
      if (re < lo0) rl = mid + 1;
      else rr = mid;
    }
    return rl < cnt && readU16(b, off + (rl << 2)) <= lo1;
  }
  if (type === TYPE_ARRAY) {
    let al = 0;
    let ar = cnt;
    while (al < ar) {
      const mid = (al + ar) >>> 1;
      if (readU16(b, off + (mid << 1)) < lo0) al = mid + 1;
      else ar = mid;
    }
    return al < cnt && readU16(b, off + (al << 1)) <= lo1;
  }
  const wStart = lo0 >>> 5;
  const wEnd = lo1 >>> 5;
  const firstMask = -1 << (lo0 & 31);
  const lastMask = (-1 >>> (31 - (lo1 & 31))) | 0;
  if (wStart === wEnd) {
    return (readI32(b, off + (wStart << 2)) & firstMask & lastMask) !== 0;
  }
  if ((readI32(b, off + (wStart << 2)) & firstMask) !== 0) return true;
  for (let w = wStart + 1; w < wEnd; w++) {
    if (readI32(b, off + (w << 2)) !== 0) return true;
  }
  return (readI32(b, off + (wEnd << 2)) & lastMask) !== 0;
}

function rawContainerEmitFwd(
  b: Uint8Array,
  type: number,
  off: number,
  cnt: number,
  hi: number,
  skip: number,
  out: Uint32Array,
  written: number,
  maxWrite: number,
): number {
  if (type === TYPE_RUN) {
    for (let ri = 0; ri < cnt && written < maxWrite; ri++) {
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
      for (let j = 0; j < take; j++) out[written++] = (hi | (s + j)) >>> 0;
    }
    return written;
  }
  if (type === TYPE_ARRAY) {
    const avail = cnt - skip;
    const need = maxWrite - written;
    const take = avail < need ? avail : need;
    let p = off + (skip << 1);
    for (let j = 0; j < take; j++) {
      out[written++] = (hi | b[p] | (b[p + 1] << 8)) >>> 0;
      p += 2;
    }
    return written;
  }
  let p = off;
  for (let w = 0; w < 2048 && written < maxWrite; w++) {
    let word = readI32(b, p);
    p += 4;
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
  return written;
}

function rawContainerEmitRev(
  b: Uint8Array,
  type: number,
  off: number,
  cnt: number,
  hi: number,
  skip: number,
  out: Uint32Array,
  written: number,
  cap: number,
): number {
  if (type === TYPE_RUN) {
    for (let ri = cnt - 1; ri >= 0 && written < cap; ri--) {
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
      for (let j = 0; j < take; j++) out[written++] = (hi | (curVal - j)) >>> 0;
    }
    return written;
  }
  if (type === TYPE_ARRAY) {
    const avail = cnt - skip;
    const need = cap - written;
    const take = avail < need ? avail : need;
    let p = off + ((cnt - 1 - skip) << 1);
    for (let j = 0; j < take; j++) {
      out[written++] = (hi | b[p] | (b[p + 1] << 8)) >>> 0;
      p -= 2;
    }
    return written;
  }
  for (let w = 2047; w >= 0 && written < cap; w--) {
    let word = readI32(b, off + (w << 2));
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
  return written;
}

function rawReadChunkStepFwd(
  b: Uint8Array,
  state: BitmapChunkState,
  out: Uint32Array,
  written: number,
  cap: number,
): number {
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
    for (let j = 0; j < take; j++) {
      out[written++] = (hi | b[p] | (b[p + 1] << 8)) >>> 0;
      p += 2;
    }
    idx += take;
    if (idx >= card) {
      state.ci++;
      state.cLoaded = false;
    } else state.sub = idx;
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
      for (let j = 0; j < take; j++) out[written++] = (hi | (startVal + j)) >>> 0;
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
  return written;
}

function rawReadChunkStepRev(
  b: Uint8Array,
  state: BitmapChunkState,
  out: Uint32Array,
  written: number,
  cap: number,
): number {
  const hi = state.hi;
  const off = state.off;
  const t = state.type;
  if (t === TYPE_ARRAY) {
    let idx = state.sub;
    const avail = idx + 1;
    const need = cap - written;
    const take = avail < need ? avail : need;
    let p = off + (idx << 1);
    for (let j = 0; j < take; j++) {
      out[written++] = (hi | b[p] | (b[p + 1] << 8)) >>> 0;
      p -= 2;
    }
    idx -= take;
    if (idx < 0) {
      state.ci--;
      state.cLoaded = false;
    } else state.sub = idx;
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
      for (let j = 0; j < take; j++) out[written++] = (hi | (curVal - j)) >>> 0;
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
  return written;
}

// ============================================================================
// Portable Frozen View Queries
// ============================================================================

export function portableSize(b: Uint8Array): number {
  const cookieWord = readU32(b, 0);
  const low16 = cookieWord & 0xffff;
  let numC: number;
  let descOff: number;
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

function findPortableKey(b: Uint8Array, descOff: number, numC: number, hi: number): number {
  let l = 0;
  let r = numC;
  while (l < r) {
    const mid = (l + r) >>> 1;
    const k = readU16(b, descOff + (mid << 2));
    if (k < hi) l = mid + 1;
    else if (k > hi) r = mid;
    else return mid;
  }
  return -1;
}

function lowerBoundPortableKey(b: Uint8Array, descOff: number, numC: number, hi: number): number {
  let l = 0;
  let r = numC;
  while (l < r) {
    const mid = (l + r) >>> 1;
    if (readU16(b, descOff + (mid << 2)) < hi) l = mid + 1;
    else r = mid;
  }
  return l;
}

export function portableHas(b: Uint8Array, val: number): boolean {
  if (!isStrictUint32(val)) return false;
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0) return false;
  const { numContainers: numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;
  const found = findPortableKey(b, descOff, numC, val >>> 16);
  if (found < 0) return false;
  const off = getPortableContainerOffset(b, found, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
  const isRun = hasRun && ((b[rbOff + (found >> 3)] >> (found & 7)) & 1) !== 0;
  const card = readU16(b, descOff + (found << 2) + 2) + 1;
  const type = isRun ? TYPE_RUN : card <= MAX_ARRAY_CARD ? TYPE_ARRAY : TYPE_BITSET;
  return rawContainerHas(b, type, isRun ? off + 2 : off, isRun ? readU16(b, off) : card, val & 0xffff);
}

export function portableMinimum(b: Uint8Array): number {
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0) return UINT32_MAX;
  const { hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;
  const hi = readU16(b, descOff) << 16;
  const off = hasOffsets ? readU32(b, offsetsOff) : offsetsOff;
  const isRun = hasRun && (b[rbOff] & 1) !== 0;
  const card = readU16(b, descOff + 2) + 1;
  const type = isRun ? TYPE_RUN : card <= MAX_ARRAY_CARD ? TYPE_ARRAY : TYPE_BITSET;
  return rawContainerMin(b, type, isRun ? off + 2 : off, hi);
}

export function portableMaximum(b: Uint8Array): number {
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0) return 0;
  const { numContainers: numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;
  const last = numC - 1;
  const hi = readU16(b, descOff + (last << 2)) << 16;
  const card = readU16(b, descOff + (last << 2) + 2) + 1;
  const off = getPortableContainerOffset(b, last, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
  const isRun = hasRun && ((b[rbOff + (last >> 3)] >> (last & 7)) & 1) !== 0;
  const type = isRun ? TYPE_RUN : card <= MAX_ARRAY_CARD ? TYPE_ARRAY : TYPE_BITSET;
  return rawContainerMax(b, type, isRun ? off + 2 : off, isRun ? readU16(b, off) : card, hi);
}

export function portableRank(b: Uint8Array, val: number): number {
  if (!isStrictUint32(val)) return 0;
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0) return 0;
  const { numContainers: numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;
  const hi = val >>> 16;
  const lo = val & 0xffff;
  let total = 0;
  for (let i = 0; i < numC; i++) {
    const k = readU16(b, descOff + (i << 2));
    const card = readU16(b, descOff + (i << 2) + 2) + 1;
    if (k < hi) total += card;
    else if (k === hi) {
      if (lo === 0xffff) total += card;
      else {
        const off = getPortableContainerOffset(b, i, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
        const isRun = hasRun && ((b[rbOff + (i >> 3)] >> (i & 7)) & 1) !== 0;
        const type = isRun ? TYPE_RUN : card <= MAX_ARRAY_CARD ? TYPE_ARRAY : TYPE_BITSET;
        total += rawContainerRank(b, type, isRun ? off + 2 : off, isRun ? readU16(b, off) : card, card, lo);
      }
      break;
    } else break;
  }
  return total;
}

export function portableSelect(b: Uint8Array, rank: number): number | undefined {
  if (!isStrictUint32(rank)) return undefined;
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0) return undefined;
  const { numContainers: numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;
  let rem = rank;
  for (let i = 0; i < numC; i++) {
    const card = readU16(b, descOff + (i << 2) + 2) + 1;
    if (rem >= card) {
      rem -= card;
      continue;
    }
    const hi = readU16(b, descOff + (i << 2)) << 16;
    const off = getPortableContainerOffset(b, i, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
    const isRun = hasRun && ((b[rbOff + (i >> 3)] >> (i & 7)) & 1) !== 0;
    const type = isRun ? TYPE_RUN : card <= MAX_ARRAY_CARD ? TYPE_ARRAY : TYPE_BITSET;
    return rawContainerSelect(b, type, isRun ? off + 2 : off, isRun ? readU16(b, off) : card, hi, rem);
  }
  return undefined;
}

export function portableRangeUint32(
  b: Uint8Array,
  offset: number,
  limit: number,
  out: Uint32Array,
): number {
  const maxWrite = limit < out.length ? limit : out.length;
  if (maxWrite <= 0 || offset >= UINT32_RANGE) return 0;
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0) return 0;
  const { numContainers: numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;

  let startCi = 0;
  let skip = offset > 0 ? offset : 0;
  while (startCi < numC) {
    const card = readU16(b, descOff + (startCi << 2) + 2) + 1;
    if (skip >= card) {
      skip -= card;
      startCi++;
    } else break;
  }
  if (startCi >= numC) return 0;

  let written = 0;
  for (let ci = startCi; ci < numC && written < maxWrite; ci++) {
    const hi = readU16(b, descOff + (ci << 2)) << 16;
    const card = readU16(b, descOff + (ci << 2) + 2) + 1;
    const off = getPortableContainerOffset(b, ci, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
    const isRun = hasRun && ((b[rbOff + (ci >> 3)] >> (ci & 7)) & 1) !== 0;
    const type = isRun ? TYPE_RUN : card <= MAX_ARRAY_CARD ? TYPE_ARRAY : TYPE_BITSET;
    written = rawContainerEmitFwd(b, type, isRun ? off + 2 : off, isRun ? readU16(b, off) : card, hi, skip, out, written, maxWrite);
    skip = 0;
  }
  return written;
}

export function portableToUint32Reversed(
  b: Uint8Array,
  out: Uint32Array,
  maxLen?: number,
  skipFromEnd = 0,
): number {
  const cap = maxLen === undefined ? out.length : maxLen < out.length ? maxLen : out.length;
  if (cap <= 0 || skipFromEnd >= UINT32_RANGE) return 0;
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0) return 0;
  const { numContainers: numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;

  let skip = skipFromEnd > 0 ? skipFromEnd : 0;
  let startCi = numC - 1;
  while (startCi >= 0) {
    const card = readU16(b, descOff + (startCi << 2) + 2) + 1;
    if (skip >= card) {
      skip -= card;
      startCi--;
    } else break;
  }
  if (startCi < 0) return 0;

  let written = 0;
  for (let ci = startCi; ci >= 0 && written < cap; ci--) {
    const hi = readU16(b, descOff + (ci << 2)) << 16;
    const card = readU16(b, descOff + (ci << 2) + 2) + 1;
    const off = getPortableContainerOffset(b, ci, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
    const isRun = hasRun && ((b[rbOff + (ci >> 3)] >> (ci & 7)) & 1) !== 0;
    const type = isRun ? TYPE_RUN : card <= MAX_ARRAY_CARD ? TYPE_ARRAY : TYPE_BITSET;
    written = rawContainerEmitRev(b, type, isRun ? off + 2 : off, isRun ? readU16(b, off) : card, hi, skip, out, written, cap);
    skip = 0;
  }
  return written;
}

export function portableCreateChunkState(b: Uint8Array, reverse = false): BitmapChunkState {
  const hdr = portableParseHeader(b, false);
  return makeChunkState(hdr === null ? 0 : hdr.numContainers, reverse);
}

export function portableReadChunk(
  b: Uint8Array,
  state: BitmapChunkState,
  out: Uint32Array,
  reverse = false,
): number {
  if (state.done) return 0;
  const cap = out.length;
  if (cap === 0) return 0;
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
      const isRun = hasRun && ((b[rbOff + (ci >> 3)] >> (ci & 7)) & 1) !== 0;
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
    written = reverse
      ? rawReadChunkStepRev(b, state, out, written, cap)
      : rawReadChunkStepFwd(b, state, out, written, cap);
  }
  return written;
}

export function portableHasRange(b: Uint8Array, start: number, end: number): boolean {
  if (!(start >= 0 && end <= UINT32_RANGE && start < end)) return false;
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0) return false;
  const { numContainers: numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;
  const last = end - 1;
  const startHi = start >>> 16;
  const startLo = start & 0xffff;
  const endHi = last >>> 16;
  const endLo = last & 0xffff;
  const firstIdx = findPortableKey(b, descOff, numC, startHi);
  if (firstIdx < 0) return false;

  for (let hi = startHi; hi <= endHi; hi++) {
    const ci = firstIdx + (hi - startHi);
    if (ci >= numC || readU16(b, descOff + (ci << 2)) !== hi) return false;
    const card = readU16(b, descOff + (ci << 2) + 2) + 1;
    const lo0 = hi === startHi ? startLo : 0;
    const lo1 = hi === endHi ? endLo : 0xffff;
    if (lo0 === 0 && lo1 === 0xffff) {
      if (card !== 65536) return false;
    } else if (card < lo1 - lo0 + 1) {
      return false;
    } else if (card < 65536) {
      const off = getPortableContainerOffset(b, ci, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
      const isRun = hasRun && ((b[rbOff + (ci >> 3)] >> (ci & 7)) & 1) !== 0;
      const type = isRun ? TYPE_RUN : card <= MAX_ARRAY_CARD ? TYPE_ARRAY : TYPE_BITSET;
      if (!rawContainerHasRange(b, type, isRun ? off + 2 : off, isRun ? readU16(b, off) : card, lo0, lo1)) {
        return false;
      }
    }
  }
  return true;
}

export function portableRangeCardinality(b: Uint8Array, start: number, end: number): number {
  if (!(start < end && end > 0 && start < UINT32_RANGE)) return 0;
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e) return 0;
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0) return 0;
  const { numContainers: numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;
  const last = e - 1;
  const startHi = s >>> 16;
  const startLo = s & 0xffff;
  const endHi = last >>> 16;
  const endLo = last & 0xffff;

  let total = 0;
  for (let ci = lowerBoundPortableKey(b, descOff, numC, startHi); ci < numC; ci++) {
    const k = readU16(b, descOff + (ci << 2));
    if (k > endHi) break;
    const card = readU16(b, descOff + (ci << 2) + 2) + 1;
    const lo0 = k === startHi ? startLo : 0;
    const lo1 = k === endHi ? endLo : 0xffff;
    if (lo0 === 0 && lo1 === 0xffff) {
      total += card;
    } else {
      const off = getPortableContainerOffset(b, ci, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
      const isRun = hasRun && ((b[rbOff + (ci >> 3)] >> (ci & 7)) & 1) !== 0;
      const type = isRun ? TYPE_RUN : card <= MAX_ARRAY_CARD ? TYPE_ARRAY : TYPE_BITSET;
      const rOff = isRun ? off + 2 : off;
      const rCnt = isRun ? readU16(b, off) : card;
      total +=
        rawContainerRank(b, type, rOff, rCnt, card, lo1) -
        (lo0 > 0 ? rawContainerRank(b, type, rOff, rCnt, card, lo0 - 1) : 0);
    }
  }
  return total;
}

export function portableIntersectsWithRange(b: Uint8Array, start: number, end: number): boolean {
  if (!(start < end && end > 0 && start < UINT32_RANGE)) return false;
  const s = start < 0 ? 0 : start;
  const e = end > UINT32_RANGE ? UINT32_RANGE : end;
  if (s >= e) return false;
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0) return false;
  const { numContainers: numC, hasRun, rbOff, descOff, hasOffsets, offsetsOff } = hdr;
  const last = e - 1;
  const startHi = s >>> 16;
  const startLo = s & 0xffff;
  const endHi = last >>> 16;
  const endLo = last & 0xffff;

  for (let ci = lowerBoundPortableKey(b, descOff, numC, startHi); ci < numC; ci++) {
    const k = readU16(b, descOff + (ci << 2));
    if (k > endHi) break;
    if (k > startHi && k < endHi) return true;
    const lo0 = k === startHi ? startLo : 0;
    const lo1 = k === endHi ? endLo : 0xffff;
    if (lo0 === 0 && lo1 === 0xffff) return true;
    const card = readU16(b, descOff + (ci << 2) + 2) + 1;
    if (card === 65536) return true;
    const off = getPortableContainerOffset(b, ci, hasRun, rbOff, descOff, hasOffsets, offsetsOff);
    const isRun = hasRun && ((b[rbOff + (ci >> 3)] >> (ci & 7)) & 1) !== 0;
    const type = isRun ? TYPE_RUN : card <= MAX_ARRAY_CARD ? TYPE_ARRAY : TYPE_BITSET;
    if (rawContainerIntersectsRange(b, type, isRun ? off + 2 : off, isRun ? readU16(b, off) : card, lo0, lo1)) {
      return true;
    }
  }
  return false;
}

export function portableStatistics(b: Uint8Array, isFrozen = true): BitmapStatistics {
  const hdr = portableParseHeader(b, false);
  if (hdr === null || hdr.numContainers === 0) return emptyStats(isFrozen);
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

  for (let i = 0; i < numC; i++) {
    const card = readU16(b, descOff + (i << 2) + 2) + 1;
    totalSize += card;
    const isRun = hasRun && ((b[rbOff + (i >> 3)] >> (i & 7)) & 1) !== 0;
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
    isFrozen: Boolean(isFrozen),
  };
}

// ============================================================================
// Zero-Container-Build `unsafe_frozen_croaring` View Reader & Materializer
// ============================================================================

export function parseFrozenCroaringMeta(b: Uint8Array): FrozenCroaringMeta | null {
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
      const card = cnt + 1;
      if (card <= MAX_ARRAY_CARD) return null;
      bitsetZoneSize += BITSET_BYTES;
      nonRunCard += card;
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

export function frozenSize(b: Uint8Array, meta: FrozenCroaringMeta): number {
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

function ensureFrozenIndex(b: Uint8Array, meta: FrozenCroaringMeta): void {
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
      runCards![i] = rc;
      runPos = end;
    }
  }

  meta.offsets = offsets;
  meta.runCards = runCards;
}

/**
 * Materializes a validated `unsafe_frozen_croaring` buffer into a mutable `BitmapData`
 * using a single aligned slab `ArrayBuffer`.
 */
export function frozenCroaringToBitmapData(
  b: Uint8Array,
  metaIn?: FrozenCroaringMeta | null,
): BitmapData | null {
  const meta = metaIn ?? parseFrozenCroaringMeta(b);
  if (meta === null) return null;
  const numC = meta.numC;
  if (numC === 0) return EMPTY_BITMAP_DATA;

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
        for (let w = 0; w < BITSET_WORDS; w++) bs[w] = readI32(b, w << 2);
      }
      return createSingleContainerBitmapData(key, TYPE_BITSET, card, bs);
    }
    if (tc === TYPECODE_ARRAY) {
      const card = cnt + 1;
      const arr = new Uint16Array(card);
      if (IS_LITTLE_ENDIAN) {
        new Uint8Array(arr.buffer).set(b.subarray(0, card << 1));
      } else {
        for (let j = 0; j < card; j++) arr[j] = readU16(b, j << 1);
      }
      return createSingleContainerBitmapData(key, TYPE_ARRAY, card, arr);
    }
    const nRuns = cnt;
    const runs = new Uint16Array(nRuns << 1);
    if (IS_LITTLE_ENDIAN) {
      new Uint8Array(runs.buffer).set(b.subarray(0, nRuns << 2));
    }
    let rc = 0;
    for (let r = 0; r < nRuns; r++) {
      const s = IS_LITTLE_ENDIAN ? runs[r << 1] : readU16(b, r << 2);
      const lm1 = IS_LITTLE_ENDIAN ? runs[(r << 1) + 1] : readU16(b, (r << 2) + 2);
      if (!IS_LITTLE_ENDIAN) {
        runs[r << 1] = s;
        runs[(r << 1) + 1] = lm1;
      }
      if (s + lm1 > 65535) return null;
      rc += lm1 + 1;
    }
    return createSingleContainerBitmapData(key, TYPE_RUN, rc, runs);
  }

  const keys = new Uint16Array(numC);
  const types = new Uint8Array(numC);
  const cards = new Int32Array(numC);
  const data = new Array<Uint16Array | Int32Array>(numC);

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

  for (let i = 0; i < numC; i++) {
    keys[i] = readU16(b, meta.keysOff + i * 2);
    const tc = b[meta.typecodesOff + i];
    const cnt = readU16(b, meta.countsOff + i * 2);

    if (tc === TYPECODE_BITSET) {
      const card = cnt + 1;
      types[i] = TYPE_BITSET;
      cards[i] = card;
      totalCard += card;
      const bs = new Int32Array(bsSlab!, bsPos, BITSET_WORDS);
      if (!IS_LITTLE_ENDIAN) {
        for (let w = 0; w < BITSET_WORDS; w++) bs[w] = readI32(b, bsPos + (w << 2));
      }
      data[i] = bs;
      bsPos += BITSET_BYTES;
    } else if (tc === TYPECODE_ARRAY) {
      const card = cnt + 1;
      types[i] = TYPE_ARRAY;
      cards[i] = card;
      totalCard += card;
      const arr = new Uint16Array(u16Slab!, arrPos, card);
      if (!IS_LITTLE_ENDIAN) {
        const srcOff = bsZone + arrPos;
        for (let j = 0; j < card; j++) arr[j] = readU16(b, srcOff + (j << 1));
      }
      data[i] = arr;
      arrPos += card * 2;
    } else {
      const nRuns = cnt;
      types[i] = TYPE_RUN;
      const runs = new Uint16Array(u16Slab!, runPos, nRuns << 1);
      const srcOff = bsZone + runPos;
      let rc = 0;
      for (let r = 0; r < nRuns; r++) {
        const s = IS_LITTLE_ENDIAN ? runs[r << 1] : readU16(b, srcOff + (r << 2));
        const lm1 = IS_LITTLE_ENDIAN ? runs[(r << 1) + 1] : readU16(b, srcOff + (r << 2) + 2);
        if (!IS_LITTLE_ENDIAN) {
          runs[r << 1] = s;
          runs[(r << 1) + 1] = lm1;
        }
        if (s + lm1 > 65535) return null;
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

function getFrozenContainerCard(b: Uint8Array, meta: FrozenCroaringMeta, idx: number, tc: number): number {
  if (tc === TYPECODE_RUN) return meta.runCards![idx];
  return readU16(b, meta.countsOff + idx * 2) + 1;
}

function findFrozenKey(b: Uint8Array, meta: FrozenCroaringMeta, hi: number): number {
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

function lowerBoundFrozenKey(b: Uint8Array, meta: FrozenCroaringMeta, hi: number): number {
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

function tcToType(tc: number): number {
  return tc === TYPECODE_ARRAY ? TYPE_ARRAY : tc === TYPECODE_BITSET ? TYPE_BITSET : TYPE_RUN;
}

export function frozenHas(b: Uint8Array, meta: FrozenCroaringMeta, val: number): boolean {
  if (!isStrictUint32(val) || meta.numC === 0) return false;
  const idx = findFrozenKey(b, meta, val >>> 16);
  if (idx < 0) return false;
  ensureFrozenIndex(b, meta);
  const tc = b[meta.typecodesOff + idx];
  const cnt = readU16(b, meta.countsOff + idx * 2);
  const type = tcToType(tc);
  return rawContainerHas(b, type, meta.offsets![idx], type === TYPE_RUN ? cnt : cnt + 1, val & 0xffff);
}

export function frozenMinimum(b: Uint8Array, meta: FrozenCroaringMeta): number {
  if (meta.numC === 0) return UINT32_MAX;
  ensureFrozenIndex(b, meta);
  return rawContainerMin(b, tcToType(b[meta.typecodesOff]), meta.offsets![0], readU16(b, meta.keysOff) << 16);
}

export function frozenMaximum(b: Uint8Array, meta: FrozenCroaringMeta): number {
  const numC = meta.numC;
  if (numC === 0) return 0;
  ensureFrozenIndex(b, meta);
  const last = numC - 1;
  const type = tcToType(b[meta.typecodesOff + last]);
  const cnt = readU16(b, meta.countsOff + last * 2);
  return rawContainerMax(
    b,
    type,
    meta.offsets![last],
    type === TYPE_RUN ? cnt : cnt + 1,
    readU16(b, meta.keysOff + last * 2) << 16,
  );
}

export function frozenRank(b: Uint8Array, meta: FrozenCroaringMeta, val: number): number {
  if (!isStrictUint32(val) || meta.numC === 0) return 0;
  ensureFrozenIndex(b, meta);
  const hi = val >>> 16;
  const lo = val & 0xffff;
  const numC = meta.numC;
  let total = 0;
  for (let i = 0; i < numC; i++) {
    const k = readU16(b, meta.keysOff + i * 2);
    const tc = b[meta.typecodesOff + i];
    const card = getFrozenContainerCard(b, meta, i, tc);
    if (k < hi) total += card;
    else if (k === hi) {
      if (lo === 0xffff) total += card;
      else {
        const type = tcToType(tc);
        const cnt = readU16(b, meta.countsOff + i * 2);
        total += rawContainerRank(b, type, meta.offsets![i], type === TYPE_RUN ? cnt : card, card, lo);
      }
      break;
    } else break;
  }
  return total;
}

export function frozenSelect(b: Uint8Array, meta: FrozenCroaringMeta, rank: number): number | undefined {
  if (!isStrictUint32(rank) || meta.numC === 0) return undefined;
  ensureFrozenIndex(b, meta);
  const numC = meta.numC;
  let rem = rank;
  for (let i = 0; i < numC; i++) {
    const tc = b[meta.typecodesOff + i];
    const card = getFrozenContainerCard(b, meta, i, tc);
    if (rem >= card) {
      rem -= card;
      continue;
    }
    const type = tcToType(tc);
    const cnt = readU16(b, meta.countsOff + i * 2);
    return rawContainerSelect(
      b,
      type,
      meta.offsets![i],
      type === TYPE_RUN ? cnt : card,
      readU16(b, meta.keysOff + i * 2) << 16,
      rem,
    );
  }
  return undefined;
}

export function frozenRangeUint32(
  b: Uint8Array,
  meta: FrozenCroaringMeta,
  offset: number,
  limit: number,
  out: Uint32Array,
): number {
  const maxWrite = limit < out.length ? limit : out.length;
  if (maxWrite <= 0 || offset >= UINT32_RANGE || meta.numC === 0) return 0;
  ensureFrozenIndex(b, meta);
  const numC = meta.numC;
  const offsets = meta.offsets!;

  let startCi = 0;
  let skip = offset > 0 ? offset : 0;
  while (startCi < numC) {
    const tc = b[meta.typecodesOff + startCi];
    const card = getFrozenContainerCard(b, meta, startCi, tc);
    if (skip >= card) {
      skip -= card;
      startCi++;
    } else break;
  }
  if (startCi >= numC) return 0;

  let written = 0;
  for (let ci = startCi; ci < numC && written < maxWrite; ci++) {
    const hi = readU16(b, meta.keysOff + ci * 2) << 16;
    const type = tcToType(b[meta.typecodesOff + ci]);
    const cnt = readU16(b, meta.countsOff + ci * 2);
    written = rawContainerEmitFwd(b, type, offsets[ci], type === TYPE_RUN ? cnt : cnt + 1, hi, skip, out, written, maxWrite);
    skip = 0;
  }
  return written;
}

export function frozenToUint32Reversed(
  b: Uint8Array,
  meta: FrozenCroaringMeta,
  out: Uint32Array,
  maxLen?: number,
  skipFromEnd = 0,
): number {
  const cap = maxLen === undefined ? out.length : maxLen < out.length ? maxLen : out.length;
  if (cap <= 0 || skipFromEnd >= UINT32_RANGE || meta.numC === 0) return 0;
  ensureFrozenIndex(b, meta);
  const numC = meta.numC;
  const offsets = meta.offsets!;

  let skip = skipFromEnd > 0 ? skipFromEnd : 0;
  let startCi = numC - 1;
  while (startCi >= 0) {
    const tc = b[meta.typecodesOff + startCi];
    const card = getFrozenContainerCard(b, meta, startCi, tc);
    if (skip >= card) {
      skip -= card;
      startCi--;
    } else break;
  }
  if (startCi < 0) return 0;

  let written = 0;
  for (let ci = startCi; ci >= 0 && written < cap; ci--) {
    const hi = readU16(b, meta.keysOff + ci * 2) << 16;
    const type = tcToType(b[meta.typecodesOff + ci]);
    const cnt = readU16(b, meta.countsOff + ci * 2);
    written = rawContainerEmitRev(b, type, offsets[ci], type === TYPE_RUN ? cnt : cnt + 1, hi, skip, out, written, cap);
    skip = 0;
  }
  return written;
}

export function frozenCreateChunkState(
  b: Uint8Array,
  meta: FrozenCroaringMeta,
  reverse = false,
): BitmapChunkState {
  if (meta.numC > 0) ensureFrozenIndex(b, meta);
  return makeChunkState(meta.numC, reverse);
}

export function frozenReadChunk(
  b: Uint8Array,
  meta: FrozenCroaringMeta,
  state: BitmapChunkState,
  out: Uint32Array,
  reverse = false,
): number {
  if (state.done) return 0;
  const cap = out.length;
  if (cap === 0) return 0;
  let written = 0;
  const numC = state.numC;
  const offsets = meta.offsets!;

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
      state.sub = reverse ? (type === TYPE_BITSET ? 2047 : cnt - 1) : 0;
      state.runOff = 0;
      state.word = 0;
      state.wordLoaded = false;
      state.cLoaded = true;
    }
    written = reverse
      ? rawReadChunkStepRev(b, state, out, written, cap)
      : rawReadChunkStepFwd(b, state, out, written, cap);
  }
  return written;
}

export function frozenHasRange(
  b: Uint8Array,
  meta: FrozenCroaringMeta,
  start: number,
  end: number,
): boolean {
  if (!(start >= 0 && end <= UINT32_RANGE && start < end) || meta.numC === 0) return false;
  ensureFrozenIndex(b, meta);
  const last = end - 1;
  const startHi = start >>> 16;
  const startLo = start & 0xffff;
  const endHi = last >>> 16;
  const endLo = last & 0xffff;
  const firstIdx = findFrozenKey(b, meta, startHi);
  if (firstIdx < 0) return false;

  for (let hi = startHi; hi <= endHi; hi++) {
    const ci = firstIdx + (hi - startHi);
    if (ci >= meta.numC || readU16(b, meta.keysOff + ci * 2) !== hi) return false;
    const tc = b[meta.typecodesOff + ci];
    const card = getFrozenContainerCard(b, meta, ci, tc);
    const lo0 = hi === startHi ? startLo : 0;
    const lo1 = hi === endHi ? endLo : 0xffff;
    if (lo0 === 0 && lo1 === 0xffff) {
      if (card !== 65536) return false;
    } else if (card < lo1 - lo0 + 1) {
      return false;
    } else if (card < 65536) {
      const type = tcToType(tc);
      const cnt = readU16(b, meta.countsOff + ci * 2);
      if (!rawContainerHasRange(b, type, meta.offsets![ci], type === TYPE_RUN ? cnt : card, lo0, lo1)) {
        return false;
      }
    }
  }
  return true;
}

export function frozenRangeCardinality(
  b: Uint8Array,
  meta: FrozenCroaringMeta,
  start: number,
  end: number,
): number {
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

  let total = 0;
  for (let ci = lowerBoundFrozenKey(b, meta, startHi); ci < meta.numC; ci++) {
    const k = readU16(b, meta.keysOff + ci * 2);
    if (k > endHi) break;
    const tc = b[meta.typecodesOff + ci];
    const card = getFrozenContainerCard(b, meta, ci, tc);
    const lo0 = k === startHi ? startLo : 0;
    const lo1 = k === endHi ? endLo : 0xffff;
    if (lo0 === 0 && lo1 === 0xffff) {
      total += card;
    } else {
      const type = tcToType(tc);
      const cnt = readU16(b, meta.countsOff + ci * 2);
      const rCnt = type === TYPE_RUN ? cnt : card;
      const off = meta.offsets![ci];
      total +=
        rawContainerRank(b, type, off, rCnt, card, lo1) -
        (lo0 > 0 ? rawContainerRank(b, type, off, rCnt, card, lo0 - 1) : 0);
    }
  }
  return total;
}

export function frozenIntersectsWithRange(
  b: Uint8Array,
  meta: FrozenCroaringMeta,
  start: number,
  end: number,
): boolean {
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

  for (let ci = lowerBoundFrozenKey(b, meta, startHi); ci < meta.numC; ci++) {
    const k = readU16(b, meta.keysOff + ci * 2);
    if (k > endHi) break;
    if (k > startHi && k < endHi) return true;
    const lo0 = k === startHi ? startLo : 0;
    const lo1 = k === endHi ? endLo : 0xffff;
    if (lo0 === 0 && lo1 === 0xffff) return true;
    const tc = b[meta.typecodesOff + ci];
    const card = getFrozenContainerCard(b, meta, ci, tc);
    if (card === 65536) return true;
    const type = tcToType(tc);
    const cnt = readU16(b, meta.countsOff + ci * 2);
    if (rawContainerIntersectsRange(b, type, meta.offsets![ci], type === TYPE_RUN ? cnt : card, lo0, lo1)) {
      return true;
    }
  }
  return false;
}

export function frozenStatistics(
  b: Uint8Array,
  meta: FrozenCroaringMeta,
  isFrozen = true,
): BitmapStatistics {
  const numC = meta.numC;
  if (numC === 0) return emptyStats(isFrozen);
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

  for (let i = 0; i < numC; i++) {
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
      const card = meta.runCards![i];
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

// ============================================================================
// Zero-Materialization Frozen-View Set Operations (`and`, `andCardinality`,
// `intersects`, `isSubset`) for any mix of `BitmapData`, `unsafe_frozen_portable`,
// and `unsafe_frozen_croaring`.
// ============================================================================

const FROZEN_BS_A = new Int32Array(BITSET_WORDS);
const FROZEN_BS_A_U8 = new Uint8Array(FROZEN_BS_A.buffer);
const FROZEN_BS_B = new Int32Array(BITSET_WORDS);
const FROZEN_BS_B_U8 = new Uint8Array(FROZEN_BS_B.buffer);
const FROZEN_U16_A = new Uint16Array(65536);
const FROZEN_U16_A_U8 = new Uint8Array(FROZEN_U16_A.buffer);
const FROZEN_U16_B = new Uint16Array(65536);
const FROZEN_U16_B_U8 = new Uint8Array(FROZEN_U16_B.buffer);

interface FrozenCursor {
  kind: number; // 0 = BitmapData, 1 = portable, 2 = croaring
  numC: number;
  bm: BitmapData | null;
  buf: Uint8Array | null;
  meta: FrozenCroaringMeta | null;
  hasRun: boolean;
  rbOff: number;
  descOff: number;
  hasOffsets: boolean;
  offsetsOff: number;
  smallOffs: Uint32Array;
  cType: number;
  cCard: number;
  cData: ContainerData | null;
}

function makeFrozenCursor(): FrozenCursor {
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
    cData: null,
  };
}

const FROZEN_CUR_A = makeFrozenCursor();
const FROZEN_CUR_B = makeFrozenCursor();

function initFrozenCursor(
  cur: FrozenCursor,
  bm: BitmapData | null,
  port: Uint8Array | null,
  cro: Uint8Array | null,
  meta: FrozenCroaringMeta | null,
): number {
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
    if (meta.numC > 0) ensureFrozenIndex(cro, meta);
    return meta.numC;
  }
  if (port !== null) {
    const cookieWord = readU32(port, 0);
    const low16 = cookieWord & 0xffff;
    let numC: number;
    let hasRun: boolean;
    let rbOff: number;
    let descOff: number;
    let hasOffsets: boolean;
    let offsetsOff: number;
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
      descOff = 4 + ((numC + 7) >> 3);
      hasOffsets = numC >= NO_OFFSET_THRESHOLD;
      offsetsOff = descOff + (numC << 2);
      if (!hasOffsets && numC > 0) {
        let off = offsetsOff;
        const small = cur.smallOffs;
        for (let i = 0; i < numC; i++) {
          small[i] = off;
          const isRun = ((port[rbOff + (i >> 3)] >> (i & 7)) & 1) !== 0;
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

function releaseFrozenCursors(): void {
  FROZEN_CUR_A.bm = null;
  FROZEN_CUR_A.buf = null;
  FROZEN_CUR_A.meta = null;
  FROZEN_CUR_A.cData = null;
  FROZEN_CUR_B.bm = null;
  FROZEN_CUR_B.buf = null;
  FROZEN_CUR_B.meta = null;
  FROZEN_CUR_B.cData = null;
}

function cursorKey(cur: FrozenCursor, idx: number): number {
  const kind = cur.kind;
  if (kind === 0) {
    const bm = cur.bm!;
    if (bm.d0 !== null) return bm.k0;
    if (bm.packed !== null) return bm.packed[idx << 2];
    return bm.keys[idx];
  }
  const b = cur.buf!;
  if (kind === 1) {
    const p = cur.descOff + (idx << 2);
    return b[p] | (b[p + 1] << 8);
  }
  const p = cur.meta!.keysOff + (idx << 1);
  return b[p] | (b[p + 1] << 8);
}

function cursorCardOnly(cur: FrozenCursor, idx: number): number {
  const kind = cur.kind;
  if (kind === 0) {
    const bm = cur.bm!;
    if (bm.d0 !== null) return bm.c0;
    if (bm.packed !== null) return bm.packed[(idx << 2) + 2] + 1;
    return bm.cards[idx];
  }
  const b = cur.buf!;
  if (kind === 1) {
    const p = cur.descOff + (idx << 2) + 2;
    return (b[p] | (b[p + 1] << 8)) + 1;
  }
  const m = cur.meta!;
  const tc = b[m.typecodesOff + idx];
  if (tc === TYPECODE_RUN) return m.runCards![idx];
  const p = m.countsOff + (idx << 1);
  return (b[p] | (b[p + 1] << 8)) + 1;
}

function loadRawBitset(b: Uint8Array, off: number, slot: number): Int32Array {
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
  for (let w = 0; w < BITSET_WORDS; w++) dst[w] = readI32(b, off + (w << 2));
  return dst;
}

function loadRawArray(b: Uint8Array, off: number, card: number, slot: number): Uint16Array {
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
  for (let j = 0; j < card; j++) {
    dst[j] = b[p] | (b[p + 1] << 8);
    p += 2;
  }
  return dst;
}

function loadRawRun(b: Uint8Array, off: number, nRuns: number, slot: number): Uint16Array {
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
  for (let j = 0; j < u16Len; j++) {
    dst[j] = b[p] | (b[p + 1] << 8);
    p += 2;
  }
  return dst.subarray(0, u16Len);
}

function cursorLoadContainer(cur: FrozenCursor, idx: number, slot: number): void {
  const kind = cur.kind;
  if (kind === 0) {
    const bm = cur.bm!;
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
      const end = idx + 1 < bm.len ? bp[((idx + 1) << 2) + 3] : bp[bm.len << 2];
      cur.cData = bp.subarray(off, end);
    } else {
      cur.cType = bm.types[idx];
      cur.cCard = bm.cards[idx];
      cur.cData = bm.data[idx];
    }
    return;
  }
  const b = cur.buf!;
  if (kind === 1) {
    const p = cur.descOff + (idx << 2) + 2;
    const card = (b[p] | (b[p + 1] << 8)) + 1;
    const isRun = cur.hasRun && ((b[cur.rbOff + (idx >> 3)] >> (idx & 7)) & 1) !== 0;
    const off = cur.hasOffsets ? readU32(b, cur.offsetsOff + (idx << 2)) : cur.smallOffs[idx];
    cur.cCard = card;
    if (isRun) {
      const nRuns = b[off] | (b[off + 1] << 8);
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
  const m = cur.meta!;
  const tc = b[m.typecodesOff + idx];
  const cnt = readU16(b, m.countsOff + (idx << 1));
  const off = m.offsets![idx];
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
    cur.cCard = m.runCards![idx];
    cur.cData = loadRawRun(b, off, cnt, slot);
  }
}

export function frozenAnd(
  bmA: BitmapData | null,
  portA: Uint8Array | null,
  croA: Uint8Array | null,
  metaA: FrozenCroaringMeta | null,
  bmB: BitmapData | null,
  portB: Uint8Array | null,
  croB: Uint8Array | null,
  metaB: FrozenCroaringMeta | null,
): BitmapData {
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
      if (ka < kb) pa++;
      else if (kb < ka) pb++;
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
      emitContainerAnd(
        out,
        ka,
        FROZEN_CUR_A.cType,
        FROZEN_CUR_A.cCard,
        FROZEN_CUR_A.cData!,
        FROZEN_CUR_B.cType,
        FROZEN_CUR_B.cCard,
        FROZEN_CUR_B.cData!,
        pool,
      );
      ia++;
      ib++;
    }
  }
  flushBitsetPool(out, pool);
  releaseFrozenCursors();
  return out;
}

export function frozenAndCard(
  bmA: BitmapData | null,
  portA: Uint8Array | null,
  croA: Uint8Array | null,
  metaA: FrozenCroaringMeta | null,
  bmB: BitmapData | null,
  portB: Uint8Array | null,
  croB: Uint8Array | null,
  metaB: FrozenCroaringMeta | null,
): number {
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
        total += opContainerAndCard(
          FROZEN_CUR_A.cType,
          FROZEN_CUR_A.cCard,
          FROZEN_CUR_A.cData!,
          FROZEN_CUR_B.cType,
          FROZEN_CUR_B.cCard,
          FROZEN_CUR_B.cData!,
        );
      }
      ia++;
      ib++;
    }
  }
  releaseFrozenCursors();
  return total;
}

export function frozenIntersects(
  bmA: BitmapData | null,
  portA: Uint8Array | null,
  croA: Uint8Array | null,
  metaA: FrozenCroaringMeta | null,
  bmB: BitmapData | null,
  portB: Uint8Array | null,
  croB: Uint8Array | null,
  metaB: FrozenCroaringMeta | null,
): boolean {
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
      if (
        opContainerIntersects(
          FROZEN_CUR_A.cType,
          FROZEN_CUR_A.cCard,
          FROZEN_CUR_A.cData!,
          FROZEN_CUR_B.cType,
          FROZEN_CUR_B.cCard,
          FROZEN_CUR_B.cData!,
        )
      ) {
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

export function frozenIsSubset(
  bmA: BitmapData | null,
  portA: Uint8Array | null,
  croA: Uint8Array | null,
  metaA: FrozenCroaringMeta | null,
  bmB: BitmapData | null,
  portB: Uint8Array | null,
  croB: Uint8Array | null,
  metaB: FrozenCroaringMeta | null,
): boolean {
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
        if (
          !opContainerIsSubset(
            FROZEN_CUR_A.cType,
            FROZEN_CUR_A.cCard,
            FROZEN_CUR_A.cData!,
            FROZEN_CUR_B.cType,
            FROZEN_CUR_B.cCard,
            FROZEN_CUR_B.cData!,
          )
        ) {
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

// ============================================================================
// `uint32_array` & Text Formats (`comma/tab/newline_separated_values`, `json_array`)
// ============================================================================

export function serializeUint32Array(u32arr: Uint32Array, outBuf?: unknown): Uint8Array {
  const count = u32arr.length;
  const reqBytes = count * 4;
  const { destU8, result } = prepareSerializeOut(reqBytes, outBuf, false);

  if (count > 0) {
    if (IS_LITTLE_ENDIAN) {
      destU8.set(new Uint8Array(u32arr.buffer, u32arr.byteOffset, reqBytes), 0);
    } else {
      for (let i = 0; i < count; i++) writeU32(destU8, i * 4, u32arr[i]);
    }
  }
  return result;
}

export function deserializeUint32Array(buf: unknown): Uint32Array {
  if (buf === null || buf === undefined) return new Uint32Array(0);
  const u8 = toUint8Array(buf);
  if (u8 === null) {
    throw new Error("RoaringBitmap32 deserialization buffer argument was invalid");
  }
  const len = u8.byteLength;
  if (len === 0) return new Uint32Array(0);
  if ((len & 3) !== 0) {
    throw new Error(
      "RoaringBitmap32 deserialization - uint32_array buffer length must be a multiple of 4",
    );
  }
  const count = len >>> 2;
  const out = new Uint32Array(count);
  if (IS_LITTLE_ENDIAN) {
    new Uint8Array(out.buffer).set(u8);
  } else {
    for (let i = 0; i < count; i++) out[i] = readU32(u8, i * 4);
  }
  return out;
}

export function serializeTextFormat(u32arr: Uint32Array, format: TextFormatValue | string): string {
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
      throw new Error(`RoaringBitmap32 text serialization format "${format}" is invalid`);
  }

  const len = u32arr.length;
  if (len === 0) return emptyResult;

  const CHUNK = 8192;
  if (len <= CHUNK) {
    const parts = new Array<number>(len);
    for (let i = 0; i < len; i++) parts[i] = u32arr[i];
    return prefix + parts.join(sep) + suffix;
  }

  const chunks: string[] = [];
  const parts = new Array<number>(CHUNK);
  let offset = 0;
  while (offset < len) {
    const end = offset + CHUNK < len ? offset + CHUNK : len;
    const n = end - offset;
    for (let i = 0; i < n; i++) parts[i] = u32arr[offset + i];
    chunks.push(n === CHUNK ? parts.join(sep) : parts.slice(0, n).join(sep));
    offset = end;
  }
  return prefix + chunks.join(sep) + suffix;
}

export function deserializeTextFormat(buf: unknown, format: TextFormatValue | string): Uint32Array {
  if (!isTextFormat(format)) {
    throw new Error(`RoaringBitmap32 text deserialization format "${format}" is invalid`);
  }
  if (buf === null || buf === undefined) return new Uint32Array(0);

  let u8: Uint8Array | null;
  if (typeof buf === "string") {
    if (buf.length === 0) return new Uint32Array(0);
    if (NodeBuffer !== null) {
      u8 = NodeBuffer.from(buf, "utf8");
    } else if (typeof TextEncoder === "function") {
      u8 = new TextEncoder().encode(buf);
    } else {
      u8 = new Uint8Array(buf.length);
      for (let i = 0; i < buf.length; i++) u8[i] = buf.charCodeAt(i) & 0xff;
    }
  } else {
    u8 = toUint8Array(buf);
    if (u8 === null) {
      throw new Error("RoaringBitmap32 deserialization buffer argument was invalid");
    }
  }

  const len = u8.byteLength;
  if (len === 0) return new Uint32Array(0);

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
        if (acc > 0xffffffff) overflow = true;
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
