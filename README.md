# roaring-js

Fast, zero-dependency **Roaring Bitmaps** (`RoaringBitmap32` and `RoaringBitmap64`) for JavaScript and TypeScript — **Pure TypeScript by default**, with an optional **Rust-to-WebAssembly SIMD128** engine (`roaring-js/wasm`).

Designed as a drop-in replacement for native [`roaring`](https://www.npmjs.com/package/roaring) (`2.7.0` / CRoaring `4.5.0`) with zero native code, zero `node-gyp`, and zero install scripts.

- **Pure TypeScript default (`roaring-js`):** Zero WebAssembly, zero binaries, zero runtime dependencies. Loads synchronously everywhere — Node.js 22 / 24 / 26, Bun, Deno, browsers, and edge workers (including strict CSP environments).
- **Optional Rust + Wasm SIMD128 engine (`roaring-js/wasm`):** Compact 192 KiB (`73.5 KiB` gzip) zero-dependency Rust core with hand-written `wasm32::simd128` bitset kernels, hybrid V8-owned storage (steady memory even when `dispose()` is never called), and strict fail-closed payload validation on deserialization.
- **Full `roaring@2.7.0` + CRoaring `4.5.0` parity:** Verified against the unmodified 687-test upstream `roaring-node@2.7.0` suite, 30 official `CRoaring@v4.5.0` binary fixtures & C++ regression tests, a 215-test (7,170-check) differential harness against native `roaring@2.7.0`, and 60-seed randomized fuzzing (27,384 checks).
- **All serialization formats (byte-identical to CRoaring):** `portable`, `croaring`, `unsafe_frozen_croaring`, `unsafe_frozen_portable`, `uint32_array`, CSV/TSV/NSV/JSON, plus zero-container-build `unsafeFrozenView`.
- **64-bit bitmaps (`RoaringBitmap64`):** Full `[0n, 2^64 - 1n]` (`BigInt`) API with CRoaring / `roaring::RoaringTreemap` 64-bit portable wire compatibility.

---

## Install

```bash
npm install roaring-js
```

---

## Quickstart

### Default Engine — Pure TypeScript (`roaring-js`)

Loads synchronously in Node.js, Bun, Deno, and browsers with zero initialization:

```js
// ESM (or CJS: const { RoaringBitmap32, ... } = require("roaring-js"))
import {
  RoaringBitmap32,
  RoaringBitmap64,
  SerializationFormat,
  FrozenViewFormat,
} from "roaring-js";

// Construction, set algebra, and rank/index pagination
const a = new RoaringBitmap32([10, 20, 30, 40, 50]);
const b = RoaringBitmap32.fromRange(25, 60);

const both  = RoaringBitmap32.and(a, b);   // [30, 40, 50]
const page  = both.rangeUint32Array(1, 2); // Uint32Array [40, 50] (offset=1, limit=2)
const rank  = both.rank(40);               // 2
const third = both.select(2);              // 50

// Serialization formats (byte-identical to CRoaring / native roaring@2.7.0)
const portableBuf = both.serialize(SerializationFormat.portable);
const croaringBuf = both.serialize(SerializationFormat.croaring);
const frozenBuf   = both.serialize(SerializationFormat.unsafe_frozen_croaring);

const restored = RoaringBitmap32.deserialize(portableBuf, "portable");

// Zero-copy frozen view (answers queries directly over serialized bytes)
const view = RoaringBitmap32.unsafeFrozenView(
  frozenBuf,
  FrozenViewFormat.unsafe_frozen_croaring,
);
console.log(view.has(40), view.size, view.isFrozen); // true 3 true
```

### Optional Rust/Wasm SIMD128 Engine (`roaring-js/wasm`)

Identical API, types, and wire formats — swap only the import path:

```js
// Node.js / Bun / Deno (synchronous load, no init() needed)
import { RoaringBitmap32, RoaringBitmap64 } from "roaring-js/wasm";
```

In browsers, the Wasm entry requires calling `await init()` once before constructing bitmaps (`roaring-js` default Pure TS needs no `init()` in browsers):

```js
import { init, RoaringBitmap32 } from "roaring-js/wasm";

await init(); // uses WebAssembly.instantiateStreaming; also accepts URL/Response/ArrayBuffer/Uint8Array
const bm = new RoaringBitmap32([1, 100, 1_000_000]);
```

### 64-Bit Bitmaps (`RoaringBitmap64`)

`RoaringBitmap64` mirrors the `RoaringBitmap32` API over strict `BigInt` values in `[0n, 2^64 - 1n]` (no `number` or string coercion) and serializes to the standard CRoaring / Rust `roaring::RoaringTreemap` 64-bit portable wire format:

```js
import { RoaringBitmap64 } from "roaring-js";

const a = new RoaringBitmap64([0n, 1n << 32n, (1n << 53n) + 1n, 0xffffffffffffffffn]);
const b = RoaringBitmap64.fromRange(1n << 32n, (1n << 32n) + 1000n);

const combined = RoaringBitmap64.or(a, b);
console.log(combined.size);                      // 1003n
console.log(combined.has((1n << 53n) + 1n));     // true
console.log(combined.select(0n));                // 0n
console.log(combined.rangeBigUint64Array(0, 3)); // BigUint64Array [0n, 4294967296n, 4294967297n]

const bytes = combined.serialize("portable");
const restored = RoaringBitmap64.deserialize(bytes, "portable");
console.log(restored.isEqual(combined));         // true
```

### Validating Untrusted Input (`validate()`)

- **`roaring-js` (Pure TS default):** Matches CRoaring's `roaring_bitmap_portable_deserialize_safe` — rejects all structural corruption on `deserialize('portable')` (bad cookie, truncated buffers, out-of-bounds offsets, unsorted/duplicate container keys, invalid runs) and skips per-element array-order and bitset-popcount recounts on the hot path. Call `bm.validate()` on bitmaps loaded from untrusted sources for full internal content validation (matching CRoaring's `roaring_bitmap_internal_validate`).
- **`roaring-js/wasm`:** Performs full structural **and** content validation (array sort order + exact bitset popcount) automatically on `deserialize('portable')` and also exposes `bm.validate()` for frozen views.

```js
const bm = RoaringBitmap32.deserialize(untrustedBytes, "portable");
if (!bm.validate()) {
  throw new Error("Corrupt bitmap content");
}
```

---

## Choosing Between `roaring-js` (Pure TS) and `roaring-js/wasm`

Both exports expose the exact same TypeScript types and full `roaring@2.7.0` API surface:

| Entry Point | Best For | Highlights |
|---|---|---|
| `roaring-js` *(alias: `roaring-js/pure`)* | Default choice — Node, Bun, Deno, browsers, edge workers, strict CSP | Zero `.wasm`, zero binaries, zero async init in browsers, fastest on small deserializes & JS-array bulk imports, native-comparable end-to-end speed |
| `roaring-js/wasm` | Dense bitset-heavy server workloads & strict fail-closed deserialization | Hand-written `wasm32::simd128` bitset kernels, lower V8 heap/GC pressure during large live-bitmap builds, strict content validation on every `deserialize()` |

Subpath imports matching native `roaring` (`roaring-js/RoaringBitmap32`, `roaring-js/RoaringBitmap32Iterator`, `roaring-js/RoaringBitmap32ReverseIterator`, plus `RoaringBitmap64*`) are exported in both CJS and ESM.

---

## Benchmarks

Synthetic terminology-server workload baskets (`node bench/terminology-basket.js --compare-all --runs 3`, Node v24.16.0 on Linux x64 / Ryzen 5 3600, medians of 3 sequential isolated runs per engine; all 10/10 workload checksums byte-identical):

### Setup / Index Build Basket (Offline)
| Workload | Native `roaring@2.7.0` | `roaring-js/wasm` | `roaring-js` (Pure TS) |
|---|---:|---:|---:|
| S1. 200k-node ontology index rebuild + `runOptimize` + `serialize` | 518.6 ms | 824.2 ms | **515.4 ms** |
| S2. Bulk import (50 × 20k–100k unsorted IDs) + `runOptimize` + `serialize` | 166.2 ms | 116.1 ms | **75.0 ms** |
| **Total wall time** | **685.0 ms** | **954.2 ms** (1.39×) | **586.9 ms** (**0.86×**) |
| **Peak RSS** | 314 MiB | **266 MiB** | 397 MiB |

### Serving Basket (Online Queries, Multi-Way Unions, Exclusions, Paging, Frozen Cache)
| Workload | Native `roaring@2.7.0` | `roaring-js/wasm` | `roaring-js` (Pure TS) |
|---|---:|---:|---:|
| R1. 32k loaded sets → `orMany` + `and` + page | 61.0 ms | **49.3 ms** | 66.9 ms |
| R2. 60k loaded sets → `orMany` + `andNot` + page | 112.0 ms | **76.3 ms** | 81.6 ms |
| R3. 200 multi-clause attribute refinement queries | **36.5 ms** | 52.4 ms | 59.0 ms |
| R4. 32k `deserialize` + `andNotInPlace` on 340k set | 40.2 ms | 36.9 ms | **28.6 ms** |
| R5. 500 expansion + token filter + paging requests | 65.2 ms | **58.2 ms** | 60.3 ms |
| R6. 50k point/subset/intersects/rank/select queries | **7.6 ms** | 32.6 ms | 13.8 ms |
| R7. 2k frozen-view cache requests (`portable` + `croaring`) | **16.5 ms** | 32.4 ms | 32.3 ms |
| R8. 5k sustained mixed traffic requests (no `dispose()`) | **209.4 ms** | 226.4 ms | 217.0 ms |
| **Total wall time** | **566.3 ms** | **571.2 ms** (1.01×) | **551.5 ms** (**0.97×**) |
| **Peak RSS** | **185 MiB** | 225 MiB | 240 MiB |

---

## Documentation

- [Migration Guide (from native `roaring@2.7.0` and `roaring-wasm@1.1.0`)](docs/MIGRATION.md)
- [Native `roaring@2.7.0` Behavior Specification](docs/native-spec.md)
- [Rust/Wasm ABI Reference](docs/wasm-abi.md)

---

## Development

```bash
# Build Pure TypeScript bundles (ts/dist/index.{cjs,mjs})
npm run build:ts

# Build & optimize Rust Wasm SIMD128 binary (dist/roaring.wasm; requires rustc wasm32-unknown-unknown + wasm-opt)
npm run build:wasm

# Run full test suite (differential tests vs native roaring@2.7.0, CRoaring v4.5.0 vectors, 64-bit, scale, runtimes, exports)
npm test

# Type-check pure TypeScript source & public declarations
deno check ts/src/index.ts && deno check js/index.d.ts
```

## License

[MIT](LICENSE). Vendored `CRoaring` test fixtures in `test/fixtures/croaring/` are Apache-2.0 (see [test/fixtures/croaring/LICENSE](test/fixtures/croaring/LICENSE)).
