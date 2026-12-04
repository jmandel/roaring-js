# Roaring Benchmark & Memory Suite

Zero-dependency benchmark and sustained memory leak test suite for comparing candidate `RoaringBitmap32` implementations against native `roaring` 2.7.0.

## Files

- `bench/loader.js` — Pluggable target loader (`--target native` or `--target <path>`), capability probing, and fresh-process cold-load timer.
- `bench/datasets.js` — Deterministic PRNG-based synthetic datasets covering mixed 532k × 248k (~376.7 KiB portable), pure array, pure bitset, pure run, unsorted 100k arrays, 1/10/377 KiB serialized buffers, 10/50/200-way `orMany`, paging, and point queries (including values > 2^24).
- `bench/ops.js` — Per-operation speed benchmarks (min, median, p95, max, plus plain-facts summary).
- `bench/memory.js` — Sustained memory leak loops (`request-loop` and `deserialize-loop`) that **never call `dispose()`**, sampling `rss`, `heapUsed`, `external`, `arrayBuffers`, and `getRoaringUsedMemory()`.

## Usage

Run benchmarks **one at a time** on a quiet machine.

### Per-operation speed benchmarks

```bash
# Baseline native roaring 2.7.0
node bench/ops.js --target native

# Benchmark a candidate module (CJS or ESM path)
node bench/ops.js --target ./dist/index.js

# Run native then candidate sequentially in isolated processes, side-by-side ratios
node bench/ops.js --compare ./dist/index.js

# Machine-readable JSON output
node bench/ops.js --target native --json

# Subset filter (for quick dev checks)
node bench/ops.js --target native --filter large-mixed
```

### Sustained memory loops

```bash
# Quick 10s smoke run of both loops (each in its own isolated child process)
node bench/memory.js --target native --duration 10

# Default 30s run per loop
node bench/memory.js --target native

# Multi-minute judging run (3 minutes per loop, sampled every 1s)
node bench/memory.js --target ./dist/index.js --duration 180 --sample-interval 1000

# Single loop only
node bench/memory.js --target native --loop request-loop --duration 30
node bench/memory.js --target native --loop deserialize-loop --duration 30

# Side-by-side sequential comparison
node bench/memory.js --compare ./dist/index.js --duration 180
```
