"use strict";

/**
 * Deterministic seeded PRNG using SplitMix32 + xoshiro128**.
 * Zero external dependencies. Supports integer or string seeds and deterministic forking.
 */

function hashSeed(seed) {
  if (typeof seed === "number" && Number.isFinite(seed)) {
    return seed >>> 0;
  }
  const str = String(seed);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function splitmix32(state) {
  let a = state >>> 0;
  return function next() {
    a = (a + 0x9e3779b9) >>> 0;
    let t = a ^ (a >>> 16);
    t = Math.imul(t, 0x21f0aaad);
    t = t ^ (t >>> 15);
    t = Math.imul(t, 0x735a2d97);
    t = t ^ (t >>> 15);
    return t >>> 0;
  };
}

function rotl(x, k) {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

class PRNG {
  constructor(seed) {
    this.seed = seed;
    const sm = splitmix32(hashSeed(seed));
    this.s0 = sm();
    this.s1 = sm();
    this.s2 = sm();
    this.s3 = sm();
    if ((this.s0 | this.s1 | this.s2 | this.s3) === 0) {
      this.s0 = 0x12345678;
    }
  }

  /** Returns an unsigned 32-bit integer in [0, 2^32 - 1]. */
  nextU32() {
    const result = Math.imul(rotl(Math.imul(this.s1, 5) >>> 0, 7), 9) >>> 0;
    const t = (this.s1 << 9) >>> 0;

    this.s2 ^= this.s0;
    this.s3 ^= this.s1;
    this.s1 ^= this.s2;
    this.s0 ^= this.s3;

    this.s2 ^= t;
    this.s3 = rotl(this.s3, 11);

    return result;
  }

  /** Returns a float in [0, 1). */
  nextFloat() {
    return this.nextU32() / 0x100000000;
  }

  /** Returns an integer in [min, max] inclusive. */
  int(min, max) {
    if (max <= min) return min;
    const span = max - min + 1;
    if (span <= 0x100000000) {
      return min + Math.floor(this.nextFloat() * span);
    }
    // Support ranges up to 2^32 + 1 safely
    const hi = this.nextU32();
    const lo = this.nextU32();
    const frac = (hi * 0x100000000 + lo) / (0x100000000 * 0x100000000);
    return min + Math.floor(frac * span);
  }

  /** Returns true with probability p. */
  chance(p) {
    return this.nextFloat() < p;
  }

  /** Picks a random element from a non-empty array. */
  pick(arr) {
    return arr[this.int(0, arr.length - 1)];
  }

  /** Picks an item from [{ weight, value }, ...]. */
  weightedPick(items) {
    let total = 0;
    for (let i = 0; i < items.length; i++) total += items[i].weight;
    let r = this.nextFloat() * total;
    for (let i = 0; i < items.length; i++) {
      r -= items[i].weight;
      if (r < 0) return items[i].value;
    }
    return items[items.length - 1].value;
  }

  /** Shuffles an array in place and returns it. */
  shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  /** Derives a deterministic child PRNG without perturbing parent sequence much. */
  fork(label) {
    const mixed = (this.nextU32() ^ hashSeed(label)) >>> 0;
    return new PRNG(mixed);
  }
}

module.exports = { PRNG, hashSeed };
