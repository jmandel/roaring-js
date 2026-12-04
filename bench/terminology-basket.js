#!/usr/bin/env node
'use strict';

/**
 * Synthetic Terminology Server Workload Basket
 *
 * Models the scale, container mix, and operation patterns of a clinical
 * terminology server (400k-concept polyhierarchy, 200k-concept index rebuild,
 * 32k/60k multi-key ECL orMany expansions, 32k repeated andNotInPlace,
 * ValueSet $expand + filter + pagination, $validate-code/$subsumes bursts,
 * bulk unsorted ValueSet construction, frozen-view cache serving, and mixed
 * sustained traffic with no dispose()).
 *
 * 100% synthetic deterministic data — contains zero licensed terminology data.
 *
 * Usage:
 *   node bench/terminology-basket.js --compare-all [--basket all|setup|serving] [--runs 3] [--json]
 *   node bench/terminology-basket.js --target <native|wasm|pure|path> [--basket all|setup|serving] [--json]
 */

const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { loadTarget } = require('./loader');

function makeRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0);
  };
}

function resolveEngineSpec(name) {
  const root = path.resolve(__dirname, '..');
  if (name === 'native') return { label: 'Native (roaring@2.7.0)', spec: 'native' };
  if (name === 'wasm') return { label: 'Rust-Wasm (js/index.cjs)', spec: path.join(root, 'js/index.cjs') };
  if (name === 'pure') return { label: 'Pure TS (ts/dist/index.cjs)', spec: path.join(root, 'ts/dist/index.cjs') };
  return { label: name, spec: name };
}

function parseArgs(argv) {
  const opts = {
    target: null,
    compareAll: false,
    basket: 'all',
    runs: 3,
    json: false,
    filter: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--compare-all') opts.compareAll = true;
    else if (a === '--target' && i + 1 < argv.length) opts.target = argv[++i];
    else if (a === '--basket' && i + 1 < argv.length) opts.basket = argv[++i].toLowerCase();
    else if (a === '--runs' && i + 1 < argv.length) opts.runs = Math.max(1, parseInt(argv[++i], 10) || 3);
    else if (a === '--json') opts.json = true;
    else if (a === '--filter' && i + 1 < argv.length) opts.filter = argv[++i].toLowerCase();
    else if (a === '-h' || a === '--help') {
      console.log(`Usage:
  node bench/terminology-basket.js --compare-all [--basket all|setup|serving] [--runs 3] [--filter <substr>] [--json]
  node bench/terminology-basket.js --target <native|wasm|pure|path> [--basket all|setup|serving] [--filter <substr>] [--json]`);
      process.exit(0);
    }
  }
  if (!['all', 'setup', 'serving'].includes(opts.basket)) {
    console.error(`Invalid --basket: ${opts.basket} (expected all, setup, or serving)`);
    process.exit(1);
  }
  if (!opts.compareAll && !opts.target) opts.compareAll = true;
  return opts;
}

/**
 * Build deterministic raw fixture blobs once per process (outside timed cases).
 * Uses `RoaringBitmap32` of the target to produce canonical portable/frozen blobs,
 * verifying byte-for-byte determinism across engines via checksums.
 */
function buildCorpus(target) {
  const { RoaringBitmap32: R, ensureBufferAligned } = target;
  const rng = makeRng(0x20261204);

  // Ontology universe: 400,000 concept IDs across 7 16-bit container keys (0..6)
  const UNIVERSE = 400_000;

  // Helper to build a serialized portable bitmap from ranges/values + runOptimize
  const serializeOpt = (bm) => {
    bm.runOptimize();
    return bm.serialize('portable');
  };

  // 1. Active concept set (~340,000 active out of 400,000, mostly dense runs & bitsets)
  const activeBm = new R();
  activeBm.addRange(0, UNIVERSE);
  for (let i = 0; i < 60_000; i++) {
    const id = rng() % UNIVERSE;
    activeBm.delete(id);
  }
  const activePortable = serializeOpt(activeBm);

  // 2. Stored multi-key hierarchy posting blobs (pool of 4,000 distinct postings
  //    re-sampled to 32k / 60k queries, just like a terminology DB with shared/repeated
  //    descendant closures and shared empty leaves).
  //    Mix of: tiny 1-10 elem arrays, 15-80 elem run-optimized ranges, medium 100-600 elem
  //    multi-key bitmaps across keys 0..6, and a few larger 2k-15k subtree bitmaps.
  const POSTING_POOL = 4_000;
  const postingBlobs = new Array(POSTING_POOL);
  for (let i = 0; i < POSTING_POOL; i++) {
    const b = new R();
    const kind = i % 20;
    if (kind === 0) {
      // Medium-large subtree spanning 3-6 keys (500..4,000 concepts)
      const nKeys = 3 + (rng() % 4);
      for (let k = 0; k < nKeys; k++) {
        const key = rng() % 7;
        const base = key * 65536;
        const s = rng() % 58000;
        b.addRange(base + s, Math.min(UNIVERSE, base + s + 120 + (rng() % 400)));
        for (let j = 0; j < 40; j++) {
          const v = base + (rng() % 65536);
          if (v < UNIVERSE) b.add(v);
        }
      }
    } else if (kind < 7) {
      // Run-optimized small-medium cluster spanning 1-3 keys
      const nKeys = 1 + (rng() % 3);
      for (let k = 0; k < nKeys; k++) {
        const key = rng() % 7;
        const base = key * 65536;
        const s = rng() % 64000;
        const len = 8 + (rng() % 35);
        b.addRange(base + s, Math.min(UNIVERSE, base + s + len));
      }
    } else {
      // Sparse array posting spanning 1-3 keys (4..24 concepts)
      const nVals = 4 + (rng() % 21);
      const startKey = rng() % 7;
      for (let j = 0; j < nVals; j++) {
        const key = (startKey + (j % 3)) % 7;
        const v = key * 65536 + (rng() % 65536);
        if (v < UNIVERSE) b.add(v);
      }
    }
    postingBlobs[i] = serializeOpt(b);
  }
  const emptyPortable = new R().serialize('portable');

  // Build 32k index list (20k non-empty + 12k leaf empties) and 60k index list (36k non-empty + 24k empties)
  const ecl32kIdx = new Int32Array(32_000);
  for (let i = 0; i < 32_000; i++) {
    ecl32kIdx[i] = (i % 8 < 5) ? (rng() % POSTING_POOL) : -1;
  }
  const ecl60kIdx = new Int32Array(60_000);
  for (let i = 0; i < 60_000; i++) {
    ecl60kIdx[i] = (i % 5 < 3) ? (rng() % POSTING_POOL) : -1;
  }

  // 3. Large domain/ValueSet bitmaps (20 ValueSets, 5k to 140k members, across keys 0..6)
  const NUM_VS = 20;
  const vsBlobs = new Array(NUM_VS);
  const vsFrozenPort = new Array(NUM_VS);
  const vsFrozenCro = new Array(NUM_VS);
  for (let i = 0; i < NUM_VS; i++) {
    const b = new R();
    const targetCard = 5_000 + ((i * 7_123) % 135_000);
    // Mix of runs (hierarchy branches) and scattered bitset/array IDs
    const nRanges = 10 + (i % 15);
    for (let r = 0; r < nRanges; r++) {
      const s = rng() % (UNIVERSE - 5000);
      const len = 200 + (rng() % Math.max(200, Math.floor(targetCard / (nRanges * 2))));
      b.addRange(s, Math.min(UNIVERSE, s + len));
    }
    const nPts = Math.floor(targetCard / 2);
    const pts = new Uint32Array(nPts);
    for (let j = 0; j < nPts; j++) pts[j] = rng() % UNIVERSE;
    b.addMany(pts);
    b.runOptimize();
    const port = b.serialize('portable');
    vsBlobs[i] = port;
    vsFrozenPort[i] = port;
    const fc = b.serialize('unsafe_frozen_croaring');
    vsFrozenCro[i] = ensureBufferAligned ? ensureBufferAligned(fc, 32) : fc;
  }

  // 4. FTS token posting blobs (400 Zipf-distributed tokens: 20..80,000 postings)
  const NUM_TOKENS = 400;
  const tokenBlobs = new Array(NUM_TOKENS);
  for (let i = 0; i < NUM_TOKENS; i++) {
    const b = new R();
    const card = Math.max(20, Math.floor(80_000 / (1 + i * 0.45)));
    const pts = new Uint32Array(card);
    for (let j = 0; j < card; j++) pts[j] = rng() % UNIVERSE;
    b.addMany(pts);
    tokenBlobs[i] = serializeOpt(b);
  }

  // 5. Exclusion blobs for 32k repeated andNotInPlace (pool of 2,000 small/medium blobs)
  const EXCL_POOL = 2_000;
  const exclBlobs = new Array(EXCL_POOL);
  for (let i = 0; i < EXCL_POOL; i++) {
    const b = new R();
    const nKeys = 1 + (i % 3);
    for (let k = 0; k < nKeys; k++) {
      const key = (i + k * 2) % 7;
      const base = key * 65536;
      if (i % 4 === 0) {
        const s = rng() % 64000;
        b.addRange(base + s, Math.min(UNIVERSE, base + s + 12 + (rng() % 20)));
      } else {
        for (let j = 0; j < 8; j++) {
          const v = base + (rng() % 65536);
          if (v < UNIVERSE) b.add(v);
        }
      }
    }
    exclBlobs[i] = serializeOpt(b);
  }

  // 6. Unsorted bulk ID arrays (50 lists of 20k..100k unsorted IDs)
  const bulkJsArrays = new Array(25);
  const bulkU32Arrays = new Array(25);
  for (let i = 0; i < 25; i++) {
    const len = 20_000 + (i % 5) * 20_000; // 20k..100k
    const jsArr = new Array(len);
    const u32Arr = new Uint32Array(len);
    for (let j = 0; j < len; j++) {
      const v = rng() % UNIVERSE;
      jsArr[j] = v;
      u32Arr[j] = v;
    }
    bulkJsArrays[i] = jsArr;
    bulkU32Arrays[i] = u32Arr;
  }

  // 7. Synthetic 200k-concept DAG edges for index rebuild
  //    Each concept c in 0..199,999 has 1..3 parents in [0..c-1] plus 1..4 attribute targets
  const REBUILD_N = 200_000;
  const rebuildEdgeOffsets = new Int32Array(REBUILD_N + 1);
  const rebuildEdgesTmp = [];
  for (let c = 0; c < REBUILD_N; c++) {
    rebuildEdgeOffsets[c] = rebuildEdgesTmp.length;
    if (c < 20) continue; // roots
    const nParents = 1 + (rng() % 2);
    for (let p = 0; p < nParents; p++) {
      // Skew parents toward nearby ancestors + occasional higher-level parent
      const span = p === 0 ? Math.min(c, 500) : Math.min(c, 50_000);
      const parent = c - 1 - (rng() % span);
      rebuildEdgesTmp.push(parent);
    }
  }
  rebuildEdgeOffsets[REBUILD_N] = rebuildEdgesTmp.length;
  const rebuildEdges = new Int32Array(rebuildEdgesTmp);

  // 8. Point query IDs (50,000 queries)
  const pointIds = new Uint32Array(50_000);
  for (let i = 0; i < 50_000; i++) pointIds[i] = rng() % (UNIVERSE + 50_000);

  return {
    UNIVERSE,
    activePortable,
    emptyPortable,
    postingBlobs,
    ecl32kIdx,
    ecl60kIdx,
    vsBlobs,
    vsFrozenPort,
    vsFrozenCro,
    tokenBlobs,
    exclBlobs,
    bulkJsArrays,
    bulkU32Arrays,
    REBUILD_N,
    rebuildEdgeOffsets,
    rebuildEdges,
    pointIds,
  };
}

function buildCases(target, corpus) {
  const { RoaringBitmap32: R } = target;
  const {
    activePortable,
    emptyPortable,
    postingBlobs,
    ecl32kIdx,
    ecl60kIdx,
    vsBlobs,
    vsFrozenPort,
    vsFrozenCro,
    tokenBlobs,
    exclBlobs,
    bulkJsArrays,
    bulkU32Arrays,
    REBUILD_N,
    rebuildEdgeOffsets,
    rebuildEdges,
    pointIds,
  } = corpus;

  function sampleHash(bm) {
    const sz = bm.size;
    if (sz === 0) return 0;
    const p0 = bm.rangeUint32Array(0, Math.min(8, sz));
    const mid = Math.floor(sz / 2);
    const pm = bm.rangeUint32Array(mid, Math.min(8, sz - mid));
    let h = sz >>> 0;
    for (let i = 0; i < p0.length; i++) h = (Math.imul(h, 31) + p0[i]) >>> 0;
    for (let i = 0; i < pm.length; i++) h = (Math.imul(h, 31) + pm[i]) >>> 0;
    h = (Math.imul(h, 31) + bm.minimum()) >>> 0;
    h = (Math.imul(h, 31) + bm.maximum()) >>> 0;
    return h >>> 0;
  }

  return [
    {
      id: 'rebuild-index',
      basket: 'setup',
      name: 'S1. Ontology index rebuild (200k live bitmaps + runOpt + ser)',
      fn: () => {
        // Build direct-children inverted index + shallow 2-hop closure for 200k concepts,
        // holding all 200k RoaringBitmap32s live simultaneously (matches SNOMED rebuild shape).
        const children = new Array(REBUILD_N);
        for (let i = 0; i < REBUILD_N; i++) children[i] = new R();
        for (let c = 0; c < REBUILD_N; c++) {
          const s = rebuildEdgeOffsets[c];
          const e = rebuildEdgeOffsets[c + 1];
          for (let j = s; j < e; j++) {
            children[rebuildEdges[j]].add(c);
          }
        }
        // Bottom-up 1-level propagation + runOptimize + serialize every non-empty bitmap
        let totalBytes = 0;
        let totalCard = 0;
        for (let c = REBUILD_N - 1; c >= 0; c--) {
          const bm = children[c];
          if (bm.size === 0) continue;
          // Propagate into parents for the top 20k hub concepts (creates multi-container closures)
          if (c < 20_000) {
            const s = rebuildEdgeOffsets[c];
            const e = rebuildEdgeOffsets[c + 1];
            for (let j = s; j < e; j++) {
              children[rebuildEdges[j]].orInPlace(bm);
            }
          }
          bm.runOptimize();
          const ser = bm.serialize('portable');
          totalBytes += ser.byteLength;
          totalCard += bm.size;
        }
        return ((totalBytes ^ (totalCard >>> 0)) >>> 0);
      },
    },
    {
      id: 'ecl-32k-ormany',
      basket: 'serving',
      name: 'R1. ECL < (< root): 32k loaded sets -> orMany + active & page',
      fn: () => {
        const empty = R.deserialize(emptyPortable, 'portable');
        const loaded = new Array(ecl32kIdx.length);
        for (let i = 0; i < ecl32kIdx.length; i++) {
          const idx = ecl32kIdx[i];
          loaded[i] = idx < 0 ? empty : R.deserialize(postingBlobs[idx], 'portable');
        }
        const union = R.orMany(loaded);
        const active = R.deserialize(activePortable, 'portable');
        const result = R.and(union, active);
        const page = result.rangeUint32Array(0, 1000);
        return (sampleHash(result) ^ page.length) >>> 0;
      },
    },
    {
      id: 'ecl-60k-strict-minus',
      basket: 'serving',
      name: 'R2. ECL <! (< root): 60k loaded sets -> orMany + andNot + page',
      fn: () => {
        const empty = R.deserialize(emptyPortable, 'portable');
        const loaded = new Array(ecl60kIdx.length);
        for (let i = 0; i < ecl60kIdx.length; i++) {
          const idx = ecl60kIdx[i];
          loaded[i] = idx < 0 ? empty : R.deserialize(postingBlobs[idx], 'portable');
        }
        const union = R.orMany(loaded);
        const active = R.deserialize(activePortable, 'portable');
        const excl = R.deserialize(vsBlobs[3], 'portable');
        const res = R.and(union, active);
        res.andNotInPlace(excl);
        const mid = Math.floor(res.size / 2);
        const page = res.rangeUint32Array(mid, 1000);
        return (sampleHash(res) ^ (page[0] || 0)) >>> 0;
      },
    },
    {
      id: 'ecl-refinements-200',
      basket: 'serving',
      name: 'R3. ECL attribute refinements (200 multi-clause queries)',
      fn: () => {
        const active = R.deserialize(activePortable, 'portable');
        let h = 0;
        for (let q = 0; q < 200; q++) {
          const domain = R.deserialize(vsBlobs[q % vsBlobs.length], 'portable');
          const batch = new Array(24);
          for (let k = 0; k < 24; k++) {
            batch[k] = R.deserialize(postingBlobs[(q * 19 + k * 7) % postingBlobs.length], 'portable');
          }
          const attrMatches = R.orMany(batch);
          const tok = R.deserialize(tokenBlobs[(q * 3) % 60], 'portable');
          const excl = R.deserialize(vsBlobs[(q + 7) % vsBlobs.length], 'portable');
          const r1 = R.and(domain, active);
          r1.orInPlace(attrMatches);
          r1.andInPlace(tok);
          r1.andNotInPlace(excl);
          const page = r1.rangeUint32Array(0, 50);
          h = (Math.imul(h, 31) + r1.size + (page[0] || 0)) >>> 0;
        }
        return h >>> 0;
      },
    },
    {
      id: 'ecl-repeated-andnot-32k',
      basket: 'serving',
      name: 'R4. Repeated exclusions (32k deserialize + andNotInPlace on 340k)',
      fn: () => {
        const acc = R.deserialize(activePortable, 'portable');
        for (let i = 0; i < 32_000; i++) {
          const ex = R.deserialize(exclBlobs[i % exclBlobs.length], 'portable');
          acc.andNotInPlace(ex);
        }
        return sampleHash(acc);
      },
    },
    {
      id: 'vs-expand-filter-500',
      basket: 'serving',
      name: 'R5. ValueSet $expand + filter + paging (500 requests)',
      fn: () => {
        let h = 0;
        for (let q = 0; q < 500; q++) {
          const vs = R.deserialize(vsBlobs[q % vsBlobs.length], 'portable');
          const t1 = R.deserialize(tokenBlobs[q % 80], 'portable');
          const t2 = R.deserialize(tokenBlobs[(q * 5 + 17) % 200], 'portable');
          const syn = R.deserialize(tokenBlobs[(q * 7 + 31) % 300], 'portable');
          const filtered = R.and(vs, R.or(t1, syn));
          if ((q & 1) === 0) filtered.andInPlace(t2);
          const sz = filtered.size;
          const off = sz > 2000 ? (q % 3) * Math.floor((sz - 1000) / 2) : 0;
          const page = filtered.rangeUint32Array(off, 1000);
          h = (Math.imul(h, 31) + sz + page.length + (page[0] || 0) + (page[page.length - 1] || 0)) >>> 0;
        }
        return h >>> 0;
      },
    },
    {
      id: 'validate-subsumes-50k',
      basket: 'serving',
      name: 'R6. $validate-code / $subsumes burst (50k has/subset/intersects/rank/select)',
      fn: () => {
        const vss = vsBlobs.map((b) => R.deserialize(b, 'portable'));
        const active = R.deserialize(activePortable, 'portable');
        let h = 0;
        for (let i = 0; i < 50_000; i++) {
          const vs = vss[i % vss.length];
          const id = pointIds[i];
          if (vs.has(id)) h = (h + 1) >>> 0;
          if ((i & 31) === 0) {
            const other = vss[(i + 3) % vss.length];
            if (vs.intersects(other)) h = (h + 3) >>> 0;
            if (vs.isSubset(active)) h = (h + 5) >>> 0;
            h = (h + (vs.rank(id) >>> 0)) >>> 0;
            const s = vs.select(id % vs.size);
            if (s !== undefined) h = (h ^ s) >>> 0;
          }
        }
        return h >>> 0;
      },
    },
    {
      id: 'bulk-unsorted-50',
      basket: 'setup',
      name: 'S2. Bulk ValueSet import (50 x 20k-100k unsorted + runOpt + ser)',
      fn: () => {
        let h = 0;
        for (let i = 0; i < 25; i++) {
          const b1 = new R(bulkJsArrays[i]);
          b1.runOptimize();
          const s1 = b1.serialize('portable');
          const b2 = new R(bulkU32Arrays[i]);
          b2.runOptimize();
          const s2 = b2.serialize('portable');
          h = (Math.imul(h, 31) + b1.size + s1.byteLength + b2.size + s2.byteLength) >>> 0;
        }
        return h >>> 0;
      },
    },
    {
      id: 'frozen-cache-2k',
      basket: 'serving',
      name: 'R7. Frozen-view cache serving (2k requests: portable + croaring)',
      fn: () => {
        let h = 0;
        for (let q = 0; q < 2_000; q++) {
          const idx = q % vsFrozenPort.length;
          const v1 = R.unsafeFrozenView(vsFrozenPort[idx], 'unsafe_frozen_portable');
          const v2 = R.unsafeFrozenView(vsFrozenCro[(idx + 5) % vsFrozenCro.length], 'unsafe_frozen_croaring');
          const id = pointIds[q];
          if (v1.has(id)) h = (h + 1) >>> 0;
          if (v2.has(id)) h = (h + 2) >>> 0;
          if ((q & 7) === 0) {
            const inter = R.and(v1, v2);
            const p = inter.rangeUint32Array(0, 100);
            h = (Math.imul(h, 31) + inter.size + p.length + (p[0] || 0)) >>> 0;
          } else {
            const p = v1.rangeUint32Array(Math.min(1000, v1.size), 50);
            h = (Math.imul(h, 31) + v1.size + p.length) >>> 0;
          }
        }
        return h >>> 0;
      },
    },
    {
      id: 'mixed-traffic-5k',
      basket: 'serving',
      name: 'R8. Sustained mixed server traffic (5k requests, NO dispose())',
      fn: () => {
        let h = 0;
        for (let q = 0; q < 5_000; q++) {
          const op = q % 4;
          if (op === 0) {
            // Small ECL union + intersect + page
            const list = new Array(16);
            for (let k = 0; k < 16; k++) {
              list[k] = R.deserialize(postingBlobs[(q * 13 + k) % postingBlobs.length], 'portable');
            }
            const u = R.orMany(list);
            const vs = R.deserialize(vsBlobs[q % vsBlobs.length], 'portable');
            const r = R.and(u, vs);
            const p = r.rangeUint32Array(0, 100);
            h = (Math.imul(h, 31) + r.size + p.length) >>> 0;
          } else if (op === 1) {
            // $expand token intersect + page
            const vs = R.deserialize(vsBlobs[q % vsBlobs.length], 'portable');
            const tok = R.deserialize(tokenBlobs[q % 150], 'portable');
            const r = R.and(vs, tok);
            const p = r.rangeUint32Array(0, 200);
            h = (Math.imul(h, 31) + r.size + p.length) >>> 0;
          } else if (op === 2) {
            // Exclusions + intersects check
            const a = R.deserialize(vsBlobs[q % vsBlobs.length], 'portable');
            const b = R.deserialize(vsBlobs[(q + 3) % vsBlobs.length], 'portable');
            const d = R.andNot(a, b);
            h = (Math.imul(h, 31) + d.size + (a.intersects(b) ? 1 : 0)) >>> 0;
          } else {
            // Point membership + rank on loaded VS
            const vs = R.deserialize(vsBlobs[q % vsBlobs.length], 'portable');
            let hits = 0;
            for (let k = 0; k < 32; k++) {
              if (vs.has(pointIds[(q * 32 + k) % pointIds.length])) hits++;
            }
            h = (Math.imul(h, 31) + hits + vs.size) >>> 0;
          }
        }
        return h >>> 0;
      },
    },
  ];
}

async function runSingleEngine(engineArg, basket, filter) {
  const { label, spec } = resolveEngineSpec(engineArg);
  const tLoad0 = process.hrtime.bigint();
  const target = await loadTarget(spec);
  const loadMs = Number(process.hrtime.bigint() - tLoad0) / 1e6;

  const corpus = buildCorpus(target);
  let cases = buildCases(target, corpus);
  if (basket !== 'all') {
    cases = cases.filter((c) => c.basket === basket);
  }
  if (filter) {
    cases = cases.filter((c) => c.id.toLowerCase().includes(filter) || c.name.toLowerCase().includes(filter));
  }

  let peakRssBytes = process.memoryUsage().rss;
  const results = [];
  const tBasket0 = process.hrtime.bigint();

  for (const c of cases) {
    const rssBefore = process.memoryUsage().rss;
    const t0 = process.hrtime.bigint();
    const checksum = c.fn();
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    const rssAfter = process.memoryUsage().rss;
    if (rssAfter > peakRssBytes) peakRssBytes = rssAfter;
    if (rssBefore > peakRssBytes) peakRssBytes = rssBefore;
    results.push({
      id: c.id,
      basket: c.basket,
      name: c.name,
      ms,
      checksum,
      rssAfterMiB: rssAfter / (1024 * 1024),
    });
  }

  const totalMs = Number(process.hrtime.bigint() - tBasket0) / 1e6;
  const endRssMiB = process.memoryUsage().rss / (1024 * 1024);

  return {
    engine: engineArg,
    basket,
    label,
    version: target.version,
    node: process.version,
    platform: `${process.platform}/${process.arch}`,
    cpu: os.cpus()[0]?.model || 'unknown',
    loadMs,
    totalMs,
    peakRssMiB: peakRssBytes / (1024 * 1024),
    endRssMiB,
    cases: results,
  };
}

function median(arr) {
  const s = arr.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function fmtMs(ms) {
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${ms.toFixed(1)} ms`;
}

function runCompareBasket(basketName, title, runs, filter) {
  const engines = ['native', 'wasm', 'pure'];
  const allRuns = { native: [], wasm: [], pure: [] };

  // Run strictly ONE child process at a time on a quiet machine
  for (let r = 0; r < runs; r++) {
    for (const eng of engines) {
      const args = [__filename, '--target', eng, '--basket', basketName, '--json'];
      if (filter) args.push('--filter', filter);
      const res = spawnSync(process.execPath, args, {
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
      });
      if (res.status !== 0) {
        console.error(`Engine ${eng} (${basketName}) run ${r + 1} failed (exit ${res.status}):\n${res.stderr}`);
        process.exit(1);
      }
      allRuns[eng].push(JSON.parse(res.stdout));
    }
  }

  const caseCount = allRuns.native[0].cases.length;
  for (let ci = 0; ci < caseCount; ci++) {
    const refCase = allRuns.native[0].cases[ci];
    for (const eng of engines) {
      for (let r = 0; r < runs; r++) {
        const got = allRuns[eng][r].cases[ci];
        if (got.checksum !== refCase.checksum) {
          console.error(
            `CHECKSUM MISMATCH on ${refCase.id}: native=${refCase.checksum} vs ${eng}[run ${r}]=${got.checksum}`,
          );
          process.exit(1);
        }
      }
    }
  }

  const agg = {};
  for (const eng of engines) {
    const list = allRuns[eng];
    agg[eng] = {
      label: list[0].label,
      totalMs: median(list.map((x) => x.totalMs)),
      totalMsAll: list.map((x) => x.totalMs),
      peakRssMiB: median(list.map((x) => x.peakRssMiB)),
      endRssMiB: median(list.map((x) => x.endRssMiB)),
      cases: list[0].cases.map((c, ci) => ({
        id: c.id,
        name: c.name,
        checksum: c.checksum,
        ms: median(list.map((x) => x.cases[ci].ms)),
        rssAfterMiB: median(list.map((x) => x.cases[ci].rssAfterMiB)),
      })),
    };
  }

  return { basket: basketName, title, cpu: allRuns.native[0].cpu, caseCount, agg, allRuns };
}

function printBasketMarkdown(b) {
  const { title, caseCount, agg } = b;
  console.log(`## ${title}`);
  console.log('');
  console.log('| Workload Case | Native (`roaring@2.7.0`) | Rust-Wasm (`js/index.cjs`) | Pure TS (`ts/dist/index.cjs`) | Wasm/Nat | Pure/Nat |');
  console.log('|---|---:|---:|---:|---:|---:|');
  for (let ci = 0; ci < caseCount; ci++) {
    const n = agg.native.cases[ci];
    const w = agg.wasm.cases[ci];
    const p = agg.pure.cases[ci];
    console.log(
      `| ${n.name} | ${fmtMs(n.ms)} | ${fmtMs(w.ms)} | ${fmtMs(p.ms)} | **${(w.ms / n.ms).toFixed(2)}x** | **${(p.ms / n.ms).toFixed(2)}x** |`,
    );
  }
  console.log(
    `| **TOTAL WALL TIME** | **${fmtMs(agg.native.totalMs)}** | **${fmtMs(agg.wasm.totalMs)}** | **${fmtMs(agg.pure.totalMs)}** | **${(agg.wasm.totalMs / agg.native.totalMs).toFixed(2)}x** | **${(agg.pure.totalMs / agg.native.totalMs).toFixed(2)}x** |`,
  );
  console.log(
    `| **Peak RSS (isolated basket)** | **${agg.native.peakRssMiB.toFixed(0)} MiB** | **${agg.wasm.peakRssMiB.toFixed(0)} MiB** | **${agg.pure.peakRssMiB.toFixed(0)} MiB** | **${(agg.wasm.peakRssMiB / agg.native.peakRssMiB).toFixed(2)}x** | **${(agg.pure.peakRssMiB / agg.native.peakRssMiB).toFixed(2)}x** |`,
  );
  console.log('');
  for (const eng of ['native', 'wasm', 'pure']) {
    console.log(`- **${agg[eng].label}:** [${agg[eng].totalMsAll.map((v) => fmtMs(v)).join(', ')}] -> median **${fmtMs(agg[eng].totalMs)}** (peak RSS ${agg[eng].peakRssMiB.toFixed(0)} MiB)`);
  }
  console.log('');
}

function runCompareAll(basketOpt, runs, filter, emitJson) {
  const targets =
    basketOpt === 'all'
      ? [
          ['setup', 'Basket A: Setup / DB-Creation Time (Offline Index Build & Bulk Import)'],
          ['serving', 'Basket B: Serving Time (Online Queries, ECL, $expand, $validate-code, Frozen Cache)'],
        ]
      : [
          [
            basketOpt,
            basketOpt === 'setup'
              ? 'Basket A: Setup / DB-Creation Time (Offline Index Build & Bulk Import)'
              : 'Basket B: Serving Time (Online Queries, ECL, $expand, $validate-code, Frozen Cache)',
          ],
        ];

  const baskets = targets.map(([bName, title]) => runCompareBasket(bName, title, runs, filter));

  if (emitJson) {
    console.log(JSON.stringify({ runs, node: process.version, baskets }, null, 2));
    return;
  }

  const totalCases = baskets.reduce((s, b) => s + b.caseCount, 0);
  console.log(`# Synthetic Terminology Server Workload Baskets (${runs} sequential isolated runs/engine, medians)`);
  console.log('');
  console.log(`- **Runtime:** Node ${process.version} on ${process.platform}/${process.arch} (${baskets[0].cpu})`);
  console.log(`- **Correctness:** All ${totalCases}/${totalCases} workload checksums **100% identical** across Native, Rust-Wasm, and Pure TS.`);
  console.log('');
  for (const b of baskets) {
    printBasketMarkdown(b);
  }
}

(async () => {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.compareAll) {
    runCompareAll(opts.basket, opts.runs, opts.filter, opts.json);
  } else {
    const out = await runSingleEngine(opts.target, opts.basket, opts.filter);
    if (opts.json) {
      console.log(JSON.stringify(out, null, 2));
    } else {
      console.log(`# Terminology Basket (${opts.basket}) — ${out.label}`);
      for (const c of out.cases) {
        console.log(`  ${c.name.padEnd(72)} ${fmtMs(c.ms).padStart(9)}  (rss ${c.rssAfterMiB.toFixed(0)} MiB, hash ${c.checksum})`);
      }
      console.log(`TOTAL: ${fmtMs(out.totalMs)} | Peak RSS: ${out.peakRssMiB.toFixed(0)} MiB`);
    }
  }
})();
