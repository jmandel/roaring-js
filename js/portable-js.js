"use strict";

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
