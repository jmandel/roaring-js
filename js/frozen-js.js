"use strict";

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
} = require("./portable-js");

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
  validateFrozenPortable,
  validateFrozenCroaring,
};
