'use strict';

// Deterministic Mulberry32 PRNG (zero dependencies, bit-exact across platforms).
function makeRng(seed) {
  let s = seed >>> 0;
  return function nextUint32() {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

// Generate `count` unique sorted uint16 values in [0, 65535] that stay sparse/scattered
// (never forming long contiguous runs, so containers with >4096 stay bitset and <=4096 stay array).
function generateScatteredLo(count, rng, stride, jitter) {
  const seen = new Uint8Array(65536);
  const out = new Uint16Array(count);
  let filled = 0;
  let cursor = rng() % Math.max(1, stride);
  while (filled < count) {
    const lo = (cursor + (jitter > 0 ? rng() % jitter : 0)) & 0xFFFF;
    if (!seen[lo]) {
      seen[lo] = 1;
      out[filled++] = lo;
    }
    cursor = (cursor + stride) & 0xFFFF;
    if (cursor < stride) {
      cursor = (cursor + 1 + (rng() % 3)) & 0xFFFF;
    }
  }
  out.sort();
  return out;
}

// Generate `numRuns` disjoint contiguous runs of `runLen` values inside a 16-bit container.
function generateRunLo(numRuns, runLen, rng) {
  const total = numRuns * runLen;
  const out = new Uint16Array(total);
  const slot = Math.floor(65536 / numRuns);
  if (runLen >= slot - 2) {
    throw new Error(`runLen ${runLen} too large for ${numRuns} runs in 65536`);
  }
  let idx = 0;
  for (let r = 0; r < numRuns; r++) {
    const maxOffset = Math.max(1, slot - runLen - 2);
    const start = r * slot + (rng() % maxOffset);
    for (let k = 0; k < runLen; k++) {
      out[idx++] = start + k;
    }
  }
  return out;
}

function appendContainer(chunks, hiKey, loArray) {
  const hi = (hiKey & 0xFFFF) << 16;
  const arr = new Uint32Array(loArray.length);
  for (let i = 0; i < loArray.length; i++) {
    arr[i] = (hi | loArray[i]) >>> 0;
  }
  chunks.push(arr);
}

function concatUint32(chunks) {
  let total = 0;
  for (let i = 0; i < chunks.length; i++) total += chunks[i].length;
  const out = new Uint32Array(total);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    out.set(chunks[i], offset);
    offset += chunks[i].length;
  }
  return out;
}

function buildBitmapFromChunks(RoaringBitmap32, chunks, optimize = true) {
  const bm = new RoaringBitmap32();
  for (let i = 0; i < chunks.length; i++) {
    bm.addMany(chunks[i]);
  }
  if (optimize) bm.runOptimize();
  return bm;
}

// 1) Large realistic mixed pair: 532,000 members (~377 KiB portable) x 248,000 members.
// Includes bitset, array, and run containers, with values spanning past 2^24 (hiKey >= 256).
function generateLargeMixedSpec() {
  const rngA = makeRng(0x532000A1);
  const rngB = makeRng(0x248000B2);

  const chunksA = [];
  const chunksB = [];

  // Bitset containers for A: 42 containers x 10,400 = 436,800 values (~344,064 B)
  // High keys span 0..714 (including many > 256 so values > 2^24)
  const bitsetKeysA = [];
  const bitsetLoA = [];
  for (let i = 0; i < 42; i++) {
    const hi = i * 17;
    bitsetKeysA.push(hi);
    const lo = generateScatteredLo(10400, rngA, 6, 4);
    bitsetLoA.push(lo);
    appendContainer(chunksA, hi, lo);
  }

  // Run containers for A: 15 containers x 5,000 = 75,000 values (~630 B)
  // High keys 1000..1182 (all > 2^24)
  const runKeysA = [];
  for (let i = 0; i < 15; i++) {
    const hi = 1000 + i * 13;
    runKeysA.push(hi);
    appendContainer(chunksA, hi, generateRunLo(10, 500, rngA));
  }

  // Array containers for A: 17 containers totaling 20,200 values (~40,400 B)
  // 16 x 1,188 + 1 x 1,192 = 20,200. Total A = 436,800 + 75,000 + 20,200 = 532,000 exact.
  // Total portable serialized size ~= 344,064 + 630 + 40,400 + ~1,000 header = ~386 KB (~377 KiB).
  const arrayKeysA = [];
  for (let i = 0; i < 17; i++) {
    const hi = 2000 + i * 29;
    arrayKeysA.push(hi);
    const cnt = i === 16 ? 1192 : 1188;
    appendContainer(chunksA, hi, generateScatteredLo(cnt, rngA, 53, 25));
  }

  // Now B (248,000 exact members) with realistic overlap across all container types:
  // - 28 shared bitset keys with A (5,200 values each = 145,600): first 20 draw ~4,500 from A + ~700 new
  //   (so intersection stays bitset >4096), remaining 8 are independent scattered (so intersection converts to array).
  // - Plus 6 unique bitset keys (7,000 each = 42,000) -> 187,600
  for (let i = 0; i < 28; i++) {
    const hi = bitsetKeysA[i];
    if (i < 20) {
      const src = bitsetLoA[i];
      const seen = new Uint8Array(65536);
      const out = new Uint16Array(5200);
      let idx = 0;
      for (let k = 0; k < 4500; k++) {
        const v = src[Math.floor((k * src.length) / 4500)];
        seen[v] = 1;
        out[idx++] = v;
      }
      let cursor = rngB() & 0xFFFF;
      while (idx < 5200) {
        if (!seen[cursor]) {
          seen[cursor] = 1;
          out[idx++] = cursor;
        }
        cursor = (cursor + 13 + (rngB() % 7)) & 0xFFFF;
      }
      out.sort();
      appendContainer(chunksB, hi, out);
    } else {
      appendContainer(chunksB, hi, generateScatteredLo(5200, rngB, 11, 6));
    }
  }
  for (let i = 0; i < 6; i++) {
    const hi = 4 + i * 17; // disjoint from bitsetKeysA
    appendContainer(chunksB, hi, generateScatteredLo(7000, rngB, 9, 5));
  }

  // - 10 shared run keys with A (3,000 values each = 30,000) + 4 unique run keys (3,000 each = 12,000) -> 42,000
  for (let i = 0; i < 10; i++) {
    const hi = runKeysA[i];
    appendContainer(chunksB, hi, generateRunLo(6, 500, rngB));
  }
  for (let i = 0; i < 4; i++) {
    const hi = 1005 + i * 13;
    appendContainer(chunksB, hi, generateRunLo(6, 500, rngB));
  }

  // - 12 shared array keys with A (1,000 values each = 12,000) + 6 unique array keys (1,066/1,070 = 6,400) -> 18,400
  // Total B = 187,600 + 42,000 + 18,400 = 248,000 exact.
  for (let i = 0; i < 12; i++) {
    const hi = arrayKeysA[i];
    appendContainer(chunksB, hi, generateScatteredLo(1000, rngB, 61, 30));
  }
  for (let i = 0; i < 6; i++) {
    const hi = 2010 + i * 29;
    const cnt = i === 5 ? 1070 : 1066;
    appendContainer(chunksB, hi, generateScatteredLo(cnt, rngB, 59, 25));
  }

  return { chunksA, chunksB };
}

// 2) Pure-array pair: 160 containers each (120 shared), 1,250 vs 1,000 elements/container (all strictly <= 4096).
function generatePureArraySpec() {
  const rngA = makeRng(0xA11A0001);
  const rngB = makeRng(0xA11A0002);
  const chunksA = [];
  const chunksB = [];

  for (let i = 0; i < 160; i++) {
    const hi = i * 7;
    appendContainer(chunksA, hi, generateScatteredLo(1250, rngA, 51, 20));
  }
  for (let i = 0; i < 160; i++) {
    const hi = (i < 120 ? i : i + 80) * 7;
    appendContainer(chunksB, hi, generateScatteredLo(1000, rngB, 63, 25));
  }
  return { chunksA, chunksB };
}

// 3) Pure-bitset pair: 25 containers each (20 shared), 20,000 vs 16,000 scattered elements/container
// (~500k x ~400k; expected intersection ~4,880/container > 4,096 so results stay bitset containers).
function generatePureBitsetSpec() {
  const rngA = makeRng(0xB1750001);
  const rngB = makeRng(0xB1750002);
  const chunksA = [];
  const chunksB = [];

  for (let i = 0; i < 25; i++) {
    const hi = i * 11;
    appendContainer(chunksA, hi, generateScatteredLo(20000, rngA, 3, 2));
  }
  for (let i = 0; i < 25; i++) {
    const hi = (i < 20 ? i : i + 10) * 11;
    appendContainer(chunksB, hi, generateScatteredLo(16000, rngB, 4, 2));
  }
  return { chunksA, chunksB };
}

// 4) Pure-run pair: 40 containers each (32 shared), 12x1000 vs 8x1000 contiguous runs/container.
function generatePureRunSpec() {
  const rngA = makeRng(0x10000001);
  const rngB = makeRng(0x10000002);
  const chunksA = [];
  const chunksB = [];

  for (let i = 0; i < 40; i++) {
    const hi = i * 19;
    appendContainer(chunksA, hi, generateRunLo(12, 1000, rngA));
  }
  for (let i = 0; i < 40; i++) {
    const hi = (i < 32 ? i : i + 20) * 19;
    appendContainer(chunksB, hi, generateRunLo(8, 1000, rngB));
  }
  return { chunksA, chunksB };
}

// 5) Unsorted 100,000 unique uint32 IDs (plain Array + Uint32Array), including values > 2^24.
function generateUnsorted100k() {
  const rng = makeRng(0x100000C5);
  const count = 100000;
  const u32 = new Uint32Array(count);
  // Generate 100k strictly increasing unique values spanning 0..120,000,000, then Fisher-Yates shuffle.
  let val = 17;
  for (let i = 0; i < count; i++) {
    val = (val + 1 + (rng() % 2399)) >>> 0;
    u32[i] = val;
  }
  for (let i = count - 1; i > 0; i--) {
    const j = rng() % (i + 1);
    const tmp = u32[i];
    u32[i] = u32[j];
    u32[j] = tmp;
  }
  const jsArray = Array.from(u32);
  return { u32, jsArray };
}

// 6) Smaller serialization targets: ~10 KB and ~1 KB portable.
function generateSmallSerializationSpecs() {
  const rng = makeRng(0x5E120001);

  // ~10 KB: 1 bitset container (8,192 B) + 2 array containers (~1,000 values = 2,000 B) + 1 run container (~40 B) ~= 10.2 KB
  const chunks10kb = [];
  appendContainer(chunks10kb, 3, generateScatteredLo(10000, rng, 6, 4));
  appendContainer(chunks10kb, 270, generateScatteredLo(500, rng, 127, 40));
  appendContainer(chunks10kb, 512, generateScatteredLo(500, rng, 127, 40));
  appendContainer(chunks10kb, 777, generateRunLo(5, 800, rng));

  // ~1 KB: 6 array containers totaling ~480 values (~960 B + ~60 B header ~= 1,020 B)
  const chunks1kb = [];
  for (let i = 0; i < 6; i++) {
    appendContainer(chunks1kb, 10 + i * 60, generateScatteredLo(80, rng, 797, 200));
  }

  return { chunks10kb, chunks1kb };
}

// 7) Many-way union datasets: 10, 50, and 200 bitmaps of mixed sizes and container types.
function generateOrManySpecs(count, seed) {
  const rng = makeRng(seed);
  const list = [];
  const keySpan = Math.min(45, Math.max(8, Math.floor(count * 0.6)));
  for (let b = 0; b < count; b++) {
    const chunks = [];
    // Tiered sizes so unions realistically mix small, medium, and larger bitmaps with shared keys
    const tier = b % 10;
    const baseKeyOffset = (b * 3) % keySpan;
    if (tier === 0) {
      // Larger bitmap: 3 bitset containers + 1 run + 2 array (~30k values)
      for (let c = 0; c < 3; c++) {
        appendContainer(chunks, (baseKeyOffset + c * 5) % keySpan, generateScatteredLo(8000, rng, 8, 4));
      }
      appendContainer(chunks, 100 + (b % Math.min(12, Math.max(4, count))), generateRunLo(4, 1000, rng));
      appendContainer(chunks, 200 + (b % Math.min(16, Math.max(5, count))), generateScatteredLo(1000, rng, 61, 20));
      appendContainer(chunks, 220 + (b % Math.min(16, Math.max(5, count))), generateScatteredLo(1000, rng, 61, 20));
    } else if (tier < 4) {
      // Medium bitmap: 1 bitset + 1 run + 1 array (~6.8k values)
      appendContainer(chunks, baseKeyOffset, generateScatteredLo(5000, rng, 12, 6));
      appendContainer(chunks, 100 + (b % Math.min(12, Math.max(4, count))), generateRunLo(2, 600, rng));
      appendContainer(chunks, 200 + (b % Math.min(16, Math.max(5, count))), generateScatteredLo(600, rng, 101, 30));
    } else {
      // Small bitmap: 3 sparse array containers (~450-900 values)
      for (let c = 0; c < 3; c++) {
        appendContainer(chunks, (baseKeyOffset + c * 7) % keySpan, generateScatteredLo(150 + (b % 150), rng, 203, 50));
      }
    }
    list.push(chunks);
  }
  return list;
}

// 8) Point query inputs derived deterministically from largeA.
function generatePointQueries(largeA, count = 1024) {
  const rng = makeRng(0x90170001);
  const size = largeA.size;

  // Select ranks spanning [0, size - 1], heavily exercising > 2^24 as well as lower range.
  const selectRanks = new Uint32Array(count);
  const hasHits = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    const r = Math.floor((i * (size - 1)) / (count - 1));
    selectRanks[i] = r;
    hasHits[i] = largeA.select(r);
  }
  // Shuffle query order so CPU branch predictor / container cursor can't trivially cache sequential access
  for (let i = count - 1; i > 0; i--) {
    const j = rng() % (i + 1);
    let tmp = selectRanks[i];
    selectRanks[i] = selectRanks[j];
    selectRanks[j] = tmp;
    tmp = hasHits[i];
    hasHits[i] = hasHits[j];
    hasHits[j] = tmp;
  }

  // Misses: half inside existing high keys (guaranteed absent), half in non-existent high keys
  const hasMisses = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    let candidate;
    if (i % 2 === 0) {
      // Pick near a real hit and probe until absent
      candidate = (hasHits[i] + 1) >>> 0;
      while (largeA.has(candidate)) {
        candidate = (candidate + 1) >>> 0;
      }
    } else {
      // High key 5000+ is completely absent from largeA
      candidate = (((5000 + (i % 500)) << 16) | (rng() & 0xFFFF)) >>> 0;
    }
    hasMisses[i] = candidate;
  }

  // Rank queries: interleaved hits and misses
  const rankQueries = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    rankQueries[i] = i % 2 === 0 ? hasHits[i] : hasMisses[i];
  }

  return { hasHits, hasMisses, rankQueries, selectRanks };
}

function buildAllDatasets(target) {
  const { RoaringBitmap32, capabilities, ensureBufferAligned } = target;

  const largeSpec = generateLargeMixedSpec();
  const largeA = buildBitmapFromChunks(RoaringBitmap32, largeSpec.chunksA, true);
  const largeB = buildBitmapFromChunks(RoaringBitmap32, largeSpec.chunksB, true);
  const largeAFlatValues = concatUint32(largeSpec.chunksA);

  const pureArraySpec = generatePureArraySpec();
  const pureArrayA = buildBitmapFromChunks(RoaringBitmap32, pureArraySpec.chunksA, true);
  const pureArrayB = buildBitmapFromChunks(RoaringBitmap32, pureArraySpec.chunksB, true);

  const pureBitsetSpec = generatePureBitsetSpec();
  const pureBitsetA = buildBitmapFromChunks(RoaringBitmap32, pureBitsetSpec.chunksA, true);
  const pureBitsetB = buildBitmapFromChunks(RoaringBitmap32, pureBitsetSpec.chunksB, true);

  const pureRunSpec = generatePureRunSpec();
  const pureRunA = buildBitmapFromChunks(RoaringBitmap32, pureRunSpec.chunksA, true);
  const pureRunB = buildBitmapFromChunks(RoaringBitmap32, pureRunSpec.chunksB, true);

  const unsorted100k = generateUnsorted100k();

  const smallSer = generateSmallSerializationSpecs();
  const bm10kb = buildBitmapFromChunks(RoaringBitmap32, smallSer.chunks10kb, true);
  const bm1kb = buildBitmapFromChunks(RoaringBitmap32, smallSer.chunks1kb, true);

  const ser377kbPortable = largeA.serialize(true);
  const ser10kbPortable = bm10kb.serialize(true);
  const ser1kbPortable = bm1kb.serialize(true);

  const ser377kbCroaring = capabilities.croaring ? largeA.serialize('croaring') : null;
  let ser377kbFrozenAligned = null;
  if (capabilities.frozenViewCroaring) {
    const ser377kbFrozen = largeA.serialize('unsafe_frozen_croaring');
    ser377kbFrozenAligned = ensureBufferAligned ? ensureBufferAligned(ser377kbFrozen) : ser377kbFrozen;
  }

  const orMany10 = generateOrManySpecs(10, 0x01000010).map((c) => buildBitmapFromChunks(RoaringBitmap32, c, true));
  const orMany50 = generateOrManySpecs(50, 0x05000050).map((c) => buildBitmapFromChunks(RoaringBitmap32, c, true));
  const orMany200 = generateOrManySpecs(200, 0x20000200).map((c) => buildBitmapFromChunks(RoaringBitmap32, c, true));

  const pointQueries = generatePointQueries(largeA, 1024);

  return {
    largeA,
    largeB,
    largeAFlatValues,
    pureArrayA,
    pureArrayB,
    pureBitsetA,
    pureBitsetB,
    pureRunA,
    pureRunB,
    unsorted100k,
    bm10kb,
    bm1kb,
    ser377kbPortable,
    ser10kbPortable,
    ser1kbPortable,
    ser377kbCroaring,
    ser377kbFrozenAligned,
    orMany10,
    orMany50,
    orMany200,
    pointQueries,
  };
}

// Lightweight dataset builder for bench/memory.js (avoids building unused pure/orMany200 sets).
function buildMemoryDatasets(target) {
  const { RoaringBitmap32 } = target;
  const largeSpec = generateLargeMixedSpec();
  const largeA = buildBitmapFromChunks(RoaringBitmap32, largeSpec.chunksA, true);
  const largeB = buildBitmapFromChunks(RoaringBitmap32, largeSpec.chunksB, true);

  const serLargeA = largeA.serialize(true);
  const serLargeB = largeB.serialize(true);

  // 16 terminology-style filter bitmaps (serialized portable buffers + resident copies)
  const filterSpecs = generateOrManySpecs(16, 0xF117E120);
  const filterBitmaps = filterSpecs.map((c) => buildBitmapFromChunks(RoaringBitmap32, c, true));
  const filterBuffers = filterBitmaps.map((bm) => bm.serialize(true));

  // Sample probe values for point checks during request loop
  const probes = new Uint32Array(32);
  for (let i = 0; i < 32; i++) {
    probes[i] = largeA.select(Math.floor((i * (largeA.size - 1)) / 31));
  }

  return {
    largeA,
    largeB,
    serLargeA,
    serLargeB,
    filterBitmaps,
    filterBuffers,
    probes,
  };
}

module.exports = {
  makeRng,
  buildAllDatasets,
  buildMemoryDatasets,
};
