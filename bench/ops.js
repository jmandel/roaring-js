#!/usr/bin/env node
'use strict';

const os = require('os');
const { spawnSync } = require('child_process');
const { loadTarget, measureColdLoad } = require('./loader');
const { buildAllDatasets } = require('./datasets');

function parseArgs(argv) {
  const opts = {
    target: 'native',
    compare: null,
    json: false,
    filter: null,
    runsScale: 1,
    coldRuns: 20,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--target' && i + 1 < argv.length) {
      opts.target = argv[++i];
    } else if (arg === '--compare' && i + 1 < argv.length) {
      opts.compare = argv[++i];
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--filter' && i + 1 < argv.length) {
      opts.filter = argv[++i].toLowerCase();
    } else if (arg === '--runs-scale' && i + 1 < argv.length) {
      opts.runsScale = Number(argv[++i]) || 1;
    } else if (arg === '--cold-runs' && i + 1 < argv.length) {
      opts.coldRuns = Math.max(1, parseInt(argv[++i], 10) || 20);
    } else if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${arg}`);
      printUsage();
      process.exit(1);
    }
  }
  return opts;
}

function printUsage() {
  console.log(`Usage: node bench/ops.js [options]

Options:
  --target <native|path>   Benchmark target module (default: native)
  --compare <path>         Run native then <path> sequentially in isolated processes and compare
  --json                   Output machine-readable JSON
  --filter <substr>        Only run benchmarks whose id or name contains <substr>
  --runs-scale <num>       Scale iteration counts (e.g. 0.5 for faster dev check, 2 for extra runs)
  --cold-runs <n>          Number of fresh child processes for cold-load timing (default: 20)
  -h, --help               Show this help`);
}

function computeStatsUs(samplesNs, batch = 1) {
  const sorted = samplesNs.slice().sort((a, b) => a - b);
  const n = sorted.length;
  const toUs = (ns) => ns / (1000 * batch);

  const minUs = toUs(sorted[0]);
  const maxUs = toUs(sorted[n - 1]);
  const mid = Math.floor(n / 2);
  const medianUs = n % 2 === 1 ? toUs(sorted[mid]) : toUs((sorted[mid - 1] + sorted[mid]) / 2);
  const p95Idx = Math.min(n - 1, Math.ceil(n * 0.95) - 1);
  const p95Us = toUs(sorted[p95Idx]);

  return { runs: n, batch, minUs, medianUs, p95Us, maxUs };
}

function formatDuration(us) {
  if (us === null || us === undefined) return 'n/a';
  if (us < 1) {
    return `${(us * 1000).toFixed(1)} ns`;
  }
  if (us < 100) {
    return `${us.toFixed(2)} us`;
  }
  if (us < 1000) {
    return `${us.toFixed(1)} us`;
  }
  return `${(us / 1000).toFixed(2)} ms`;
}

function runBenchCase(spec, runsScale) {
  const warmup = Math.max(3, Math.round((spec.warmup || 20) * runsScale));
  const runs = Math.max(10, Math.round((spec.runs || 200) * runsScale));
  const batch = spec.batch || 1;
  let sink = 0;

  for (let i = 0; i < warmup; i++) {
    const prep = spec.prepare ? spec.prepare() : undefined;
    sink ^= spec.fn(prep) | 0;
  }

  const samplesNs = new Array(runs);
  for (let i = 0; i < runs; i++) {
    const prep = spec.prepare ? spec.prepare() : undefined;
    const t0 = process.hrtime.bigint();
    const val = spec.fn(prep);
    const t1 = process.hrtime.bigint();
    sink ^= val | 0;
    samplesNs[i] = Number(t1 - t0);
  }

  return {
    id: spec.id,
    group: spec.group,
    name: spec.name,
    supported: true,
    ...computeStatsUs(samplesNs, batch),
    _sink: sink,
  };
}

function buildBenchmarks(target, ds) {
  const { RoaringBitmap32, capabilities } = target;
  const {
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
    ser377kbPortable,
    ser10kbPortable,
    ser1kbPortable,
    ser377kbCroaring,
    ser377kbFrozenAligned,
    orMany10,
    orMany50,
    orMany200,
    pointQueries,
  } = ds;

  const { hasHits, hasMisses, rankQueries, selectRanks } = pointQueries;
  const qLen = hasHits.length;

  const cases = [
    // 1. Large mixed 532k x 248k set ops
    {
      id: 'large-mixed-and',
      group: 'Large mixed (532k x 248k)',
      name: 'and (532k x 248k)',
      warmup: 30,
      runs: 500,
      fn: () => RoaringBitmap32.and(largeA, largeB).size,
    },
    {
      id: 'large-mixed-or',
      group: 'Large mixed (532k x 248k)',
      name: 'or (532k x 248k)',
      warmup: 30,
      runs: 400,
      fn: () => RoaringBitmap32.or(largeA, largeB).size,
    },
    {
      id: 'large-mixed-andNot',
      group: 'Large mixed (532k x 248k)',
      name: 'andNot (532k x 248k)',
      warmup: 30,
      runs: 400,
      fn: () => RoaringBitmap32.andNot(largeA, largeB).size,
    },
    {
      id: 'large-mixed-xor',
      group: 'Large mixed (532k x 248k)',
      name: 'xor (532k x 248k)',
      warmup: 30,
      runs: 400,
      fn: () => RoaringBitmap32.xor(largeA, largeB).size,
    },

    // 2. Pure-array (200k x 160k, 160 array containers each)
    {
      id: 'pure-array-and',
      group: 'Pure array (200k x 160k)',
      name: 'and (pure array)',
      warmup: 30,
      runs: 300,
      fn: () => RoaringBitmap32.and(pureArrayA, pureArrayB).size,
    },
    {
      id: 'pure-array-or',
      group: 'Pure array (200k x 160k)',
      name: 'or (pure array)',
      warmup: 30,
      runs: 300,
      fn: () => RoaringBitmap32.or(pureArrayA, pureArrayB).size,
    },
    {
      id: 'pure-array-andNot',
      group: 'Pure array (200k x 160k)',
      name: 'andNot (pure array)',
      warmup: 30,
      runs: 300,
      fn: () => RoaringBitmap32.andNot(pureArrayA, pureArrayB).size,
    },
    {
      id: 'pure-array-xor',
      group: 'Pure array (200k x 160k)',
      name: 'xor (pure array)',
      warmup: 30,
      runs: 300,
      fn: () => RoaringBitmap32.xor(pureArrayA, pureArrayB).size,
    },

    // 3. Pure-bitset (500k x 400k, 25 bitset containers each)
    {
      id: 'pure-bitset-and',
      group: 'Pure bitset (500k x 400k)',
      name: 'and (pure bitset)',
      warmup: 30,
      runs: 500,
      fn: () => RoaringBitmap32.and(pureBitsetA, pureBitsetB).size,
    },
    {
      id: 'pure-bitset-or',
      group: 'Pure bitset (500k x 400k)',
      name: 'or (pure bitset)',
      warmup: 30,
      runs: 400,
      fn: () => RoaringBitmap32.or(pureBitsetA, pureBitsetB).size,
    },
    {
      id: 'pure-bitset-andNot',
      group: 'Pure bitset (500k x 400k)',
      name: 'andNot (pure bitset)',
      warmup: 30,
      runs: 400,
      fn: () => RoaringBitmap32.andNot(pureBitsetA, pureBitsetB).size,
    },
    {
      id: 'pure-bitset-xor',
      group: 'Pure bitset (500k x 400k)',
      name: 'xor (pure bitset)',
      warmup: 30,
      runs: 400,
      fn: () => RoaringBitmap32.xor(pureBitsetA, pureBitsetB).size,
    },

    // 4. Pure-run (480k x 320k, 40 run containers each)
    {
      id: 'pure-run-and',
      group: 'Pure run (480k x 320k)',
      name: 'and (pure run)',
      warmup: 30,
      runs: 500,
      fn: () => RoaringBitmap32.and(pureRunA, pureRunB).size,
    },
    {
      id: 'pure-run-or',
      group: 'Pure run (480k x 320k)',
      name: 'or (pure run)',
      warmup: 30,
      runs: 500,
      fn: () => RoaringBitmap32.or(pureRunA, pureRunB).size,
    },
    {
      id: 'pure-run-andNot',
      group: 'Pure run (480k x 320k)',
      name: 'andNot (pure run)',
      warmup: 30,
      runs: 500,
      fn: () => RoaringBitmap32.andNot(pureRunA, pureRunB).size,
    },
    {
      id: 'pure-run-xor',
      group: 'Pure run (480k x 320k)',
      name: 'xor (pure run)',
      warmup: 30,
      runs: 500,
      fn: () => RoaringBitmap32.xor(pureRunA, pureRunB).size,
    },

    // 5. Constructor from unsorted 100k IDs
    {
      id: 'ctor-unsorted-100k-array',
      group: 'Constructor (unsorted 100k)',
      name: 'new RoaringBitmap32(JS Array 100k)',
      warmup: 10,
      runs: 60,
      fn: () => new RoaringBitmap32(unsorted100k.jsArray).size,
    },
    {
      id: 'ctor-unsorted-100k-u32',
      group: 'Constructor (unsorted 100k)',
      name: 'new RoaringBitmap32(Uint32Array 100k)',
      warmup: 10,
      runs: 100,
      fn: () => new RoaringBitmap32(unsorted100k.u32).size,
    },

    // 6. Deserialization (portable + croaring + frozen when supported)
    {
      id: 'deserialize-portable-377kb',
      group: 'Deserialization',
      name: `deserialize portable (${(ser377kbPortable.length / 1024).toFixed(1)} KiB)`,
      warmup: 20,
      runs: 300,
      fn: () => RoaringBitmap32.deserialize(ser377kbPortable, true).size,
    },
    {
      id: 'deserialize-portable-10kb',
      group: 'Deserialization',
      name: `deserialize portable (${(ser10kbPortable.length / 1024).toFixed(1)} KiB)`,
      warmup: 30,
      runs: 500,
      fn: () => RoaringBitmap32.deserialize(ser10kbPortable, true).size,
    },
    {
      id: 'deserialize-portable-1kb',
      group: 'Deserialization',
      name: `deserialize portable (${(ser1kbPortable.length / 1024).toFixed(2)} KiB)`,
      warmup: 30,
      runs: 500,
      fn: () => RoaringBitmap32.deserialize(ser1kbPortable, true).size,
    },
    {
      id: 'deserialize-croaring-377kb',
      group: 'Deserialization',
      name: `deserialize croaring (${ser377kbCroaring ? (ser377kbCroaring.length / 1024).toFixed(1) : '377'} KiB)`,
      supported: capabilities.croaring,
      warmup: 20,
      runs: 300,
      fn: () => RoaringBitmap32.deserialize(ser377kbCroaring, 'croaring').size,
    },
    {
      id: 'frozen-view-portable-377kb',
      group: 'Deserialization',
      name: `unsafeFrozenView portable (${(ser377kbPortable.length / 1024).toFixed(1)} KiB)`,
      supported: capabilities.frozenViewPortable,
      warmup: 30,
      runs: 500,
      fn: () => RoaringBitmap32.unsafeFrozenView(ser377kbPortable, 'unsafe_frozen_portable').size,
    },
    {
      id: 'frozen-view-croaring-377kb',
      group: 'Deserialization',
      name: `unsafeFrozenView croaring (${ser377kbFrozenAligned ? (ser377kbFrozenAligned.length / 1024).toFixed(1) : '377'} KiB)`,
      supported: capabilities.frozenViewCroaring,
      warmup: 30,
      runs: 500,
      fn: () => RoaringBitmap32.unsafeFrozenView(ser377kbFrozenAligned, 'unsafe_frozen_croaring').size,
    },

    // 7. Many-way union (orMany)
    {
      id: 'orMany-10',
      group: 'Many-way union (orMany)',
      name: 'orMany (10 bitmaps)',
      warmup: 20,
      runs: 300,
      fn: () => RoaringBitmap32.orMany(orMany10).size,
    },
    {
      id: 'orMany-50',
      group: 'Many-way union (orMany)',
      name: 'orMany (50 bitmaps)',
      warmup: 15,
      runs: 150,
      fn: () => RoaringBitmap32.orMany(orMany50).size,
    },
    {
      id: 'orMany-200',
      group: 'Many-way union (orMany)',
      name: 'orMany (200 bitmaps)',
      warmup: 10,
      runs: 60,
      fn: () => RoaringBitmap32.orMany(orMany200).size,
    },

    // 8. Paging 1,000 IDs on 532k bitmap
    {
      id: 'paging-start',
      group: 'Paging 1,000 IDs (532k)',
      name: 'rangeUint32Array(0, 1000)',
      warmup: 30,
      runs: 500,
      fn: () => {
        const arr = largeA.rangeUint32Array(0, 1000);
        return arr.length + arr[0] + arr[arr.length - 1];
      },
    },
    {
      id: 'paging-middle',
      group: 'Paging 1,000 IDs (532k)',
      name: 'rangeUint32Array(266000, 1000)',
      warmup: 30,
      runs: 500,
      fn: () => {
        const arr = largeA.rangeUint32Array(266000, 1000);
        return arr.length + arr[0] + arr[arr.length - 1];
      },
    },
    {
      id: 'paging-end',
      group: 'Paging 1,000 IDs (532k)',
      name: 'rangeUint32Array(531000, 1000)',
      warmup: 30,
      runs: 500,
      fn: () => {
        const arr = largeA.rangeUint32Array(531000, 1000);
        return arr.length + arr[0] + arr[arr.length - 1];
      },
    },

    // 9. Point queries & andCardinality
    {
      id: 'point-has-hit',
      group: 'Point queries (532k)',
      name: `has (hits, per call, batch=${qLen})`,
      warmup: 20,
      runs: 200,
      batch: qLen,
      fn: () => {
        let acc = 0;
        for (let i = 0; i < qLen; i++) {
          if (largeA.has(hasHits[i])) acc++;
        }
        return acc;
      },
    },
    {
      id: 'point-has-miss',
      group: 'Point queries (532k)',
      name: `has (misses, per call, batch=${qLen})`,
      warmup: 20,
      runs: 200,
      batch: qLen,
      fn: () => {
        let acc = 0;
        for (let i = 0; i < qLen; i++) {
          if (largeA.has(hasMisses[i])) acc++;
        }
        return acc;
      },
    },
    {
      id: 'point-rank',
      group: 'Point queries (532k)',
      name: `rank (per call, batch=${qLen})`,
      warmup: 20,
      runs: 200,
      batch: qLen,
      fn: () => {
        let acc = 0;
        for (let i = 0; i < qLen; i++) {
          acc += largeA.rank(rankQueries[i]);
        }
        return acc;
      },
    },
    {
      id: 'point-select',
      group: 'Point queries (532k)',
      name: `select (>2^24 incl., per call, batch=${qLen})`,
      warmup: 20,
      runs: 200,
      batch: qLen,
      fn: () => {
        let acc = 0;
        for (let i = 0; i < qLen; i++) {
          acc ^= largeA.select(selectRanks[i]);
        }
        return acc;
      },
    },
    {
      id: 'andCardinality-large',
      group: 'Point queries (532k)',
      name: 'andCardinality (532k x 248k)',
      warmup: 30,
      runs: 500,
      fn: () => largeA.andCardinality(largeB),
    },

    // 10. Serialization & runOptimize
    {
      id: 'serialize-portable-377kb',
      group: 'Serialization & Optimization',
      name: `serialize(true) (${(ser377kbPortable.length / 1024).toFixed(1)} KiB)`,
      warmup: 20,
      runs: 300,
      fn: () => largeA.serialize(true).length,
    },
    {
      id: 'serialize-portable-10kb',
      group: 'Serialization & Optimization',
      name: `serialize(true) (${(ser10kbPortable.length / 1024).toFixed(1)} KiB)`,
      warmup: 30,
      runs: 500,
      fn: () => bm10kb.serialize(true).length,
    },
    {
      id: 'runOptimize-532k',
      group: 'Serialization & Optimization',
      name: 'runOptimize() (532k unoptimized)',
      warmup: 10,
      runs: 60,
      prepare: () => {
        const bm = new RoaringBitmap32();
        bm.addMany(largeAFlatValues);
        return bm;
      },
      fn: (bm) => (bm.runOptimize() ? 1 : 0),
    },
  ];

  return cases;
}

function getSystemInfo() {
  const cpus = os.cpus();
  return {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    cpu: cpus && cpus[0] ? cpus[0].model : 'unknown',
    cores: cpus ? cpus.length : 0,
  };
}

function printSingleMarkdown(report) {
  const { target, system, datasets, results } = report;
  console.log(`# Roaring Operation Benchmarks — \`${target.label}\``);
  console.log();
  console.log(`- **Target:** \`${target.spec}\`${target.version ? ` (version ${target.version}${target.croaringVersion ? `, CRoaring ${target.croaringVersion}` : ''})` : ''}`);
  console.log(`- **Runtime:** Node ${system.node} on ${system.platform}/${system.arch} (${system.cpu}, ${system.cores} cores)`);
  console.log(`- **Datasets:** largeA = ${datasets.largeASize.toLocaleString()} members (${(datasets.ser377kbBytes / 1024).toFixed(1)} KiB portable), largeB = ${datasets.largeBSize.toLocaleString()} members`);
  console.log();
  console.log(`| Benchmark | Runs | Min | Median | p95 | Max |`);
  console.log(`|---|---:|---:|---:|---:|---:|`);
  for (const r of results) {
    if (!r.supported) {
      console.log(`| ${r.name} | — | unsupported | unsupported | unsupported | unsupported |`);
      continue;
    }
    const runsLabel = r.batch > 1 ? `${r.runs}×${r.batch}` : String(r.runs);
    console.log(
      `| ${r.name} | ${runsLabel} | ${formatDuration(r.minUs)} | **${formatDuration(r.medianUs)}** | ${formatDuration(r.p95Us)} | ${formatDuration(r.maxUs)} |`
    );
  }
  console.log();
  console.log(`## Plain facts (medians)`);
  console.log();
  const byId = Object.fromEntries(results.map((r) => [r.id, r]));
  const fact = (id, text) => {
    const r = byId[id];
    if (r && r.supported) {
      console.log(`- ${text}: **${formatDuration(r.medianUs)}** (median of ${r.runs} runs${r.batch > 1 ? `, ${r.batch} ops/run` : ''}).`);
    }
  };
  fact('large-mixed-and', 'A 532k by 248k intersect (`and`) takes');
  fact('large-mixed-or', 'A 532k by 248k union (`or`) takes');
  fact('large-mixed-andNot', 'A 532k by 248k difference (`andNot`) takes');
  fact('large-mixed-xor', 'A 532k by 248k symmetric difference (`xor`) takes');
  fact('ctor-unsorted-100k-array', 'Constructing from an unsorted 100k JS Array takes');
  fact('ctor-unsorted-100k-u32', 'Constructing from an unsorted 100k Uint32Array takes');
  fact('deserialize-portable-377kb', `Deserializing a ${(datasets.ser377kbBytes / 1024).toFixed(1)} KiB portable bitmap takes`);
  fact('orMany-10', 'A 10-way `orMany` union takes');
  fact('orMany-50', 'A 50-way `orMany` union takes');
  fact('orMany-200', 'A 200-way `orMany` union takes');
  fact('paging-middle', 'Paging 1,000 IDs at middle offset (`rangeUint32Array(266000, 1000)`) takes');
  fact('cold-load', 'Cold load time in a fresh Node process takes');
}

function printCompareMarkdown(nativeReport, candReport) {
  const nativeById = Object.fromEntries(nativeReport.results.map((r) => [r.id, r]));
  const candById = Object.fromEntries(candReport.results.map((r) => [r.id, r]));

  console.log(`# Roaring Operation Benchmarks — \`${candReport.target.label}\` vs \`native\``);
  console.log();
  console.log(`- **Baseline:** \`native\` (${nativeReport.target.version || 'unknown'})`);
  console.log(`- **Candidate:** \`${candReport.target.spec}\`${candReport.target.version ? ` (${candReport.target.version})` : ''}`);
  console.log(`- **Runtime:** Node ${nativeReport.system.node} on ${nativeReport.system.platform}/${nativeReport.system.arch} (${nativeReport.system.cpu})`);
  console.log(`- **Execution:** Sequential isolated processes (native first, then candidate)`);
  console.log();
  console.log(`| Benchmark | Runs | Native median | Candidate median | Ratio (cand/nat) |`);
  console.log(`|---|---:|---:|---:|---:|`);

  for (const nr of nativeReport.results) {
    const cr = candById[nr.id];
    const runsLabel = nr.batch > 1 ? `${nr.runs}×${nr.batch}` : String(nr.runs);
    if (!cr || !cr.supported) {
      console.log(`| ${nr.name} | ${runsLabel} | ${formatDuration(nr.medianUs)} | unsupported | — |`);
      continue;
    }
    if (!nr.supported) {
      console.log(`| ${nr.name} | ${runsLabel} | unsupported | ${formatDuration(cr.medianUs)} | — |`);
      continue;
    }
    const ratio = cr.medianUs / nr.medianUs;
    console.log(
      `| ${nr.name} | ${runsLabel} | ${formatDuration(nr.medianUs)} | ${formatDuration(cr.medianUs)} | **${ratio.toFixed(2)}x** |`
    );
  }

  console.log();
  console.log(`## Plain facts (medians)`);
  console.log();
  const cmpFact = (id, text) => {
    const nr = nativeById[id];
    const cr = candById[id];
    if (nr && nr.supported && cr && cr.supported) {
      const ratio = cr.medianUs / nr.medianUs;
      console.log(
        `- ${text} takes **${formatDuration(cr.medianUs)}** against **${formatDuration(nr.medianUs)}** native (${ratio.toFixed(2)}x, median of ${cr.runs} runs).`
      );
    }
  };
  cmpFact('large-mixed-and', 'A 532k by 248k intersect');
  cmpFact('large-mixed-or', 'A 532k by 248k union');
  cmpFact('large-mixed-andNot', 'A 532k by 248k difference');
  cmpFact('large-mixed-xor', 'A 532k by 248k symmetric difference');
  cmpFact('ctor-unsorted-100k-array', 'Constructing from an unsorted 100k JS Array');
  cmpFact('deserialize-portable-377kb', 'Deserializing a ~377 KiB portable bitmap');
  cmpFact('orMany-50', 'A 50-way `orMany` union');
  cmpFact('paging-middle', 'Paging 1,000 IDs at middle offset');
  cmpFact('cold-load', 'Cold load time');
}

function runSubprocessJson(targetSpec, opts) {
  const args = [__filename, '--target', targetSpec, '--json', '--runs-scale', String(opts.runsScale), '--cold-runs', String(opts.coldRuns)];
  if (opts.filter) args.push('--filter', opts.filter);
  const res = spawnSync(process.execPath, args, {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  if (res.status !== 0) {
    throw new Error(`Benchmark subprocess for "${targetSpec}" failed with exit code ${res.status}`);
  }
  return JSON.parse(res.stdout);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.compare) {
    // Run native first, then candidate sequentially (never concurrently).
    const nativeReport = runSubprocessJson('native', opts);
    const candReport = runSubprocessJson(opts.compare, opts);

    if (opts.json) {
      const candById = Object.fromEntries(candReport.results.map((r) => [r.id, r]));
      const comparison = nativeReport.results.map((nr) => {
        const cr = candById[nr.id];
        return {
          id: nr.id,
          name: nr.name,
          nativeMedianUs: nr.supported ? nr.medianUs : null,
          candidateMedianUs: cr && cr.supported ? cr.medianUs : null,
          ratio: nr.supported && cr && cr.supported ? cr.medianUs / nr.medianUs : null,
        };
      });
      console.log(JSON.stringify({ native: nativeReport, candidate: candReport, comparison }, null, 2));
    } else {
      printCompareMarkdown(nativeReport, candReport);
    }
    return;
  }

  const target = await loadTarget(opts.target);
  const ds = buildAllDatasets(target);
  const allCases = buildBenchmarks(target, ds);

  const selected = opts.filter
    ? allCases.filter((c) => c.id.toLowerCase().includes(opts.filter) || c.name.toLowerCase().includes(opts.filter))
    : allCases;

  const results = [];
  for (const spec of selected) {
    if (spec.supported === false) {
      results.push({
        id: spec.id,
        group: spec.group,
        name: spec.name,
        supported: false,
      });
      continue;
    }
    const r = runBenchCase(spec, opts.runsScale);
    delete r._sink;
    results.push(r);
  }

  // Cold load time (measured in fresh child processes, unless filtered out)
  if (!opts.filter || 'cold-load'.includes(opts.filter) || 'cold load'.includes(opts.filter)) {
    const coldSamplesNs = measureColdLoad(opts.target, opts.coldRuns);
    results.push({
      id: 'cold-load',
      group: 'Startup',
      name: 'cold load (fresh Node process)',
      supported: true,
      ...computeStatsUs(coldSamplesNs, 1),
    });
  }

  const report = {
    timestamp: new Date().toISOString(),
    system: getSystemInfo(),
    target: {
      label: target.label,
      spec: target.spec,
      resolvedPath: target.resolvedPath,
      version: target.version,
      croaringVersion: target.croaringVersion,
      capabilities: target.capabilities,
    },
    datasets: {
      largeASize: ds.largeA.size,
      largeBSize: ds.largeB.size,
      ser377kbBytes: ds.ser377kbPortable.length,
      ser10kbBytes: ds.ser10kbPortable.length,
      ser1kbBytes: ds.ser1kbPortable.length,
    },
    results,
  };

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printSingleMarkdown(report);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
