"use strict";

/**
 * Exact native-parity `RoaringBitmap32Iterator` and `RoaringBitmap32ReverseIterator` factory.
 *
 * Matches `roaring@2.7.0`'s iterator semantics:
 * - Callable with or without `new`
 * - Reusable 2048-element Uint32Array buffer pool (max 32 buffers)
 * - Identical argument validation and error types/messages
 * - Single reused `RoaringBitmap32IteratorResult` per iterator instance
 * - Lazy reader initialization on first `next()` and mutation detection on refill/EOF
 * - `[Symbol.iterator]`, `return(value)`, `dispose(value)`, `[Symbol.dispose]`, `.name`, `.default`
 */

const { defineProperty } = Reflect;

class RoaringBitmap32IteratorResult {
  constructor() {
    this.value = undefined;
    this.done = true;
  }
}

const _iteratorBufferPoolMax = 32;
const _iteratorBufferPoolDefaultLen = 2048;
const _iteratorBufferPool = new Array(_iteratorBufferPoolMax);
let _iteratorBufferPoolLen = 0;
const _symbolDispose = typeof Symbol.dispose === "symbol" ? Symbol.dispose : undefined;

function normalizeIteratorChunkLength(length) {
  const n = Number(length);
  if (!Number.isFinite(n) || n <= 0) {
    return _iteratorBufferPoolDefaultLen;
  }
  if (n > 16777216) {
    return 16777216;
  }
  const normalized = Math.floor(n);
  return normalized > 0 ? normalized : 1;
}

function acquireIteratorBuffer(length) {
  if (length === _iteratorBufferPoolDefaultLen && _iteratorBufferPoolLen) {
    const buf = _iteratorBufferPool[--_iteratorBufferPoolLen];
    _iteratorBufferPool[_iteratorBufferPoolLen] = undefined;
    return buf;
  }
  return new Uint32Array(length);
}

function releaseIteratorBuffer(buffer) {
  if (_iteratorBufferPoolLen < _iteratorBufferPoolMax) {
    _iteratorBufferPool[_iteratorBufferPoolLen++] = buffer;
  }
}

/**
 * Creates `{ RoaringBitmap32Iterator, RoaringBitmap32ReverseIterator }`.
 *
 * @param {object} deps
 * @param {() => Function} deps.getRoaringBitmap32 Returns the `RoaringBitmap32` constructor.
 * @param {(bitmap: any, chunk: Uint32Array, reverse: boolean) => { n?: number, fill: () => number, close?: () => void }} deps.createChunkReader
 *   Creates a stateful chunk reader for `bitmap` writing into `chunk`.
 *   If the returned reader exposes a numeric `.n` property, that count is used as the initial
 *   chunk (matching native `RoaringBitmap32BufferedIterator`); otherwise `reader.fill()` is called
 *   for the initial chunk as well.
 */
function createIteratorClasses({ getRoaringBitmap32, createChunkReader }) {
  function normalizeIteratorInputs(bitmap, buffer) {
    const RoaringBitmap32 = getRoaringBitmap32();
    let done = false;
    if (bitmap instanceof RoaringBitmap32) {
      done = false;
    } else if (bitmap === undefined || bitmap === null) {
      bitmap = undefined;
      done = true;
    } else {
      throw new TypeError("RoaringBitmap32Iterator constructor expects a RoaringBitmap32 instance");
    }

    let chunk = null;
    let bufferLength = 0;
    let bufferReusable = false;
    if (!done) {
      if (typeof buffer === "number") {
        bufferLength = normalizeIteratorChunkLength(buffer);
        bufferReusable = bufferLength === _iteratorBufferPoolDefaultLen;
      } else if (buffer instanceof Uint32Array) {
        if (buffer.length === 0) {
          throw new TypeError("RoaringBitmap32Iterator buffer must have a positive length");
        }
        chunk = buffer;
        bufferLength = buffer.length;
        bufferReusable = false;
      } else if (buffer === undefined) {
        bufferLength = _iteratorBufferPoolDefaultLen;
        bufferReusable = true;
      } else {
        throw new TypeError("RoaringBitmap32Iterator buffer must be a number or a Uint32Array");
      }
    }

    return { bitmap, chunk, bufferLength, bufferReusable, done };
  }

  function defineRoaringBitmap32Iterator(reverse, name) {
    function Iterator(bitmap, buffer = _iteratorBufferPoolDefaultLen) {
      if (!new.target) {
        return new Iterator(bitmap, buffer);
      }

      let result = null;
      let reader = null;
      let chunk = null;
      let bufferReusable = false;
      let bufferLength = 0;
      let bufferIndex = 0;
      let bufferCount = 0;
      let done = false;
      let trackedBitmap = null;
      let snapshotVersion = undefined;

      ({ bitmap, chunk, bufferLength, bufferReusable, done } = normalizeIteratorInputs(bitmap, buffer));

      function cleanup() {
        if (reader) {
          if (typeof reader.close === "function") {
            reader.close();
          }
          reader = null;
        }
        if (bufferReusable && chunk) {
          releaseIteratorBuffer(chunk);
        }
        bitmap = null;
        trackedBitmap = null;
        snapshotVersion = undefined;
        chunk = null;
        bufferReusable = false;
        done = true;
      }

      this.next = function next() {
        if (done) {
          result ||= new RoaringBitmap32IteratorResult();
          result.value = undefined;
          result.done = true;
          return result;
        }

        while (bufferIndex >= bufferCount) {
          if (reader === null) {
            if (!chunk) {
              chunk = acquireIteratorBuffer(bufferLength);
            }
            trackedBitmap = bitmap;
            snapshotVersion = bitmap._version;
            try {
              reader = createChunkReader(bitmap, chunk, reverse);
              bufferCount = typeof reader.n === "number" ? reader.n : reader.fill();
            } catch (err) {
              cleanup();
              throw err;
            }
            bitmap = null;
          } else {
            if (snapshotVersion !== undefined && trackedBitmap !== null && trackedBitmap._version !== snapshotVersion) {
              cleanup();
              throw new Error("RoaringBitmap32 iterator - bitmap changed while iterating");
            }
            try {
              bufferCount = reader.fill();
            } catch (err) {
              cleanup();
              throw err;
            }
          }
          bufferIndex = 0;
          if (bufferCount <= 0) {
            cleanup();
            result ||= new RoaringBitmap32IteratorResult();
            result.value = undefined;
            result.done = true;
            return result;
          }
        }

        result = result || new RoaringBitmap32IteratorResult();
        result.value = chunk[bufferIndex++];
        result.done = false;
        return result;
      };

      const iteratorReturn = function iteratorReturn(value) {
        result ||= new RoaringBitmap32IteratorResult();
        if (!done) {
          cleanup();
        }
        result.value = value;
        result.done = true;
        return result;
      };

      this.return = iteratorReturn;
    }

    defineProperty(Iterator, "name", {
      value: name,
      configurable: true,
      enumerable: false,
      writable: false,
    });

    Iterator.prototype[Symbol.iterator] = function () {
      return this;
    };

    Iterator.prototype.dispose = function dispose(value) {
      return this.return(value);
    };

    if (_symbolDispose) {
      Iterator.prototype[_symbolDispose] = Iterator.prototype.dispose;
    }

    defineProperty(Iterator, "default", {
      value: Iterator,
      writable: false,
      configurable: false,
      enumerable: true,
    });

    return Iterator;
  }

  const RoaringBitmap32Iterator = defineRoaringBitmap32Iterator(false, "RoaringBitmap32Iterator");
  const RoaringBitmap32ReverseIterator = defineRoaringBitmap32Iterator(true, "RoaringBitmap32ReverseIterator");

  return {
    RoaringBitmap32Iterator,
    RoaringBitmap32ReverseIterator,
  };
}

module.exports = {
  createIteratorClasses,
  normalizeIteratorChunkLength,
};
