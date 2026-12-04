import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, "..");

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

// 1. Static audit of js/browser.mjs: zero Node built-ins or require() calls
const browserSrc = readFileSync(join(rootDir, "js", "browser.mjs"), "utf8");
assert(!/\brequire\s*\(/.test(browserSrc), "js/browser.mjs must contain zero require() calls");
assert(!/node:/.test(browserSrc), "js/browser.mjs must contain zero node: imports");
assert(!/\bprocess\./.test(browserSrc), "js/browser.mjs must contain zero process references");
assert(!/\b__dirname\b/.test(browserSrc), "js/browser.mjs must contain zero __dirname references");

// 2. Read dist/roaring.wasm into a genuine plain Uint8Array BEFORE hiding Node globals
const rawBuf = readFileSync(join(rootDir, "dist", "roaring.wasm"));
const wasmBytes = new Uint8Array(rawBuf.byteLength);
wasmBytes.set(rawBuf);

// 3. Hide Node-only globals to simulate a pure browser environment
const savedBuffer = globalThis.Buffer;
const savedProcess = globalThis.process;
const savedRequire = globalThis.require;
const savedModule = globalThis.module;
const savedExports = globalThis.exports;

globalThis.Buffer = undefined;
globalThis.process = undefined;
globalThis.require = undefined;
globalThis.module = undefined;
globalThis.exports = undefined;

let passed = 0;

try {
  assertEq(typeof globalThis.Buffer, "undefined", "Buffer hidden");
  assertEq(typeof globalThis.process, "undefined", "process hidden");
  assertEq(typeof globalThis.require, "undefined", "require hidden");

  // Dynamically import pure-ESM browser entry point with Node globals absent
  const mod = await import("../js/browser.mjs");
  const {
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
    bufferAlignedAlloc,
    isBufferAligned,
    ensureBufferAligned,
    asBuffer,
    getRoaringUsedMemory,
  } = mod;

  // Before init()
  assertEq(isInitialized(), false, "browser entry must start uninitialized");

  // Initialize from plain Uint8Array (as fetched in browser)
  await init(wasmBytes);
  assertEq(isInitialized(), true, "browser entry initialized after await init(wasmBytes)");
  passed++;

  // Also test idempotent init() and re-init from WebAssembly.Module & ArrayBuffer
  await init();
  const compiled = await WebAssembly.compile(wasmBytes);
  await init(compiled);
  await init(wasmBytes.buffer);
  assertEq(isInitialized(), true, "re-init with Module/ArrayBuffer succeeds");
  passed++;

  // RoaringBitmap32 full suite in browser mode
  const b32 = new RoaringBitmap32([10, 20, 30, 40]);
  assertArrayEq(Array.from(b32.rangeUint32Array(1, 2)), [20, 30], "browser 32 rangeUint32Array(1, 2)");
  assertEq(b32.has("10"), false, "browser 32 non-coercion");
  assertEq(b32.andInPlace(new RoaringBitmap32([10, 20, 30, 40, 99])), b32, "browser 32 andInPlace returns this");

  const serPortable = b32.serialize(SerializationFormat.portable);
  assert(serPortable instanceof Uint8Array, "browser portable serialize returns Uint8Array");
  assertEq(serPortable.constructor, Uint8Array, "browser portable serialize is plain Uint8Array (not Buffer)");
  assert(
    RoaringBitmap32.deserialize(serPortable, DeserializationFormat.portable).isEqual(b32),
    "browser 32 portable round-trip",
  );

  const serCroaring = b32.serialize(SerializationFormat.croaring);
  assertEq(serCroaring.constructor, Uint8Array, "browser croaring serialize is plain Uint8Array");
  assert(
    RoaringBitmap32.deserialize(serCroaring, DeserializationFormat.croaring).isEqual(b32),
    "browser 32 croaring round-trip",
  );

  const serFrozen = b32.serialize(SerializationFormat.unsafe_frozen_croaring);
  assert(isBufferAligned(serFrozen, 32), "browser unsafe_frozen_croaring is 32-byte aligned");
  const frozenView = RoaringBitmap32.unsafeFrozenView(serFrozen, FrozenViewFormat.unsafe_frozen_croaring);
  assert(frozenView.isEqual(b32) && frozenView.isFrozen, "browser unsafeFrozenView(croaring)");

  const frozenPortableView = RoaringBitmap32.unsafeFrozenView(
    ensureBufferAligned(serPortable, 32),
    FrozenViewFormat.unsafe_frozen_portable,
  );
  assert(frozenPortableView.isEqual(b32) && frozenPortableView.isFrozen, "browser unsafeFrozenView(portable)");

  // select > 2^24
  const big32 = RoaringBitmap32.fromRange(0, 17_000_000);
  big32.runOptimize();
  assertEq(big32.select(16_800_000), 16_800_000, "browser 32 select > 2^24");
  big32.dispose();

  // Iterators, set ops, readonly view, freeze, dispose
  assertArrayEq(Array.from(new RoaringBitmap32Iterator(b32)), [10, 20, 30, 40], "browser 32 forward iter");
  assertArrayEq(Array.from(new RoaringBitmap32ReverseIterator(b32)), [40, 30, 20, 10], "browser 32 reverse iter");
  assertArrayEq(RoaringBitmap32.orMany([b32, new RoaringBitmap32([50])]).toArray(), [10, 20, 30, 40, 50], "browser 32 orMany");
  const ro32 = b32.asReadonlyView();
  assertThrows(() => ro32.add(1), "browser 32 readonly view rejects mutation");
  b32.freeze();
  assertThrows(() => b32.add(1), "browser 32 frozen rejects mutation");

  const aligned = bufferAlignedAlloc(64, 32);
  assertEq(aligned.constructor, Uint8Array, "browser bufferAlignedAlloc returns plain Uint8Array");
  assertEq(asBuffer("abc").constructor, Uint8Array, "browser asBuffer(string) returns plain Uint8Array");
  assert(typeof getRoaringUsedMemory() === "number", "browser getRoaringUsedMemory");
  passed++;

  // RoaringBitmap64 full suite in browser mode
  const MAX_U64 = 0xffffffffffffffffn;
  const b64 = new RoaringBitmap64([0n, 42n, 0x100000000n, MAX_U64]);
  assertEq(b64.size, 4n, "browser 64 size");
  assertEq(b64.has(MAX_U64), true, "browser 64 has(MAX_U64)");
  assertEq(b64.has("42"), false, "browser 64 non-coercion string");
  assertEq(b64.has(42), false, "browser 64 non-coercion number");
  assertEq(b64.rank(0x100000000n), 3n, "browser 64 rank");
  assertEq(b64.select(2n), 0x100000000n, "browser 64 select");
  assertEq(b64.at(-1), MAX_U64, "browser 64 at(-1)");
  assertArrayEq(
    Array.from(b64.rangeBigUint64Array(1n, 2)),
    [42n, 0x100000000n],
    "browser 64 rangeBigUint64Array",
  );

  const ser64 = b64.serialize(SerializationFormat64.portable);
  assertEq(ser64.constructor, Uint8Array, "browser 64 portable serialize returns plain Uint8Array");
  const dec64 = RoaringBitmap64.deserialize(ser64, DeserializationFormat64.portable);
  assert(dec64.isEqual(b64), "browser 64 portable round-trip");

  assertArrayEq(Array.from(new RoaringBitmap64Iterator(b64)), [0n, 42n, 0x100000000n, MAX_U64], "browser 64 fwd iter");
  assertArrayEq(
    Array.from(new RoaringBitmap64ReverseIterator(b64)),
    [MAX_U64, 0x100000000n, 42n, 0n],
    "browser 64 rev iter",
  );

  const other64 = new RoaringBitmap64([42n, 100n]);
  assertArrayEq(RoaringBitmap64.and(b64, other64).toArray(), [42n], "browser 64 and");
  assertArrayEq(RoaringBitmap64.or(b64, other64).toArray(), [0n, 42n, 100n, 0x100000000n, MAX_U64], "browser 64 or");
  assertArrayEq(RoaringBitmap64.xor(b64, other64).toArray(), [0n, 100n, 0x100000000n, MAX_U64], "browser 64 xor");
  assertArrayEq(RoaringBitmap64.andNot(b64, other64).toArray(), [0n, 0x100000000n, MAX_U64], "browser 64 andNot");
  assertArrayEq(
    RoaringBitmap64.orMany([b64, other64]).toArray(),
    [0n, 42n, 100n, 0x100000000n, MAX_U64],
    "browser 64 orMany",
  );

  const ro64 = b64.asReadonlyView();
  assertThrows(() => ro64.add(9n), "browser 64 readonly view rejects mutation");
  b64.freeze();
  assertThrows(() => b64.add(9n), "browser 64 frozen rejects mutation");
  other64.dispose();
  dec64.dispose();
  passed++;

  // Node file APIs fail cleanly in browser mode
  assertThrows(() => RoaringBitmap32.deserializeFile("foo.bin", "portable"), "browser 32 deserializeFile throws cleanly");
  assertThrows(() => RoaringBitmap64.deserializeFile("foo.bin", "portable"), "browser 64 deserializeFile throws cleanly");
  passed++;
} finally {
  globalThis.Buffer = savedBuffer;
  globalThis.process = savedProcess;
  globalThis.require = savedRequire;
  globalThis.module = savedModule;
  globalThis.exports = savedExports;
}

console.log(`  PASS  [browser-sim] All ${passed}/${passed} simulated browser test groups passed (Buffer/process/require undefined)!`);
