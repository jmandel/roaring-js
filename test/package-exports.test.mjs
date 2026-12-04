import assert from "node:assert";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

// Test every self-referencing export entry in package.json for both ESM and CJS!
const mainEsm = await import("roaring-js");
const pureEsm = await import("roaring-js/pure");
const wasmEsm = await import("roaring-js/wasm");

const mainCjs = require("roaring-js");
const pureCjs = require("roaring-js/pure");
const wasmCjs = require("roaring-js/wasm");

// "." and "./pure" must resolve to the same Pure TS module (zero Wasm)
assert.strictEqual(mainEsm.RoaringBitmap32, pureEsm.RoaringBitmap32, "ESM '.' and './pure' match");
assert.strictEqual(mainCjs.RoaringBitmap32, pureCjs.RoaringBitmap32, "CJS '.' and './pure' match");
assert.notStrictEqual(mainEsm.RoaringBitmap32, wasmEsm.RoaringBitmap32, "ESM '.' and './wasm' are distinct engines");
assert.notStrictEqual(mainCjs.RoaringBitmap32, wasmCjs.RoaringBitmap32, "CJS '.' and './wasm' are distinct engines");

// Verify subpath exports (both CJS & ESM) resolve to the default "." engine
const subCjs32 = require("roaring-js/RoaringBitmap32");
const subCjs64 = require("roaring-js/RoaringBitmap64");
const subCjsIter32 = require("roaring-js/RoaringBitmap32Iterator");
const subCjsRev32 = require("roaring-js/RoaringBitmap32ReverseIterator");
const subCjsIter64 = require("roaring-js/RoaringBitmap64Iterator");
const subCjsRev64 = require("roaring-js/RoaringBitmap64ReverseIterator");

assert.strictEqual(subCjs32, mainCjs.RoaringBitmap32, "CJS subpath RoaringBitmap32");
assert.strictEqual(subCjs64, mainCjs.RoaringBitmap64, "CJS subpath RoaringBitmap64");
assert.strictEqual(subCjsIter32, mainCjs.RoaringBitmap32Iterator, "CJS subpath RoaringBitmap32Iterator");
assert.strictEqual(subCjsRev32, mainCjs.RoaringBitmap32ReverseIterator, "CJS subpath RoaringBitmap32ReverseIterator");
assert.strictEqual(subCjsIter64, mainCjs.RoaringBitmap64Iterator, "CJS subpath RoaringBitmap64Iterator");
assert.strictEqual(subCjsRev64, mainCjs.RoaringBitmap64ReverseIterator, "CJS subpath RoaringBitmap64ReverseIterator");

const subEsm32 = await import("roaring-js/RoaringBitmap32");
const subEsm64 = await import("roaring-js/RoaringBitmap64");
assert.strictEqual(subEsm32.default, mainEsm.RoaringBitmap32, "ESM subpath RoaringBitmap32");
assert.strictEqual(subEsm64.default, mainEsm.RoaringBitmap64, "ESM subpath RoaringBitmap64");

// Cross-engine binary wire-format interoperability across "." and "./wasm"
const pureBm = new mainEsm.RoaringBitmap32([0, 7, 42, 65535, 65536, 0xffffffff]);
pureBm.addRange(100000, 105000);
pureBm.runOptimize();
assert.strictEqual(pureBm.validate(), true);

const portableBytes = pureBm.serialize("portable");
const wasmBm = wasmEsm.RoaringBitmap32.deserialize(portableBytes, "portable");
assert.strictEqual(wasmBm.validate(), true);
assert.strictEqual(wasmBm.size, pureBm.size);
assert.deepStrictEqual(wasmBm.toArray(), pureBm.toArray());

const wasmCroBytes = wasmBm.serialize("croaring");
const pureFromCro = mainCjs.RoaringBitmap32.deserialize(wasmCroBytes, "croaring");
assert.strictEqual(pureFromCro.isEqual(new mainCjs.RoaringBitmap32(pureBm.toArray())), true);

// 64-bit cross-engine wire interoperability
const pure64 = new mainEsm.RoaringBitmap64([0n, 42n, 1n << 40n, 0xffffffffffffffffn]);
const wasm64 = wasmEsm.RoaringBitmap64.deserialize(pure64.serialize("portable"), "portable");
assert.deepStrictEqual(wasm64.toArray(), pure64.toArray());

// Pure TS browser-environment check (Buffer/process/require absent)
const savedBuffer = globalThis.Buffer;
const savedProcess = globalThis.process;
const savedRequire = globalThis.require;
try {
  globalThis.Buffer = undefined;
  globalThis.process = undefined;
  globalThis.require = undefined;

  const b = new mainEsm.RoaringBitmap32([5, 4, 3, 2, 1, ...Array.from({ length: 100 }, (_, i) => (100 - i) * 3)]);
  assert.strictEqual(b.validate(), true);
  assert.strictEqual(b.has(300), true);
  const ser = b.serialize("portable");
  assert.strictEqual(ser instanceof Uint8Array, true);
  const rt = mainEsm.RoaringBitmap32.deserialize(ser, "portable");
  assert.strictEqual(rt.isEqual(b), true);
  assert.strictEqual(mainEsm.isInitialized(), true);
  await mainEsm.init();
} finally {
  globalThis.Buffer = savedBuffer;
  globalThis.process = savedProcess;
  globalThis.require = savedRequire;
}

console.log("  PASS  All roaring-js package exports ('.', './pure', './wasm', subpaths, CJS/ESM, cross-engine wire, browser-sim) verified!");
