"use strict";

const { diffValues, compareCall, compareBitmaps, comparePairwise } = require("./compare");

class FailureError extends Error {
  constructor(message, details = null) {
    super(message);
    this.name = "FailureError";
    this.details = details;
  }
}

class SuiteContext {
  constructor(suiteName, refMod, candMod, opts) {
    this.suiteName = suiteName;
    this.ref = refMod;
    this.cand = candMod;
    this.opts = opts;
    this.passed = 0;
    this.failed = 0;
    this.skipped = 0;
    this.checks = 0;
    this.failures = [];
    this.aborted = false;
  }

  check(label, diff) {
    this.checks++;
    if (diff) {
      throw new FailureError(`${label}: ${diff}`);
    }
  }

  checkEqual(label, refVal, candVal, opts) {
    this.checks++;
    const diff = diffValues(refVal, candVal, label, opts);
    if (diff) {
      throw new FailureError(diff);
    }
  }

  checkCall(label, refFn, candFn, opts) {
    this.checks++;
    const res = compareCall(refFn, candFn, label, opts);
    if (!res.ok) {
      throw new FailureError(res.diff);
    }
    return res;
  }

  checkBitmaps(label, refBmp, candBmp, opts = {}) {
    this.checks++;
    const diff = compareBitmaps(refBmp, candBmp, label, {
      formats: this.opts.formats,
      relaxedStats: this.opts.relaxedStats,
      ...opts,
    });
    if (diff) {
      throw new FailureError(diff);
    }
  }

  checkPairwise(label, refA, refB, candA, candB) {
    this.checks++;
    const diff = comparePairwise(refA, refB, candA, candB, label);
    if (diff) {
      throw new FailureError(diff);
    }
  }

  test(name, fn) {
    if (this.aborted) return;
    try {
      fn();
      this.passed++;
      if (this.opts.verbose) {
        console.log(`  [PASS] ${this.suiteName} :: ${name}`);
      }
    } catch (err) {
      this.failed++;
      const msg = err instanceof FailureError ? err.message : `${err.stack || err}`;
      const details = err instanceof FailureError ? err.details : null;
      this.failures.push({ suite: this.suiteName, name, message: msg, details });
      console.error(`  [FAIL] ${this.suiteName} :: ${name}`);
      console.error(`         ${msg.replace(/\n/g, "\n         ")}`);
      if (details) {
        console.error(details);
      }
      if (this.opts.failFast) {
        this.aborted = true;
      }
    }
  }

  skip(name, reason) {
    this.skipped++;
    if (this.opts.verbose) {
      console.log(`  [SKIP] ${this.suiteName} :: ${name} (${reason})`);
    }
  }
}

module.exports = { SuiteContext, FailureError };
