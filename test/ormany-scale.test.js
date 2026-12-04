'use strict';

const assert = require('node:assert/strict');
const { RoaringBitmap32 } = require('../js/index.cjs');
const { getWasmMemoryBytes } = require('../js/wasm-loader.js');

function test(name, fn) {
  const t0 = process.hrtime.bigint();
  fn();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log(`  PASS  ${name} (${ms.toFixed(1)} ms)`);
}

function makeReproBitmaps(n) {
  const xs = new Array(n);
  for (let i = 0; i < n; i++) {
    const b = new RoaringBitmap32();
    const s = (i * 31) % 64000;
    if (i % 3 === 0) {
      b.addRange(s, s + 20);
      b.runOptimize();
    } else {
      for (let k = 0; k < 10; k++) b.add(s + 3 * k);
    }
    xs[i] = RoaringBitmap32.deserialize(b.serialize('portable'), 'portable');
  }
  return xs;
}

console.log('Running orMany / xorMany scale & memory regression tests...');

test('orMany(2000 / 8000 loaded mixed run+array bitmaps + 2x shared empty) scales linearly', () => {
  const xs2k = makeReproBitmaps(2000);
  const xs8k = makeReproBitmaps(8000);
  const E = new RoaringBitmap32();
  const withEmpty8k = xs8k.flatMap((x) => [x, E, E]);

  const r2k = RoaringBitmap32.orMany(xs2k);
  assert.equal(r2k.size, 26670);

  const t0 = process.hrtime.bigint();
  const r8k = RoaringBitmap32.orMany(xs8k);
  const ms8k = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.equal(r8k.size, 60317);

  const t1 = process.hrtime.bigint();
  const rWithEmpty = RoaringBitmap32.orMany(withEmpty8k);
  const msEmpty = Number(process.hrtime.bigint() - t1) / 1e6;
  assert.equal(rWithEmpty.size, 60317);
  assert.ok(r8k.isEqual(rWithEmpty));
  assert.deepEqual(r8k.serialize('portable'), rWithEmpty.serialize('portable'));

  // Regression guard against O(N^2) blowup (was 354 ms / 1475 ms before fix; should be < 50 ms).
  assert.ok(ms8k < 50, `Expected orMany(8000) < 50 ms, got ${ms8k.toFixed(1)} ms`);
  assert.ok(msEmpty < 50, `Expected orMany(8000 + 16000 empty) < 50 ms, got ${msEmpty.toFixed(1)} ms`);
});

test('orMany(8000 x 8 keys) run-preserving adversarial case stays O(N log N)', () => {
  const n = 8000;
  const multi = new Array(n);
  for (let i = 0; i < n; i++) {
    const b = new RoaringBitmap32();
    for (let key = 0; key < 8; key++) {
      const base = (key << 16) + ((i * 7) % 50000);
      if (i % 3 === 0) {
        b.addRange(base, base + 20);
      } else {
        for (let k = 0; k < 10; k++) b.add(base + k);
      }
    }
    b.runOptimize();
    multi[i] = RoaringBitmap32.deserialize(b.serialize('portable'), 'portable');
  }

  const t0 = process.hrtime.bigint();
  const res = RoaringBitmap32.orMany(multi);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.equal(res.size, 400032);
  assert.equal(res.statistics().runContainers, 8);
  assert.ok(ms < 100, `Expected 8-key orMany(8000) < 100 ms, got ${ms.toFixed(1)} ms`);
});

test('orMany and xorMany batch > 4 MiB inputs cleanly without ballooning Wasm linear memory', () => {
  // Build 40 distinct ~320 KiB bitmaps (~12.8 MiB total flat bytes > 4 MiB batch cap).
  const bms = [];
  const expectedOr = new RoaringBitmap32();
  const expectedXor = new RoaringBitmap32();
  for (let i = 0; i < 40; i++) {
    const arr = new Uint32Array(40 * 4100);
    let p = 0;
    for (let k = 0; k < 40; k++) {
      const base = k << 16;
      for (let j = 0; j < 4100; j++) {
        arr[p++] = base + ((j * 13 + i * 7 + k * 3) & 0xffff);
      }
    }
    const raw = new RoaringBitmap32(arr);
    const loaded = RoaringBitmap32.deserialize(raw.serialize('portable'), 'portable');
    bms.push(loaded);
    expectedOr.orInPlace(loaded);
    expectedXor.xorInPlace(loaded);
  }

  const totalBytes = bms.reduce((s, b) => s + b.getSerializationSizeInBytes('portable'), 0);
  assert.ok(totalBytes > 12 * 1024 * 1024, `expected > 12 MiB input, got ${totalBytes}`);

  const wasmBefore = getWasmMemoryBytes();
  const gotOr = RoaringBitmap32.orMany(bms);
  const gotXor = RoaringBitmap32.xorMany(bms);
  const wasmAfter1 = getWasmMemoryBytes();

  // Repeat with 2x the input (~25.6 MiB): Wasm linear memory must not grow further.
  const bms2x = bms.concat(bms);
  const gotOr2x = RoaringBitmap32.orMany(bms2x);
  const wasmAfter2 = getWasmMemoryBytes();

  assert.ok(gotOr.isEqual(expectedOr), 'batched orMany must match pairwise orInPlace');
  assert.ok(gotOr2x.isEqual(expectedOr), 'batched 25.6 MiB orMany must match pairwise orInPlace');
  assert.ok(gotXor.isEqual(expectedXor), 'batched xorMany must match pairwise xorInPlace');

  const growth1MiB = (wasmAfter1 - wasmBefore) / (1024 * 1024);
  const growth2MiB = (wasmAfter2 - wasmAfter1) / (1024 * 1024);
  assert.ok(
    growth1MiB <= 6.0,
    `Expected <= 6 MiB Wasm growth for 12.8 MiB batched orMany/xorMany, got +${growth1MiB.toFixed(1)} MiB`,
  );
  assert.ok(
    growth2MiB <= 1.0,
    `Expected <= 1 MiB further Wasm growth for 25.6 MiB batched orMany, got +${growth2MiB.toFixed(1)} MiB`,
  );
});

test('orMany with all-empty and single-non-empty + empties', () => {
  const E = new RoaringBitmap32();
  const one = new RoaringBitmap32();
  one.addRange(10, 500);
  one.runOptimize();
  const oneLoaded = RoaringBitmap32.deserialize(one.serialize('portable'), 'portable');

  assert.equal(RoaringBitmap32.orMany([E, E, E]).size, 0);
  const r = RoaringBitmap32.orMany([E, oneLoaded, E, E]);
  assert.ok(r.isEqual(oneLoaded));
  assert.deepEqual(r.serialize('portable'), oneLoaded.serialize('portable'));
  assert.notEqual(r, oneLoaded);
});

console.log('All orMany/xorMany scale & memory regression tests passed!');
