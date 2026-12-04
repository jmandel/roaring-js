# Native `roaring` 2.7.0 Behavioral Specification

Reference specification of native `roaring@2.7.0` (wrapping CRoaring `4.5.0`), verified directly against `index.js`, `index.d.ts`, `roaring-node.cpp`, and empirical Node.js runtime probes.

> **Important note on `.d.ts` vs runtime:** Several JSDoc/TypeScript signatures in `index.d.ts` disagree with the actual runtime implementation (e.g. `forEach` 2nd arg, `new RoaringBitmap32(bm, "readonly")` vs `"frozen"`, `Symbol.toStringTag`, `intersectsWithRange` off-by-one, `getSerializationSizeInBytes("uint32_array")`, `serializeFileAsync` return value, `reduce` default `initialValue = 0`). Where they differ, this spec documents the **actual runtime behavior** and explicitly flags the discrepancy.

---

## 1. Module Exports & Subpath Imports

### 1.1 Main entry (`require("roaring")`)

`module.exports` is the native addon object augmented by `index.js`.

| Export | Type / Value | Enumerable | Writable | Configurable | Notes |
| --- | --- | --- | --- | --- | --- |
| `RoaringBitmap32` | `Function` (ctor) | `true` | `true` | `true` | Main class |
| `RoaringBitmap32Iterator` | `Function` (ctor) | `true` | `false` | `false` | Forward iterator (JS class in `index.js`) |
| `RoaringBitmap32ReverseIterator` | `Function` (ctor) | `true` | `false` | `false` | Reverse iterator (JS class in `index.js`) |
| `RoaringBitmap32BufferedIterator` | `Function` (ctor) | `false` | `false` | `false` | Hidden native chunked iterator |
| `SerializationFormat` | `Object` | `true` | `false` | `false` | Enum object (not frozen, keys listed below) |
| `FileSerializationFormat` | `Object` | `true` | `false` | `false` | Enum object |
| `DeserializationFormat` | `Object` | `true` | `false` | `false` | Enum object |
| `FileDeserializationFormat` | `Object` | `true` | `false` | `false` | Enum object |
| `FrozenViewFormat` | `Object` | `true` | `false` | `false` | Enum object |
| `CRoaringVersion` | `"4.5.0"` | `true` | `false` | `false` | Native string constant |
| `PackageVersion` | `"2.7.0"` (getter) | `true` | n/a | `false` | Lazy getter reading `package.json` |
| `getRoaringUsedMemory` | `Function` | `true` | `true` | `true` | Returns approximate native bytes allocated |
| `bufferAlignedAlloc` | `Function` | `true` | `false` | `false` | Zeroed aligned `Buffer` |
| `bufferAlignedAllocUnsafe` | `Function` | `true` | `false` | `false` | Uninitialized aligned `Buffer` |
| `bufferAlignedAllocShared` | `Function` | `true` | `false` | `false` | Zeroed aligned `Buffer` over `SharedArrayBuffer` |
| `bufferAlignedAllocSharedUnsafe` | `Function` | `true` | `false` | `false` | Uninitialized aligned `Buffer` over `SharedArrayBuffer` |
| `isBufferAligned` | `Function` | `true` | `false` | `false` | Pointer alignment check |
| `ensureBufferAligned` | `Function` | `true` | `false` | `false` | Returns input as `Buffer` if aligned, else aligned copy |
| `asBuffer` | `Function` | `true` | `true` | `true` | Wraps `ArrayBufferView`/`ArrayBuffer`/`SharedArrayBuffer` without copying; falls back to `Buffer.from` |
| `default` | `module.exports` | `false` | `false` | `false` | Hidden self-reference (`roaring.default === roaring`) |
| `__esModule` | `true` | `false` | `false` | `true` | ESM interop flag |
| `Symbol.for("roaring-node")` | `true` | `false` | `false` | `false` | Internal init guard symbol |

### 1.2 Format Enum Values

- `SerializationFormat`:
  `{ croaring: "croaring", portable: "portable", unsafe_frozen_croaring: "unsafe_frozen_croaring", uint32_array: "uint32_array" }`
- `FileSerializationFormat`:
  `SerializationFormat` + `{ comma_separated_values: "comma_separated_values", tab_separated_values: "tab_separated_values", newline_separated_values: "newline_separated_values", json_array: "json_array" }`
- `DeserializationFormat`:
  `FileSerializationFormat` + `{ unsafe_frozen_portable: "unsafe_frozen_portable" }`
- `FileDeserializationFormat`:
  Identical key/value set to `DeserializationFormat`.
- `FrozenViewFormat`:
  `{ unsafe_frozen_croaring: "unsafe_frozen_croaring", unsafe_frozen_portable: "unsafe_frozen_portable" }`

### 1.3 Mirrored Properties on `RoaringBitmap32` and `RoaringBitmap32.prototype`

`index.js` defines the following via `defineProp` on **all three** of `exports`, `RoaringBitmap32`, and `RoaringBitmap32.prototype` (`enumerable: true`, `configurable: false`, `writable: false` or getter):
- `PackageVersion` (getter)
- `RoaringBitmap32Iterator`, `RoaringBitmap32ReverseIterator`
- `SerializationFormat`, `FileSerializationFormat`, `DeserializationFormat`, `FileDeserializationFormat`, `FrozenViewFormat`
- `bufferAlignedAlloc`, `bufferAlignedAllocUnsafe`, `bufferAlignedAllocShared`, `bufferAlignedAllocSharedUnsafe`, `isBufferAligned`, `ensureBufferAligned`

Additionally on `RoaringBitmap32` (static only):
- `CRoaringVersion` (`"4.5.0"`, enumerable, non-writable, non-configurable)
- `getRoaringUsedMemory` (same function as top-level)
- `default` (hidden non-enumerable self-reference: `RoaringBitmap32.default === RoaringBitmap32`)
- `RoaringBitmap32` (hidden non-enumerable self-reference: `RoaringBitmap32.RoaringBitmap32 === RoaringBitmap32`)

> **Quirk:** In `roaring-node.cpp`, `ctor->PrototypeTemplate()->Set(Symbol::GetToStringTag, "RoaringBitmap32")` and `ctor->PrototypeTemplate()->Set("CRoaringVersion", versionString)` are called *after* `ctor->GetFunction(context)`, so they have **no effect** at runtime:
> - `RoaringBitmap32.prototype[Symbol.toStringTag]` is `undefined` (and `Object.prototype.toString.call(bm)` is `"[object Object]"`).
> - `bm.CRoaringVersion` is `undefined` (only `RoaringBitmap32.CRoaringVersion` and `roaring.CRoaringVersion` are `"4.5.0"`).
> - `bm.PackageVersion` IS `"2.7.0"` (set via `index.js` on `RoaringBitmap32.prototype`).

### 1.4 Subpath Imports

| Subpath | Module export |
| --- | --- |
| `roaring/RoaringBitmap32` (`RoaringBitmap32.js`) | `require("./index").RoaringBitmap32` (has `.default === RoaringBitmap32`) |
| `roaring/RoaringBitmap32Iterator` (`RoaringBitmap32Iterator.js`) | `require("./index").RoaringBitmap32Iterator` (has `.default === RoaringBitmap32Iterator`, enumerable) |
| `roaring/RoaringBitmap32ReverseIterator` (`RoaringBitmap32ReverseIterator.js`) | `require("./index").RoaringBitmap32ReverseIterator` (has `.default === RoaringBitmap32ReverseIterator`, enumerable) |

---

## 2. `RoaringBitmap32` Constructor & Input Coercion

### 2.1 Calling without `new`

`RoaringBitmap32(arg)` (without `new`) is allowed: it delegates to `new RoaringBitmap32()` (if `info.Length() < 1`) or `new RoaringBitmap32(info[0])` (note: a 2nd argument like `"readonly"` is **dropped** when called without `new`).

### 2.2 Accepted Inputs (`new RoaringBitmap32(arg0, arg1)`)

1. **Readonly live view**: `info.Length() >= 2 && typeof arg1 === "string" && arg1 === "readonly"`
   - Unwraps `arg0` as `RoaringBitmap32`; if not a valid `RoaringBitmap32`, throws `Error("Invalid RoaringBitmap32 object")`.
   - Creates a **hard-frozen** (`isFrozen === true`) live view sharing `arg0`'s underlying bitmap. Mutations to `arg0` are reflected in the view.
   - Does **not** increment `RoaringBitmap32.getInstancesCount()`.
   - **Discrepancy with `index.d.ts`:** `index.d.ts` documents `arg1: "frozen"`, which does **NOT** create a readonly view — `new RoaringBitmap32(src, "frozen")` ignores `arg1` and creates a normal mutable copy!
2. **No argument, `undefined`, or `null`**: creates an empty bitmap with capacity `0`.
3. **Number (`typeof arg0 === "number"`)**: treated as initial **capacity hint** (NOT a value to insert!).
   - Clamped to `[0, 4294967295]` (`NaN`, negative numbers -> `0`; `Infinity` / `> UINT32_MAX` -> `UINT32_MAX`). Returns an empty bitmap (`size === 0`).
4. **Another `RoaringBitmap32` instance**: deep copies its contents via `copyFrom` (equivalent to `clone()`). The new bitmap is always unfrozen even if the source is frozen.
5. **Fast-path binary buffers (`Uint32Array`, `Int32Array`, `ArrayBuffer`, `SharedArrayBuffer`)**:
   - Reads raw memory directly as `uint32_t[Math.floor(byteLength / 4)]` (little-endian on LE CPUs).
   - `Int32Array([-1, 0, 5])` reinterprets `-1` bits as `4294967295` (`0xFFFFFFFF`).
   - `ArrayBuffer(5)` has `length = floor(5 / 4) = 1` and reads the first 4 bytes.
6. **Any other JS object** (`Array`, `Set`, other TypedArrays like `Uint8Array`/`Float64Array`, generators/Iterables, array-likes `{ length: 2, 0: 10, 1: 20 }`, plain `{}`):
   - Converted via `Uint32Array.from(arg0)`, then bulk-added!
   - **Coercion rules (JS `ToUint32`)**:
     - `"-1"` or `-1` -> `4294967295` (wraps modulo $2^{32}$!)
     - `1.5` -> `1` (truncates toward zero)
     - `"10"` -> `10`
     - `NaN`, `Infinity`, `-Infinity`, `null`, `undefined`, `false`, `""` -> `0`!
     - `true` -> `1`
     - `2**32` -> `0`, `2**32 + 5` -> `5`
     - `{}` (plain non-iterable object) -> `Uint32Array.from({})` produces empty `Uint32Array(0)` -> empty bitmap (does **NOT** throw!).
     - Objects containing `Symbol` or `BigInt` elements -> throws `TypeError` from `Uint32Array.from`.
7. **Other primitives** (`boolean`, `string`, `symbol`, `bigint`):
   - Rejected by `!arg->IsObject()` -> throws `TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected")`.

### 2.3 Subclassing

- `class Sub extends RoaringBitmap32 {}` works with `new Sub(...)`: `new Sub([1, 2]) instanceof Sub === true` and `instanceof RoaringBitmap32 === true`.
- Static factory methods (`Sub.from`, `Sub.of`, `Sub.fromRange`, `Sub.or`, `Sub.and`, `Sub.xor`, `Sub.andNot`, `Sub.orMany`, `Sub.xorMany`, `Sub.addOffset`, `Sub.deserialize`, etc.) and instance methods returning new bitmaps (`sub.clone()`, `sub.union(other)`, etc.) **always construct a base `RoaringBitmap32`**, not `Sub` (they invoke the cached `RoaringBitmap32` constructor directly, ignoring `this` / `Symbol.species`).

---

## 3. Value Coercion Models (Critical Difference!)

Native `roaring` uses **three distinct value-parsing paths** across its API:

| Path | Used By | Behavior |
| --- | --- | --- |
| **A. Strict `IsUint32()`** | `has`, `contains`, `includes`, `indexOf`, `lastIndexOf`, `rank`, `select` | Only V8 Uint32 numbers (`0 <= n <= 0xFFFFFFFF`, integer, **NOT `-0`**). Rejects strings (`"10"`), floats (`1.5`), `-1`, `2**32`, `NaN`, `Infinity`, `true`, `false`, `null`, `undefined`, `-0`. Never throws; returns `false` / `-1` / `0` / `undefined`. |
| **B. Permissive `v8ValueToUint32Fast`** | `add`, `tryAdd`, `delete`, `remove`, `RoaringBitmap32.of`, and first pass of `at` | 1) `Uint32` -> accept; 2) `Int32` -> if `< 0` reject else accept; 3) `null`/`undefined` -> reject; 4) `Number` or `ToNumber(val)` (throws `TypeError` on `Symbol`/`BigInt`!) -> if `NaN` reject -> `int64_t n = (int64_t)d` (truncates toward zero!) -> if `0 <= n <= 0xFFFFFFFF` accept else reject. **Consequences:** `"10" -> 10`, `1.5 -> 1`, `-0.5 -> 0` (!), `-0 -> 0`, `true -> 1`, `false -> 0`, `"" -> 0`, `[] -> 0`; `-1`, `NaN`, `±Infinity`, `2**32`, `{}` are silently ignored! |
| **C. `Uint32Array.from` / raw memory** | `new RoaringBitmap32(iter)`, `addMany`, `orInPlace`, `removeMany`, `andNotInPlace`, `andInPlace`, `xorInPlace`, `copyFrom`, `fromArrayAsync` | Raw `uint32_t` reinterpretation for `Uint32Array`/`Int32Array` (and `ArrayBuffer`/`SharedArrayBuffer` in `addMany`/`copyFrom`/ctor), else JS `Uint32Array.from` (`ToUint32` modulo $2^{32}$, so `-1 -> 4294967295`, `NaN/null/undefined -> 0`). |

---

## 4. Static Methods & Properties

| Static Method / Property | Arguments & Defaults | Return Type | Notes & Errors |
| --- | --- | --- | --- |
| `CRoaringVersion` | — | `"4.5.0"` | Read-only string |
| `PackageVersion` | — | `"2.7.0"` | Read-only getter |
| `default` | — | `RoaringBitmap32` | Non-enumerable self-ref |
| `from` | `(arg?)` | `RoaringBitmap32` | **Literally `RoaringBitmap32.from === RoaringBitmap32`!** So `RoaringBitmap32.from(100)` creates an empty bitmap of capacity 100. |
| `of(...values)` | variadic | `RoaringBitmap32` | Uses coercion Path B (`v8ValueToUint32Fast`); ignores invalid values, throws `TypeError` on `Symbol`/`BigInt`. |
| `fromRange(start?, end?, step?)` | `start=0`, `end=2**32`, `step=1` | `RoaringBitmap32` | Uses `getRangeOperationParameters` (§6.4). `step` converted via `info[2]->IsNumber() && Uint32Value()` (so `step=0` -> `1`; `step=-2` -> `4294967294`; non-number -> `1`). Half-open `[min, max)`. |
| `fromArrayAsync(values?, cb?)` | `values`: `Iterable \| null \| undefined`; optional Node callback `(err, bm)` | `Promise<RoaringBitmap32>` or `void` | If `values` is a `RoaringBitmap32`, **synchronously throws** `TypeError("RoaringBitmap32::fromArrayAsync cannot be called with a RoaringBitmap32 instance")`. If `values` is a function (1st arg), treated as `cb` with empty input! Runs `runOptimize()` + `shrinkToFit()` on the worker thread. |
| `addOffset(bitmap, offset)` | 2 required args | `RoaringBitmap32` | Throws `TypeError` if `< 2` args or arg0 not RB. `offset` read via `NumberValue`: `NaN`/`undefined` -> `0`; clamped to `[-2**32, 2**32]`; truncated toward zero (`(int64_t)offset`). Values outside `[0, 2**32 - 1]` after adding `offset` are dropped. |
| `and(a, b)` | 2 RB args | `RoaringBitmap32` | Throws `TypeError` if `< 2` args or either not RB. |
| `or(a, b)` | 2 RB args | `RoaringBitmap32` | Throws `TypeError` if `< 2` args or either not RB. |
| `xor(a, b)` | 2 RB args | `RoaringBitmap32` | Throws `TypeError` if `< 2` args or either not RB. |
| `andNot(a, b)` | 2 RB args | `RoaringBitmap32` | Throws `TypeError` if `< 2` args or either not RB. Error message says `"RoaringBitmap32::andnot ..."`. |
| `orMany(...bitmaps)` or `orMany(bitmaps[])` | 0+, variadic or single `Array` | `RoaringBitmap32` | 0 args or `[]` -> empty RB. Single arg `x` or `[x]` calls `new RoaringBitmap32(x)` (so `orMany(100)` or `orMany([1])` returns empty RB without throwing!). For 2+ items, every item must be RB or throws `TypeError("RoaringBitmap32::orMany accepts only RoaringBitmap32 instances")`. |
| `xorMany(...bitmaps)` or `xorMany(bitmaps[])` | 0+, variadic or single `Array` | `RoaringBitmap32` | Same dispatch rules as `orMany`; error prefix `"RoaringBitmap32::xorMany"`. |
| `swap(a, b)` | 2 RB args | `undefined` | Throws `TypeError` if `< 2` args or either not RB. Throws `Error("This bitmap is frozen and cannot be modified")` if either `isFrozen`. No-op if `a === b`. Swaps underlying `roaring` pointers in $O(1)$. |
| `deserialize(buf, fmt)` | `(buf, fmt)` or `(fmt, buf)` | `RoaringBitmap32` | See §7. |
| `deserializeAsync(buf, fmt, cb?)` | optional callback | `Promise<RoaringBitmap32>` or `void` | See §7. |
| `deserializeFile(path, fmt)` | `string`, format | `RoaringBitmap32` | Sync file read/mmap; throws `Error` (or Node `ErrnoException` with `code`, `syscall`, `path`). |
| `deserializeFileAsync(path, fmt, cb?)` | optional callback | `Promise<RoaringBitmap32>` or `void` | Async file read/mmap. |
| `deserializeParallelAsync(bufs[], fmt, cb?)` | array of buffers (max `0x01FFFFFF`), format, optional cb | `Promise<RoaringBitmap32[]>` or `void` | Elements may be `null`/`undefined`/empty buffer (producing empty RB). Rejects (does not throw sync) on invalid args. |
| `unsafeFrozenView(buf, fmt)` | `(buf, fmt)` or `(fmt, buf)` | `RoaringBitmap32` (hard-frozen) | See §7. |
| `getInstancesCount()` | — | `number` | Count of live non-readonly-view `RoaringBitmap32` instances. |
| `getRoaringUsedMemory()` | — | `number` | Approximate native bytes allocated via CRoaring/gcaware allocators. |
| `bufferAlignedAlloc*` / `isBufferAligned` / `ensureBufferAligned` | — | `Buffer` / `boolean` | Same functions as top-level (§7.6). |

---

## 5. Instance Properties & Freezing Model

### 5.1 Own Instance Properties (NOT on prototype)

Defined on `InstanceTemplate` via `SetNativeDataProperty` (`enumerable: true`, `configurable: true`, `writable: false`, no JS getter function in descriptor):
- `size`: `number` — cardinality ($0 \le \text{size} \le 2^{32}$). Cached internally until invalidated.
- `isEmpty`: `boolean` — `true` iff `size === 0`.
- `isFrozen`: `boolean` — `true` iff `frozenCounter !== 0` (soft-frozen, hard-frozen, or temporarily frozen during async ops).

### 5.2 Soft Freeze vs Hard Freeze vs Temporary Freeze

Native `roaring` distinguishes **three** frozen states via `frozenCounter`:
1. **Unfrozen (`frozenCounter === 0`)**: all operations allowed.
2. **Soft-frozen (`frozenCounter === -1`, via `.freeze()`)**:
   - `isFrozen === true`, `isFrozenHard === false`, `isFrozenForever === true`.
   - Cannot be unfrozen. `freeze()` on an already frozen bitmap is a no-op returning `this`.
   - `asReadonlyView()` returns `this` directly.
   - All data-mutating methods (`add`, `tryAdd`, `delete`, `remove`, `addMany`, `removeMany`, `orInPlace`, `andInPlace`, `xorInPlace`, `andNotInPlace`, `addRange`, `removeRange`, `flipRange`, `clear`, `dispose`, `pop`, `shift`, `copyFrom`, `deserialize`, `RoaringBitmap32.swap`) throw `Error("This bitmap is frozen and cannot be modified")`.
   - **Optimization methods (`runOptimize()`, `removeRunCompression()`, `shrinkToFit()`) SUCCEED** on soft-frozen bitmaps!
3. **Hard-frozen (`frozenCounter === -2`, via `asReadonlyView()`, `new RoaringBitmap32(bm, "readonly")`, `unsafeFrozenView()`, or `deserialize(..., "unsafe_frozen_*")`)** and **Temporarily frozen (`frozenCounter > 0`, during `serializeAsync`, `serializeFileAsync`, `toUint32ArrayAsync`)**:
   - `isFrozen === true`, `isFrozenHard === true`.
   - Both data-mutating methods **AND** `runOptimize()`, `removeRunCompression()`, `shrinkToFit()` throw `Error("This bitmap is frozen and cannot be modified")`.
   - `clone()` on any frozen bitmap always returns a **mutable** (`isFrozen === false`) copy.

---

## 6. Instance Methods

### 6.1 Mutators

All mutators check `isFrozen()` and throw `Error("This bitmap is frozen and cannot be modified")` (a plain `Error`, NOT `TypeError`) when frozen.

| Method | Return Value | Exact Semantics & Edge Cases |
| --- | --- | --- |
| `add(...values)` | `this` | Coercion Path B (`v8ValueToUint32Fast`) per arg. Ignores invalid/out-of-range args; throws `TypeError` on `Symbol`/`BigInt`. |
| `tryAdd(...values)` | `boolean` | Same coercion as `add`. Returns `true` if **at least one** value was newly inserted (was not already present); `false` if 0 args, all already present, or all ignored. |
| `delete(...values)` / `remove(...values)` | `boolean` | Distinct function objects binding same C++ impl. Coercion Path B. Returns `true` if **at least one** value was present and removed. |
| `addMany(values)` / `orInPlace(values)` | `this` | Same C++ impl (`RoaringBitmap32_addMany`). Accepts `null`/`undefined` (no-op!), `Uint32Array`, `Int32Array`, `ArrayBuffer`, `SharedArrayBuffer`, `RoaringBitmap32`, or anything accepted by `Uint32Array.from` (including `{}`). Throws `TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected")` if 0 args or primitive (`123`, `true`, `"str"`). |
| `removeMany(values)` / `andNotInPlace(values)` | `this` | Same C++ impl (`RoaringBitmap32_removeMany`). Fast-paths ONLY `Uint32Array`, `Int32Array`, `RoaringBitmap32` (NOT `ArrayBuffer`/`SharedArrayBuffer`!). Otherwise calls `Uint32Array.from(values)`: so `removeMany(null)` throws `TypeError` from `Uint32Array.from`, `removeMany(123)` is a no-op (`Uint32Array.from(123)` is empty), and `removeMany(arrayBuffer)` is a **no-op**! Throws `TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected")` if 0 args. |
| `andInPlace(values)` | `this` | Fast-path for `RoaringBitmap32`; otherwise builds temp bitmap via `roaringAddMany` (so `andInPlace(null)` clears `this`, `andInPlace(123)` throws `TypeError("Uint32Array, RoaringBitmap32 or Iterable<number> expected")`). |
| `xorInPlace(values)` | `this` | Fast-path for `RoaringBitmap32`; otherwise builds temp bitmap via `roaringAddMany` and XORs. **Quirk:** ignores `roaringAddMany` returning `false`, so `xorInPlace(123)` does NOT throw and leaves `this` unchanged! Still throws `TypeError` on 0 args. |
| `copyFrom(values)` | `this` | Calls `roaringAddMany(..., replace=true)`. `copyFrom(null)` / `copyFrom(undefined)` clears `this`. Throws **`Error`** (not `TypeError`!) `"RoaringBitmap32::copyFrom expects a RoaringBitmap32, an Uint32Array or an Iterable"` on 0 args or primitive (`123`). |
| `clear()` | `boolean` | Returns `false` if already empty (`containers.size == 0`), `true` if cleared (also calls `shrink_to_fit`). |
| `dispose()` / `[Symbol.dispose]()` | `undefined` | JS wrapper calling `this.clear()`. **Throws `Error` if frozen!** |
| `pop()` | `number \| undefined` | Removes and returns `maximum()`, or `undefined` if empty. |
| `shift()` | `number \| undefined` | Removes and returns `minimum()`, or `undefined` if empty. |
| `addRange(min?, max?)` | `this` | Half-open `[ceil(clamp(min)), ceil(clamp(max)))`; see §6.4. |
| `removeRange(min?, max?)` | `this` | Half-open `[ceil(clamp(min)), ceil(clamp(max)))`; see §6.4. |
| `flipRange(min?, max?)` | `this` | Half-open `[ceil(clamp(min)), ceil(clamp(max)))`; see §6.4. |
| `runOptimize()` | `boolean` | Checks `isFrozenHard()`. Returns `true` if bitmap has ≥ 1 run container after optimization. |
| `removeRunCompression()` | `boolean` | Checks `isFrozenHard()`. Returns `true` if any run container was converted. |
| `shrinkToFit()` | `number` | Checks `isFrozenHard()`. Returns number of bytes saved. |
| `freeze()` | `this` | Sets soft-freeze (`frozenCounter = -1`) if unfrozen. Idempotent. |
| `deserialize(buf, fmt)` | `this` | Checks `isFrozen()`. Replaces contents in-place. If `fmt` is `unsafe_frozen_*` (and non-empty), transitions `this` to hard-frozen! |

### 6.2 Point Queries, Indexing, Rank & Select

- **`has(v)` / `contains(v)` / `includes(v)`**:
  - Distinct functions binding the same C++ callback.
  - Strict Path A (`IsUint32()`): returns `false` for `"10"`, `-1`, `-0`, `1.5`, `NaN`, `Infinity`, `2**32`, `true`, `false`, `null`, `undefined`, or missing arg.
- **`minimum()`**: returns smallest element, or **`4294967295` (`0xFFFFFFFF`)** when empty! (Matches CRoaring's `UINT32_MAX` sentinel.)
- **`maximum()`**: returns largest element, or **`0`** when empty!
- **`rank(v)`**:
  - Count of elements `x` in bitmap with `x <= v` (inclusive!).
  - Strict Path A (`IsUint32()`): returns **`0`** for `-1`, `1.5`, `"10"`, `NaN`, `undefined`, missing arg, AND **`2**32` returns `0`** (NOT `size`!).
  - For valid uint32 `v`, `rank(0xFFFFFFFF) === size`.
- **`select(rank)`**:
  - Returns the 0-based `rank`-th smallest element, or `undefined` if `rank >= size`.
  - Strict Path A (`IsUint32()`): returns `undefined` for negative, float, string, `NaN`, `undefined`, `>= 2**32`, or missing arg.
  - Works for all uint32 ranks including `> 2**24` (e.g. `select(16777217)`).
- **`at(index)`**:
  - Supports negative indices (like `Array.prototype.at`), counting back from `size`.
  - Missing arg, `null`, `undefined`, `NaN`, `±Infinity` -> `undefined` (note: differs from `Array.prototype.at(undefined)` which returns element `0`!).
  - First runs Path B (`v8ValueToUint32Fast`): so `"1" -> 1`, `1.9 -> 1`, `true -> 1`, `false -> 0`, **`-0.5 -> 0`** (returns element 0!).
  - If Path B fails (e.g. negative `< -0.999...`, `"-1"`): converts via `NumberValue`, `trunc(d)`. If `d < 0`, `d += size`; if still `< 0` or `>= 2**32` -> `undefined`. Else returns `select(d)`.
- **`indexOf(value, fromIndex?)`**:
  - `value` uses strict Path A (`IsUint32()`) -> `-1` if not uint32 or not in bitmap.
  - If `info.Length() > 1`, `fromIndex` is read via `IntegerValue` (so `undefined`/`NaN` -> `0`, `"3"` -> `3`). If `fromIndex < 0`, `fromIndex += size`. If element's index `r < fromIndex`, returns `-1`; else returns `r`.
- **`lastIndexOf(value, fromIndex?)`**:
  - `value` uses strict Path A (`IsUint32()`) -> `-1` if not uint32 or not in bitmap.
  - If `info.Length() <= 1`, returns element's index `r`.
  - If `info.Length() > 1`, `fromIndex` is read via `IntegerValue`. If `fromIndex < 0`, `fromIndex += size`. If `r > fromIndex`, returns `-1`; else returns `r`.
  - **Quirk:** Passing explicit `undefined` (`bm.lastIndexOf(30, undefined)`) has `info.Length() === 2`, converts `undefined -> 0`, and returns `-1` for any element at index `> 0`!

### 6.3 Set Comparisons, Cardinalities, Statistics, Clone & Readonly View

All comparison methods accept non-`RoaringBitmap32` arguments without throwing:
- `isEqual(other)`: `true` if `this === other` or equal contents; `false` if `other` is not RB.
- `isSubset(other)`: `true` if `this === other` or `this ⊆ other`; `false` if `other` is not RB.
- `isSuperset(other)`: `true` if `this === other` or `other ⊆ this`; `false` if `other` is not RB.
- `isStrictSubset(other)`: `true` iff `other` is RB and `this ⊂ other` (`false` for `this === other`).
- `isStrictSuperset(other)`: `true` iff `other` is RB and `other ⊂ this` (`false` for `this === other`).
- `intersects(other)`: `true` iff `other` is RB and `|this ∩ other| > 0` (`false` for two empty bitmaps).
- `andCardinality(other)`, `orCardinality(other)`, `andNotCardinality(other)`, `xorCardinality(other)`: cardinality as `number`, or **`-1`** if `other` is not RB.
- `jaccardIndex(other)`: `|A ∩ B| / |A ∪ B|`, **`NaN`** if both bitmaps are empty, **`-1`** if `other` is not RB.
- `statistics()`: returns plain object with 14 keys:
  `containers`, `arrayContainers`, `runContainers`, `bitsetContainers`, `valuesInArrayContainers`, `valuesInRunContainers`, `valuesInBitsetContainers`, `bytesInArrayContainers`, `bytesInRunContainers`, `bytesInBitsetContainers`, `maxValue` (`0` when empty), `minValue` (`4294967295` when empty), `size`, `isFrozen`.
- `clone()`: returns a new unfrozen `RoaringBitmap32` copy.
- `asReadonlyView()`:
  - Cached per instance (`bm.asReadonlyView() === bm.asReadonlyView()`).
  - If `this` is permanently frozen (`frozenCounter < 0`, either soft-frozen or hard-frozen), returns `this`.
  - Otherwise creates and caches `new RoaringBitmap32(this, "readonly")` (hard-frozen live view).

### 6.4 Range Operations

#### Shared parameter parser (`getRangeOperationParameters`)
Used by: `addRange`, `removeRange`, `flipRange`, `rangeCardinality`, `intersectsWithRange`, `RoaringBitmap32.fromRange`.
1. Defaults: `minimum = 0`, `maximum = 4294967296` ($2^{32}$) when omitted or `undefined`.
2. If provided and not `undefined`, each arg must satisfy `IsNumber()` (strings like `"5"` or `null` immediately return invalid/no-op!).
3. Invalid (returns `false` -> no-op / `0` / `false` / empty RB) if: `NaN(min) || NaN(max) || min > 4294967295 || max <= 0`.
4. Clamp `min < 0` to `0`.
5. **`min = Math.ceil(min)`, `max = Math.ceil(max)`** (so `(1.1, 3.1)` becomes `[2, 4)` = `{2, 3}`!).
6. Clamp `max > 4294967296` to `4294967296`.
7. Valid iff `min < 4294967296 && min < max`. Half-open interval `[min, max)`.

#### `intersectsWithRange(min?, max?)` — Off-by-one bug in native 2.7.0!
- Calls `roaring_bitmap_intersect_with_range(r, minInteger, maxInteger - 1)` where CRoaring's `roaring_bitmap_intersect_with_range` is **already half-open `[start, end)`**.
- Consequently, native `intersectsWithRange(min, max)` actually tests **`[ceil(min), ceil(max) - 1)`**!
  - On `[5]`: `intersectsWithRange(5, 6)` returns **`false`**, `intersectsWithRange(5, 7)` returns **`true`**.
  - On `[4294967295]`: `intersectsWithRange(4294967295, 4294967296)` returns **`false`**!

#### `hasRange(min, max)` / `containsRange(min, max)`
- Does **NOT** use `getRangeOperationParameters`!
- Requires `info.Length() >= 2` and both args `IsNumber()` (no defaults for `undefined`).
- `min = Math.ceil(min)`, `max = Math.ceil(max)`.
- Does **NOT** clamp: if `min < 0 || max > 4294967296 || min >= max || NaN` -> returns `false`!
- Tests half-open `[min, max)` (so `hasRange(5, 10)` checks `{5, 6, 7, 8, 9}`).

### 6.5 Extraction & String Methods

#### `toUint32Array(outputOrMaxSize?)`
- `toUint32Array()` or `toUint32Array(undefined)`: returns new `Uint32Array` of length `size`.
- `toUint32Array(maxSize: number)`:
  - `NaN` -> throws `Error("RoaringBitmap32::toUint32Array - argument must be a valid integer number")`.
  - `<= 0` -> empty `Uint32Array(0)`.
  - `>= size` -> clamped to `size`. Returns new `Uint32Array` of length `min(floor(maxSize), size)`.
- `toUint32Array(output)`:
  - Valid `output` types: `Uint32Array`, `Int32Array`, `ArrayBuffer`, `SharedArrayBuffer`. Any other type (including `null`, `Uint8Array`, `Buffer`) throws `Error("RoaringBitmap32::toUint32Array - argument must be a UInt32Array, Int32Array or ArrayBuffer")`.
  - **Does NOT throw if `output` is smaller than `size`!** Truncates to `output.length` (in uint32 elements) and writes the first `min(size, outputLen)` elements.
  - Return value: if `output` is a `Uint32Array` with `output.length === writtenCount`, returns `output` itself; otherwise returns a new `Uint32Array` view over `output`'s underlying buffer (`byteOffset`, length `writtenCount`).

#### `rangeUint32Array(...)`
> **Note:** Despite `index.d.ts` naming parameters `minimumValue, maximumValue`, this method performs **rank/index pagination `(offset, limit)`**, NOT value-range filtering!

Supported overloads (determined by whether `arg0` is a number):
1. `rangeUint32Array(offset: number, limit: number)` -> allocates new `Uint32Array` of length `min(limit, max(0, size - offset))`.
2. `rangeUint32Array(offset: number, limit: number, output)` -> writes into `output` (clamping `limit` to `output.length`), returns `Uint32Array` view of written length.
3. `rangeUint32Array(offset: number, output)` -> `limit = output.length`.
4. `rangeUint32Array(output, offset?: number, limit?: number)` -> `offset` defaults to `0`, `limit` defaults to `output.length`.

Validation & clamping:
- `offset` / `limit` are clamped to `[0, 2**32]` and truncated to `size_t`. `NaN` throws `Error("RoaringBitmap32::rangeUint32Array - limit argument must be a valid integer")`.
- Missing required args: `rangeUint32Array()` throws `Error("... - output argument must be a UInt32Array, Int32Array or ArrayBuffer")`; `rangeUint32Array(1)` throws `Error("... - missing limit or output argument")`.
- If `offset > size`, returns empty `Uint32Array` (view of `output` if provided, else new).

#### `toArray(maxLengthOrOutput?, maxLength?, offset?)`
- `toArray()` / `toArray(undefined)`: returns `number[]` of all elements.
- `toArray(maxLength: number)`: returns `number[]` with up to `maxLength` elements (`<= 0` or `NaN` -> `[]`).
- `toArray(output: Array, maxLength?, offset?)`:
  - Non-array arg0 -> throws `TypeError("RoaringBitmap32::toArray - argument must be an array")`.
  - Writes starting at `offset` (default `output.length`, i.e. appends; must be number in `[0, 2**32 - 1]` else `TypeError`).
  - `maxLength`: if provided and not `undefined`, must be non-`NaN` number else `TypeError`; negative writes 0 elements.
  - Returns `output`.

#### `toReversed(...)`
Overloads:
- `toReversed()` -> descending `number[]`.
- `toReversed(limit: number, skipFromEnd?: number)` -> new descending `number[]` skipping `skipFromEnd` largest values.
- `toReversed(output: Array, limit?: number, offset?: number, skipFromEnd?: number)` -> writes descending values into `output` starting at `offset` (default `output.length`), returns `output`. Non-array non-number arg0 throws `TypeError("RoaringBitmap32::toReversed - argument must be an array")`. Numeric args clamp `<= 0` / `NaN` / `null` / `undefined` to `0`.

#### `toSet(maxLengthOrOutput?, maxLength?)`
- `toSet()` or `toSet(maxLength: number)`: returns new `Set<number>` (`NaN` treated as `Infinity`, `<= 0` returns empty `Set`).
- `toSet(output: Set, maxLength?)`: adds into `output` and returns `output`. Non-`Set` arg0 throws **`Error`** `"RoaringBitmap32::toSet - argument must be a Set"`; non-number `maxLength` throws `TypeError`.

#### `toSorted(cmp?)` and `toJSON()`
- `toSorted(cmp?)`: if `cmp` is truthy and `typeof cmp !== "function"`, throws `TypeError("${cmp} is not a function")`. Calls `this.toArray()`; if `cmp`, returns `result.sort(cmp)`, else returns `result`.
- `toJSON()`: returns `this.toArray()`.

#### `toString()`, `contentToString(maxLength?)`, `join(separator?)`
- `toString()`: always returns `"RoaringBitmap32"`.
- `contentToString(maxLength?)`:
  - Default `maxLength = 32000`, capped at `536870880`. Negative / non-number / `NaN` ignored (uses `32000`).
  - Empty bitmap -> `"[]"`.
  - Non-empty: iterates elements; before each element checks `if (str.length >= maxLen) { str += "..."; break; }`, then appends `[` (first) or `,` (subsequent) + decimal value; finally appends `]`.
  - **Quirk:** `contentToString(0)` on a non-empty bitmap produces `"...]"` (no leading `[`). `contentToString(5)` on `[10, 20, 30, 40, 50]` produces `"[10,20...]"`.
- `join(separator?)`:
  - Only uses `separator` if `typeof separator === "string"` (including `""`); otherwise defaults to `","` (so `join(null)` and `join(123)` use `","`, unlike `Array.prototype.join`).
  - Empty bitmap -> `""`. Stops appending if `result.length >= 536870880`.

---

## 7. Serialization, Deserialization, Wire Formats & Async/File APIs

### 7.1 Format Parsing

Boolean shorthand (accepted by `serialize`, `serializeAsync`, `serializeFileAsync`, `getSerializationSizeInBytes`, `deserialize`, `deserializeAsync`, `deserializeFile`, `deserializeFileAsync`, `deserializeParallelAsync`, **NOT** by `unsafeFrozenView`):
- `true` -> `"portable"`
- `false` -> `"croaring"`

String names are matched strictly (`strcmp`, case-sensitive).

### 7.2 Exact Wire Formats

1. **`"portable"` (`true`)** — Standard Roaring format (Java/Go/CRoaring/Rust `roaring` compatible):
   - Little-endian.
   - No run containers: `uint32_le(12346)` (`3a 30 00 00`), `uint32_le(num_containers)`, descriptive header `(key: u16, card-1: u16)[n]`, offset header `u32[n]`, container data (array: sorted `u16[card]`, bitset: `u64[1024]` = 8192 bytes). Empty bitmap = 8 bytes: `3a 30 00 00 00 00 00 00`.
   - With run containers: `uint32_le(12347 | ((num_containers - 1) << 16))` (`3b 30 ...`), run-container bitset (`ceil(n / 8)` bytes), descriptive header `(key: u16, card-1: u16)[n]`, optional offset header (only if `n >= 4`), container data (run container: `u16(n_runs)` followed by `(start: u16, length_minus_1: u16)[n_runs]`).
2. **`"croaring"` (`false`)** — CRoaring-node compact envelope (1-byte tag prefix):
   - Let `sizeAsArray = cardinality * 4 + 4`, `portableSize = portable_size_in_bytes(r)`, `MAX_SERIALIZATION_ARRAY_SIZE_IN_BYTES = 0x00FFFFFF` (16,777,215).
   - If `portableSize < sizeAsArray || sizeAsArray >= 0x00FFFFFE`:
     - Header byte `0x02` (`CROARING_SERIALIZATION_CONTAINER`) followed immediately by standard `"portable"` bytes. Total size = `portableSize + 1`.
   - Else:
     - Header byte `0x01` (`CROARING_SERIALIZATION_ARRAY_UINT32`), followed by `uint32_le(cardinality)`, followed by sorted `uint32_le[cardinality]`. Total size = `5 + 4 * cardinality`.
     - Empty bitmap = 5 bytes: `01 00 00 00 00`.
   - Deserializer checks header byte `0x01` (verifies `card * 4 + 5 === bufLen`, else throws `Error`) or `0x02` (calls portable deserializer on `buf.subarray(1)`), else throws `Error("RoaringBitmap32 deserialization - invalid portable header byte")`.
3. **`"unsafe_frozen_croaring"`** — CRoaring's `roaring_bitmap_frozen_serialize` format (little-endian, trailing 4-byte footer):
   - Layout (contiguous, no padding):
     1. `<bitset_data>`: `uint64_le[1024 * num_bitset_containers]`
     2. `<run_data>`: `(start: u16_le, len_minus_1: u16_le)[total_runs]`
     3. `<array_data>`: `uint16_le[total_array_elems]`
     4. `<keys>`: `uint16_le[num_containers]`
     5. `<counts>`: `uint16_le[num_containers]` (array/bitset: `card - 1`; run: `n_runs`)
     6. `<typecodes>`: `uint8[num_containers]` (`1` = bitset, `2` = array, `3` = run)
     7. `<header>` (at end!): `uint32_le((num_containers << 15) | 13766)` where `FROZEN_COOKIE = 13766` (`0x35c6`).
   - Empty bitmap = 4 bytes: `c6 35 00 00`.
   - When `serialize("unsafe_frozen_croaring")` allocates a new buffer, it is **32-byte aligned** (other formats allocate 8-byte aligned buffers).
4. **`"unsafe_frozen_portable"`** (deserialization & `unsafeFrozenView` only):
   - Reads standard `"portable"` bytes directly as a frozen view.
5. **`"uint32_array"`**:
   - Raw sorted `uint32_le[cardinality]` (4 bytes per element; empty = 0 bytes).
   - Deserialization requires `bufLen % 4 === 0`, else throws `Error`.
6. **Text formats** (file serialization, buffer deserialization, and file deserialization):
   - `comma_separated_values`: `"1,2,1000"` (empty: `""`)
   - `tab_separated_values`: `"1\t2\t1000"` (empty: `""`)
   - `newline_separated_values`: `"1\n2\n1000\n"` (empty: **`"\n"`** — always writes trailing newline!)
   - `json_array`: `"[1,2,1000]"` (empty: `"[]"`)
   - **Text deserialization** (shared parser for all 4 text formats): scans ASCII bytes; any run of digits `0`–`9` forms a decimal integer; any non-digit delimits numbers. If immediately preceded by `'-'` (negative) or value `> 0xFFFFFFFF`, the number is silently skipped! Non-numeric text (like `[`, `]`, spaces, letters) is simply treated as delimiter!

### 7.3 `getSerializationSizeInBytes(format)`

- Accepts `"croaring"` (`false`), `"portable"` (`true`), `"unsafe_frozen_croaring"`.
- **Quirk / Bug in native 2.7.0:** `"uint32_array"` is parsed by `tryParseSerializationFormat` but **missing from the `switch`**, so `bm.getSerializationSizeInBytes("uint32_array")` **throws** `Error("RoaringBitmap32::getSerializationSizeInBytes format argument was invalid")`!

### 7.4 `serialize` / `deserialize` / `unsafeFrozenView` Overloads & Details

- **`bm.serialize(format)`** -> new Node `Buffer`.
- **`bm.serialize(format, output)`** or **`bm.serialize(output, format)`** (either argument order!):
  - Accepted `output`: `Buffer`, `Uint8Array`, `Int8Array`, `Uint8ClampedArray`, `ArrayBuffer`, `SharedArrayBuffer`.
  - If `output.byteLength < requiredSize`: throws `Error("RoaringBitmap32 serialization buffer is too small")`.
  - Always returns a Node **`Buffer`** (even if `Uint8Array`/`ArrayBuffer` was passed), backed by the same underlying memory (`byteOffset`, length `requiredSize`). If `output` was a `Buffer` of exact length `requiredSize`, returns `output` itself (`===`).
- **`RoaringBitmap32.deserialize(buf, format)`** / **`bm.deserialize(buf, format)`** (also accepts `(format, buf)` reversed order!):
  - Accepted `buf`: `null`, `undefined`, or any `ArrayBufferView` / `ArrayBuffer` / `SharedArrayBuffer`.
  - If `buf` is `null`, `undefined`, or `byteLength === 0`: returns an **empty unfrozen** `RoaringBitmap32` (even for `unsafe_frozen_*` formats!).
  - If `format` is `"unsafe_frozen_croaring"` or `"unsafe_frozen_portable"` and `byteLength > 0`: copies buffer into an internal 32-byte-aligned allocation and marks the resulting bitmap **hard-frozen** (`isFrozen === true`).
- **`RoaringBitmap32.unsafeFrozenView(buf, format)`** (also accepts `(format, buf)` reversed order!):
  - Only accepts `"unsafe_frozen_croaring"` or `"unsafe_frozen_portable"` (boolean `true`/`false` is **invalid** and throws `Error`).
  - For `"unsafe_frozen_croaring"`, checks 32-byte pointer alignment; if unaligned, throws `Error("RoaringBitmap32::unsafeFrozenView with format unsafe_frozen_croaring requires the buffer to be 32 bytes aligned...")`.
  - Zero-copy view keeping `buf` alive via a persistent reference; returned bitmap is **hard-frozen**.

### 7.5 Async & File Methods

| Method | Temp-Freezes `this`? | Callback Support? | Error Handling | Return / Resolution Value |
| --- | --- | --- | --- | --- |
| `bm.serializeAsync(fmt, out?)` / `(out, fmt)` | Yes (`beginFreeze`/`endFreeze`) | No | Rejects Promise (even on invalid args!) | `Promise<Buffer>` |
| `bm.serializeFileAsync(path, fmt)` | Yes | No | Rejects Promise (ErrnoException on FS errors) | **`Promise<this>`** (resolves to the bitmap, NOT `undefined` as `index.d.ts` says!) |
| `bm.toUint32ArrayAsync(maxSizeOrOut?)` | Yes | No | Rejects Promise | `Promise<Uint32Array>` (supports `maxSize: number` overload too, though undocumented in `.d.ts`) |
| `RB.deserializeAsync(buf, fmt, cb?)` | n/a | Yes (3rd arg) | Rejects Promise or calls `cb(err, undefined)` | `Promise<RoaringBitmap32>` or `undefined` |
| `RB.deserializeFile(path, fmt)` | n/a | No | Throws sync `Error` / `ErrnoException` | `RoaringBitmap32` |
| `RB.deserializeFileAsync(path, fmt, cb?)` | n/a | Yes (3rd arg, undocumented in `.d.ts`) | Rejects Promise or calls `cb(err, undefined)` | `Promise<RoaringBitmap32>` or `undefined` |
| `RB.deserializeParallelAsync(bufs[], fmt, cb?)` | n/a | Yes (3rd arg) | Rejects Promise or calls `cb(err, undefined)` | `Promise<RoaringBitmap32[]>` or `undefined` |
| `RB.fromArrayAsync(vals?, cb?)` | n/a | Yes (2nd arg, or 1st arg if fn) | **Throws sync `TypeError`** if `vals` is RB; else rejects/cb | `Promise<RoaringBitmap32>` or `undefined` |

### 7.6 Aligned Buffer Utilities & `asBuffer`

- `bufferAlignedAlloc(size, alignment=32)` / `bufferAlignedAllocUnsafe` / `bufferAlignedAllocShared` / `bufferAlignedAllocSharedUnsafe`:
  - `size` must be number `>= 0` (else `TypeError("Buffer size must be a positive integer")`); `alignment` default `32`, must be `1..1024` (else `TypeError`).
  - Returns a Node `Buffer` (backed by `SharedArrayBuffer` for `*Shared*`).
- `isBufferAligned(buf, alignment=32)`:
  - Returns `false` if 0 args or `alignment` is non-number or `< 0`.
  - Returns `true` if `alignment === 0`.
  - **Quirk:** For `null` / `undefined` / non-buffer objects, `TypedArrayContent.data` is `nullptr` (`0`), and `(0 % alignment) === 0` -> returns **`true`**!
- `ensureBufferAligned(buf, alignment=32)`:
  - Validates `alignment` is integer in `0..1024` (else `TypeError`).
  - Wraps `ArrayBufferView`/`ArrayBuffer`/`SharedArrayBuffer` to `Buffer` without copy; if not a `Buffer`, throws `TypeError("ensureBufferAligned expects a Buffer instance")`.
  - If not aligned, allocates via `bufferAlignedAllocSharedUnsafe` (if backed by SAB) or `bufferAlignedAllocUnsafe`, copies bytes, and returns the new `Buffer`.
- `asBuffer(buf)`:
  - If `Buffer.isBuffer(buf)`, returns `buf`.
  - If `ArrayBufferView`, returns `Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength)` (zero-copy view).
  - If `ArrayBuffer` or `SharedArrayBuffer`, returns `Buffer.from(buf)` (zero-copy view).
  - Otherwise calls `Buffer.from(buf)` (so `asBuffer("hi")` works!).

---

## 8. Iterators, Higher-Order Methods & ES2025 Set Methods

### 8.1 `RoaringBitmap32Iterator` & `RoaringBitmap32ReverseIterator`

Implemented in JS (`index.js`) over hidden native `RoaringBitmap32BufferedIterator`:
- Can be invoked with or without `new` (`RoaringBitmap32Iterator(bm)` works).
- `constructor(bitmap?, buffer = 2048)`:
  - `bitmap`: `RoaringBitmap32` instance, or `null`/`undefined` (creates immediately-done empty iterator). Anything else throws `TypeError("RoaringBitmap32Iterator constructor expects a RoaringBitmap32 instance")`.
  - `buffer`:
    - `undefined`: uses pooled `Uint32Array(2048)` (pool max 32 buffers).
    - `number`: normalized via `normalizeIteratorChunkLength`: non-finite or `<= 0` -> `2048`; `> 16777216` -> `16777216`; else `Math.max(1, Math.floor(n))`.
    - `Uint32Array`: length `0` throws `TypeError("RoaringBitmap32Iterator buffer must have a positive length")`; otherwise uses caller's buffer directly (not returned to pool).
    - Anything else (including `boolean` `true`/`false`, despite `index.d.ts` overload!) throws `TypeError("RoaringBitmap32Iterator buffer must be a number or a Uint32Array")`.
- **No `isReverseIterator` property** at runtime (even though `index.d.ts` declares it).
- **Result object reuse**: Each iterator instance allocates a single `RoaringBitmap32IteratorResult { value, done }` and mutates/returns the **same object** on every `next()` / `return()` call!
- **Lazy initialization & mutation detection**:
  - Underlying `RoaringBitmap32BufferedIterator` is created on the first `next()` call, snapshotting `bitmap._version` and filling the first chunk (`n` items).
  - Subsequent chunk refills (`reader.fill()`) check `bitmap._version !== snapshotVersion`; if changed, throws `Error("RoaringBitmap32 iterator - bitmap changed while iterating")`.
  - Because exhaustion always calls `reader.fill()` once more after the last buffered element, full iteration (`for..of`) detects mutations even on small bitmaps (`size < 2048`), **unless** the loop breaks early before the current chunk is exhausted!
- **`return(value)`**: marks iterator done, closes reader, releases pooled buffer, sets `result.value = value; result.done = true; return result;`. Subsequent `next()` calls set `result.value = undefined; result.done = true;`.
- **`dispose(value)` & `[Symbol.dispose]`**: `prototype.dispose` calls `this.return(value)`. `prototype[Symbol.dispose] === prototype.dispose` (when `Symbol.dispose` exists).
- **`[Symbol.iterator]()`**: returns `this`.

### 8.2 Bitmap Iteration Methods

- `bm[Symbol.iterator] === bm.iterator === bm.keys === bm.values` -> all return `new RoaringBitmap32Iterator(this)`.
- `bm.reverseIterator()` -> returns `new RoaringBitmap32ReverseIterator(this)`.
- `bm.entries()` -> generator yielding `[v, v]` for each `v` in ascending order.

### 8.3 Higher-Order Methods (in `index.js`)

All validate `typeof fn === "function"` (else `TypeError("${fn} is not a function")`). All pass **0-based `index`** as the 2nd callback argument (3rd for `reduce`/`reduceRight`).

- **`forEach(fn, thisArg?)`**:
  - Calls `fn.call(thisArg, v, index++, this)` — **2nd arg is 0-based `index`, NOT `v`** (contradicting JSDoc in `index.d.ts`!).
  - Returns **`this`** (unlike `Set.prototype.forEach` which returns `undefined`).
- **`map(fn, thisArg?, output?)`**:
  - If `!output`, allocates `new Array(this.size)` and fills by index.
  - If `output` is truthy, **pushes** mapped results via `output.push(...)` and returns `output`.
- **`filter(fn, thisArg?, output = [])`**:
  - Pushes matching values via `output.push(v)` and returns `output`.
- **`every(fn, thisArg?)`**: returns `true` for empty; short-circuits `false` on first falsy result.
- **`some(fn, thisArg?)`**: returns `false` for empty; short-circuits `true` on first truthy result.
- **`find(fn, thisArg?)`**: returns first matching value or `undefined`.
- **`findIndex(fn, thisArg?)`**: returns 0-based index of first match or `-1`.
- **`reduce(fn, initialValue = 0)`**:
  - **Defaults `initialValue` to `0`** (when omitted or `undefined`)!
  - Calls `fn(accumulator, v, index++, this)` for every element (starting at index `0` with `accumulator = 0`).
  - On an empty bitmap with no `initialValue`, returns **`0`** (does NOT throw `TypeError` like `Array.prototype.reduce`!).
- **`reduceRight(fn, initialValue = 0)`**:
  - Iterates `this.reverseIterator()`, `index` starts at `this.size - 1` and decrements.
  - Same `initialValue = 0` default (returns `0` on empty bitmap).

### 8.4 ES2025 Set Methods (in `index.js`)

| Method | When `other instanceof RoaringBitmap32` | When `other` is `ReadonlySetLike` (e.g. JS `Set`) |
| --- | --- | --- |
| `union(other)` | Returns `RoaringBitmap32.or(this, other)` (**`RoaringBitmap32`**) | Returns `Set`: copies `this.toSet()`, then if `other` is truthy iterates `other.keys()` adding to set (`union(null)` returns `this.toSet()`). |
| `intersection(other)` | Returns `RoaringBitmap32.and(this, other)` (**`RoaringBitmap32`**) | Returns `Set`: iterates smaller (`this` or `other.keys()`), checks `larger.has(elem)`. |
| `difference(other)` | Returns `RoaringBitmap32.andNot(this, other)` (**`RoaringBitmap32`**) | Returns `Set`: elements of `this` where `!other.has(elem)`. |
| `symmetricDifference(other)` | Returns `RoaringBitmap32.xor(this, other)` (**`RoaringBitmap32`**) | Returns `Set`: starts from `this.toSet()`, toggles each `elem` of `other.keys()`. |
| `isSupersetOf(other)` | `this.isSuperset(other)` | `true` iff every `v` in `other.keys()` satisfies `this.has(v)`. |
| `isSubsetOf(other)` | `this.isSubset(other)` | `true` iff every `v` in `this` satisfies `other.has(v)`. |
| `isDisjointFrom(other)` | `this.andCardinality(other) === 0` | Iterates smaller (`this` or `other.keys()`), returns `false` if `larger.has(elem)` else `true`. |
