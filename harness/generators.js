"use strict";

/**
 * Deterministic generators covering the full 32-bit unsigned integer space
 * and all Roaring container types (empty, array, bitset, run, full, mixed)
 * plus exact container conversion boundaries (4095/4096/4097).
 */

const UINT32_MAX = 0xffffffff;
const UINT32_SPAN = 0x100000000;

const BOUNDARY_VALUES = Object.freeze([
  0,
  1,
  2,
  10,
  20,
  30,
  40,
  4095,
  4096,
  4097,
  65534,
  65535,
  65536,
  65537,
  131071,
  131072,
  16777214, // 2^24 - 2
  16777215, // 2^24 - 1
  16777216, // 2^24
  16777217, // 2^24 + 1
  2147483646, // 2^31 - 2
  2147483647, // 2^31 - 1
  2147483648, // 2^31
  2147483649, // 2^31 + 1
  4294901759, // 0xFFFEFFFF
  4294901760, // 0xFFFF0000
  4294967293, // 2^32 - 3
  4294967294, // 2^32 - 2
  4294967295, // 2^32 - 1
]);

/** High-16-bit chunk keys used to exercise low, mid, 2^24, 2^31, and max chunks. */
const INTERESTING_CHUNKS = Object.freeze([
  0,
  1,
  2,
  3,
  255, // near 2^24 - 1
  256, // 2^24
  32767, // near 2^31 - 1
  32768, // 2^31
  65534, // 0xFFFE
  65535, // 0xFFFF (max chunk)
]);

/**
 * Build a bitmap from a declarative spec so both reference and candidate
 * execute the exact same construction sequence and we can print a repro snippet.
 */
function applySpec(RoaringBitmap32, spec) {
  const b = new RoaringBitmap32();
  for (const op of spec.ops) {
    if (op.type === "addMany") {
      b.addMany(op.values);
    } else if (op.type === "addRange") {
      b.addRange(op.start, op.end);
    } else if (op.type === "removeRange") {
      b.removeRange(op.start, op.end);
    } else if (op.type === "runOptimize") {
      b.runOptimize();
    } else if (op.type === "removeRunCompression") {
      b.removeRunCompression();
    }
  }
  return b;
}

function formatValuesCompact(values) {
  const arr = Array.from(values);
  if (arr.length <= 24) {
    return `[${arr.join(", ")}]`;
  }
  // Detect arithmetic progression: arr[i] === a + i * d
  const a = arr[0];
  const d = arr[1] - arr[0];
  let isArith = true;
  for (let i = 2; i < arr.length; i++) {
    if (arr[i] - arr[i - 1] !== d) {
      isArith = false;
      break;
    }
  }
  if (isArith) {
    return `Uint32Array.from({ length: ${arr.length} }, (_, i) => (${a} + i * ${d}) >>> 0)`;
  }
  // Detect wrapped low-16-bit stride within a single chunk
  const hi = (arr[0] >>> 16) * 65536;
  const lo0 = arr[0] & 0xffff;
  const step = ((arr[1] & 0xffff) - lo0 + 65536) & 0xffff;
  let isWrappedStride = true;
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] !== ((hi + ((lo0 + i * step) & 0xffff)) >>> 0)) {
      isWrappedStride = false;
      break;
    }
  }
  if (isWrappedStride) {
    return `Uint32Array.from({ length: ${arr.length} }, (_, i) => (${hi} + ((${lo0} + i * ${step}) & 0xffff)) >>> 0)`;
  }
  return `new Uint32Array([${arr.join(", ")}])`;
}

function specToCode(spec, varName) {
  const lines = [`const ${varName} = new RoaringBitmap32();`];
  for (const op of spec.ops) {
    if (op.type === "addMany") {
      lines.push(`${varName}.addMany(${formatValuesCompact(op.values)});`);
    } else if (op.type === "addRange") {
      lines.push(`${varName}.addRange(${op.start}, ${op.end});`);
    } else if (op.type === "removeRange") {
      lines.push(`${varName}.removeRange(${op.start}, ${op.end});`);
    } else if (op.type === "runOptimize") {
      lines.push(`${varName}.runOptimize();`);
    } else if (op.type === "removeRunCompression") {
      lines.push(`${varName}.removeRunCompression();`);
    }
  }
  return lines.join("\n");
}

/**
 * Returns the full catalog of deterministic container-archetype specs.
 * Used by unit, formats, frozen, iterators suites.
 */
function getStandardArchetypes() {
  const archetypes = [];

  // 1. Empty
  archetypes.push({ name: "empty", ops: [] });

  // 2. Singleton zero & singleton max u32
  archetypes.push({ name: "singleton_zero", ops: [{ type: "addMany", values: [0] }] });
  archetypes.push({ name: "singleton_max_u32", ops: [{ type: "addMany", values: [UINT32_MAX] }] });

  // 3. Sparse array container (small)
  archetypes.push({
    name: "sparse_array_small",
    ops: [{ type: "addMany", values: [1, 5, 10, 42, 100, 1000, 65535] }],
  });

  // 4. High 32-bit boundary values across chunks
  archetypes.push({
    name: "high_32bit_boundaries",
    ops: [{ type: "addMany", values: Array.from(BOUNDARY_VALUES) }],
  });

  // 5. Near-threshold array container: exactly 4095 and 4096 non-contiguous elements
  const arr4095 = new Uint32Array(4095);
  for (let i = 0; i < 4095; i++) arr4095[i] = i * 2;
  archetypes.push({
    name: "array_4095_boundary",
    ops: [{ type: "addMany", values: arr4095 }],
  });

  const arr4096 = new Uint32Array(4096);
  for (let i = 0; i < 4096; i++) arr4096[i] = i * 2;
  archetypes.push({
    name: "array_4096_boundary",
    ops: [{ type: "addMany", values: arr4096 }],
  });

  // 6. Just above threshold -> bitset container (4097 non-contiguous elements)
  const bitset4097 = new Uint32Array(4097);
  for (let i = 0; i < 4097; i++) bitset4097[i] = i * 2;
  archetypes.push({
    name: "bitset_4097_boundary",
    ops: [{ type: "addMany", values: bitset4097 }],
  });

  // 7. Dense bitset container across two chunks (including high chunk 0xFFFF)
  const denseVals = [];
  for (let i = 0; i < 12000; i += 2) denseVals.push(i);
  for (let i = 0; i < 10000; i += 2) denseVals.push(0xffff0000 + i);
  archetypes.push({
    name: "dense_bitset_multi_chunk",
    ops: [{ type: "addMany", values: Uint32Array.from(denseVals) }],
  });

  // 8. Single run container (run-optimized)
  archetypes.push({
    name: "single_run_optimized",
    ops: [
      { type: "addRange", start: 1000, end: 20000 },
      { type: "runOptimize" },
    ],
  });

  // 9. Multi-run container (run-optimized)
  archetypes.push({
    name: "multi_run_optimized",
    ops: [
      { type: "addRange", start: 10, end: 500 },
      { type: "addRange", start: 1000, end: 3000 },
      { type: "addRange", start: 5000, end: 5005 },
      { type: "addRange", start: 60000, end: 65536 },
      { type: "runOptimize" },
    ],
  });

  // 10. Full 65536-element container (optimized & unoptimized)
  archetypes.push({
    name: "full_container_run",
    ops: [
      { type: "addRange", start: 65536, end: 131072 },
      { type: "runOptimize" },
    ],
  });
  archetypes.push({
    name: "full_container_bitset",
    ops: [
      { type: "addRange", start: 65536, end: 131072 },
      { type: "removeRunCompression" },
    ],
  });

  // 11. Full high-end container ending at 2^32 - 1
  archetypes.push({
    name: "full_max_chunk_run",
    ops: [
      { type: "addRange", start: 0xffff0000, end: UINT32_SPAN },
      { type: "runOptimize" },
    ],
  });

  // 12. Mixed multi-container: array + bitset + multi-run + full + high-u32 array
  const mixedBitset = [];
  for (let i = 0; i < 10000; i += 2) mixedBitset.push(65536 + i);
  archetypes.push({
    name: "mixed_all_container_types",
    ops: [
      // chunk 0: sparse array
      { type: "addMany", values: [0, 3, 7, 15, 65535] },
      // chunk 1: dense bitset (5000 even numbers)
      { type: "addMany", values: Uint32Array.from(mixedBitset) },
      // chunk 256 (2^24): multi-run
      { type: "addRange", start: 256 * 65536 + 100, end: 256 * 65536 + 2500 },
      { type: "addRange", start: 256 * 65536 + 5000, end: 256 * 65536 + 12000 },
      // chunk 32768 (2^31): full container
      { type: "addRange", start: 32768 * 65536, end: 32769 * 65536 },
      // chunk 65535 (0xFFFF): high sparse array
      { type: "addMany", values: [0xffff0000, 0xffff1234, UINT32_MAX - 1, UINT32_MAX] },
      { type: "runOptimize" },
    ],
  });

  return archetypes;
}

/**
 * Generate a randomized bitmap spec exercising various container archetypes.
 */
function generateRandomSpec(rng, opts = {}) {
  const chunkPool = opts.chunks || INTERESTING_CHUNKS;
  const kind = rng.weightedPick([
    { weight: 10, value: "empty" },
    { weight: 22, value: "sparse" },
    { weight: 15, value: "boundary_4096" },
    { weight: 16, value: "dense_bitset" },
    { weight: 16, value: "runs" },
    { weight: 8, value: "full_chunk" },
    { weight: 13, value: "mixed" },
  ]);

  const ops = [];
  const pickChunk = () => (rng.chance(0.85) ? rng.pick(chunkPool) : rng.int(0, 65535));

  if (kind === "empty") {
    return { name: "rand_empty", ops };
  }

  if (kind === "sparse") {
    const count = rng.int(1, 80);
    const vals = new Uint32Array(count);
    const numChunks = rng.int(1, 3);
    const chunks = Array.from({ length: numChunks }, pickChunk);
    for (let i = 0; i < count; i++) {
      if (rng.chance(0.2)) {
        vals[i] = rng.pick(BOUNDARY_VALUES);
      } else {
        const hi = rng.pick(chunks);
        const lo = rng.chance(0.15) ? rng.pick([0, 1, 4095, 4096, 65534, 65535]) : rng.int(0, 65535);
        vals[i] = (hi * 65536 + lo) >>> 0;
      }
    }
    ops.push({ type: "addMany", values: vals });
  } else if (kind === "boundary_4096") {
    const hi = pickChunk();
    const count = rng.pick([4094, 4095, 4096, 4097, 4098]);
    const step = rng.pick([2, 3, 5]);
    const vals = new Uint32Array(count);
    for (let i = 0; i < count; i++) {
      vals[i] = (hi * 65536 + ((i * step) & 0xffff)) >>> 0;
    }
    ops.push({ type: "addMany", values: vals });
  } else if (kind === "dense_bitset") {
    const hi = pickChunk();
    const count = rng.int(4200, 9000);
    const stride = rng.pick([2, 3, 4, 5]);
    const startLo = rng.int(0, 1000);
    const vals = new Uint32Array(count);
    for (let i = 0; i < count; i++) {
      vals[i] = (hi * 65536 + ((startLo + i * stride) & 0xffff)) >>> 0;
    }
    ops.push({ type: "addMany", values: vals });
  } else if (kind === "runs") {
    const numRuns = rng.int(1, 6);
    const hi = pickChunk();
    for (let i = 0; i < numRuns; i++) {
      const lo = rng.int(0, 64000);
      const len = rng.int(5, Math.min(8000, 65536 - lo));
      ops.push({ type: "addRange", start: hi * 65536 + lo, end: hi * 65536 + lo + len });
    }
    if (rng.chance(0.75)) ops.push({ type: "runOptimize" });
  } else if (kind === "full_chunk") {
    const hi = pickChunk();
    ops.push({ type: "addRange", start: hi * 65536, end: (hi + 1) * 65536 });
    if (rng.chance(0.5)) {
      ops.push({ type: "runOptimize" });
    } else {
      ops.push({ type: "removeRunCompression" });
    }
  } else {
    // mixed
    const c1 = pickChunk();
    const c2 = pickChunk();
    const c3 = pickChunk();
    // sparse in c1
    const sp = [];
    for (let i = 0; i < rng.int(3, 30); i++) sp.push((c1 * 65536 + rng.int(0, 65535)) >>> 0);
    ops.push({ type: "addMany", values: Uint32Array.from(sp) });
    // dense in c2
    const dn = [];
    for (let i = 0; i < 4500; i++) dn.push((c2 * 65536 + ((i * 2) & 0xffff)) >>> 0);
    ops.push({ type: "addMany", values: Uint32Array.from(dn) });
    // run in c3
    const lo = rng.int(0, 50000);
    ops.push({ type: "addRange", start: c3 * 65536 + lo, end: c3 * 65536 + lo + rng.int(100, 10000) });
    if (rng.chance(0.6)) ops.push({ type: "runOptimize" });
  }

  return { name: `rand_${kind}`, ops };
}

/**
 * Picks a u32 value biased toward interesting boundaries and active chunks.
 */
function pickRandomU32(rng, activeChunks = INTERESTING_CHUNKS) {
  const mode = rng.nextFloat();
  if (mode < 0.25) {
    return rng.pick(BOUNDARY_VALUES);
  }
  if (mode < 0.8) {
    const hi = rng.pick(activeChunks);
    const lo = rng.chance(0.2) ? rng.pick([0, 1, 2, 4095, 4096, 4097, 65534, 65535]) : rng.int(0, 65535);
    return (hi * 65536 + lo) >>> 0;
  }
  return rng.nextU32();
}

/**
 * Picks a bounded range [start, end) suitable for mutators (addRange/removeRange/flipRange)
 * without accidentally flipping hundreds of millions of bits.
 */
function pickBoundedRange(rng, activeChunks = INTERESTING_CHUNKS, maxLen = 70000) {
  const mode = rng.nextFloat();
  if (mode < 0.1) {
    // Degenerate or empty range
    const s = pickRandomU32(rng, activeChunks);
    if (rng.chance(0.5)) return [s, s];
    return [s, Math.max(0, s - rng.int(1, 100))];
  }
  if (mode < 0.25) {
    // High-end boundary range reaching UINT32_SPAN (2^32)
    const len = rng.int(1, 5000);
    return [UINT32_SPAN - len, UINT32_SPAN];
  }
  if (mode < 0.45) {
    // Cross-chunk boundary range
    const hi = rng.pick(activeChunks);
    const boundary = hi * 65536;
    const start = Math.max(0, boundary - rng.int(0, 2000));
    const end = Math.min(UINT32_SPAN, boundary + rng.int(1, 5000));
    return [start, end];
  }
  const hi = rng.pick(activeChunks);
  const lo = rng.int(0, 65535);
  const start = hi * 65536 + lo;
  const len = rng.weightedPick([
    { weight: 40, value: rng.int(1, 64) },
    { weight: 30, value: rng.int(65, 5000) },
    { weight: 20, value: rng.int(5001, 20000) },
    { weight: 10, value: rng.int(20001, maxLen) },
  ]);
  const end = Math.min(UINT32_SPAN, start + len);
  return [start, end];
}

module.exports = {
  UINT32_MAX,
  UINT32_SPAN,
  BOUNDARY_VALUES,
  INTERESTING_CHUNKS,
  applySpec,
  specToCode,
  getStandardArchetypes,
  generateRandomSpec,
  pickRandomU32,
  pickBoundedRange,
};
