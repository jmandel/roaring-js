"use strict";

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const {
  RoaringBitmap64,
  RoaringBitmap64Iterator,
  RoaringBitmap64ReverseIterator,
  SerializationFormat64,
} = require("../js/bitmap64");

const MAX_U64 = 0xffffffffffffffffn;
const SPAN_U64 = 0x10000000000000000n;
const FROZEN_ERR = /This bitmap is frozen and cannot be modified/;

let passed = 0;
const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

// ============================================================================
// 1. Boundary Values, Strict Non-Coercion & Basic Properties
// ============================================================================

test("boundary 64-bit values across full [0n, 2^64 - 1n] range", () => {
  const vals = [
    0n,
    1n,
    0xffffn,
    0x10000n,
    0xffffffffn,
    0x100000000n,
    0x100000001n,
    (1n << 53n) - 1n,
    1n << 53n,
    (1n << 53n) + 1n,
    (1n << 63n) - 1n,
    1n << 63n,
    (1n << 63n) + 1n,
    MAX_U64 - 1n,
    MAX_U64,
  ];
  const bm = new RoaringBitmap64(vals);
  assert.strictEqual(bm.size, BigInt(vals.length));
  assert.strictEqual(bm.isEmpty, false);
  assert.strictEqual(bm.isFrozen, false);
  assert.strictEqual(bm.minimum(), 0n);
  assert.strictEqual(bm.maximum(), MAX_U64);

  for (let i = 0; i < vals.length; i++) {
    const v = vals[i];
    assert.strictEqual(bm.has(v), true, `has(${v})`);
    assert.strictEqual(bm.contains(v), true);
    assert.strictEqual(bm.includes(v), true);
    assert.strictEqual(bm.rank(v), BigInt(i + 1));
    assert.strictEqual(bm.select(i), v);
    assert.strictEqual(bm.select(BigInt(i)), v);
    assert.strictEqual(bm.at(i), v);
    assert.strictEqual(bm.at(BigInt(i)), v);
    assert.strictEqual(bm.at(i - vals.length), v);
    assert.strictEqual(bm.at(BigInt(i - vals.length)), v);
    assert.strictEqual(bm.indexOf(v), BigInt(i));
    assert.strictEqual(bm.lastIndexOf(v), BigInt(i));
  }

  assert.strictEqual(bm.select(vals.length), undefined);
  assert.strictEqual(bm.select(BigInt(vals.length)), undefined);
  assert.strictEqual(bm.at(vals.length), undefined);
  assert.strictEqual(bm.at(-vals.length - 1), undefined);
  assert.deepStrictEqual(bm.toArray(), vals);
  assert.deepStrictEqual(bm.toReversed(), vals.slice().reverse());
});

test("empty bitmap conventions", () => {
  const bm = new RoaringBitmap64();
  assert.strictEqual(bm.size, 0n);
  assert.strictEqual(bm.isEmpty, true);
  assert.strictEqual(bm.minimum(), MAX_U64);
  assert.strictEqual(bm.maximum(), 0n);
  assert.strictEqual(bm.has(0n), false);
  assert.strictEqual(bm.rank(0n), 0n);
  assert.strictEqual(bm.rank(MAX_U64), 0n);
  assert.strictEqual(bm.select(0), undefined);
  assert.strictEqual(bm.select(0n), undefined);
  assert.strictEqual(bm.at(0), undefined);
  assert.strictEqual(bm.at(-1), undefined);
  assert.strictEqual(bm.indexOf(0n), -1n);
  assert.strictEqual(bm.lastIndexOf(0n), -1n);
  assert.strictEqual(bm.pop(), undefined);
  assert.strictEqual(bm.shift(), undefined);
  assert.strictEqual(bm.clear(), false);
  assert.deepStrictEqual(bm.toArray(), []);
  assert.deepStrictEqual(bm.toReversed(), []);
  assert.deepStrictEqual(bm.toJSON(), []);
  assert.strictEqual(bm.join(), "");
  assert.strictEqual(bm.contentToString(), "[]");
  assert.strictEqual(bm.toString(), "RoaringBitmap64");
});

test("strict BigInt domain — zero string, number, float, boolean, or out-of-range coercion", () => {
  const bm = new RoaringBitmap64([0n, 1n, 10n, 42n, 1n << 53n]);
  const badValues = [
    "10",
    "0",
    10,
    0,
    -0,
    1.5,
    NaN,
    Infinity,
    -Infinity,
    true,
    false,
    null,
    undefined,
    {},
    [],
    Symbol("x"),
    -1n,
    -100n,
    SPAN_U64,
    SPAN_U64 + 10n,
  ];

  for (const bad of badValues) {
    assert.strictEqual(bm.has(bad), false, `has(${String(bad)})`);
    assert.strictEqual(bm.contains(bad), false);
    assert.strictEqual(bm.includes(bad), false);
    assert.strictEqual(bm.rank(bad), 0n);
    assert.strictEqual(bm.indexOf(bad), -1n);
    assert.strictEqual(bm.lastIndexOf(bad), -1n);
    assert.strictEqual(bm.tryAdd(bad), false);
    assert.strictEqual(bm.delete(bad), false);
    assert.strictEqual(bm.remove(bad), false);
    assert.strictEqual(bm.add(bad), bm);
  }
  assert.strictEqual(bm.size, 5n);

  // select rejects strings, floats, negative, -0, out-of-range
  assert.strictEqual(bm.select("0"), undefined);
  assert.strictEqual(bm.select(-0), undefined);
  assert.strictEqual(bm.select(-1), undefined);
  assert.strictEqual(bm.select(-1n), undefined);
  assert.strictEqual(bm.select(1.5), undefined);
  assert.strictEqual(bm.select(NaN), undefined);
  assert.strictEqual(bm.select(Infinity), undefined);
  assert.strictEqual(bm.select(null), undefined);
  assert.strictEqual(bm.select(undefined), undefined);
  assert.strictEqual(bm.select(SPAN_U64), undefined);
});

// ============================================================================
// 2. Constructors & Bulk Performance
// ============================================================================

test("constructor overloads, calling without new, and bulk 100k construction", () => {
  // Without `new`
  const noNew = RoaringBitmap64([5n, 1n << 40n]);
  assert.ok(noNew instanceof RoaringBitmap64);
  assert.deepStrictEqual(noNew.toArray(), [5n, 1n << 40n]);

  // Number capacity hint -> empty
  const hint = new RoaringBitmap64(1000);
  assert.strictEqual(hint.size, 0n);

  // Copy constructor
  const copy = new RoaringBitmap64(noNew);
  assert.ok(copy.isEqual(noNew));
  copy.add(99n);
  assert.strictEqual(noNew.has(99n), false);

  // BigUint64Array & BigInt64Array (two's complement reinterpretation matching Int32Array in RoaringBitmap32)
  const u64 = new BigUint64Array([10n, 1n << 50n, MAX_U64]);
  assert.deepStrictEqual(new RoaringBitmap64(u64).toArray(), [10n, 1n << 50n, MAX_U64]);

  const i64 = new BigInt64Array([-1n, 0n, 5n]);
  assert.deepStrictEqual(new RoaringBitmap64(i64).toArray(), [0n, 5n, MAX_U64]);

  // ArrayBuffer
  assert.deepStrictEqual(new RoaringBitmap64(u64.buffer).toArray(), [10n, 1n << 50n, MAX_U64]);

  // Generator iterable with mixed invalid elements ignored
  function* gen() {
    yield 3n;
    yield "10";
    yield 10;
    yield -5n;
    yield (7n << 32n) | 9n;
    yield SPAN_U64;
  }
  assert.deepStrictEqual(new RoaringBitmap64(gen()).toArray(), [3n, (7n << 32n) | 9n]);

  // Primitive throws TypeError
  assert.throws(() => new RoaringBitmap64("123"), TypeError);
  assert.throws(() => new RoaringBitmap64(true), TypeError);
  assert.throws(() => new RoaringBitmap64(42n), TypeError);

  // Bulk 100k BigUint64Array construction across multiple high32 keys
  const N = 100000;
  const bulk = new BigUint64Array(N);
  for (let i = 0; i < N; i++) {
    const hi = BigInt(i % 16);
    const lo = BigInt((i * 2654435761) >>> 0);
    bulk[i] = (hi << 32n) | lo;
  }
  const t0 = performance.now();
  const bmBulk = new RoaringBitmap64(bulk);
  const dt = performance.now() - t0;
  assert.strictEqual(bmBulk.size, BigInt(N));
  assert.ok(dt < 2000, `100k bulk build unexpectedly slow: ${dt}ms`);
});

// ============================================================================
// 3. Mutators, Ranges, In-Place Ops, Pop/Shift
// ============================================================================

test("in-place mutators return `this` and handle self-operations safely", () => {
  const a = new RoaringBitmap64([1n, 2n, 1n << 32n, (1n << 32n) + 5n]);
  const b = new RoaringBitmap64([2n, 3n, (1n << 32n) + 5n, 2n << 32n]);

  assert.strictEqual(a.add(10n, 20n), a);
  assert.strictEqual(a.addMany([30n]), a);
  assert.strictEqual(a.removeMany([10n, 20n, 30n]), a);
  assert.strictEqual(a.addRange(100n, 105n), a);
  assert.strictEqual(a.removeRange(100n, 105n), a);
  assert.strictEqual(a.flipRange(100n, 103n), a);
  assert.strictEqual(a.flipRange(100n, 103n), a);

  // orInPlace
  const c1 = a.clone();
  assert.strictEqual(c1.orInPlace(b), c1);
  assert.ok(c1.isEqual(RoaringBitmap64.or(a, b)));

  // andInPlace
  const c2 = a.clone();
  assert.strictEqual(c2.andInPlace(b), c2);
  assert.ok(c2.isEqual(RoaringBitmap64.and(a, b)));

  // andNotInPlace
  const c3 = a.clone();
  assert.strictEqual(c3.andNotInPlace(b), c3);
  assert.ok(c3.isEqual(RoaringBitmap64.andNot(a, b)));

  // xorInPlace
  const c4 = a.clone();
  assert.strictEqual(c4.xorInPlace(b), c4);
  assert.ok(c4.isEqual(RoaringBitmap64.xor(a, b)));

  // Self-operations
  const s1 = a.clone();
  assert.strictEqual(s1.orInPlace(s1), s1);
  assert.ok(s1.isEqual(a));
  assert.strictEqual(s1.andInPlace(s1), s1);
  assert.ok(s1.isEqual(a));
  assert.strictEqual(s1.xorInPlace(s1), s1);
  assert.strictEqual(s1.isEmpty, true);

  const s2 = a.clone();
  assert.strictEqual(s2.andNotInPlace(s2), s2);
  assert.strictEqual(s2.isEmpty, true);

  // copyFrom
  const s3 = new RoaringBitmap64([999n]);
  assert.strictEqual(s3.copyFrom(a), s3);
  assert.ok(s3.isEqual(a));
  assert.strictEqual(s3.copyFrom(null), s3);
  assert.strictEqual(s3.isEmpty, true);

  // pop and shift across multiple chunks
  const ps = new RoaringBitmap64([5n, 1n << 32n, (2n << 32n) + 7n]);
  assert.strictEqual(ps.shift(), 5n);
  assert.strictEqual(ps.pop(), (2n << 32n) + 7n);
  assert.strictEqual(ps.size, 1n);
  assert.strictEqual(ps.pop(), 1n << 32n);
  assert.strictEqual(ps.isEmpty, true);
  assert.strictEqual(ps.pop(), undefined);
  assert.strictEqual(ps.shift(), undefined);
});

test("multi-chunk range operations spanning > 2^32 elements & exact half-open queries", () => {
  // Range spanning across chunk 0, full chunk 1, and start of chunk 2!
  const start = 0xfffffff0n; // 16 values at end of chunk 0
  const end = 0x200000010n; // 16 values at start of chunk 2 + ALL 2^32 values of chunk 1
  const expectedSize = end - start; // 4294967328n (> 2^32!)

  const bm = RoaringBitmap64.fromRange(start, end);
  assert.strictEqual(bm.size, expectedSize);
  assert.strictEqual(bm.minimum(), start);
  assert.strictEqual(bm.maximum(), end - 1n);

  // select & at above 2^32!
  assert.strictEqual(bm.select(0n), start);
  assert.strictEqual(bm.select(16n), 0x100000000n);
  assert.strictEqual(bm.select(0x100000010n), 0x200000000n);
  assert.strictEqual(bm.select(expectedSize - 1n), end - 1n);
  assert.strictEqual(bm.select(expectedSize), undefined);
  assert.strictEqual(bm.at(-1n), end - 1n);
  assert.strictEqual(bm.at(-17n), 0x1ffffffffn);

  // rank above 2^32!
  assert.strictEqual(bm.rank(0x1ffffffffn), 16n + 0x100000000n);
  assert.strictEqual(bm.rank(end - 1n), expectedSize);
  assert.strictEqual(bm.rank(MAX_U64), expectedSize);

  // rangeBigUint64Array pagination with BigInt offset > 2^32!
  const page = bm.rangeBigUint64Array(0x10000000en, 5);
  assert.deepStrictEqual(Array.from(page), [0x1fffffffen, 0x1ffffffffn, 0x200000000n, 0x200000001n, 0x200000002n]);

  // hasRange / containsRange
  assert.strictEqual(bm.hasRange(start, end), true);
  assert.strictEqual(bm.containsRange(start, end), true);
  assert.strictEqual(bm.hasRange(start - 1n, end), false);
  assert.strictEqual(bm.hasRange(start, end + 1n), false);
  assert.strictEqual(bm.hasRange(0x100000000n, 0x200000000n), true);

  // rangeCardinality
  assert.strictEqual(bm.rangeCardinality(start, end), expectedSize);
  assert.strictEqual(bm.rangeCardinality(0n, SPAN_U64), expectedSize);
  assert.strictEqual(bm.rangeCardinality(0x100000000n, 0x200000000n), 0x100000000n);

  // Exact half-open intersectsWithRange (NO off-by-one!)
  const single = new RoaringBitmap64([5n, MAX_U64]);
  assert.strictEqual(single.intersectsWithRange(5n, 6n), true);
  assert.strictEqual(single.intersectsWithRange(4n, 5n), false);
  assert.strictEqual(single.intersectsWithRange(6n, 10n), false);
  assert.strictEqual(single.intersectsWithRange(MAX_U64, SPAN_U64), true);
  assert.strictEqual(single.intersectsWithRange(0n, MAX_U64), true);
  assert.strictEqual(single.intersectsWithRange(6n, MAX_U64), false);

  // removeRange across middle full chunk
  bm.removeRange(0x100000000n, 0x200000000n);
  assert.strictEqual(bm.size, 32n);
  assert.strictEqual(bm.has(0x100000000n), false);
  assert.strictEqual(bm.has(0xffffffffn), true);
  assert.strictEqual(bm.has(0x200000000n), true);

  // flipRange back across the gap
  bm.flipRange(0xfffffffen, 0x200000002n);
  assert.strictEqual(bm.has(0xfffffffen), false);
  assert.strictEqual(bm.has(0xffffffffn), false);
  assert.strictEqual(bm.has(0x100000000n), true);
  assert.strictEqual(bm.has(0x200000000n), false);
  assert.strictEqual(bm.has(0x200000002n), true);

  // Huge multi-billion-chunk range rejected cleanly with RangeError instead of OOM
  assert.throws(() => new RoaringBitmap64().addRange(0n, SPAN_U64), RangeError);
  assert.throws(() => new RoaringBitmap64().flipRange(0n, SPAN_U64), RangeError);
  // But removeRange / rangeCardinality / hasRange / intersectsWithRange work in O(K) over [0n, 2^64n)!
  assert.strictEqual(bm.rangeCardinality(0n, SPAN_U64), bm.size);
  bm.removeRange(0n, SPAN_U64);
  assert.strictEqual(bm.isEmpty, true);
});

test("fromRange with step across 32-bit boundaries (small and large step)", () => {
  const b1 = RoaringBitmap64.fromRange(0xfffffffan, 0x100000006n, 3n);
  assert.deepStrictEqual(b1.toArray(), [0xfffffffan, 0xfffffffdn, 0x100000000n, 0x100000003n]);

  const bigStep = 0x100000001n;
  const b2 = RoaringBitmap64.fromRange(10n, 10n + bigStep * 4n, bigStep);
  assert.deepStrictEqual(b2.toArray(), [10n, 10n + bigStep, 10n + bigStep * 2n, 10n + bigStep * 3n]);
});

// ============================================================================
// 4. Freeze, Readonly Views, Dispose & Instances Count
// ============================================================================

test("soft freeze vs hard freeze vs live readonly view & dispose", () => {
  const beforeCount = RoaringBitmap64.getInstancesCount();
  const bm = new RoaringBitmap64([1n, 2n, 3n, 4n, 5n, 1n << 40n]);
  assert.strictEqual(RoaringBitmap64.getInstancesCount(), beforeCount + 1);

  // Live readonly view does NOT increment instances count
  const view = bm.asReadonlyView();
  assert.strictEqual(bm.asReadonlyView(), view);
  assert.strictEqual(RoaringBitmap64.getInstancesCount(), beforeCount + 1);
  assert.strictEqual(view.isFrozen, true);
  assert.strictEqual(bm.isFrozen, false);

  // View via constructor overload
  const view2 = new RoaringBitmap64(bm, "readonly");
  assert.strictEqual(view2.isFrozen, true);

  // Live mutations reflected immediately in views
  bm.add(100n, MAX_U64);
  assert.strictEqual(view.has(100n), true);
  assert.strictEqual(view.has(MAX_U64), true);
  assert.strictEqual(view2.size, bm.size);

  // Hard-frozen view rejects all mutations AND optimization methods
  assert.throws(() => view.add(9n), FROZEN_ERR);
  assert.throws(() => view.tryAdd(9n), FROZEN_ERR);
  assert.throws(() => view.delete(1n), FROZEN_ERR);
  assert.throws(() => view.clear(), FROZEN_ERR);
  assert.throws(() => view.dispose(), FROZEN_ERR);
  assert.throws(() => view.pop(), FROZEN_ERR);
  assert.throws(() => view.shift(), FROZEN_ERR);
  assert.throws(() => view.runOptimize(), FROZEN_ERR);
  assert.throws(() => view.removeRunCompression(), FROZEN_ERR);
  assert.throws(() => view.shrinkToFit(), FROZEN_ERR);
  assert.throws(() => view.deserialize(bm.serialize()), FROZEN_ERR);

  // Soft freeze on `bm`
  assert.strictEqual(bm.freeze(), bm);
  assert.strictEqual(bm.isFrozen, true);
  assert.throws(() => bm.add(9n), FROZEN_ERR);
  assert.throws(() => bm.clear(), FROZEN_ERR);
  assert.throws(() => RoaringBitmap64.swap(bm, new RoaringBitmap64()), FROZEN_ERR);

  // Soft-frozen allows optimization methods!
  assert.strictEqual(typeof bm.runOptimize(), "boolean");
  assert.strictEqual(typeof bm.removeRunCompression(), "boolean");
  assert.strictEqual(typeof bm.shrinkToFit(), "number");

  // clone() of frozen bitmap is mutable
  const cloned = bm.clone();
  assert.strictEqual(cloned.isFrozen, false);
  cloned.add(777n);
  assert.strictEqual(cloned.has(777n), true);
  cloned.dispose();
  assert.strictEqual(cloned.isEmpty, true);
  if (typeof Symbol.dispose === "symbol") {
    cloned.add(888n);
    cloned[Symbol.dispose]();
    assert.strictEqual(cloned.isEmpty, true);
  }
});

// ============================================================================
// 5. Static Ops: addOffset, orMany, xorMany, swap
// ============================================================================

test("addOffset positive & negative across 32-bit chunk boundaries and clamping", () => {
  const vals = [0n, 5n, 0xffffffffn, 0x100000000n, 0x100000005n, MAX_U64 - 2n, MAX_U64];
  const bm = new RoaringBitmap64(vals);

  const offsets = [
    0n,
    1n,
    -1n,
    3n,
    -6n,
    0xffffffffn,
    -0xffffffffn,
    0x100000000n,
    -0x100000000n,
    0x100000003n,
    -0x100000003n,
    SPAN_U64,
    -SPAN_U64,
  ];

  for (const off of offsets) {
    const shifted = RoaringBitmap64.addOffset(bm, off);
    const expected = vals
      .map((v) => v + off)
      .filter((v) => v >= 0n && v <= MAX_U64);
    assert.deepStrictEqual(shifted.toArray(), expected, `addOffset(${off})`);
  }

  assert.throws(() => RoaringBitmap64.addOffset(bm, 1), TypeError);
});

test("orMany, xorMany & swap", () => {
  const a = new RoaringBitmap64([1n, 2n, 1n << 32n]);
  const b = new RoaringBitmap64([2n, 3n, 2n << 32n]);
  const c = new RoaringBitmap64([3n, 4n, 1n << 32n]);

  assert.deepStrictEqual(RoaringBitmap64.orMany().toArray(), []);
  assert.deepStrictEqual(RoaringBitmap64.orMany([]).toArray(), []);
  assert.deepStrictEqual(RoaringBitmap64.orMany(a).toArray(), a.toArray());
  assert.deepStrictEqual(RoaringBitmap64.orMany(a, b, c).toArray(), [1n, 2n, 3n, 4n, 1n << 32n, 2n << 32n]);
  assert.deepStrictEqual(RoaringBitmap64.orMany([a, b, c]).toArray(), [1n, 2n, 3n, 4n, 1n << 32n, 2n << 32n]);

  assert.deepStrictEqual(RoaringBitmap64.xorMany().toArray(), []);
  assert.deepStrictEqual(RoaringBitmap64.xorMany(a, b, c).toArray(), [1n, 4n, 2n << 32n]);
  assert.deepStrictEqual(RoaringBitmap64.xorMany([a, b, c]).toArray(), [1n, 4n, 2n << 32n]);

  // swap (including live view tracking cell!)
  const va = a.asReadonlyView();
  RoaringBitmap64.swap(a, b);
  assert.deepStrictEqual(a.toArray(), [2n, 3n, 2n << 32n]);
  assert.deepStrictEqual(va.toArray(), [2n, 3n, 2n << 32n]);
  assert.deepStrictEqual(b.toArray(), [1n, 2n, 1n << 32n]);
});

// ============================================================================
// 6. Pagination, Extraction, Statistics & Stringification
// ============================================================================

test("rangeBigUint64Array all overloads, toBigUint64Array, toJSON, statistics", () => {
  const bm = new RoaringBitmap64([10n, 20n, 30n, 1n << 32n, (1n << 32n) + 10n, MAX_U64]);

  // Position & count pagination (NOT value range!)
  assert.deepStrictEqual(Array.from(bm.rangeBigUint64Array(1, 2)), [20n, 30n]);
  assert.deepStrictEqual(Array.from(bm.rangeBigUint64Array(2n, 3n)), [30n, 1n << 32n, (1n << 32n) + 10n]);
  assert.deepStrictEqual(Array.from(bm.rangeBigUint64Array(100, 5)), []);

  // (offset, limit, output)
  const out = new BigUint64Array(4);
  const s1 = bm.rangeBigUint64Array(2, 2, out);
  assert.deepStrictEqual(Array.from(s1), [30n, 1n << 32n]);
  assert.strictEqual(s1.buffer, out.buffer);

  // (offset, output)
  const s2 = bm.rangeBigUint64Array(3, out);
  assert.deepStrictEqual(Array.from(s2), [1n << 32n, (1n << 32n) + 10n, MAX_U64]);

  // (output, offset?, limit?)
  const s3 = bm.rangeBigUint64Array(out, 1, 4);
  assert.strictEqual(s3, out); // exact length returns same TypedArray
  assert.deepStrictEqual(Array.from(s3), [20n, 30n, 1n << 32n, (1n << 32n) + 10n]);

  // toBigUint64Array with ArrayBuffer & maxSize
  const ab = new ArrayBuffer(24);
  const s4 = bm.toBigUint64Array(ab);
  assert.deepStrictEqual(Array.from(s4), [10n, 20n, 30n]);
  assert.deepStrictEqual(Array.from(bm.toBigUint64Array(2)), [10n, 20n]);

  // toJSON & JSON.stringify
  const json = JSON.stringify(bm);
  assert.strictEqual(json, '["10","20","30","4294967296","4294967306","18446744073709551615"]');

  // join & contentToString & toSorted
  assert.strictEqual(bm.join("|"), "10|20|30|4294967296|4294967306|18446744073709551615");
  assert.strictEqual(bm.contentToString(8), "[10,20,30...]");
  assert.deepStrictEqual(bm.toSorted(), bm.toArray());
  assert.deepStrictEqual(
    bm.toSorted((x, y) => (x > y ? -1 : x < y ? 1 : 0)),
    bm.toReversed(),
  );

  // statistics
  const stats = bm.statistics();
  assert.strictEqual(stats.highKeys, 3);
  assert.strictEqual(stats.size, 6n);
  assert.strictEqual(stats.minValue, 10n);
  assert.strictEqual(stats.maxValue, MAX_U64);
  assert.strictEqual(stats.isFrozen, false);
  assert.strictEqual(stats.containers, 3);
});

// ============================================================================
// 7. Iterators, Higher-Order & ES2025 Set Methods
// ============================================================================

test("iterators (forward/reverse, mutation check, custom buffer, return/dispose)", () => {
  const vals = [];
  for (let i = 0; i < 5000; i++) {
    vals.push((BigInt(i % 5) << 32n) | BigInt(i * 7));
  }
  vals.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const bm = new RoaringBitmap64(vals);

  // Forward via iterator(), [Symbol.iterator], keys(), values()
  assert.deepStrictEqual(Array.from(bm.iterator()), vals);
  assert.deepStrictEqual(Array.from(bm), vals);
  assert.deepStrictEqual(Array.from(bm.keys()), vals);
  assert.deepStrictEqual(Array.from(bm.values()), vals);
  assert.deepStrictEqual(
    Array.from(bm.entries()).slice(0, 3),
    vals.slice(0, 3).map((v) => [v, v]),
  );

  // Reverse
  assert.deepStrictEqual(Array.from(bm.reverseIterator()), vals.slice().reverse());

  // Callable without `new` and with custom BigUint64Array buffer
  const buf = new BigUint64Array(16);
  const it1 = RoaringBitmap64Iterator(bm, buf);
  assert.deepStrictEqual(Array.from(it1), vals);

  const it2 = RoaringBitmap64ReverseIterator(bm, 32);
  assert.deepStrictEqual(Array.from(it2), vals.slice().reverse());

  // Empty/null iterator
  assert.deepStrictEqual(Array.from(new RoaringBitmap64Iterator(null)), []);
  assert.deepStrictEqual(Array.from(new RoaringBitmap64Iterator()), []);
  assert.throws(() => new RoaringBitmap64Iterator(123), TypeError);
  assert.throws(() => new RoaringBitmap64Iterator(bm, new BigUint64Array(0)), TypeError);
  assert.throws(() => new RoaringBitmap64Iterator(bm, "bad"), TypeError);

  // Mutation detection across chunk refill
  const mutIter = new RoaringBitmap64Iterator(bm, 4);
  assert.strictEqual(mutIter.next().value, vals[0]);
  bm.add(MAX_U64);
  assert.throws(() => {
    for (let i = 0; i < 10; i++) mutIter.next();
  }, /bitmap changed while iterating/);

  // return() / dispose()
  const early = bm.iterator();
  assert.strictEqual(early.next().done, false);
  const r = early.return(42n);
  assert.strictEqual(r.done, true);
  assert.strictEqual(r.value, 42n);
  assert.strictEqual(early.next().done, true);
});

test("higher-order methods & ES2025 Set methods", () => {
  const bm = new RoaringBitmap64([1n, 2n, 10n, 1n << 40n]);
  const seen = [];
  assert.strictEqual(
    bm.forEach((v, idx, self) => {
      assert.strictEqual(self, bm);
      seen.push([v, idx]);
    }),
    bm,
  );
  assert.deepStrictEqual(seen, [
    [1n, 0],
    [2n, 1],
    [10n, 2],
    [1n << 40n, 3],
  ]);

  assert.deepStrictEqual(
    bm.map((v) => v * 2n),
    [2n, 4n, 20n, 2n << 40n],
  );
  assert.deepStrictEqual(
    bm.filter((v) => v >= 10n),
    [10n, 1n << 40n],
  );
  assert.strictEqual(
    bm.every((v) => v > 0n),
    true,
  );
  assert.strictEqual(
    bm.some((v) => v === 1n << 40n),
    true,
  );
  assert.strictEqual(
    bm.find((v) => v > 2n),
    10n,
  );
  assert.strictEqual(
    bm.findIndex((v) => v > 2n),
    2,
  );
  assert.strictEqual(
    bm.findIndex((v) => v > MAX_U64),
    -1,
  );
  assert.strictEqual(
    bm.reduce((acc, v) => acc + v),
    13n + (1n << 40n),
  );
  assert.strictEqual(
    bm.reduceRight((acc, v, idx) => acc + v * BigInt(idx + 1), 0n),
    1n * 1n + 2n * 2n + 10n * 3n + (1n << 40n) * 4n,
  );

  // ES2025 Set methods with RoaringBitmap64 & JS Set<bigint>
  const otherBm = new RoaringBitmap64([2n, 3n, 1n << 40n]);
  const otherSet = new Set([2n, 3n, 1n << 40n]);

  assert.ok(bm.union(otherBm) instanceof RoaringBitmap64);
  assert.deepStrictEqual(bm.union(otherBm).toArray(), [1n, 2n, 3n, 10n, 1n << 40n]);
  assert.deepStrictEqual(Array.from(bm.union(otherSet)).sort((a, b) => (a < b ? -1 : 1)), [1n, 2n, 3n, 10n, 1n << 40n]);

  assert.ok(bm.intersection(otherBm) instanceof RoaringBitmap64);
  assert.deepStrictEqual(bm.intersection(otherBm).toArray(), [2n, 1n << 40n]);
  assert.deepStrictEqual(Array.from(bm.intersection(otherSet)), [2n, 1n << 40n]);

  assert.deepStrictEqual(bm.difference(otherBm).toArray(), [1n, 10n]);
  assert.deepStrictEqual(Array.from(bm.difference(otherSet)), [1n, 10n]);

  assert.deepStrictEqual(bm.symmetricDifference(otherBm).toArray(), [1n, 3n, 10n]);
  assert.deepStrictEqual(Array.from(bm.symmetricDifference(otherSet)).sort((a, b) => (a < b ? -1 : 1)), [1n, 3n, 10n]);

  assert.strictEqual(bm.isSupersetOf(new RoaringBitmap64([1n, 10n])), true);
  assert.strictEqual(bm.isSupersetOf(new Set([1n, 10n])), true);
  assert.strictEqual(bm.isSubsetOf(new Set([1n, 2n, 10n, 1n << 40n, 99n])), true);
  assert.strictEqual(bm.isDisjointFrom(new Set([5n, 6n])), true);
  assert.strictEqual(bm.isDisjointFrom(otherSet), false);
});

// ============================================================================
// 8. Portable 64-bit Serialization, Wire Format & Strict Validation
// ============================================================================

test("portable 64-bit wire format exact layout, formats, corruption rejection & async/file APIs", async () => {
  // Empty bitmap: exactly 8 zero bytes (u64_le(0))
  const empty = new RoaringBitmap64();
  const emptyBuf = empty.serialize();
  assert.strictEqual(emptyBuf.byteLength, 8);
  assert.strictEqual(empty.getSerializationSizeInBytes(), 8);
  assert.deepStrictEqual(Array.from(emptyBuf), [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.strictEqual(RoaringBitmap64.deserialize(emptyBuf).isEmpty, true);
  assert.throws(() => RoaringBitmap64.deserialize(Buffer.alloc(0), "portable"));
  assert.strictEqual(RoaringBitmap64.deserialize(Buffer.alloc(0), "biguint64_array").isEmpty, true);
  assert.strictEqual(RoaringBitmap64.deserialize(null).isEmpty, true);

  // Multi-chunk bitmap with array, bitset, and run containers
  const bm = new RoaringBitmap64();
  bm.add(0n, 42n, 0xffffffffn); // chunk 0: array
  bm.addRange(0x100000000n, 0x100005000n); // chunk 1: run-optimizable range
  for (let i = 0; i < 10000; i += 2) bm.add((0xdeadbeefn << 32n) | BigInt(i)); // chunk 0xdeadbeef: bitset
  bm.add(MAX_U64); // chunk 0xffffffff: array
  bm.runOptimize();

  const expectedSize = bm.getSerializationSizeInBytes("portable");
  const portableBuf = bm.serialize("portable");
  assert.strictEqual(portableBuf.byteLength, expectedSize);
  assert.deepStrictEqual(bm.serialize(true), portableBuf);
  assert.deepStrictEqual(bm.serialize(), portableBuf);

  // Verify exact CRoaring 64-bit wire header: u64_le(4) followed by u32_le(0)
  const dv = new DataView(portableBuf.buffer, portableBuf.byteOffset, portableBuf.byteLength);
  assert.strictEqual(dv.getBigUint64(0, true), 4n);
  assert.strictEqual(dv.getUint32(8, true), 0);

  // Output buffer overloads
  const outBuf = Buffer.alloc(expectedSize + 16);
  const sliced = bm.serialize("portable", outBuf);
  assert.strictEqual(sliced.byteLength, expectedSize);
  assert.deepStrictEqual(sliced, portableBuf);
  assert.deepStrictEqual(bm.serialize(outBuf, "portable"), portableBuf);
  assert.throws(() => bm.serialize("portable", Buffer.alloc(expectedSize - 1)), /too small/);

  // Round-trip deserialize (static & instance, both arg orders)
  assert.ok(RoaringBitmap64.deserialize(portableBuf).isEqual(bm));
  assert.ok(RoaringBitmap64.deserialize(portableBuf, true).isEqual(bm));
  assert.ok(RoaringBitmap64.deserialize("portable", portableBuf).isEqual(bm));
  const inst = new RoaringBitmap64([999n]);
  assert.strictEqual(inst.deserialize(portableBuf), inst);
  assert.ok(inst.isEqual(bm));

  // All non-portable formats round-trip
  const small = new RoaringBitmap64([0n, 10n, 1n << 53n, MAX_U64]);
  for (const fmt of Object.values(SerializationFormat64)) {
    const sz = small.getSerializationSizeInBytes(fmt);
    const bytes = small.serialize(fmt);
    assert.strictEqual(bytes.byteLength, sz, `size match for ${fmt}`);
    const decoded = RoaringBitmap64.deserialize(bytes, fmt);
    assert.ok(decoded.isEqual(small), `round-trip for ${fmt}`);
  }
  // Text formats also accept JS strings directly
  assert.ok(
    RoaringBitmap64.deserialize('["0", "10", "9007199254740992", "-5", "99999999999999999999999"]', "json_array").isEqual(
      new RoaringBitmap64([0n, 10n, 1n << 53n]),
    ),
  );

  // Strict corruption rejection
  // 1) Truncated header (< 8 bytes, non-empty)
  assert.throws(() => RoaringBitmap64.deserialize(Buffer.from([1, 0, 0, 0])), /truncated/);
  // 2) Huge fake chunk count
  const fakeCount = Buffer.alloc(16);
  fakeCount.writeBigUInt64LE(1000000n, 0);
  assert.throws(() => RoaringBitmap64.deserialize(fakeCount), /invalid chunk count|truncated/);
  // 3) Truncated mid-stream
  assert.throws(() => RoaringBitmap64.deserialize(portableBuf.subarray(0, portableBuf.byteLength - 1)));
  // 4) Non-ascending / duplicate high32 keys
  const twoChunks = new RoaringBitmap64([1n, 1n << 32n]).serialize();
  const dupKey = Buffer.from(twoChunks);
  // Chunk 0 key at offset 8 is 0; find chunk 1 key (offset 8 + 4 + chunk0Len)
  const c0Len = new RoaringBitmap64([1n]).getSerializationSizeInBytes() - 12;
  dupKey.writeUInt32LE(0, 8 + 4 + c0Len); // duplicate key 0
  assert.throws(() => RoaringBitmap64.deserialize(dupKey), /strictly ascending/);
  // Descending keys: swap key 0 to 5 while key 1 is 1
  const descKey = Buffer.from(twoChunks);
  descKey.writeUInt32LE(5, 8);
  assert.throws(() => RoaringBitmap64.deserialize(descKey), /strictly ascending/);
  // 5) Bad inner 32-bit portable cookie
  const badCookie = Buffer.from(twoChunks);
  badCookie.writeUInt32LE(0xdeadbeef, 12);
  assert.throws(() => RoaringBitmap64.deserialize(badCookie), /cookie/);
  // 6) Invalid biguint64_array length (not multiple of 8)
  assert.throws(() => RoaringBitmap64.deserialize(Buffer.alloc(5), "biguint64_array"), /multiple of 8/);

  // Async & File wrappers
  const asyncBuf = await bm.serializeAsync("portable");
  assert.deepStrictEqual(asyncBuf, portableBuf);
  const asyncDec = await RoaringBitmap64.deserializeAsync(asyncBuf);
  assert.ok(asyncDec.isEqual(bm));
  const parallelDec = await RoaringBitmap64.deserializeParallelAsync([emptyBuf, asyncBuf, null]);
  assert.strictEqual(parallelDec.length, 3);
  assert.strictEqual(parallelDec[0].isEmpty, true);
  assert.ok(parallelDec[1].isEqual(bm));
  assert.strictEqual(parallelDec[2].isEmpty, true);

  const fromAsync = await RoaringBitmap64.fromArrayAsync([5n, 1n << 50n, MAX_U64]);
  assert.deepStrictEqual(fromAsync.toArray(), [5n, 1n << 50n, MAX_U64]);
  assert.throws(() => RoaringBitmap64.fromArrayAsync(bm), TypeError);

  const u64Async = await small.toBigUint64ArrayAsync();
  assert.deepStrictEqual(Array.from(u64Async), small.toArray());

  // Callback style
  await new Promise((resolve, reject) => {
    RoaringBitmap64.deserializeAsync(asyncBuf, (err, res) => {
      if (err) return reject(err);
      try {
        assert.ok(res.isEqual(bm));
        resolve();
      } catch (e) {
        reject(e);
      }
    });
  });

  // File serialize / deserialize round-trip
  const tmpFile = path.join(os.tmpdir(), `roaring64-test-${process.pid}.bin`);
  try {
    const ret = await bm.serializeFileAsync(tmpFile, "portable");
    assert.strictEqual(ret, bm);
    assert.ok(RoaringBitmap64.deserializeFile(tmpFile, "portable").isEqual(bm));
    assert.ok((await RoaringBitmap64.deserializeFileAsync(tmpFile, "portable")).isEqual(bm));
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

test("exact byte-for-byte wire compatibility against Rust roaring 0.12.0 RoaringTreemap golden vectors", () => {
  // Golden vectors emitted by `roaring::RoaringTreemap::serialize_into` (roaring crate 0.12.0)
  const goldenEmpty = Buffer.from("0000000000000000", "hex");
  const goldenBoundaries = Buffer.from(
    "0700000000000000000000003a300000030000000000020001000000ffff000020000000260000002800000000000100ffff0000ffff010000003a3000000100000000000000100000000000ffff1f003a30000001000000ffff000010000000ffff000020003a30000001000000000001001000000000000100ffffff7f3a30000001000000ffff000010000000ffff000000803a3000000100000000000000100000000000ffffffff3a30000001000000ffff010010000000feffffff",
    "hex",
  );
  const goldenMultiChunkRange = Buffer.from(
    "0300000000000000000000003b30000001ffffff00010000ffff00010000003b300000010000ff0001000000ff00050000003b300000010000ff1f01000000ff1f",
    "hex",
  );

  // Empty
  assert.deepStrictEqual(new RoaringBitmap64().serialize("portable"), goldenEmpty);
  assert.strictEqual(RoaringBitmap64.deserialize(goldenEmpty, "portable").isEmpty, true);

  // Boundaries (array containers across 7 high32 keys)
  const boundaries = new RoaringBitmap64([
    0n,
    1n,
    0xffffn,
    0x10000n,
    0xffffffffn,
    0x100000000n,
    (1n << 53n) - 1n,
    1n << 53n,
    (1n << 53n) + 1n,
    (1n << 63n) - 1n,
    1n << 63n,
    MAX_U64 - 1n,
    MAX_U64,
  ]);
  assert.deepStrictEqual(boundaries.serialize("portable"), goldenBoundaries);
  assert.ok(RoaringBitmap64.deserialize(goldenBoundaries, "portable").isEqual(boundaries));

  // Multi-chunk run-compressed ranges
  const ranges = new RoaringBitmap64();
  ranges.addRange(0xffffff00n, 0x100000100n);
  ranges.addRange(0x500000000n, 0x500002000n);
  assert.deepStrictEqual(ranges.serialize("portable"), goldenMultiChunkRange);
  assert.ok(RoaringBitmap64.deserialize(goldenMultiChunkRange, "portable").isEqual(ranges));
});

// ============================================================================
// 9. Randomized Model-Based Differential Fuzzer (30 seeds x 150 steps)
// ============================================================================

function makePrng(seed) {
  let s = seed >>> 0;
  return function next() {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function setSorted(set) {
  const arr = Array.from(set);
  arr.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return arr;
}

test("model-based differential fuzzer (30 seeds x 150 steps against Set<bigint>)", () => {
  // Pool of interesting high32 keys: boundaries + clusters so chunk merges/splits/carries trigger heavily
  const HIGH_POOL = [0n, 1n, 2n, 3n, 0x00010000n, 0x7fffffffn, 0x80000000n, 0xfffffffe, 0xffffffffn].map(BigInt);

  for (let seed = 1; seed <= 30; seed++) {
    const rand = makePrng(seed * 7919);
    const randInt = (n) => Math.floor(rand() * n);

    function randVal() {
      const r = rand();
      if (r < 0.1) return 0n;
      if (r < 0.2) return MAX_U64;
      const hi = HIGH_POOL[randInt(HIGH_POOL.length)];
      let lo;
      const r2 = rand();
      if (r2 < 0.35) lo = BigInt(randInt(128));
      else if (r2 < 0.7) lo = BigInt(0xffffffff - randInt(128));
      else lo = BigInt(randInt(65536)) + (BigInt(randInt(4)) << 16n);
      return (hi << 32n) | lo;
    }

    function randSmallRange() {
      const base = randVal();
      const span = BigInt(randInt(300));
      const end = base + span > SPAN_U64 ? SPAN_U64 : base + span;
      return [base, end];
    }

    const SLOTS = 4;
    const bms = Array.from({ length: SLOTS }, () => new RoaringBitmap64());
    const refs = Array.from({ length: SLOTS }, () => new Set());

    function checkSlot(idx, stepDesc) {
      const bm = bms[idx];
      const ref = refs[idx];
      const expected = setSorted(ref);
      assert.strictEqual(bm.size, BigInt(expected.length), `seed=${seed} ${stepDesc} size`);
      assert.strictEqual(bm.isEmpty, expected.length === 0, `seed=${seed} ${stepDesc} isEmpty`);
      assert.strictEqual(bm.minimum(), expected.length === 0 ? MAX_U64 : expected[0], `seed=${seed} ${stepDesc} min`);
      assert.strictEqual(
        bm.maximum(),
        expected.length === 0 ? 0n : expected[expected.length - 1],
        `seed=${seed} ${stepDesc} max`,
      );
      assert.deepStrictEqual(bm.toArray(), expected, `seed=${seed} ${stepDesc} toArray`);
    }

    for (let step = 0; step < 150; step++) {
      const a = randInt(SLOTS);
      const b = randInt(SLOTS);
      const op = randInt(24);
      const bmA = bms[a];
      const refA = refs[a];
      const bmB = bms[b];
      const refB = refs[b];

      switch (op) {
        case 0: {
          // add / tryAdd
          const v = randVal();
          const wasPresent = refA.has(v);
          const added = bmA.tryAdd(v);
          refA.add(v);
          assert.strictEqual(added, !wasPresent);
          break;
        }
        case 1: {
          // delete / remove
          const v = refA.size > 0 && rand() < 0.6 ? setSorted(refA)[randInt(refA.size)] : randVal();
          const existed = refA.delete(v);
          assert.strictEqual(bmA.delete(v), existed);
          break;
        }
        case 2: {
          // addMany
          const n = randInt(25);
          const arr = [];
          for (let i = 0; i < n; i++) {
            const v = randVal();
            arr.push(v);
            refA.add(v);
          }
          assert.strictEqual(bmA.addMany(rand() < 0.5 ? new BigUint64Array(arr) : arr), bmA);
          break;
        }
        case 3: {
          // removeMany
          const n = randInt(20);
          const arr = [];
          for (let i = 0; i < n; i++) {
            const v = randVal();
            arr.push(v);
            refA.delete(v);
          }
          assert.strictEqual(bmA.removeMany(arr), bmA);
          break;
        }
        case 4: {
          // addRange (small, may cross 32-bit boundary!)
          const [s, e] = randSmallRange();
          bmA.addRange(s, e);
          for (let v = s; v < e; v++) refA.add(v);
          break;
        }
        case 5: {
          // removeRange
          const [s, e] = randSmallRange();
          bmA.removeRange(s, e);
          for (let v = s; v < e; v++) refA.delete(v);
          break;
        }
        case 6: {
          // flipRange
          const [s, e] = randSmallRange();
          bmA.flipRange(s, e);
          for (let v = s; v < e; v++) {
            if (refA.has(v)) refA.delete(v);
            else refA.add(v);
          }
          break;
        }
        case 7: {
          // pop / shift
          const sorted = setSorted(refA);
          if (rand() < 0.5) {
            const exp = sorted.length ? sorted[sorted.length - 1] : undefined;
            if (exp !== undefined) refA.delete(exp);
            assert.strictEqual(bmA.pop(), exp);
          } else {
            const exp = sorted.length ? sorted[0] : undefined;
            if (exp !== undefined) refA.delete(exp);
            assert.strictEqual(bmA.shift(), exp);
          }
          break;
        }
        case 8: {
          // orInPlace
          bmA.orInPlace(bmB);
          for (const v of refB) refA.add(v);
          break;
        }
        case 9: {
          // andInPlace
          bmA.andInPlace(bmB);
          for (const v of Array.from(refA)) {
            if (!refB.has(v)) refA.delete(v);
          }
          break;
        }
        case 10: {
          // xorInPlace (including a === b!)
          bmA.xorInPlace(bmB);
          if (a === b) {
            refA.clear();
          } else {
            for (const v of refB) {
              if (refA.has(v)) refA.delete(v);
              else refA.add(v);
            }
          }
          break;
        }
        case 11: {
          // andNotInPlace
          bmA.andNotInPlace(bmB);
          if (a === b) {
            refA.clear();
          } else {
            for (const v of refB) refA.delete(v);
          }
          break;
        }
        case 12: {
          // static and / or / xor / andNot + cardinalities + relations + jaccard
          const refAnd = new Set([...refA].filter((x) => refB.has(x)));
          const refOr = new Set([...refA, ...refB]);
          const refAndNot = new Set([...refA].filter((x) => !refB.has(x)));
          const refXor = new Set([...refOr].filter((x) => !(refA.has(x) && refB.has(x))));

          assert.deepStrictEqual(RoaringBitmap64.and(bmA, bmB).toArray(), setSorted(refAnd));
          assert.deepStrictEqual(RoaringBitmap64.or(bmA, bmB).toArray(), setSorted(refOr));
          assert.deepStrictEqual(RoaringBitmap64.andNot(bmA, bmB).toArray(), setSorted(refAndNot));
          assert.deepStrictEqual(RoaringBitmap64.xor(bmA, bmB).toArray(), setSorted(refXor));

          assert.strictEqual(bmA.andCardinality(bmB), BigInt(refAnd.size));
          assert.strictEqual(bmA.orCardinality(bmB), BigInt(refOr.size));
          assert.strictEqual(bmA.andNotCardinality(bmB), BigInt(refAndNot.size));
          assert.strictEqual(bmA.xorCardinality(bmB), BigInt(refXor.size));
          assert.strictEqual(bmA.intersects(bmB), refAnd.size > 0);
          assert.strictEqual(bmA.isEqual(bmB), refA.size === refB.size && refAnd.size === refA.size);
          assert.strictEqual(bmA.isSubset(bmB), refAnd.size === refA.size);
          assert.strictEqual(bmA.isStrictSubset(bmB), refAnd.size === refA.size && refA.size < refB.size);
          assert.strictEqual(bmA.isSuperset(bmB), refAnd.size === refB.size);
          assert.strictEqual(bmA.isStrictSuperset(bmB), refAnd.size === refB.size && refB.size < refA.size);

          const j = bmA.jaccardIndex(bmB);
          if (refOr.size === 0) assert.ok(Number.isNaN(j));
          else assert.ok(Math.abs(j - refAnd.size / refOr.size) < 1e-12);
          break;
        }
        case 13: {
          // orMany & xorMany across all slots
          const refOrAll = new Set();
          const counts = new Map();
          for (const r of refs) {
            for (const v of r) {
              refOrAll.add(v);
              counts.set(v, (counts.get(v) || 0) + 1);
            }
          }
          const refXorAll = new Set();
          for (const [v, c] of counts) if (c % 2 === 1) refXorAll.add(v);

          assert.deepStrictEqual(RoaringBitmap64.orMany(bms).toArray(), setSorted(refOrAll));
          assert.deepStrictEqual(RoaringBitmap64.xorMany(bms).toArray(), setSorted(refXorAll));
          break;
        }
        case 14: {
          // addOffset (positive & negative, small & cross-chunk)
          const offChoices = [-0x100000005n, -100n, -1n, 0n, 1n, 100n, 0xffffffffn, 0x100000005n];
          const off = offChoices[randInt(offChoices.length)];
          const res = RoaringBitmap64.addOffset(bmA, off);
          const exp = setSorted(refA)
            .map((v) => v + off)
            .filter((v) => v >= 0n && v <= MAX_U64);
          assert.deepStrictEqual(res.toArray(), exp);
          break;
        }
        case 15: {
          // rank / select / at / indexOf / lastIndexOf
          const sorted = setSorted(refA);
          const probe = sorted.length > 0 && rand() < 0.5 ? sorted[randInt(sorted.length)] : randVal();
          let expRank = 0n;
          for (const v of sorted) if (v <= probe) expRank++;
          assert.strictEqual(bmA.rank(probe), expRank);

          const idx = sorted.indexOf(probe);
          assert.strictEqual(bmA.indexOf(probe), BigInt(idx));
          assert.strictEqual(bmA.lastIndexOf(probe), BigInt(idx));
          if (sorted.length > 0) {
            const pick = randInt(sorted.length);
            assert.strictEqual(bmA.select(pick), sorted[pick]);
            assert.strictEqual(bmA.select(BigInt(pick)), sorted[pick]);
            assert.strictEqual(bmA.at(pick), sorted[pick]);
            assert.strictEqual(bmA.at(pick - sorted.length), sorted[pick]);
            const fi = randInt(sorted.length + 2) - 1;
            assert.strictEqual(bmA.indexOf(sorted[pick], fi), BigInt(sorted.indexOf(sorted[pick], fi)));
            assert.strictEqual(bmA.lastIndexOf(sorted[pick], fi), BigInt(sorted.lastIndexOf(sorted[pick], fi)));
          }
          break;
        }
        case 16: {
          // rangeBigUint64Array pagination
          const sorted = setSorted(refA);
          const off = randInt(sorted.length + 5);
          const lim = randInt(sorted.length + 5);
          const page = bmA.rangeBigUint64Array(BigInt(off), lim);
          assert.deepStrictEqual(Array.from(page), sorted.slice(off, off + lim));
          break;
        }
        case 17: {
          // range queries: hasRange, rangeCardinality, intersectsWithRange
          const [s, e] = randSmallRange();
          let count = 0n;
          for (const v of refA) if (v >= s && v < e) count++;
          assert.strictEqual(bmA.rangeCardinality(s, e), count);
          assert.strictEqual(bmA.intersectsWithRange(s, e), count > 0n);
          assert.strictEqual(bmA.hasRange(s, e), s < e && count === e - s);
          break;
        }
        case 18: {
          // serialize / deserialize round-trip (portable + biguint64_array)
          const buf = bmA.serialize("portable");
          assert.strictEqual(buf.byteLength, bmA.getSerializationSizeInBytes("portable"));
          const dec = RoaringBitmap64.deserialize(buf, "portable");
          assert.deepStrictEqual(dec.toArray(), setSorted(refA));
          bms[a] = dec; // replace slot with freshly deserialized flat chunks!
          break;
        }
        case 19: {
          // iterators forward & reverse with small buffer
          const sorted = setSorted(refA);
          assert.deepStrictEqual(Array.from(new RoaringBitmap64Iterator(bmA, 7)), sorted);
          assert.deepStrictEqual(Array.from(new RoaringBitmap64ReverseIterator(bmA, 7)), sorted.slice().reverse());
          break;
        }
        case 20: {
          // runOptimize / removeRunCompression / shrinkToFit
          if (rand() < 0.5) bmA.runOptimize();
          else bmA.removeRunCompression();
          bmA.shrinkToFit();
          break;
        }
        case 21: {
          // clear
          if (rand() < 0.25) {
            const wasNonEmpty = refA.size > 0;
            assert.strictEqual(bmA.clear(), wasNonEmpty);
            refA.clear();
          }
          break;
        }
        case 22: {
          // copyFrom
          bmA.copyFrom(bmB);
          refs[a] = new Set(refB);
          break;
        }
        case 23: {
          // swap
          RoaringBitmap64.swap(bmA, bmB);
          const tmp = refs[a];
          refs[a] = refs[b];
          refs[b] = tmp;
          break;
        }
      }

      if (step % 10 === 9) {
        checkSlot(a, `step=${step} op=${op}`);
      }
    }

    for (let i = 0; i < SLOTS; i++) {
      checkSlot(i, "final");
      bms[i].dispose();
    }
  }
});

// ============================================================================
// Runner
// ============================================================================

(async () => {
  const tStart = performance.now();
  for (const { name, fn } of tests) {
    try {
      await fn();
      passed++;
      console.log(`  PASS  ${name}`);
    } catch (err) {
      console.error(`  FAIL  ${name}`);
      console.error(err);
      process.exitCode = 1;
    }
  }
  const elapsed = (performance.now() - tStart).toFixed(1);
  console.log(`\n${passed}/${tests.length} test groups passed in ${elapsed} ms`);
})();
