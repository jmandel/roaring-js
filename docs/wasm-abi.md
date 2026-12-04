# `roaring-wasm` WebAssembly ABI Specification

Complete ABI reference for `dist/roaring.wasm`, built from `crates/roaring-wasm` (`wasm32-unknown-unknown`, `+simd128`, zero external crates).

## 1. Architecture & Memory Conventions

### Hybrid Representation (Design 3)
- **Flat Portable (`kind = 0`):** Immutable, deserialized, bulk-constructed, `unsafe_frozen_portable`, or static-op-result bitmaps live in JS as V8-owned portable `Uint8Array`s. To pass a Flat Portable bitmap to Wasm, copy it into `scratch_in` or `scratch_in2` and pass `(0, ptr, byteLen)`.
- **Handle (`kind = 1`):** Mutated bitmaps live in Wasm's `HandleSlab` indexed by a non-zero `u32` handle (`0` is reserved as invalid/null). To pass a Handle bitmap to Wasm, pass `(1, handle, 0)`.
- **Frozen CRoaring (`kind = 2`):** Hard-frozen `unsafe_frozen_croaring` views live in JS as V8-owned CRoaring frozen `Uint8Array`s. All point/range/iteration/statistics queries execute directly in JS (`js/frozen-js.js`) with zero container building and zero Wasm crossings; binary set ops, multi-way ops, offsets, clones, and format conversions pass `(2, ptr, byteLen)` into `MixedView::FrozenCroaring` (zero container copying).
- **O(1) Incremental Memory Tracking:** `OwnedBitmap` incrementally maintains `tracked_bytes` on every `add`, `remove`, `pop`, `shift`, and container mutation. `handle_live_bytes()` and `handle_live_count()` are O(1).

### Numeric Types & Sign Handling
- **`f64` for cardinalities, indices, and range bounds:** JavaScript numbers hold exact integers up to $2^{53} - 1$, covering the full `0..=4294967296` ($2^{32}$) Roaring range AND `-1.0` sentinels without `BigInt` allocation or `float32` rounding.
- **`u32` returns in JS:** WebAssembly `i32` arrives as a signed 32-bit integer in JS; always apply `>>> 0` on unsigned `u32` returns that may exceed $2^{31} - 1$ (specifically `handle_minimum`, `handle_maximum`, `flat_minimum`, `flat_maximum`, pointers, and `handle_live_bytes`).
- **Linear memory growth:** Any Wasm call that allocates (scratch growth, handle mutation, portable output) may grow `exports.memory`, detaching previous `TypedArray` views over `exports.memory.buffer`. Always recreate views from `exports.memory.buffer` *after* calling scratch allocators or mutating calls.

### Non-Aliasing Scratch Buffers
All three scratch allocators are backed by separate `Vec<u64>` allocations, **guaranteeing 8-byte alignment** (safe for `Uint32Array` and `Float64Array` views) and **zero mutual aliasing**:
1. `scratch_in_ptr(min_bytes: u32) -> u32`: Operand A, bulk `Uint32Array` input, or packed flat payloads for `*_many_mixed`.
2. `scratch_in2_ptr(min_bytes: u32) -> u32`: Operand B, or descriptor arrays (`ptrs`, `lens`, `handles`) for `*_many_mixed`. Never aliases `scratch_in` or `out_buf`.
3. `scratch_aux_ptr(min_bytes: u32) -> u32`: Destination buffer for `u32[]` outputs (`range_u32`, `to_u32_reversed`, `iter_chunk`), `f64[13]` statistics (`statistics`), and `u32[2]` cursor state. Never aliases `scratch_in`, `scratch_in2`, or `out_buf`.
4. `out_ptr() -> u32` & `out_len() -> u32`: Read-only view into Wasm's dedicated portable output buffer (`out_buf`) written by all `*_to_flat`, `flat_from_*`, `add_offset_*`, `flat_run_optimize`, `flat_remove_run_compression`, `or_many_mixed`, and `xor_many_mixed` calls. Copy out with `new Uint8Array(memory.buffer, out_ptr(), out_len()).slice()` (or `Buffer.from(...)`).
5. `last_bool() -> u32`: Secondary boolean flag (`0` or `1`) set by `flat_run_optimize` (`has_runs`) and `flat_remove_run_compression` (`changed`).

---

## 2. Export Reference

### 2.1 Scratch & Output Buffers

| Export | Signature | Semantics |
|---|---|---|
| `memory` | `WebAssembly.Memory` | Linear memory |
| `scratch_in_ptr` | `(min_bytes: u32) -> u32` | Ensures `scratch_in` has `>= min_bytes` (8-byte aligned), returns byte pointer |
| `scratch_in2_ptr` | `(min_bytes: u32) -> u32` | Ensures `scratch_in2` has `>= min_bytes` (8-byte aligned), returns byte pointer |
| `scratch_aux_ptr` | `(min_bytes: u32) -> u32` | Ensures `scratch_aux` has `>= min_bytes` (8-byte aligned), returns byte pointer |
| `out_ptr` | `() -> u32` | Byte pointer to the last portable output in `out_buf` |
| `out_len` | `() -> u32` | Byte length of the last portable output (or exact validated byte length after `flat_validate_portable`) |
| `last_bool` | `() -> u32` | Secondary boolean (`0`/`1`) from `flat_run_optimize` / `flat_remove_run_compression` |

### 2.2 Handle Lifecycle

| Export | Signature | Semantics |
|---|---|---|
| `handle_new` | `() -> u32` | Allocates an empty bitmap handle (`> 0`) |
| `handle_from_flat` | `(ptr: u32, len: u32) -> u32` | Fast promotion of already-validated portable bytes to handle; returns `0` on parse error |
| `handle_from_flat_validated` | `(ptr: u32, len: u32) -> u32` | Strictly validates portable bytes and promotes to handle; returns `0` on invalid input |
| `handle_to_flat` | `(h: u32) -> u32` | Serializes handle to portable bytes in `out_buf`; returns `out_len` |
| `handle_clone` | `(h: u32) -> u32` | Deep-clones handle to a new handle |
| `handle_free` | `(h: u32) -> void` | Frees handle slot, decrements `live_count` and `live_bytes` (no-op if `0` or already freed) |
| `handle_copy_from_handle` | `(dst: u32, src: u32) -> void` | Deep-copies `src` into `dst` (no-op if `dst == src`) |
| `handle_copy_from_flat` | `(dst: u32, ptr: u32, len: u32) -> u32` | Replaces `dst` from portable bytes; returns `1` on success, `0` on error |
| `handle_copy_from_mixed` | `(dst: u32, src_kind: u32, s1: u32, s2: u32) -> u32` | Replaces `dst` from any mixed operand (`0 = flat`, `1 = handle`, `2 = frozen_croaring`); returns `1` on success, `0` on error |
| `handle_swap` | `(h1: u32, h2: u32) -> void` | O(1) swap of underlying bitmaps (no-op if `h1 == h2`) |
| `handle_live_bytes` | `() -> u32` | O(1) tracked heap bytes across all live handles |
| `handle_live_count` | `() -> u32` | O(1) count of live handles |

### 2.3 Handle Mutators

| Export | Signature | Semantics |
|---|---|---|
| `handle_add` | `(h: u32, val: u32) -> u32` | Inserts `val`; returns `1` if newly inserted, `0` if already present |
| `handle_remove` | `(h: u32, val: u32) -> u32` | Removes `val`; returns `1` if removed, `0` if absent |
| `handle_add_many_u32` | `(h: u32, ptr: u32, count: u32) -> void` | Bulk radix-sorts (in-place at `ptr`) and unions `u32[count]` into `h` |
| `handle_remove_many_u32` | `(h: u32, ptr: u32, count: u32) -> void` | Bulk radix-sorts (in-place at `ptr`) and subtracts `u32[count]` from `h` |
| `handle_add_range` | `(h: u32, start: f64, end: f64) -> void` | Adds half-open `[start, end)` clamped to `[0, 2^32]` (uses Run containers for `>= 2` elements, Array for `1`) |
| `handle_remove_range` | `(h: u32, start: f64, end: f64) -> void` | Removes half-open `[start, end)` clamped to `[0, 2^32]` |
| `handle_flip_range` | `(h: u32, start: f64, end: f64) -> void` | Flips half-open `[start, end)` clamped to `[0, 2^32]` |
| `handle_clear` | `(h: u32) -> u32` | Clears and shrinks handle; returns `1` if was non-empty, `0` if already empty |
| `handle_pop` | `(h: u32) -> f64` | Removes and returns maximum value as exact `f64`, or `-1.0` if empty |
| `handle_shift` | `(h: u32) -> f64` | Removes and returns minimum value as exact `f64`, or `-1.0` if empty |
| `handle_run_optimize` | `(h: u32) -> u32` | CRoaring-identical run optimization; returns `1` iff bitmap has `>= 1` run container after optimization |
| `handle_remove_run_compression` | `(h: u32) -> u32` | Converts all run containers to array/bitset; returns `1` iff any run container was converted |
| `handle_shrink_to_fit` | `(h: u32) -> u32` | Shrinks internal `Vec` capacities; returns bytes freed |
| `handle_in_place_mixed_op` | `(op: u32, ha: u32, b_kind: u32, b1: u32, b2: u32) -> void` | In-place `op` (`0=and`, `1=or`, `2=andnot`, `3=xor`) with any `b_kind` (`0=flat`, `1=handle`, `2=frozen_croaring`) |
| `handle_and_in_place_handle` | `(ha: u32, hb: u32) -> void` | `ha &= hb` (no-op if `ha == hb`) |
| `handle_and_in_place_flat` | `(ha: u32, b_ptr: u32, b_len: u32) -> void` | `ha &= flat_b` |
| `handle_or_in_place_handle` | `(ha: u32, hb: u32) -> void` | `ha |= hb` (no-op if `ha == hb`) |
| `handle_or_in_place_flat` | `(ha: u32, b_ptr: u32, b_len: u32) -> void` | `ha |= flat_b` |
| `handle_xor_in_place_handle` | `(ha: u32, hb: u32) -> void` | `ha ^= hb` (safely clears `ha` when `ha == hb`) |
| `handle_xor_in_place_flat` | `(ha: u32, b_ptr: u32, b_len: u32) -> void` | `ha ^= flat_b` |
| `handle_andnot_in_place_handle` | `(ha: u32, hb: u32) -> void` | `ha &= ~hb` (safely clears `ha` when `ha == hb`) |
| `handle_andnot_in_place_flat` | `(ha: u32, b_ptr: u32, b_len: u32) -> void` | `ha &= ~flat_b` |

### 2.4 Flat Construction, Validation, Offset & Optimization

| Export | Signature | Semantics |
|---|---|---|
| `flat_validate_portable` | `(ptr: u32, len: u32) -> f64` | Strictly validates portable bytes (cookie, bounds, sorted keys, exact offsets, strictly increasing arrays, valid non-touching runs with exact card, SIMD bitset popcnt == card). Trailing bytes are allowed (matching CRoaring). Returns exact cardinality `0..=4294967296` or `-1.0` if invalid; sets `out_len()` to exact consumed byte length. |
| `flat_from_unsorted_u32` | `(ptr: u32, count: u32) -> u32` | Radix-sorts `u32[count]` in place at `ptr`, writes portable bytes to `out_buf`, returns `out_len`. Empty input produces canonical 8-byte empty portable bitmap `[0x3a, 0x30, 0, 0, 0, 0, 0, 0]`. |
| `flat_from_range` | `(start: f64, end: f64, step: u32) -> u32` | Builds half-open `[start, end)` with `step` (`0` treated as `1`), matching CRoaring container types (`step == 1` emits Run for `>= 2` elems, Array for `1`; `step > 1` emits Array/Bitset). Writes portable to `out_buf`, returns `out_len`. |
| `add_offset_mixed` | `(kind: u32, a1: u32, a2: u32, offset: f64) -> u32` | Shifts all elements of any mixed operand (`0=flat`, `1=handle`, `2=frozen_croaring`) by `trunc(clamp(offset, -2^32, 2^32))`, dropping values outside `[0, 2^32 - 1]`. Writes portable to `out_buf`, returns `out_len`. |
| `add_offset_flat` | `(ptr: u32, len: u32, offset: f64) -> u32` | Alias for `add_offset_mixed(0, ptr, len, offset)`. |
| `add_offset_handle` | `(h: u32, offset: f64) -> u32` | Alias for `add_offset_mixed(1, h, 0, offset)`. |
| `mixed_serialize` | `(fmt: u32, kind: u32, a1: u32, a2: u32) -> u32` | Serializes any mixed operand to `fmt` (`0 = portable`, `1 = croaring`, `2 = unsafe_frozen_croaring`) into `out_buf`; returns `out_len`. |
| `mixed_serialized_size` | `(fmt: u32, kind: u32, a1: u32, a2: u32) -> f64` | Computes exact serialized byte length for `fmt` (`0 = portable`, `1 = croaring`, `2 = unsafe_frozen_croaring`) in O(num_containers) without copying payloads. |
| `flat_run_optimize` | `(ptr: u32, len: u32) -> u32` | Writes run-optimized portable bytes to `out_buf`, sets `last_bool() = has_runs`, returns `out_len`. |
| `flat_remove_run_compression` | `(ptr: u32, len: u32) -> u32` | If input has no run containers: sets `last_bool() = 0` and returns `0` (caller keeps original bytes untouched). Otherwise writes converted portable bytes to `out_buf`, sets `last_bool() = 1`, returns `out_len`. |

### 2.5 Mixed Binary, Multi-Way, Cardinality & Relation Ops (`Flat` / `Handle` / `FrozenCroaring`)

Operand encoding: `(kind: u32, arg1: u32, arg2: u32)` where `kind == 0` is Flat Portable `(ptr = arg1, len = arg2)`, `kind == 1` is Handle `(h = arg1, arg2 ignored)`, and `kind == 2` is Frozen CRoaring `(ptr = arg1, len = arg2)`.

| Export | Signature | Semantics |
|---|---|---|
| `mixed_op_to_flat` | `(op: u32, a_kind, a1, a2, b_kind, b1, b2) -> u32` | `op`: `0 = and`, `1 = or`, `2 = andnot`, `3 = xor`. Writes portable result to `out_buf`, returns `out_len`. |
| `or_many_descs` | `(descs_ptr, count) -> u32` | Key-grouped k-way union over `count` mixed `(kind, a1, a2)` `u32[3]` descriptors (supports Flat, Handle, and Frozen CRoaring). Writes portable result to `out_buf`, returns `out_len`. |
| `or_many_mixed` | `(flat_ptrs_ptr, flat_lens_ptr, flat_count, handles_ptr, handle_count) -> u32` | Key-grouped k-way union over `flat_count` flat buffers (`u32[]` ptrs + `u32[]` lens) and `handle_count` handles (`u32[]`). Writes portable result to `out_buf`, returns `out_len`. |
| `xor_many_mixed` | `(descs_ptr, count) -> u32` | Order-preserving key-grouped k-way symmetric difference over `count` mixed `(kind, a1, a2)` `u32[3]` descriptors. Writes portable result to `out_buf`, returns `out_len`. |
| `mixed_card_op` | `(op: u32, a_kind, a1, a2, b_kind, b1, b2) -> f64` | `op`: `0 = and_card`, `1 = or_card`, `2 = andnot_card`, `3 = xor_card`. Exact `f64` in `0..=4294967296`. |
| `mixed_relation_op` | `(op: u32, a_kind, a1, a2, b_kind, b1, b2) -> u32` | `op`: `0 = intersects`, `1 = is_equal`, `2 = is_subset` (`a ⊆ b`). Returns `0` or `1`. Cross-container-type equality/subset (e.g. Run vs Array/Bitset) is exact. |
| `mixed_jaccard` | `(a_kind, a1, a2, b_kind, b1, b2) -> f64` | Returns `|A ∩ B| / |A ∪ B|`, or `NaN` when both bitmaps are empty. |

### 2.6 Handle Query Ops

Point, range, pagination, statistics, and iteration queries on Flat Portable and Frozen CRoaring bitmaps execute directly in pure JS (`js/portable-js.js` and `js/frozen-js.js`) with zero Wasm crossings. Mutated Handle bitmaps use the `handle_*` exports:

| Handle Export | Signature | Semantics |
|---|---|---|
| `handle_size` | `(h: u32) -> f64` | Exact cardinality `0..=4294967296` |
| `handle_minimum` | `(h: u32) -> u32` | Minimum value, or `0xFFFFFFFF` if empty (apply `>>> 0` in JS) |
| `handle_maximum` | `(h: u32) -> u32` | Maximum value, or `0` if empty (apply `>>> 0` in JS) |
| `handle_has` | `(h: u32, val: u32) -> u32` | `1` if present, `0` otherwise |
| `handle_has_range` | `(h: u32, start: f64, end: f64) -> u32` | Strict half-open `[start, end)` (`0 <= start < end <= 2^32`, no clamping); `1` iff every value in `[start, end)` is present |
| `handle_intersects_with_range` | `(h: u32, start: f64, end: f64) -> u32` | Clamped half-open `[start, end)`; `1` iff at least one element falls in `[start, end)` |
| `handle_rank` | `(h: u32, val: u32) -> f64` | Count of elements `x <= val` (inclusive), exact `0..=4294967296` |
| `handle_select` | `(h: u32, rank: u32) -> f64` | 0-based `rank`-th smallest element as exact `f64`, or `-1.0` if `rank >= size` |
| `handle_range_cardinality` | `(h: u32, start: f64, end: f64) -> f64` | Count of elements in clamped half-open `[start, end)` |
| `handle_range_u32` | `(h: u32, offset: f64, limit: u32, out_ptr: u32) -> u32` | Rank/index pagination: skips `offset` smallest values, writes up to `limit` `u32`s at `out_ptr`, returns count written |
| `handle_to_u32_reversed` | `(h: u32, skip_from_end: f64, limit: u32, out_ptr: u32) -> u32` | Skips `skip_from_end` largest values, writes up to `limit` descending `u32`s at `out_ptr`, returns count written |
| `handle_statistics` | `(h: u32, out_f64_ptr: u32) -> void` | Writes 13 `f64` values (104 bytes, 8-byte aligned) at `out_f64_ptr` (layout below) |
| `handle_iter_chunk` | `(h: u32, c_idx: u32, inner_idx: u32, out_ptr: u32, limit: u32, reverse: u32, state_out_ptr: u32) -> u32` | O(N) chunked cursor iterator (protocol below) |

### 2.7 `statistics` Output Layout (`f64[13]`, 104 bytes)

| Index | Field | Notes |
|---:|---|---|
| `0` | `containers` | Total container count |
| `1` | `arrayContainers` | Count of array containers |
| `2` | `runContainers` | Count of run containers |
| `3` | `bitsetContainers` | Count of bitset containers |
| `4` | `valuesInArrayContainers` | Sum of cardinalities in array containers |
| `5` | `valuesInRunContainers` | Sum of cardinalities in run containers |
| `6` | `valuesInBitsetContainers` | Sum of cardinalities in bitset containers |
| `7` | `bytesInArrayContainers` | Sum of `2 * card` |
| `8` | `bytesInRunContainers` | Sum of `2 + 4 * n_runs` |
| `9` | `bytesInBitsetContainers` | `8192 * bitsetContainers` |
| `10` | `maxValue` | `0` when empty |
| `11` | `minValue` | `4294967295` when empty |
| `12` | `size` | Total cardinality (`0..=4294967296`) |

### 2.8 Chunked Cursor Protocol (`handle_iter_chunk` / `flat_iter_chunk`)

- **`out_ptr`**: 4-byte aligned buffer for up to `limit` `u32` values.
- **`state_out_ptr`**: 4-byte aligned buffer for `u32[2]` receiving `[next_container_idx, next_inner_idx]`.
- **Forward (`reverse = 0`)**:
  - Start with `c_idx = 0, inner_idx = 0`.
  - Loop while returned count `n > 0`, feeding back `state_out[0]` and `state_out[1]`.
- **Reverse (`reverse = 1`)**:
  - Start with `c_idx = 0xFFFFFFFF, inner_idx = 0xFFFFFFFF`.
  - Loop while returned count `n > 0`, feeding back `state_out[0]` and `state_out[1]`.
  - When exhausted, `state_out[0]` becomes `0xFFFFFFFE` (subsequent calls immediately return `0`).
