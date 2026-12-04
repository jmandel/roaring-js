"use strict";

/**
 * WebAssembly loader & zero-leak linear-memory view manager for `dist/roaring.wasm`.
 *
 * - Loads synchronously on Node.js, Bun, and Deno (using `fs.readFileSync` or `Deno.readFileSync`).
 * - Supports async browser initialization via `await init(wasmSource?)`.
 * - Caches `Uint8Array`, `Uint32Array`, and `Float64Array` views over `wasm.memory.buffer`,
 *   automatically refreshing them whenever `memory.grow()` detaches the underlying `ArrayBuffer`.
 */

let _wasm = null;
let _initPromise = null;

let _buf = null;
let _u8 = null;
let _u32 = null;
let _f64 = null;

const hasBuffer =
  typeof Buffer === "function" &&
  typeof Buffer.allocUnsafe === "function" &&
  typeof Buffer.from === "function";

function bindExports(exports) {
  _wasm = exports;
  _buf = null;
  _u8 = null;
  _u32 = null;
  _f64 = null;
}

function refreshViews() {
  const buf = _wasm.memory.buffer;
  _buf = buf;
  _u8 = new Uint8Array(buf);
  _u32 = new Uint32Array(buf);
  _f64 = new Float64Array(buf);
}

function getWasm() {
  if (_wasm === null) {
    throw new Error(
      "roaring-js/wasm is not initialized. In browser environments, call `await init()` before using RoaringBitmap32 or RoaringBitmap64.",
    );
  }
  return _wasm;
}

function isInitialized() {
  return _wasm !== null;
}

function getU8() {
  const buf = _wasm.memory.buffer;
  if (buf !== _buf) refreshViews();
  return _u8;
}

function getU32() {
  const buf = _wasm.memory.buffer;
  if (buf !== _buf) refreshViews();
  return _u32;
}

function getF64() {
  const buf = _wasm.memory.buffer;
  if (buf !== _buf) refreshViews();
  return _f64;
}

function loadSyncIfAvailable() {
  if (_wasm !== null) return true;

  // Node.js / Bun / Deno (CJS compat)
  if (typeof require === "function" && typeof __dirname === "string") {
    try {
      const fs = require("fs");
      const path = require("path");
      const wasmPath = path.join(__dirname, "..", "dist", "roaring.wasm");
      const bytes = fs.readFileSync(wasmPath);
      const mod = new WebAssembly.Module(bytes);
      const inst = new WebAssembly.Instance(mod, {});
      bindExports(inst.exports);
      return true;
    } catch {
      // Fall through (e.g. bundled browser environment without fs)
    }
  }

  // Native Deno fallback
  if (typeof Deno !== "undefined" && typeof Deno.readFileSync === "function") {
    try {
      const url = new URL("../dist/roaring.wasm", "file://" + (typeof __dirname === "string" ? __dirname + "/" : "/"));
      const bytes = Deno.readFileSync(url);
      const mod = new WebAssembly.Module(bytes);
      const inst = new WebAssembly.Instance(mod, {});
      bindExports(inst.exports);
      return true;
    } catch {
      // Fall through to async init
    }
  }

  return false;
}

async function instantiateFromResponse(response) {
  if (typeof WebAssembly.instantiateStreaming === "function") {
    try {
      const res = await WebAssembly.instantiateStreaming(response, {});
      return res.instance;
    } catch {
      // Fallback when server does not send `application/wasm` MIME type
    }
  }
  const bytes = await response.arrayBuffer();
  const res = await WebAssembly.instantiate(bytes, {});
  return res.instance;
}

async function instantiateSource(wasmSource) {
  if (wasmSource instanceof WebAssembly.Module) {
    return await WebAssembly.instantiate(wasmSource, {});
  }
  if (wasmSource instanceof ArrayBuffer || ArrayBuffer.isView(wasmSource)) {
    const res = await WebAssembly.instantiate(wasmSource, {});
    return res.instance;
  }
  if (typeof Response !== "undefined" && wasmSource instanceof Response) {
    return await instantiateFromResponse(wasmSource);
  }
  if (typeof wasmSource === "string" || (typeof URL !== "undefined" && wasmSource instanceof URL)) {
    if (typeof fetch !== "function") {
      throw new Error("Global `fetch` is required to load roaring.wasm from a URL");
    }
    const resp = await fetch(wasmSource);
    if (!resp.ok) {
      throw new Error(`Failed to fetch roaring.wasm (${resp.status} ${resp.statusText})`);
    }
    return await instantiateFromResponse(resp);
  }
  throw new TypeError(
    "Unsupported wasmSource for init(): expected URL, string, Response, ArrayBuffer, TypedArray, or WebAssembly.Module",
  );
}

async function init(wasmSource) {
  if (_wasm !== null && wasmSource === undefined) {
    return;
  }
  if (_initPromise !== null && wasmSource === undefined) {
    return _initPromise;
  }

  const promise = (async () => {
    if (wasmSource !== undefined) {
      const instance = await instantiateSource(wasmSource);
      bindExports(instance.exports);
      return;
    }

    if (loadSyncIfAvailable()) {
      return;
    }

    if (typeof fetch === "function") {
      const defaultUrl =
        typeof document !== "undefined" && document.currentScript && document.currentScript.src
          ? new URL("../dist/roaring.wasm", document.currentScript.src)
          : "../dist/roaring.wasm";
      const instance = await instantiateSource(defaultUrl);
      bindExports(instance.exports);
      return;
    }

    throw new Error(
      "Could not load dist/roaring.wasm automatically. Pass a URL, Response, ArrayBuffer, Uint8Array, or WebAssembly.Module to init(wasmSource).",
    );
  })();

  if (wasmSource === undefined) {
    _initPromise = promise;
  }

  try {
    await promise;
  } catch (err) {
    if (_initPromise === promise) {
      _initPromise = null;
    }
    throw err;
  }
}

// Attempt synchronous initialization on module load (Node.js, Bun, Deno).
loadSyncIfAvailable();

// --- Scratch & output helpers ---

function writeScratchIn(bytes) {
  const w = getWasm();
  const len = bytes.byteLength;
  const ptr = w.scratch_in_ptr(len) >>> 0;
  if (len > 0) {
    getU8().set(bytes, ptr);
  }
  return ptr;
}

function writeScratchIn2(bytes) {
  const w = getWasm();
  const len = bytes.byteLength;
  const ptr = w.scratch_in2_ptr(len) >>> 0;
  if (len > 0) {
    getU8().set(bytes, ptr);
  }
  return ptr;
}

function writeScratchInPair(aBytes, bBytes) {
  const w = getWasm();
  const lenA = aBytes.byteLength;
  const lenB = bBytes.byteLength;
  const ptrA = w.scratch_in_ptr(lenA + lenB) >>> 0;
  const u8 = getU8();
  if (lenA > 0) u8.set(aBytes, ptrA);
  if (lenB > 0) u8.set(bBytes, ptrA + lenA);
  return ptrA;
}

function writeScratchInU32(arr) {
  const w = getWasm();
  const len = arr.length;
  const ptr = w.scratch_in_ptr(len * 4) >>> 0;
  if (len > 0) {
    const u32 = getU32();
    const base = ptr >>> 2;
    if (arr instanceof Uint32Array) {
      u32.set(arr, base);
    } else if (arr instanceof Int32Array) {
      u32.set(new Uint32Array(arr.buffer, arr.byteOffset, len), base);
    } else {
      for (let i = 0; i < len; i++) {
        u32[base + i] = arr[i] >>> 0;
      }
    }
  }
  return ptr;
}

function copyBytesFast(src) {
  const len = src.byteLength;
  if (hasBuffer && len > 4096) {
    const b = Buffer.allocUnsafeSlow(len);
    b.set(src);
    return new Uint8Array(b.buffer, b.byteOffset, len);
  }
  return src.slice();
}

function readOutCopy(len) {
  const w = getWasm();
  const ptr = w.out_ptr() >>> 0;
  const u8 = getU8();
  if (hasBuffer && len > 4096) {
    const b = Buffer.allocUnsafeSlow(len);
    b.set(u8.subarray(ptr, ptr + len));
    return new Uint8Array(b.buffer, b.byteOffset, len);
  }
  return u8.slice(ptr, ptr + len);
}

function readOutBuffer(len) {
  const w = getWasm();
  const ptr = w.out_ptr() >>> 0;
  const src = getU8().subarray(ptr, ptr + len);
  if (hasBuffer) {
    const out = Buffer.allocUnsafe(len);
    out.set(src);
    return out;
  }
  return src.slice();
}

function readOutU32(ptr, count) {
  const u32 = getU32();
  const base = ptr >>> 2;
  return u32.slice(base, base + count);
}

function getWasmMemoryBytes() {
  return _wasm !== null ? _wasm.memory.buffer.byteLength : 0;
}

module.exports = {
  init,
  isInitialized,
  getWasm,
  getU8,
  getU32,
  getF64,
  writeScratchIn,
  writeScratchIn2,
  writeScratchInPair,
  writeScratchInU32,
  copyBytesFast,
  readOutCopy,
  readOutBuffer,
  readOutU32,
  getWasmMemoryBytes,
};
