# Migration Guide

This guide covers migrating from:
1. [Native `roaring` 2.7.0](#migrating-from-native-roaring-270) (`node-gyp` C++ addon)
2. [`roaring-wasm` 1.1.0](#migrating-from-roaring-wasm-110)

---

## Migrating from Native `roaring` 2.7.0

`roaring-js` is designed as a **drop-in replacement** for native `roaring@2.7.0` on Node.js (22, 24, 26), Bun, Deno, and browsers — swap the import with no adapter layer.

### 1. Swap the Import

```diff
- const { RoaringBitmap32 } = require("roaring");
+ const { RoaringBitmap32 } = require("roaring-js"); // Pure TS default (or "roaring-js/wasm")
```

```diff
- import { RoaringBitmap32, SerializationFormat } from "roaring";
+ import { RoaringBitmap32, SerializationFormat } from "roaring-js";
```

Subpath imports matching native `roaring` are also exported:
- `roaring-js/RoaringBitmap32`
- `roaring-js/RoaringBitmap32Iterator`
- `roaring-js/RoaringBitmap32ReverseIterator`

With the default Pure TypeScript entry (`roaring-js`), loading is **synchronous** everywhere (including browsers — no `await init()` required). With `roaring-js/wasm`, loading is synchronous on Node.js, Bun, and Deno, and uses `await init()` once in browsers.

### 2. Full API & Wire-Format Parity

The following native `roaring@2.7.0` surface is implemented and verified against native `roaring@2.7.0` by the differential harness (`node harness/run.js --candidate ./js/index.cjs --formats all`):

- **All `RoaringBitmap32` methods and properties:** `size`, `isEmpty`, `isFrozen`, `add`, `tryAdd`, `delete`, `remove`, `addMany`, `removeMany`, `andInPlace`, `orInPlace`, `xorInPlace`, `andNotInPlace`, `copyFrom`, `clear`, `dispose`, `[Symbol.dispose]`, `pop`, `shift`, `addRange`, `removeRange`, `flipRange`, `runOptimize`, `removeRunCompression`, `shrinkToFit`, `freeze`, `asReadonlyView`, `clone`, `has`, `contains`, `includes`, `minimum`, `maximum`, `rank`, `select`, `at`, `indexOf`, `lastIndexOf`, `hasRange`, `containsRange`, `intersectsWithRange`, `rangeCardinality`, `isEqual`, `isSubset`, `isSuperset`, `isStrictSubset`, `isStrictSuperset`, `intersects`, `andCardinality`, `orCardinality`, `andNotCardinality`, `xorCardinality`, `jaccardIndex`, `statistics`, `toUint32Array`, `rangeUint32Array`, `toArray`, `toReversed`, `toSet`, `toSorted`, `toJSON`, `toString`, `contentToString`, `join`.
- **Static methods:** `from`, `of`, `fromRange`, `fromArrayAsync`, `addOffset`, `and`, `or`, `xor`, `andNot`, `orMany`, `xorMany`, `swap`, `deserialize`, `deserializeAsync`, `deserializeFile`, `deserializeFileAsync`, `deserializeParallelAsync`, `unsafeFrozenView`, `getInstancesCount`, `getRoaringUsedMemory`.
- **Iterators, higher-order, and ES2025 Set methods:** `RoaringBitmap32Iterator`, `RoaringBitmap32ReverseIterator` (with concurrent-mutation detection, pooled buffers, and result-object reuse), `iterator()`, `reverseIterator()`, `keys()`, `values()`, `entries()`, `forEach`, `map`, `filter`, `every`, `some`, `find`, `findIndex`, `reduce`, `reduceRight`, `union`, `intersection`, `difference`, `symmetricDifference`, `isSubsetOf`, `isSupersetOf`, `isDisjointFrom`.
- **All serialization & deserialization formats (byte-identical in both directions):**
  - `portable` (`true`)
  - `croaring` (`false`)
  - `unsafe_frozen_croaring`
  - `unsafe_frozen_portable` (deserialization & `unsafeFrozenView`)
  - `uint32_array`
  - `comma_separated_values`, `tab_separated_values`, `newline_separated_values`, `json_array`
- **Frozen views & readonly views:** `RoaringBitmap32.unsafeFrozenView(buf, format)`, `bm.freeze()`, `bm.asReadonlyView()`, `new RoaringBitmap32(bm, "readonly")`.
- **Async, file, and buffer-alignment APIs:** `serializeAsync`, `serializeFileAsync`, `toUint32ArrayAsync`, `deserializeAsync`, `deserializeFile`, `deserializeFileAsync`, `deserializeParallelAsync`, `fromArrayAsync`, `bufferAlignedAlloc`, `bufferAlignedAllocUnsafe`, `bufferAlignedAllocShared`, `bufferAlignedAllocSharedUnsafe`, `isBufferAligned`, `ensureBufferAligned`, `asBuffer`.
- **Native quirks preserved for compatibility:** Coercion rules (`has` strict `uint32` vs `add` permissive vs `addMany` `Uint32Array.from`), subclass static/clone behavior returning base `RoaringBitmap32`, `intersectsWithRange(min, max)` testing `[ceil(min), ceil(max) - 1)`, and `getSerializationSizeInBytes("uint32_array")` throwing (documented in [docs/native-spec.md](native-spec.md)).

### 3. Known Differences & Improvements vs Native `roaring` 2.7.0

| Area | Native `roaring` 2.7.0 | `roaring-js` |
|---|---|---|
| **Self-aliased `b.xorInPlace(b)`** | Segfaults / undefined behavior in native addon | Safely clears `b` |
| **`RoaringBitmap32.swap(a, b)` with active `asReadonlyView()`** | Can leave native view pointers unsafe/inconsistent | Stays memory-safe and consistent |
| **`deserialize(buf, "unsafe_frozen_croaring")` / `"unsafe_frozen_portable"` on Node 24** | Can trigger V8 external backing-store aborts on Node 24 | Safely validates and creates a hard-frozen view in JS memory |
| **Runtime & build requirements** | Requires C++ compiler (`node-gyp`) or matching prebuilt `.node` binary; fails on Node 26 (`Cannot find module './build/Release/roaring.node'`) | Zero native code, zero install scripts; runs on Node 22, 24, 26, Bun, Deno, and browsers |
| **WebAssembly `simd128` requirement** | Native CPU instructions (x86/ARM) | Requires WebAssembly `simd128` (supported by Node ≥ 22, Bun, Deno, Chrome ≥ 91, Firefox ≥ 89, Safari ≥ 16.4) |
| **Browser usage** | Not supported | Supported via `await init()` once before use (`*File*` APIs are Node/Bun/Deno-only) |
| **64-bit bitmaps** | Not available | Includes `RoaringBitmap64` (`BigInt` values, CRoaring 64-bit portable format) |

### 4. Guidance on `dispose()`, `using`, and `freeze()`

**You do not need to call `dispose()` to keep memory steady.** Deserialized bitmaps, bulk-constructed bitmaps (`new RoaringBitmap32(arr)`), `clone()`, and static set-op outputs (`and`, `or`, `andNot`, `xor`, `orMany`, `xorMany`) live in JS as V8-owned `Uint8Array`s and allocate **zero Wasm handles**.

A bitmap only allocates a Wasm slab handle when mutated in place (`add`, `remove`, `addMany`, `orInPlace`, `andInPlace`, etc.). Even then, a `FinalizationRegistry` automatically frees the handle when the JS object is garbage collected.

When you *do* want deterministic, immediate handle reclamation inside hot mutable loops:

- **Temporary mutable accumulators:** call `bm.dispose()` or use TC39 Explicit Resource Management (`using`):

  ```js
  {
    using acc = new RoaringBitmap32();
    for (const id of incomingIds) acc.add(id);
    const snapshot = acc.serialize("portable");
    // acc.dispose() runs automatically at block exit, freeing its Wasm handle immediately
  }
  ```

  *(Matching native `roaring@2.7.0`, `dispose()` calls `clear()` and throws if the bitmap is frozen.)*

- **Long-lived bitmaps finished with building:** call `bm.freeze()` once mutations are complete. `freeze()` demotes a Wasm handle back into an immutable JS-owned `Uint8Array` and immediately frees the Wasm handle slot while keeping the bitmap readable and GC-managed.

---

## Migrating from `roaring-wasm` 1.1.0

`roaring-wasm` 1.1.0 differs from native `roaring` 2.7.0 in several ways that silently return wrong answers or leak WebAssembly memory. Below is the complete side-by-side comparison.

### Behavioral Bugs Fixed & Capabilities Added

| Area / Call | `roaring-wasm` 1.1.0 | `roaring-js` (matches native `roaring` 2.7.0) |
|---|---|---|
| `rangeUint32Array(offset, limit)` | Treated arguments as a **value range**; on `[10, 20, 30, 40]`, `(1, 2)` returned `[]` | **Position (rank) and count** pagination: on `[10, 20, 30, 40]`, `(1, 2)` returns `Uint32Array([20, 30])` (plus all 4 native output-buffer overloads) |
| In-place operations (`andInPlace`, `orInPlace`, `xorInPlace`, `andNotInPlace`, `addMany`, `removeMany`, `addRange`, `removeRange`, `flipRange`, `add`, `freeze`, `copyFrom`, `deserialize`) | Returned `undefined` | Return `this` (chainable) |
| `bm.iterator()` | Missing (only `[Symbol.iterator]` existed) | Exists (`bm.iterator === bm[Symbol.iterator]`), plus `RoaringBitmap32Iterator` and `RoaringBitmap32ReverseIterator` classes |
| `select(rank)` above `2^24` | Values above `16,777,216` rounded through `float32` | Exact across the full 32-bit range `0..=4,294,967,295` |
| `has("10")` (and `contains`, `includes`, `rank`, `select`, `indexOf`, `lastIndexOf`) | Returned `true` (coerced string `"10"` to `10`) | Strict `uint32` check: `has("10") === false` |
| `new RoaringBitmap32(unsorted100kArray)` | ~44 ms (inserted elements one at a time) | Fast in-Wasm radix-sorted bulk construction (~0.9 ms in prototype measurements) |
| Loading on Node.js / Bun / Deno | Required async `await roaringLibraryInitialize()` before any use | **Synchronous** on `require()` / `import` (async `await init()` only needed in browsers) |
| Memory under sustained deserialization / request loops without `.dispose()` | All bitmaps lived in Wasm linear memory; 4,000 reads of a 377 KB bitmap hit **1.6 GB RSS** and threw past 2 GiB | Hybrid V8-owned `Uint8Array` storage holds steady RSS (~150–176 MB in prototype stress loops) with **0 Wasm handles** for deserialized/immutable/static-op bitmaps |
| Serialization formats & frozen views | Portable only; no `croaring`, no frozen formats, no `unsafeFrozenView` | Full `portable`, `croaring`, `unsafe_frozen_croaring`, `unsafe_frozen_portable`, `uint32_array`, text formats, and zero-copy `unsafeFrozenView` |
| 64-bit bitmaps | Not available | `RoaringBitmap64` (`BigInt` values, CRoaring 64-bit portable format) |

### Migration Checklist from `roaring-wasm` 1.1.0

1. **Initialization:**
   - **Node.js / Bun / Deno:** Delete `await roaringLibraryInitialize()` boilerplate — importing the module initializes the Wasm core synchronously.
   - **Browsers:** Replace `await roaringLibraryInitialize()` with `await init()` (from the browser ESM entry).
2. **Audit calls to `rangeUint32Array(a, b)`:**
   - In `roaring-wasm` 1.1.0, `rangeUint32Array(minVal, maxVal)` filtered by *value*.
   - In `roaring-js` (and native `roaring` 2.7.0), `rangeUint32Array(offset, limit)` paginates by *0-based rank offset and count*. If you actually wanted elements in a value interval `[minVal, maxVal)`, use `RoaringBitmap32.and(bm, RoaringBitmap32.fromRange(minVal, maxVal)).toUint32Array()` (or `rank(minVal - 1)` + `rangeCardinality(minVal, maxVal)` to compute `(offset, limit)`).
3. **Audit non-numeric arguments to `has()` / `rank()` / `select()`:**
   - String IDs like `bm.has("42")` now return `false` instead of silently coercing to `42`. Convert string IDs explicitly with `Number(id)` (or `>>> 0`) before querying.
4. **Remove manual `.dispose()` workarounds on read/deserialization paths (optional):**
   - Existing `.dispose()` calls continue to work on mutable bitmaps (note: on frozen bitmaps, `dispose()` throws to match native `roaring@2.7.0`). On deserialized or static-op bitmaps, `.dispose()` is no longer needed to prevent memory leaks.
