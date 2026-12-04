"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const pure = require("../ts/dist/index.cjs");
const { RoaringBitmap32, RoaringBitmap64 } = pure;

let passed = 0;
const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

function makePrng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ============================================================================
// 1. Corrupt bitset / unsorted array caught by validate() (Option 2: CRoaring
//    portable_deserialize_safe + roaring_bitmap_internal_validate split)
// ============================================================================

test("validate() catches 1-bit flip in single-container bitset & accepts valid bitmaps", () => {
  const bm = new RoaringBitmap32();
  for (let i = 0; i < 10000; i += 2) bm.add(i); // 5,000 elements => bitset container
  assert.strictEqual(bm.size, 5000);
  assert.strictEqual(bm.validate(), true);

  const bytes = bm.serialize("portable");
  const valid = RoaringBitmap32.deserialize(bytes, "portable");
  assert.strictEqual(valid.isEqual(bm), true);
  assert.strictEqual(valid.validate(), true);

  // Header for 1 non-run container: 4B cookie + 4B size + 4B desc + 4B offset = 16 bytes
  const payloadOff = 16;
  assert.strictEqual(bytes.length, payloadOff + 8192);

  // Flip an unset bit -> actual popcount becomes 5001 != header 5000
  const corruptAdd = Uint8Array.from(bytes);
  corruptAdd[payloadOff] ^= 0x02;
  const dsAdd = RoaringBitmap32.deserialize(corruptAdd, "portable");
  assert.strictEqual(dsAdd.validate(), false, "expected validate() to reject corrupt bitset (+1 bit)");

  // Flip a set bit -> actual popcount becomes 4999 != header 5000
  const corruptSub = Uint8Array.from(bytes);
  corruptSub[payloadOff] ^= 0x01;
  const dsSub = RoaringBitmap32.deserialize(corruptSub, "portable");
  assert.strictEqual(dsSub.validate(), false, "expected validate() to reject corrupt bitset (-1 bit)");

  // Frozen portable view also reports validate() === false on corrupt bitset
  const fvCorrupt = RoaringBitmap32.unsafeFrozenView(corruptAdd, "unsafe_frozen_portable");
  assert.strictEqual(fvCorrupt.validate(), false);
  const fvValid = RoaringBitmap32.unsafeFrozenView(bytes, "unsafe_frozen_portable");
  assert.strictEqual(fvValid.validate(), true);
});

test("validate() catches 1-bit flip in multi-container bitset & unsorted/duplicate arrays (single + packed + multi)", () => {
  const bm = new RoaringBitmap32();
  // key 0: array (100 elems)
  for (let i = 0; i < 100; i++) bm.add(i * 7);
  // key 1: bitset (6000 elems)
  for (let i = 0; i < 12000; i += 2) bm.add(65536 + i);
  // key 2: run (5000 contiguous elems)
  bm.addRange(2 * 65536 + 100, 2 * 65536 + 5100);
  bm.runOptimize();

  const bytes = bm.serialize("portable");
  const valid = RoaringBitmap32.deserialize(bytes, "portable");
  assert.strictEqual(valid.isEqual(bm), true);
  assert.strictEqual(valid.validate(), true);

  // Flip 1 bit near the middle of the bitset container payload
  // Layout: 4B cookie(run, nc=3) + 1B run-bitmap + 3*4B descs = 17B; no offset header since nc < 4
  // key 0 array = 200B -> key 1 bitset starts at 17 + 200 = 217
  const bsOff = 17 + 200;
  const corrupt = Uint8Array.from(bytes);
  corrupt[bsOff + 4096] ^= 0x80;
  const dsCorrupt = RoaringBitmap32.deserialize(corrupt, "portable");
  assert.strictEqual(dsCorrupt.validate(), false, "expected validate() to reject corrupt multi-container bitset");

  // Unsorted array in single-container portable
  const unsSingle = new Uint8Array([0x3b, 0x30, 0, 0, 0, 0, 0, 1, 0, 5, 0, 2, 0]);
  assert.strictEqual(RoaringBitmap32.deserialize(unsSingle, "portable").validate(), false);

  // Unsorted array in compact packed multi-container portable (len <= 512, 2 containers)
  const smallMulti = new RoaringBitmap32([1, 5, 10, 65536 + 2, 65536 + 8]);
  const smBytes = smallMulti.serialize("portable");
  assert.strictEqual(RoaringBitmap32.deserialize(smBytes, "portable").validate(), true);
  // Swap the last two u16 values (2, 8) -> (8, 2)
  const smCorrupt = Uint8Array.from(smBytes);
  const n = smCorrupt.length;
  smCorrupt[n - 4] = 8;
  smCorrupt[n - 2] = 2;
  assert.strictEqual(RoaringBitmap32.deserialize(smCorrupt, "portable").validate(), false);

  // Verify unsafeFrozenView remains valid on non-corrupt portable & frozen_croaring buffers
  const fv = RoaringBitmap32.unsafeFrozenView(bytes, "unsafe_frozen_portable");
  assert.strictEqual(fv.size, bm.size);
  assert.strictEqual(fv.has(65536 + 100), true);
  assert.strictEqual(fv.has(65536 + 101), false);
  assert.strictEqual(fv.validate(), true);

  const fcBytes = bm.serialize("unsafe_frozen_croaring");
  const fvc = RoaringBitmap32.unsafeFrozenView(fcBytes, "unsafe_frozen_croaring");
  assert.strictEqual(fvc.validate(), true);
});

// ============================================================================
// 2. Corrupt frozen-croaring TYPECODE_ARRAY with card > 4096 rejected
// ============================================================================

const FROZEN_COOKIE = 13766; // 0x35C6
const TYPECODE_BITSET = 1;
const TYPECODE_ARRAY = 2;

function craftSingleContainerFrozenCroaring(typecode, card) {
  // CRoaring frozen layout for 1 container:
  //   Payload:
  //     array (TYPECODE_ARRAY=2): card * 2 bytes
  //     bitset (TYPECODE_BITSET=1): 8192 bytes
  //   Trailer:
  //     keys (1 * 2B), counts (1 * 2B), typecodes (1 * 1B), header (4B: (1 << 15) | FROZEN_COOKIE)
  const payloadBytes = typecode === TYPECODE_ARRAY ? card * 2 : 8192;
  const total = payloadBytes + 9;
  const buf = new Uint8Array(total);
  const dv = new DataView(buf.buffer);

  if (typecode === TYPECODE_ARRAY) {
    for (let i = 0; i < card; i++) {
      dv.setUint16(i * 2, i, true);
    }
  } else {
    for (let i = 0; i < card; i++) {
      buf[i >>> 3] |= 1 << (i & 7);
    }
  }

  dv.setUint16(payloadBytes, 0, true); // key = 0
  dv.setUint16(payloadBytes + 2, card - 1, true); // cnt = card - 1
  buf[payloadBytes + 4] = typecode;
  dv.setUint32(payloadBytes + 5, ((1 << 15) | FROZEN_COOKIE) >>> 0, true);
  return buf;
}

test("frozen-croaring rejects TYPECODE_ARRAY with card > 4096 (card = 4097)", () => {
  // Valid boundary: TYPECODE_ARRAY with card = 4096 succeeds
  const validArr = craftSingleContainerFrozenCroaring(TYPECODE_ARRAY, 4096);
  const fvOk = RoaringBitmap32.unsafeFrozenView(validArr, "unsafe_frozen_croaring");
  assert.strictEqual(fvOk.size, 4096);
  const dsOk = RoaringBitmap32.deserialize(validArr, "unsafe_frozen_croaring");
  assert.strictEqual(dsOk.size, 4096);

  // Invalid: TYPECODE_ARRAY with card = 4097 must be rejected by both unsafeFrozenView & deserialize
  const badArr = craftSingleContainerFrozenCroaring(TYPECODE_ARRAY, 4097);
  assert.throws(
    () => RoaringBitmap32.unsafeFrozenView(badArr, "unsafe_frozen_croaring"),
    /frozen|deserializ|invalid/i,
    "expected unsafeFrozenView to reject TYPECODE_ARRAY with card=4097",
  );
  assert.throws(
    () => RoaringBitmap32.deserialize(badArr, "unsafe_frozen_croaring"),
    /frozen|deserializ|invalid/i,
    "expected deserialize to reject TYPECODE_ARRAY with card=4097",
  );
});

test("frozen-croaring rejects TYPECODE_BITSET with card <= 4096 (card = 4096)", () => {
  // Valid boundary: TYPECODE_BITSET with card = 4097 succeeds
  const validBs = craftSingleContainerFrozenCroaring(TYPECODE_BITSET, 4097);
  const fvOk = RoaringBitmap32.unsafeFrozenView(validBs, "unsafe_frozen_croaring");
  assert.strictEqual(fvOk.size, 4097);

  // Invalid: TYPECODE_BITSET with card = 4096 must be rejected
  const badBs = craftSingleContainerFrozenCroaring(TYPECODE_BITSET, 4096);
  assert.throws(
    () => RoaringBitmap32.unsafeFrozenView(badBs, "unsafe_frozen_croaring"),
    /frozen|deserializ|invalid/i,
    "expected unsafeFrozenView to reject TYPECODE_BITSET with card=4096",
  );
  assert.throws(
    () => RoaringBitmap32.deserialize(badBs, "unsafe_frozen_croaring"),
    /frozen|deserializ|invalid/i,
    "expected deserialize to reject TYPECODE_BITSET with card=4096",
  );
});

// ============================================================================
// 3. Zero hardcoded build paths & Wasm adapter completely removed from ts/dist
// ============================================================================

test("ts/dist bundles contain zero hardcoded local paths or file:// URLs", () => {
  const root = path.resolve(__dirname, "..");
  for (const rel of ["ts/dist/index.cjs", "ts/dist/index.mjs"]) {
    const full = path.join(root, rel);
    assert.strictEqual(fs.existsSync(full), true, `missing bundle: ${rel}`);
    const text = fs.readFileSync(full, "utf8");
    assert.strictEqual(/\/home\/|\/Users\//.test(text), false, `${rel} contains local home directory path`);
    assert.strictEqual(/file:\/\//.test(text), false, `${rel} contains file://`);
  }
  const wasmPath = path.join(root, "dist/roaring.wasm");
  if (fs.existsSync(wasmPath)) {
    const wasmLatin1 = fs.readFileSync(wasmPath).toString("latin1");
    assert.strictEqual(/\/home\/|\/Users\//.test(wasmLatin1), false, "dist/roaring.wasm contains local home directory path");
  }
  // Wasm adapter files & exports must be absent
  assert.strictEqual(fs.existsSync(path.join(root, "ts/dist/roaring-kernels.wasm")), false);
  assert.strictEqual(fs.existsSync(path.join(root, "ts/dist/index-wasm.cjs")), false);
  for (const removed of [
    "enableWasm",
    "enableWasmSync",
    "disableWasm",
    "isWasmEnabled",
    "setWasmAccelerator",
    "getWasmAccelerator",
    "getWasmMemoryBytes",
  ]) {
    assert.strictEqual(pure[removed], undefined, `expected removed export ${removed} to be undefined`);
  }
});

// ============================================================================
// 4. Multi-key orMany(8000) & repeated andNotInPlace(8000) correctness & speed
// ============================================================================

test("multi-key orMany(8000) matches exact ground truth (mixed + arrays/runs)", () => {
  const NUM_KEYS = 32;
  const UNIVERSE = NUM_KEYS * 65536;
  const rand = makePrng(0x20261204);

  // Build 8,000 deserialized bitmaps across 32 keys: mixed arrays, runs, bitsets, and empties
  const bmsMixed = [];
  const expectedMixed = new Uint8Array(UNIVERSE >>> 3);
  const setBit = (arr, v) => {
    arr[v >>> 3] |= 1 << (v & 7);
  };

  for (let i = 0; i < 8000; i++) {
    const bm = new RoaringBitmap32();
    const kind = i % 20;
    if (kind === 0) {
      // empty bitmap
    } else if (kind === 1 && i < 200) {
      // occasional bitset container on a random key
      const k = Math.floor(rand() * NUM_KEYS);
      const base = k << 16;
      const start = Math.floor(rand() * 20000);
      for (let x = 0; x < 9000; x += 2) {
        const v = base + start + x;
        bm.add(v);
        setBit(expectedMixed, v);
      }
    } else {
      const nc = 1 + Math.floor(rand() * 4);
      for (let c = 0; c < nc; c++) {
        const k = Math.floor(rand() * NUM_KEYS);
        const base = k << 16;
        if (rand() < 0.3) {
          const s = Math.floor(rand() * 65000);
          const len = 8 + Math.floor(rand() * 120);
          bm.addRange(base + s, base + s + len);
          for (let v = base + s; v < base + s + len; v++) setBit(expectedMixed, v);
        } else {
          const n = 2 + Math.floor(rand() * 16);
          for (let j = 0; j < n; j++) {
            const v = base + Math.floor(rand() * 65536);
            bm.add(v);
            setBit(expectedMixed, v);
          }
        }
      }
      bm.runOptimize();
    }
    bmsMixed.push(RoaringBitmap32.deserialize(bm.serialize("portable"), "portable"));
  }

  const t0 = performance.now();
  const resMixed = RoaringBitmap32.orMany(bmsMixed);
  const dtMixed = performance.now() - t0;

  let expectedCount = 0;
  for (let i = 0; i < expectedMixed.length; i++) {
    let byte = expectedMixed[i];
    while (byte) {
      expectedCount++;
      byte &= byte - 1;
    }
  }
  assert.strictEqual(resMixed.size, expectedCount, "orMany(8000) mixed cardinality mismatch");
  const out = resMixed.toUint32Array();
  assert.strictEqual(out.length, expectedCount);
  for (let i = 0; i < out.length; i++) {
    const v = out[i];
    assert.strictEqual((expectedMixed[v >>> 3] >>> (v & 7)) & 1, 1, `unexpected bit ${v}`);
  }
  assert.ok(dtMixed < 5000, `orMany(8000) mixed unexpectedly slow: ${dtMixed.toFixed(1)} ms`);

  // Also test arrays + runs only (exercises orManyHeapRunKeys path across >64 keys)
  const bmsRuns = [];
  const refRuns = new RoaringBitmap32();
  for (let i = 0; i < 8000; i++) {
    const bm = new RoaringBitmap32();
    const nc = 1 + (i % 3);
    for (let c = 0; c < nc; c++) {
      const k = Math.floor(rand() * 96);
      const base = k << 16;
      if ((i + c) % 2 === 0) {
        const s = Math.floor(rand() * 65000);
        const len = 10 + Math.floor(rand() * 60);
        bm.addRange(base + s, base + s + len);
        refRuns.addRange(base + s, base + s + len);
      } else {
        for (let j = 0; j < 6; j++) {
          const v = base + Math.floor(rand() * 65536);
          bm.add(v);
          refRuns.add(v);
        }
      }
    }
    bm.runOptimize();
    bmsRuns.push(RoaringBitmap32.deserialize(bm.serialize("portable"), "portable"));
  }
  const resRuns = RoaringBitmap32.orMany(bmsRuns);
  assert.strictEqual(resRuns.isEqual(refRuns), true, "orMany(8000) >64-key arrays/runs mismatch");
});

test("repeated andNotInPlace(8000) matches exact set difference & fast path", () => {
  const NUM_KEYS = 32;
  const rand = makePrng(0x9e3779b9);

  // Build large accumulator (~200k elements across 32 keys: bitsets, runs, arrays)
  const acc = new RoaringBitmap32();
  for (let k = 0; k < NUM_KEYS; k++) {
    const base = k << 16;
    if (k % 4 === 0) {
      // array container (~2000 sparse elements)
      for (let j = 0; j < 2000; j++) acc.add(base + j * 31);
    } else if (k % 4 === 1) {
      // run container (5 runs)
      for (let r = 0; r < 5; r++) acc.addRange(base + r * 12000, base + r * 12000 + 4000);
    } else {
      // bitset container (~8000 even elements)
      for (let j = 0; j < 16000; j += 2) acc.add(base + j);
    }
  }
  acc.runOptimize();
  const initialAcc = acc.clone();

  // Build 8,000 small/medium RHS bitmaps to subtract
  const subs = [];
  for (let i = 0; i < 8000; i++) {
    const b = new RoaringBitmap32();
    const nc = 1 + (i % 3);
    for (let c = 0; c < nc; c++) {
      const k = Math.floor(rand() * NUM_KEYS);
      const base = k << 16;
      if (i % 50 === 0) {
        // occasional run RHS
        const s = Math.floor(rand() * 60000);
        b.addRange(base + s, base + s + 500);
      } else if (i % 500 === 0) {
        // occasional bitset RHS
        for (let j = 0; j < 10000; j += 2) b.add(base + j);
      } else {
        // sparse array RHS
        const n = 2 + Math.floor(rand() * 12);
        for (let j = 0; j < n; j++) b.add(base + Math.floor(rand() * 65536));
      }
    }
    b.runOptimize();
    subs.push(RoaringBitmap32.deserialize(b.serialize("portable"), "portable"));
  }

  const t0 = performance.now();
  for (let i = 0; i < subs.length; i++) {
    acc.andNotInPlace(subs[i]);
  }
  const dt = performance.now() - t0;

  // Verify exact mathematical identity: (((A \ B0) \ B1) ... \ Bn) == A \ (B0 ∪ B1 ∪ ... ∪ Bn)
  const allSubs = RoaringBitmap32.orMany(subs);
  const expected = RoaringBitmap32.andNot(initialAcc, allSubs);
  assert.strictEqual(acc.size, expected.size, "andNotInPlace(8000) size mismatch");
  assert.strictEqual(acc.isEqual(expected), true, "andNotInPlace(8000) content mismatch");
  assert.ok(dt < 5000, `andNotInPlace(8000) unexpectedly slow: ${dt.toFixed(1)} ms`);
});

test("RoaringBitmap64 smoke test via pure-TS bundle", () => {
  const beforeCount = RoaringBitmap64.getInstancesCount();
  const a = new RoaringBitmap64([0n, 42n, 0xffffffffn, 0x100000000n, 0xffffffffffffffffn]);
  const b = new RoaringBitmap64([42n, 0x100000000n, 1n << 55n]);
  assert.strictEqual(RoaringBitmap64.getInstancesCount(), beforeCount + 2);
  const ro = a.asReadonlyView();
  assert.strictEqual(RoaringBitmap64.getInstancesCount(), beforeCount + 2);
  assert.strictEqual(ro.isFrozen, true);
  assert.strictEqual(ro.size, 5n);

  assert.deepStrictEqual(RoaringBitmap64.and(a, b).toArray(), [42n, 0x100000000n]);
  assert.deepStrictEqual(RoaringBitmap64.andNot(a, b).toArray(), [0n, 0xffffffffn, 0xffffffffffffffffn]);
  assert.strictEqual(a.orCardinality(b), 6n);
  assert.strictEqual(a.andCardinality(b), 2n);
  assert.strictEqual(a.andNotCardinality(b), 3n);
  assert.strictEqual(a.xorCardinality(b), 4n);

  const bytes = a.serialize("portable");
  const restored = RoaringBitmap64.deserialize(bytes, "portable");
  assert.strictEqual(restored.isEqual(a), true);
});

test("single- and multi-container unsorted/duplicate inputs (>64 values) via ctor, from, addMany, copyFrom, removeMany", () => {
  const patterns = {
    "sorted unique": (n) => Array.from({ length: n }, (_, i) => i * 2),
    "reversed unique": (n) => Array.from({ length: n }, (_, i) => (n - i) * 2),
    "sorted with dup": (n) => {
      const a = Array.from({ length: n }, (_, i) => i * 2);
      if (n >= 2) a[n - 1] = a[n - 2];
      return a;
    },
    "unsorted with dups (single container)": (n) =>
      Array.from({ length: n }, (_, i) => (i * 7919) % Math.max(1, n >> 1)),
    "heavy dups >4096 collapsing to <=4096 (single container)": (n) =>
      Array.from({ length: n }, (_, i) => (i * 997) % 500),
    "unsorted multi-container with dups": (n) =>
      Array.from({ length: n }, (_, i) => ((i * 7919) % 4) * 65536 + ((i * 104729) % 50000)),
  };

  const lengths = [8, 31, 32, 33, 64, 65, 100, 1000, 4096, 4097, 5000];

  const verifyBitmap = (bm, want, label) => {
    assert.strictEqual(bm.validate(), true, `${label}: validate() failed`);
    assert.strictEqual(bm.size, want.length, `${label}: size mismatch`);
    const arr = bm.toArray();
    assert.strictEqual(arr.length, want.length, `${label}: toArray length mismatch`);
    for (let i = 0; i < want.length; i++) {
      if (arr[i] !== want[i]) {
        assert.fail(`${label}: toArray[${i}] = ${arr[i]}, expected ${want[i]}`);
      }
    }
    if (want.length > 0) {
      assert.strictEqual(bm.has(want[0]), true, `${label}: missing first`);
      assert.strictEqual(bm.has(want[want.length - 1]), true, `${label}: missing last`);
      assert.strictEqual(bm.has(want[want.length >> 1]), true, `${label}: missing mid`);
      assert.strictEqual(bm.has(0xfffffffe), false, `${label}: unexpected hit`);
    }
    const iterArr = [];
    for (const v of bm) iterArr.push(v);
    assert.strictEqual(iterArr.length, want.length, `${label}: iterator length mismatch`);
    const ser = bm.serialize("portable");
    const round = RoaringBitmap32.deserialize(ser, "portable");
    assert.strictEqual(round.validate(), true, `${label}: roundtrip validate() failed`);
    assert.strictEqual(round.isEqual(bm), true, `${label}: roundtrip mismatch`);
  };

  for (const [name, mk] of Object.entries(patterns)) {
    for (const n of lengths) {
      const jsArr = mk(n);
      const u32Arr = Uint32Array.from(jsArr);
      const want = [...new Set(jsArr)].sort((a, b) => a - b);

      verifyBitmap(new RoaringBitmap32(jsArr), want, `ctor(Array) ${name} n=${n}`);
      verifyBitmap(new RoaringBitmap32(u32Arr), want, `ctor(U32) ${name} n=${n}`);
      verifyBitmap(RoaringBitmap32.from(jsArr), want, `from(Array) ${name} n=${n}`);

      const bAdd = new RoaringBitmap32();
      bAdd.addMany(jsArr);
      verifyBitmap(bAdd, want, `addMany(Array) ${name} n=${n}`);

      const bAddU32 = new RoaringBitmap32();
      bAddU32.addMany(u32Arr);
      verifyBitmap(bAddU32, want, `addMany(U32) ${name} n=${n}`);

      // Also test addMany onto a non-empty bitmap and removeMany with unsorted >64 single-container
      const bNonEmpty = new RoaringBitmap32([1234567]);
      bNonEmpty.addMany(jsArr);
      assert.strictEqual(bNonEmpty.validate(), true);
      assert.strictEqual(bNonEmpty.has(1234567), true);
      bNonEmpty.removeMany(jsArr);
      assert.strictEqual(bNonEmpty.validate(), true);
      assert.deepStrictEqual(bNonEmpty.toArray(), [1234567]);
    }
  }
});

// ============================================================================
// Runner
// ============================================================================

let failed = 0;
for (const { name, fn } of tests) {
  try {
    fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed++;
    console.error(`  [FAIL] ${name}`);
    console.error(err);
  }
}
console.log(`\nPure-TS regressions: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
