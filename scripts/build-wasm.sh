#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$HOME/.cargo/bin:$HOME/.local/bin:$PATH"

WASM_OPT="${WASM_OPT:-$(command -v wasm-opt || echo "$HOME/.local/bin/wasm-opt")}"
TARGET_WASM="$ROOT_DIR/target/wasm32-unknown-unknown/release/roaring_wasm.wasm"
DIST_DIR="$ROOT_DIR/dist"
OUT_WASM="$DIST_DIR/roaring.wasm"

mkdir -p "$DIST_DIR"

echo "Building roaring-wasm (wasm32-unknown-unknown, +simd128)..."
(
  cd "$ROOT_DIR"
  RUSTFLAGS="-C target-feature=+simd128 --remap-path-prefix=$ROOT_DIR=. --remap-path-prefix=$HOME=~" \
    cargo build -p roaring-wasm --target wasm32-unknown-unknown --release
)

RAW_SIZE=$(wc -c < "$TARGET_WASM")
echo "Raw .wasm size: $RAW_SIZE bytes"

echo "Optimizing with wasm-opt -O3..."
"$WASM_OPT" -O3 \
  --enable-simd \
  --enable-bulk-memory \
  --enable-bulk-memory-opt \
  --enable-nontrapping-float-to-int \
  --enable-sign-ext \
  --enable-mutable-globals \
  "$TARGET_WASM" -o "$OUT_WASM"

OPT_SIZE=$(wc -c < "$OUT_WASM")
GZIP_SIZE=$(gzip -9 -c "$OUT_WASM" | wc -c)

echo "Optimized dist/roaring.wasm: $OPT_SIZE bytes ($(awk "BEGIN {printf \"%.1f\", $OPT_SIZE/1024}") KiB)"
echo "Gzip (-9) size:              $GZIP_SIZE bytes ($(awk "BEGIN {printf \"%.1f\", $GZIP_SIZE/1024}") KiB)"
