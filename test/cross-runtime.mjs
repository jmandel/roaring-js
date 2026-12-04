import roaring, {
  init,
  isInitialized,
  RoaringBitmap32,
  RoaringBitmap32Iterator,
  RoaringBitmap32ReverseIterator,
  RoaringBitmap64,
  RoaringBitmap64Iterator,
  RoaringBitmap64ReverseIterator,
  SerializationFormat,
  DeserializationFormat,
  FrozenViewFormat,
  SerializationFormat64,
  DeserializationFormat64,
  CRoaringVersion,
  PackageVersion,
  getRoaringUsedMemory,
  bufferAlignedAlloc,
  isBufferAligned,
  ensureBufferAligned,
  asBuffer,
} from "../js/index.mjs";

const runtime =
  typeof Deno !== "undefined"
    ? `Deno ${Deno.version.deno}`
    : typeof Bun !== "undefined"
      ? `Bun ${Bun.version}`
      : typeof process !== "undefined" && process.versions?.node
        ? `Node ${process.versions.node}`
        : "unknown";

let passed = 0;

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`Assertion failed: ${msg}`);
  }
}

function assertEq(actual, expected, msg) {
  if (!Object.is(actual, expected)) {
    throw new Error(`Assertion failed (${msg}): expected ${String(expected)}, got ${String(actual)}`);
  }
}

function assertArrayEq(actual, expected, msg) {
  assert(actual.length === expected.length, `${msg}: length ${actual.length} !== ${expected.length}`);
  for (let i = 0; i < expected.length; i++) {
    if (!Object.is(actual[i], expected[i])) {
      throw new Error(`${msg}: mismatch at index ${i}: expected ${String(expected[i])}, got ${String(actual[i])}`);
    }
  }
}

function assertThrows(fn, msg) {
  let threw = false;
  try {
    fn();
  } catch {
    threw = true;
  }
  assert(threw, `Expected function to throw: ${msg}`);
}

function runTest(name, fn) {
  fn();
  passed++;
  console.log(`  PASS  [${runtime}] ${name}`);
}

// 1. Initialization & exports
assertEq(isInitialized(), true, "sync init should complete on import");
await init();
assertEq(isInitialized(), true, "init() should resolve idempotently");
assert(typeof CRoaringVersion === "string" && CRoaringVersion.length > 0, "CRoaringVersion");
assert(typeof PackageVersion === "string" && PackageVersion.length > 0, "PackageVersion");
assertEq(roaring.RoaringBitmap32, RoaringBitmap32, "default.RoaringBitmap32");
assertEq(roaring.RoaringBitmap64, RoaringBitmap64, "default.RoaringBitmap64");
assertEq(roaring.RoaringBitmap64Iterator, RoaringBitmap64Iterator, "default.RoaringBitmap64Iterator");
assertEq(
  roaring.RoaringBitmap64ReverseIterator,
  RoaringBitmap64ReverseIterator,
  "default.RoaringBitmap64ReverseIterator",
);

// --- RoaringBitmap32 tests ---

runTest("RoaringBitmap32 formats: portable, croaring, unsafe_frozen_croaring, unsafe_frozen_portable, unsafeFrozenView", () => {
  const bm = new RoaringBitmap32([0, 1, 10, 20, 30, 40, 65535, 65536, 100000, 0xffffffff]);
  bm.addRange(200000, 205000);
  bm.runOptimize();

  // portable
  const portableBuf = bm.serialize(SerializationFormat.portable);
  const fromPortable = RoaringBitmap32.deserialize(portableBuf, DeserializationFormat.portable);
  assert(fromPortable.isEqual(bm), "portable round-trip equal");

  // croaring
  const croaringBuf = bm.serialize(SerializationFormat.croaring);
  const fromCroaring = RoaringBitmap32.deserialize(croaringBuf, DeserializationFormat.croaring);
  assert(fromCroaring.isEqual(bm), "croaring round-trip equal");

  // unsafe_frozen_croaring
  const frozenCroaringBuf = bm.serialize(SerializationFormat.unsafe_frozen_croaring);
  assert(isBufferAligned(frozenCroaringBuf, 32), "unsafe_frozen_croaring output is 32-byte aligned");
  const fromFrozenCroaring = RoaringBitmap32.deserialize(
    frozenCroaringBuf,
    DeserializationFormat.unsafe_frozen_croaring,
  );
  assert(fromFrozenCroaring.isEqual(bm), "unsafe_frozen_croaring deserialize equal");

  const viewCroaring = RoaringBitmap32.unsafeFrozenView(
    ensureBufferAligned(frozenCroaringBuf, 32),
    FrozenViewFormat.unsafe_frozen_croaring,
  );
  assertEq(viewCroaring.isFrozen, true, "unsafeFrozenView(croaring) is frozen");
  assert(viewCroaring.isEqual(bm), "unsafeFrozenView(croaring) equal");
  assertEq(viewCroaring.has(202500), true, "unsafeFrozenView(croaring) has");
  assertThrows(() => viewCroaring.add(999), "unsafeFrozenView(croaring) rejects mutation");

  // unsafe_frozen_portable
  const alignedPortable = ensureBufferAligned(portableBuf, 32);
  const fromFrozenPortable = RoaringBitmap32.deserialize(
    alignedPortable,
    DeserializationFormat.unsafe_frozen_portable,
  );
  assert(fromFrozenPortable.isEqual(bm), "unsafe_frozen_portable deserialize equal");

  const viewPortable = RoaringBitmap32.unsafeFrozenView(
    alignedPortable,
    FrozenViewFormat.unsafe_frozen_portable,
  );
  assertEq(viewPortable.isFrozen, true, "unsafeFrozenView(portable) is frozen");
  assert(viewPortable.isEqual(bm), "unsafeFrozenView(portable) equal");
  assertEq(viewPortable.select(5), 40, "unsafeFrozenView(portable) select");
  assertThrows(() => viewPortable.add(999), "unsafeFrozenView(portable) rejects mutation");

  // buffer helpers smoke check
  const aligned = bufferAlignedAlloc(64, 32);
  assert(isBufferAligned(aligned, 32), "bufferAlignedAlloc aligned");
  assert(asBuffer(new Uint8Array([1, 2, 3])).byteLength === 3, "asBuffer length");

  bm.dispose();
  fromPortable.dispose();
  fromCroaring.dispose();
  assertEq(fromFrozenCroaring.isFrozen, true, "unsafe_frozen_croaring deserialize is frozen");
  assertEq(fromFrozenPortable.isFrozen, true, "unsafe_frozen_portable deserialize is frozen");
});

runTest("RoaringBitmap32 rangeUint32Array(1, 2), andInPlace returns this, non-coercion", () => {
  const bm = new RoaringBitmap32([10, 20, 30, 40]);
  const r = bm.rangeUint32Array(1, 2);
  assert(r instanceof Uint32Array, "rangeUint32Array returns Uint32Array");
  assertArrayEq(Array.from(r), [20, 30], "rangeUint32Array(1, 2) on [10,20,30,40]");

  // Non-coercion
  assertEq(bm.has("10"), false, "has('10') === false");
  assertEq(bm.has(10), true, "has(10) === true");
  assertEq(bm.has(-1), false, "has(-1) === false");
  assertEq(bm.has(10.5), false, "has(10.5) === false");
  assertEq(bm.has(4294967296), false, "has(2^32) === false");

  // andInPlace returns this
  const other = new RoaringBitmap32([20, 30, 50]);
  const ret = bm.andInPlace(other);
  assertEq(ret, bm, "andInPlace returns this");
  assertArrayEq(bm.toArray(), [20, 30], "andInPlace result");

  bm.dispose();
  other.dispose();
});

runTest("RoaringBitmap32 iterators, select > 2^24, set ops, readonly view, freeze, dispose", () => {
  const bm = new RoaringBitmap32([5, 100, 70000, 0xffffffff]);
  const fwd = new RoaringBitmap32Iterator(bm);
  assertArrayEq(Array.from(fwd), [5, 100, 70000, 0xffffffff], "forward iterator");
  assertArrayEq(Array.from(bm.iterator()), [5, 100, 70000, 0xffffffff], "bm.iterator()");
  const rev = new RoaringBitmap32ReverseIterator(bm);
  assertArrayEq(Array.from(rev), [0xffffffff, 70000, 100, 5], "reverse iterator");
  assertArrayEq(Array.from(bm.reverseIterator()), [0xffffffff, 70000, 100, 5], "bm.reverseIterator()");

  // select > 2^24 (16,777,216 — catches float32 precision loss!)
  const large = RoaringBitmap32.fromRange(0, 17_000_005);
  large.runOptimize();
  assertEq(large.size, 17_000_005, "large.size");
  assertEq(large.select(16_777_217), 16_777_217, "select(2^24 + 1)");
  assertEq(large.select(17_000_003), 17_000_003, "select(17000003)");
  assertEq(large.rank(17_000_003), 17_000_004, "rank(17000003)");
  large.dispose();

  // Set operations: and, or, andNot, xor, orMany
  const a = new RoaringBitmap32([1, 2, 3, 4]);
  const b = new RoaringBitmap32([3, 4, 5, 6]);
  const c = new RoaringBitmap32([6, 7, 8]);
  assertArrayEq(RoaringBitmap32.and(a, b).toArray(), [3, 4], "32.and");
  assertArrayEq(RoaringBitmap32.or(a, b).toArray(), [1, 2, 3, 4, 5, 6], "32.or");
  assertArrayEq(RoaringBitmap32.andNot(a, b).toArray(), [1, 2], "32.andNot");
  assertArrayEq(RoaringBitmap32.xor(a, b).toArray(), [1, 2, 5, 6], "32.xor");
  assertArrayEq(RoaringBitmap32.orMany([a, b, c]).toArray(), [1, 2, 3, 4, 5, 6, 7, 8], "32.orMany");

  // asReadonlyView
  const view = a.asReadonlyView();
  assertEq(view.isFrozen, true, "32 readonly view isFrozen");
  assertEq(view.size, 4, "32 readonly view initial size");
  a.add(99);
  assertEq(view.has(99), true, "32 readonly view reflects live mutation");
  assertThrows(() => view.add(100), "32 readonly view rejects mutation");

  // freeze
  assertEq(a.freeze(), a, "32 freeze returns this");
  assertEq(a.isFrozen, true, "32 isFrozen after freeze");
  assertThrows(() => a.add(101), "32 frozen rejects mutation");

  // dispose
  b.dispose();
  assertEq(b.size, 0, "32 dispose clears size");
  assertEq(b.isEmpty, true, "32 dispose isEmpty");
  assert(typeof getRoaringUsedMemory() === "number" && getRoaringUsedMemory() >= 0, "getRoaringUsedMemory");

  bm.dispose();
  c.dispose();
});

// --- RoaringBitmap64 tests ---

runTest("RoaringBitmap64 BigInt values up to 2^64-1, rangeBigUint64Array, portable 64-bit round-trip", () => {
  const MAX_U64 = 0xffffffffffffffffn;
  const vals = [0n, 10n, 0xffffffffn, 0x100000000n, 0x123456789abcdef0n, MAX_U64 - 1n, MAX_U64];
  const bm = new RoaringBitmap64(vals);

  assertEq(bm.size, BigInt(vals.length), "64 size");
  assertEq(bm.minimum(), 0n, "64 minimum");
  assertEq(bm.maximum(), MAX_U64, "64 maximum");
  assertEq(bm.has(MAX_U64), true, "64 has(2^64-1)");
  assertEq(bm.has(0x100000000n), true, "64 has(2^32)");

  // rangeBigUint64Array
  const page = bm.rangeBigUint64Array(2n, 3);
  assert(page instanceof BigUint64Array, "rangeBigUint64Array returns BigUint64Array");
  assertArrayEq(Array.from(page), [0xffffffffn, 0x100000000n, 0x123456789abcdef0n], "rangeBigUint64Array(2n, 3)");

  // portable 64-bit round-trip
  const buf = bm.serialize(SerializationFormat64.portable);
  assertEq(buf.byteLength, bm.getSerializationSizeInBytes("portable"), "64 portable byte length");
  const decoded = RoaringBitmap64.deserialize(buf, DeserializationFormat64.portable);
  assert(decoded.isEqual(bm), "64 portable round-trip equal");
  assertArrayEq(decoded.toArray(), vals, "64 portable round-trip values");

  // biguint64_array round-trip
  const raw64 = bm.serialize("biguint64_array");
  const fromRaw64 = RoaringBitmap64.deserialize(raw64, "biguint64_array");
  assert(fromRaw64.isEqual(bm), "64 biguint64_array round-trip equal");

  bm.dispose();
  decoded.dispose();
  fromRaw64.dispose();
});

runTest("RoaringBitmap64 set ops, rank/select/at, non-coercion, iterators, frozen & readonly views", () => {
  const base = 1n << 40n;
  const a = new RoaringBitmap64([1n, base + 1n, base + 2n, 0xffffffffffffffffn]);
  const b = new RoaringBitmap64([base + 2n, base + 3n, 0xffffffffffffffffn]);
  const c = new RoaringBitmap64([base + 10n, 0xffffffffffffff00n]);

  assertArrayEq(RoaringBitmap64.and(a, b).toArray(), [base + 2n, 0xffffffffffffffffn], "64.and");
  assertArrayEq(
    RoaringBitmap64.or(a, b).toArray(),
    [1n, base + 1n, base + 2n, base + 3n, 0xffffffffffffffffn],
    "64.or",
  );
  assertArrayEq(RoaringBitmap64.xor(a, b).toArray(), [1n, base + 1n, base + 3n], "64.xor");
  assertArrayEq(RoaringBitmap64.andNot(a, b).toArray(), [1n, base + 1n], "64.andNot");
  assertArrayEq(
    RoaringBitmap64.orMany([a, b, c]).toArray(),
    [1n, base + 1n, base + 2n, base + 3n, base + 10n, 0xffffffffffffff00n, 0xffffffffffffffffn],
    "64.orMany",
  );

  // rank / select / at
  assertEq(a.rank(base + 1n), 2n, "64 rank");
  assertEq(a.select(2n), base + 2n, "64 select(2n)");
  assertEq(a.select(3), 0xffffffffffffffffn, "64 select(3)");
  assertEq(a.at(-1), 0xffffffffffffffffn, "64 at(-1)");
  assertEq(a.at(-2n), base + 2n, "64 at(-2n)");
  assertEq(a.at(99), undefined, "64 at out of bounds");

  // Non-coercion
  assertEq(a.has("1"), false, "64 has('1') === false");
  assertEq(a.has(1), false, "64 has(1) === false");
  assertEq(a.has(-1n), false, "64 has(-1n) === false");
  assertEq(a.has(1n << 64n), false, "64 has(2^64) === false");
  assertEq(a.has(1n), true, "64 has(1n) === true");

  // Iterators
  assertArrayEq(
    Array.from(a.iterator()),
    [1n, base + 1n, base + 2n, 0xffffffffffffffffn],
    "64 forward iterator",
  );
  assertArrayEq(
    Array.from(a.reverseIterator()),
    [0xffffffffffffffffn, base + 2n, base + 1n, 1n],
    "64 reverse iterator",
  );
  const customIt = new RoaringBitmap64Iterator(a, 2);
  assertEq(customIt.next().value, 1n, "64 custom buffer iter first");
  customIt.return();
  assertEq(customIt.next().done, true, "64 custom buffer iter after return");

  // Readonly view & freeze
  const view = a.asReadonlyView();
  assertEq(view.isFrozen, true, "64 readonly view isFrozen");
  a.add(42n);
  assertEq(view.has(42n), true, "64 readonly view live update");
  assertThrows(() => view.add(43n), "64 readonly view rejects mutation");

  const ret = a.andInPlace(a);
  assertEq(ret, a, "64 andInPlace returns this");

  assertEq(a.freeze(), a, "64 freeze returns this");
  assertEq(a.isFrozen, true, "64 isFrozen after freeze");
  assertThrows(() => a.add(44n), "64 frozen rejects mutation");

  b.dispose();
  assertEq(b.size, 0n, "64 dispose clears size");
  assertEq(b.isEmpty, true, "64 dispose isEmpty");
  c.dispose();
});

console.log(`\n[${runtime}] All ${passed}/${passed} cross-runtime test groups passed!`);
