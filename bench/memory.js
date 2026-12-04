#!/usr/bin/env node
'use strict';

const os = require('os');
const { spawnSync } = require('child_process');
const { loadTarget } = require('./loader');
const { buildMemoryDatasets } = require('./datasets');

const MB = 1024 * 1024;

function parseArgs(argv) {
  const opts = {
    target: 'native',
    compare: null,
    loop: 'all',
    durationSec: 30,
    sampleIntervalMs: 1000,
    batch: null,
    json: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--target' && i + 1 < argv.length) {
      opts.target = argv[++i];
    } else if (arg === '--compare' && i + 1 < argv.length) {
      opts.compare = argv[++i];
    } else if (arg === '--loop' && i + 1 < argv.length) {
      opts.loop = argv[++i];
    } else if (arg === '--duration' && i + 1 < argv.length) {
      opts.durationSec = Math.max(1, Number(argv[++i]) || 30);
    } else if (arg === '--sample-interval' && i + 1 < argv.length) {
      opts.sampleIntervalMs = Math.max(100, parseInt(argv[++i], 10) || 1000);
    } else if (arg === '--batch' && i + 1 < argv.length) {
      opts.batch = Math.max(1, parseInt(argv[++i], 10) || 1);
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${arg}`);
      printUsage();
      process.exit(1);
    }
  }
  if (!['all', 'request-loop', 'deserialize-loop'].includes(opts.loop)) {
    console.error(`Invalid --loop "${opts.loop}". Expected: all | request-loop | deserialize-loop`);
    process.exit(1);
  }
  return opts;
}

function printUsage() {
  console.log(`Usage: node bench/memory.js [options]

Options:
  --target <native|path>        Target module (default: native)
  --compare <path>              Run native then <path> sequentially and print summary comparison
  --loop <name>                 request-loop | deserialize-loop | all (default: all)
  --duration <seconds>          Duration per loop in seconds (default: 30; use 180 for multi-minute runs)
  --sample-interval <ms>        Memory sampling interval in ms (default: 1000)
  --batch <n>                   Iterations per event-loop turn (default: 4 request-loop, 50 deserialize-loop)
  --json                        Output machine-readable JSON
  -h, --help                    Show this help`);
}

function takeSample(elapsedSec, iterations, getRoaringUsedMemory) {
  const mu = process.memoryUsage();
  const roaringBytes = getRoaringUsedMemory ? getRoaringUsedMemory() : null;
  return {
    tSec: Number(elapsedSec.toFixed(2)),
    iterations,
    rssMB: mu.rss / MB,
    heapUsedMB: mu.heapUsed / MB,
    externalMB: mu.external / MB,
    arrayBuffersMB: mu.arrayBuffers / MB,
    roaringUsedMB: roaringBytes !== null ? roaringBytes / MB : null,
  };
}

// Ordinary least squares slope (MB per minute) over samples with t >= durationSec / 2.
function computeSecondHalfStats(samples, key, durationSec) {
  const halfT = durationSec / 2;
  const secondHalf = samples.filter((s) => s.tSec >= halfT && s[key] !== null);
  if (secondHalf.length < 2) {
    return { slopeMBPerMin: 0, rangeMB: 0, samplesCount: secondHalf.length };
  }
  const n = secondHalf.length;
  let sumX = 0;
  let sumY = 0;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = secondHalf[i].tSec;
    const y = secondHalf[i][key];
    sumX += x;
    sumY += y;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dx = secondHalf[i].tSec - meanX;
    const dy = secondHalf[i][key] - meanY;
    num += dx * dy;
    den += dx * dx;
  }
  const slopePerSec = den > 0 ? num / den : 0;
  return {
    slopeMBPerMin: slopePerSec * 60,
    rangeMB: maxY - minY,
    samplesCount: n,
  };
}

function summarizeSeries(samples, key, durationSec) {
  const vals = samples.map((s) => s[key]).filter((v) => v !== null);
  if (vals.length === 0) return null;
  let peak = -Infinity;
  for (let i = 0; i < vals.length; i++) {
    if (vals[i] > peak) peak = vals[i];
  }
  const secondHalf = computeSecondHalfStats(samples, key, durationSec);
  return {
    startMB: vals[0],
    peakMB: peak,
    endMB: vals[vals.length - 1],
    secondHalfSlopeMBPerMin: secondHalf.slopeMBPerMin,
    secondHalfRangeMB: secondHalf.rangeMB,
  };
}

// Loop 1: Realistic request loop (deserialize/clone + and/or/andNot/orMany + paging + point checks; NEVER calls dispose()).
function makeRequestStep(target, ds) {
  const { RoaringBitmap32 } = target;
  const { largeA, largeB, serLargeA, serLargeB, filterBuffers, probes } = ds;
  const numFilters = filterBuffers.length;
  let seq = 0;

  return function runOneRequest() {
    const s = seq++;
    // 1. Deserialize or clone base sets (realistic mix of cached resident bitmaps & fresh deserializations)
    const baseA = s % 2 === 0 ? RoaringBitmap32.deserialize(serLargeA, true) : largeA.clone();
    const baseB = s % 3 === 0 ? RoaringBitmap32.deserialize(serLargeB, true) : largeB.clone();
    const f1 = RoaringBitmap32.deserialize(filterBuffers[s % numFilters], true);
    const f2 = RoaringBitmap32.deserialize(filterBuffers[(s + 5) % numFilters], true);

    // 2. Boolean query pipeline
    const intersected = RoaringBitmap32.and(baseA, baseB);
    const expanded = RoaringBitmap32.or(intersected, f1);
    const filtered = RoaringBitmap32.andNot(expanded, f2);

    let extraSize = 0;
    if (s % 4 === 0) {
      // Every 4th request performs a 10-way orMany union over deserialized filter bitmaps
      const batch = new Array(10);
      for (let i = 0; i < 10; i++) {
        batch[i] = RoaringBitmap32.deserialize(filterBuffers[(s + i) % numFilters], true);
      }
      const combined = RoaringBitmap32.orMany(batch);
      extraSize = combined.size;
    }

    // 3. Page 1,000 IDs at varying offsets
    const total = filtered.size;
    const offset = total > 1000 ? (s * 997) % (total - 1000) : 0;
    const page = filtered.rangeUint32Array(offset, 1000);

    // 4. Point checks
    const probe = probes[s & 31];
    const hit = filtered.has(probe) ? 1 : 0;
    const rk = filtered.rank(probe);

    // Return scalar checksum; all bitmap references drop out of scope with NO dispose().
    return (total + extraSize + page.length + hit + rk) | 0;
  };
}

// Loop 2: Tight loop deserializing a ~377 KiB portable bitmap repeatedly (NEVER calls dispose()).
function makeDeserializeStep(target, ds) {
  const { RoaringBitmap32 } = target;
  const { serLargeA } = ds;

  return function runOneDeserialize() {
    const bm = RoaringBitmap32.deserialize(serLargeA, true);
    return bm.size | 0;
  };
}

async function runSingleLoop(target, ds, loopName, opts) {
  const durationMs = opts.durationSec * 1000;
  const sampleIntervalMs = opts.sampleIntervalMs;
  const batchSize = opts.batch || (loopName === 'request-loop' ? 4 : 50);

  const stepFn =
    loopName === 'request-loop'
      ? makeRequestStep(target, ds)
      : makeDeserializeStep(target, ds);

  // Brief warmup (5 iterations) before baseline t=0 sample so initial module JIT settles
  let sink = 0;
  for (let i = 0; i < 5; i++) {
    sink ^= stepFn();
  }

  const samples = [];
  let iterations = 0;
  const startNs = process.hrtime.bigint();
  let nextSampleMs = sampleIntervalMs;

  samples.push(takeSample(0, 0, target.getRoaringUsedMemory));

  await new Promise((resolve) => {
    function tick() {
      for (let i = 0; i < batchSize; i++) {
        sink ^= stepFn();
      }
      iterations += batchSize;

      const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      if (elapsedMs >= nextSampleMs && elapsedMs < durationMs) {
        samples.push(takeSample(elapsedMs / 1000, iterations, target.getRoaringUsedMemory));
        while (nextSampleMs <= elapsedMs) {
          nextSampleMs += sampleIntervalMs;
        }
      }

      if (elapsedMs >= durationMs) {
        samples.push(takeSample(elapsedMs / 1000, iterations, target.getRoaringUsedMemory));
        resolve();
        return;
      }

      // Yield to event loop so timers, GC, and FinalizationRegistry callbacks can run naturally
      setImmediate(tick);
    }
    setImmediate(tick);
  });

  const actualDurationSec = samples[samples.length - 1].tSec || opts.durationSec;

  return {
    loop: loopName,
    durationSec: actualDurationSec,
    sampleIntervalMs,
    batchSize,
    totalIterations: iterations,
    opsPerSec: iterations / actualDurationSec,
    bitmapBytes: ds.serLargeA.length,
    summary: {
      rss: summarizeSeries(samples, 'rssMB', actualDurationSec),
      heapUsed: summarizeSeries(samples, 'heapUsedMB', actualDurationSec),
      external: summarizeSeries(samples, 'externalMB', actualDurationSec),
      arrayBuffers: summarizeSeries(samples, 'arrayBuffersMB', actualDurationSec),
      roaringUsed: summarizeSeries(samples, 'roaringUsedMB', actualDurationSec),
    },
    samples,
    _sink: sink,
  };
}

function fmtMB(v) {
  return v === null || v === undefined ? 'n/a' : `${v.toFixed(1)} MB`;
}

function fmtSlope(v) {
  if (v === null || v === undefined) return 'n/a';
  const sign = v >= 0 ? '+' : '';
  return `${sign}${v.toFixed(2)} MB/min`;
}

function printLoopMarkdown(report) {
  const { target, system, result } = report;
  const s = result.summary;
  const hasRoaring = s.roaringUsed !== null;

  console.log(`## Loop: \`${result.loop}\` — \`${target.label}\``);
  console.log();
  console.log(
    `- **Target:** \`${target.spec}\`${target.version ? ` (${target.version})` : ''} | **Node:** ${system.node} (${system.platform}/${system.arch})`
  );
  console.log(
    `- **Duration:** ${result.durationSec.toFixed(1)}s | **Total iterations:** ${result.totalIterations.toLocaleString()} | **Throughput:** ${result.opsPerSec.toFixed(1)} ops/sec | **Batch/tick:** ${result.batchSize} | **dispose():** NEVER called`
  );
  console.log();

  console.log(`### Summary`);
  console.log();
  console.log(`| Metric | Start | Peak | End | 2nd-half slope | 2nd-half spread |`);
  console.log(`|---|---:|---:|---:|---:|---:|`);
  const row = (label, m) => {
    if (!m) return;
    console.log(
      `| ${label} | ${fmtMB(m.startMB)} | ${fmtMB(m.peakMB)} | ${fmtMB(m.endMB)} | ${fmtSlope(m.secondHalfSlopeMBPerMin)} | ${fmtMB(m.secondHalfRangeMB)} |`
    );
  };
  row('RSS', s.rss);
  row('heapUsed', s.heapUsed);
  row('external', s.external);
  row('arrayBuffers', s.arrayBuffers);
  if (hasRoaring) row('roaringUsedMemory', s.roaringUsed);
  console.log();

  // Print time-series (if > 40 samples, thin to ~25 evenly spaced points + final point for readability)
  const samples = result.samples;
  const maxRows = 30;
  const stride = samples.length > maxRows ? Math.ceil(samples.length / maxRows) : 1;

  console.log(`### Time-series samples${stride > 1 ? ` (showing every ${stride} samples + final; full series in --json)` : ''}`);
  console.log();
  if (hasRoaring) {
    console.log(`| Time (s) | Iterations | RSS | heapUsed | external | arrayBuffers | roaringUsed |`);
    console.log(`|---:|---:|---:|---:|---:|---:|---:|`);
  } else {
    console.log(`| Time (s) | Iterations | RSS | heapUsed | external | arrayBuffers |`);
    console.log(`|---:|---:|---:|---:|---:|---:|`);
  }
  for (let i = 0; i < samples.length; i++) {
    if (i % stride !== 0 && i !== samples.length - 1) continue;
    const pt = samples[i];
    if (hasRoaring) {
      console.log(
        `| ${pt.tSec.toFixed(1)} | ${pt.iterations.toLocaleString()} | ${fmtMB(pt.rssMB)} | ${fmtMB(pt.heapUsedMB)} | ${fmtMB(pt.externalMB)} | ${fmtMB(pt.arrayBuffersMB)} | ${fmtMB(pt.roaringUsedMB)} |`
      );
    } else {
      console.log(
        `| ${pt.tSec.toFixed(1)} | ${pt.iterations.toLocaleString()} | ${fmtMB(pt.rssMB)} | ${fmtMB(pt.heapUsedMB)} | ${fmtMB(pt.externalMB)} | ${fmtMB(pt.arrayBuffersMB)} |`
      );
    }
  }
  console.log();
}

function runIsolatedLoopSubprocess(targetSpec, loopName, opts) {
  const args = [
    __filename,
    '--target',
    targetSpec,
    '--loop',
    loopName,
    '--duration',
    String(opts.durationSec),
    '--sample-interval',
    String(opts.sampleIntervalMs),
    '--json',
  ];
  if (opts.batch !== null) {
    args.push('--batch', String(opts.batch));
  }
  const res = spawnSync(process.execPath, args, {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  if (res.status !== 0) {
    throw new Error(`Memory loop "${loopName}" for "${targetSpec}" failed (exit ${res.status})`);
  }
  return JSON.parse(res.stdout);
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

function printCompareSummary(nativeReports, candReports) {
  console.log(`# Memory Benchmark Comparison — \`${candReports[0].target.label}\` vs \`native\``);
  console.log();
  console.log(`| Loop | Target | Ops/sec | Start RSS | Peak RSS | End RSS | RSS 2nd-half slope | Peak external | End external |`);
  console.log(`|---|---|---:|---:|---:|---:|---:|---:|---:|`);
  for (let i = 0; i < nativeReports.length; i++) {
    for (const rep of [nativeReports[i], candReports[i]]) {
      const r = rep.result;
      const s = r.summary;
      console.log(
        `| ${r.loop} | ${rep.target.label} | ${r.opsPerSec.toFixed(1)} | ${fmtMB(s.rss.startMB)} | ${fmtMB(s.rss.peakMB)} | ${fmtMB(s.rss.endMB)} | ${fmtSlope(s.rss.secondHalfSlopeMBPerMin)} | ${fmtMB(s.external.peakMB)} | ${fmtMB(s.external.endMB)} |`
      );
    }
  }
  console.log();
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const loopsToRun = opts.loop === 'all' ? ['request-loop', 'deserialize-loop'] : [opts.loop];

  // Compare mode: run native loops sequentially, then candidate loops sequentially (all in isolated child processes).
  if (opts.compare) {
    const nativeReports = [];
    for (const lp of loopsToRun) {
      nativeReports.push(runIsolatedLoopSubprocess('native', lp, opts));
    }
    const candReports = [];
    for (const lp of loopsToRun) {
      candReports.push(runIsolatedLoopSubprocess(opts.compare, lp, opts));
    }
    if (opts.json) {
      console.log(JSON.stringify({ native: nativeReports, candidate: candReports }, null, 2));
    } else {
      printCompareSummary(nativeReports, candReports);
      for (const rep of nativeReports) printLoopMarkdown(rep);
      for (const rep of candReports) printLoopMarkdown(rep);
    }
    return;
  }

  // Multi-loop single target: isolate each loop in its own sequential child process so start RSS is clean.
  if (loopsToRun.length > 1) {
    const reports = [];
    for (const lp of loopsToRun) {
      reports.push(runIsolatedLoopSubprocess(opts.target, lp, opts));
    }
    if (opts.json) {
      console.log(JSON.stringify({ target: reports[0].target, system: reports[0].system, loops: reports.map((r) => r.result) }, null, 2));
    } else {
      console.log(`# Roaring Sustained Memory Benchmarks — \`${reports[0].target.label}\``);
      console.log();
      for (const rep of reports) {
        printLoopMarkdown(rep);
      }
    }
    return;
  }

  // Single loop directly in this process
  const loopName = loopsToRun[0];
  const target = await loadTarget(opts.target);
  const ds = buildMemoryDatasets(target);
  const result = await runSingleLoop(target, ds, loopName, opts);
  delete result._sink;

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
    result,
  };

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`# Roaring Sustained Memory Benchmark — \`${target.label}\``);
    console.log();
    printLoopMarkdown(report);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
