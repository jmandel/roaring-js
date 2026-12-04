#!/usr/bin/env node
"use strict";

/**
 * Differential test harness CLI for RoaringBitmap32 against native roaring@2.7.0.
 * Zero external runtime dependencies (Node.js built-ins + require('roaring')).
 */

const path = require("node:path");
const { performance } = require("node:perf_hooks");
const { SuiteContext } = require("./context");
const { runUnitSuite } = require("./suites/unit");
const { runEdgeSuite } = require("./suites/edge");
const { runFormatsSuite } = require("./suites/formats");
const { runFrozenSuite } = require("./suites/frozen");
const { runIteratorsSuite } = require("./suites/iterators");
const { runFuzzSuite } = require("./suites/fuzz");

const ALL_SUITES = ["unit", "edge", "formats", "frozen", "iterators", "fuzz"];

function printHelp() {
  console.log(`
Differential Test Harness for RoaringBitmap32 (reference: native roaring@2.7.0)

Usage:
  node harness/run.js [options]

Options:
  --candidate <path|native>   Candidate module path or "native" (default: native)
  --reference <path|native>   Reference module path or "native" (default: native)
  --suite <list>              all | unit | edge | formats | frozen | iterators | fuzz
                              Comma-separated lists supported (default: all)
  --formats <all|portable>    Serialization formats to test (default: all)
                              Use "portable" for Step 2 before croaring/frozen are built
  --seeds <n>                 Number of PRNG seeds for fuzz suite (default: 15)
  --steps <n>                 Number of random ops per fuzz seed (default: 120)
  --seed <s1>                 Run a single specific fuzz seed (int or string)
  --pool <n>                  Bitmap pool size for fuzz suite (default: 6)
  --relaxed-stats             Compare logical statistics() fields instead of exact container breakdown
  --fail-fast                 Stop immediately on first failure
  --verbose                   Print each passing test case
  --help, -h                  Show this help message
`.trim());
}

function parseArgs(argv) {
  const opts = {
    candidateArg: "native",
    referenceArg: "native",
    suite: "all",
    formats: "all",
    seeds: 15,
    steps: 120,
    singleSeed: null,
    poolSize: 6,
    relaxedStats: false,
    failFast: false,
    verbose: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) {
        throw new Error(`Missing value for option ${arg}`);
      }
      return argv[++i];
    };

    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--candidate") {
      opts.candidateArg = next();
    } else if (arg.startsWith("--candidate=")) {
      opts.candidateArg = arg.slice("--candidate=".length);
    } else if (arg === "--reference") {
      opts.referenceArg = next();
    } else if (arg.startsWith("--reference=")) {
      opts.referenceArg = arg.slice("--reference=".length);
    } else if (arg === "--suite") {
      opts.suite = next();
    } else if (arg.startsWith("--suite=")) {
      opts.suite = arg.slice("--suite=".length);
    } else if (arg === "--formats") {
      opts.formats = next();
    } else if (arg.startsWith("--formats=")) {
      opts.formats = arg.slice("--formats=".length);
    } else if (arg === "--seeds") {
      opts.seeds = Number(next());
    } else if (arg.startsWith("--seeds=")) {
      opts.seeds = Number(arg.slice("--seeds=".length));
    } else if (arg === "--steps") {
      opts.steps = Number(next());
    } else if (arg.startsWith("--steps=")) {
      opts.steps = Number(arg.slice("--steps=".length));
    } else if (arg === "--seed") {
      const raw = next();
      opts.singleSeed = /^-?\d+$/.test(raw) ? Number(raw) : raw;
    } else if (arg.startsWith("--seed=")) {
      const raw = arg.slice("--seed=".length);
      opts.singleSeed = /^-?\d+$/.test(raw) ? Number(raw) : raw;
    } else if (arg === "--pool") {
      opts.poolSize = Number(next());
    } else if (arg.startsWith("--pool=")) {
      opts.poolSize = Number(arg.slice("--pool=".length));
    } else if (arg === "--relaxed-stats") {
      opts.relaxedStats = true;
    } else if (arg === "--fail-fast") {
      opts.failFast = true;
    } else if (arg === "--verbose" || arg === "-v") {
      opts.verbose = true;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (opts.formats !== "all" && opts.formats !== "portable") {
    throw new Error(`Invalid --formats value "${opts.formats}" (expected "all" or "portable")`);
  }
  if (!Number.isInteger(opts.seeds) || opts.seeds < 1) {
    throw new Error(`Invalid --seeds value: ${opts.seeds}`);
  }
  if (!Number.isInteger(opts.steps) || opts.steps < 1) {
    throw new Error(`Invalid --steps value: ${opts.steps}`);
  }
  if (!Number.isInteger(opts.poolSize) || opts.poolSize < 2) {
    throw new Error(`Invalid --pool value: ${opts.poolSize} (must be >= 2)`);
  }

  return opts;
}

function loadTarget(spec) {
  if (spec === "native") {
    // Load native roaring@2.7.0 from workspace root node_modules
    return require(path.resolve(__dirname, "..", "node_modules", "roaring"));
  }
  const resolved = spec.startsWith(".") || path.isAbsolute(spec) ? path.resolve(process.cwd(), spec) : spec;
  const mod = require(resolved);
  return mod && mod.default && !mod.RoaringBitmap32 ? mod.default : mod;
}

function resolveSuites(suiteArg) {
  if (suiteArg === "all") return ALL_SUITES.slice();
  const names = suiteArg
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const n of names) {
    if (!ALL_SUITES.includes(n)) {
      throw new Error(`Unknown suite "${n}". Valid suites: all, ${ALL_SUITES.join(", ")}`);
    }
  }
  return names;
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err.message}`);
    printHelp();
    process.exit(2);
  }

  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  const suites = resolveSuites(opts.suite);
  const refMod = loadTarget(opts.referenceArg);
  const candMod = loadTarget(opts.candidateArg);

  const suiteRunners = {
    unit: runUnitSuite,
    edge: runEdgeSuite,
    formats: runFormatsSuite,
    frozen: runFrozenSuite,
    iterators: runIteratorsSuite,
    fuzz: runFuzzSuite,
  };

  console.log("RoaringBitmap32 Differential Test Harness");
  console.log(
    `  reference : ${opts.referenceArg} (roaring ${refMod.PackageVersion || "?"} / CRoaring ${refMod.CRoaringVersion || "?"})`,
  );
  console.log(
    `  candidate : ${opts.candidateArg}${candMod === refMod ? " (self-check)" : ` (version ${candMod.PackageVersion || "custom"})`}`,
  );
  console.log(`  suites    : ${suites.join(", ")}`);
  console.log(`  formats   : ${opts.formats}`);
  if (suites.includes("fuzz")) {
    console.log(
      `  fuzz      : ${opts.singleSeed !== null ? `seed=${opts.singleSeed}` : `seeds=${opts.seeds}`}, steps=${opts.steps}, pool=${opts.poolSize}`,
    );
  }
  console.log("");

  const startAll = performance.now();
  let totalPassed = 0;
  let totalFailed = 0;
  let totalSkipped = 0;
  let totalChecks = 0;

  for (const name of suites) {
    const t0 = performance.now();
    const ctx = new SuiteContext(name, refMod, candMod, opts);
    suiteRunners[name](ctx);
    const ms = (performance.now() - t0).toFixed(1);

    totalPassed += ctx.passed;
    totalFailed += ctx.failed;
    totalSkipped += ctx.skipped;
    totalChecks += ctx.checks;

    const status = ctx.failed === 0 ? "OK" : "FAIL";
    const skipStr = ctx.skipped > 0 ? `, ${ctx.skipped} skipped` : "";
    console.log(
      `[${status.padEnd(4)}] ${name.padEnd(10)} ${ctx.passed} passed, ${ctx.failed} failed${skipStr} (${ctx.checks} checks, ${ms} ms)`,
    );

    if (ctx.aborted && opts.failFast) {
      break;
    }
  }

  const totalMs = (performance.now() - startAll).toFixed(1);
  console.log("");
  console.log(
    `Summary: ${totalPassed} passed, ${totalFailed} failed, ${totalSkipped} skipped (${totalChecks} differential checks) in ${totalMs} ms`,
  );

  process.exit(totalFailed === 0 ? 0 : 1);
}

main();
