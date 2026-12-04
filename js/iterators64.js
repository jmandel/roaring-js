"use strict";

/**
 * Buffered forward and reverse iterator classes for `RoaringBitmap64`.
 *
 * Mirrors `RoaringBitmap32Iterator` / `RoaringBitmap32ReverseIterator`:
 * - Callable with or without `new`
 * - Reusable 2048-element `BigUint64Array` buffer pool (max 32 buffers)
 * - Single reused `RoaringBitmap64IteratorResult` per iterator instance
 * - Lazy reader initialization on first `next()` and mutation detection on refill/EOF
 * - `[Symbol.iterator]`, `return(value)`, `dispose(value)`, `[Symbol.dispose]`, `.name`, `.default`
 */

const { defineProperty } = Reflect;
const { normalizeIteratorChunkLength } = require("./iterators");

class RoaringBitmap64IteratorResult {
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

function acquireIteratorBuffer64(length) {
  if (length === _iteratorBufferPoolDefaultLen && _iteratorBufferPoolLen) {
    const buf = _iteratorBufferPool[--_iteratorBufferPoolLen];
    _iteratorBufferPool[_iteratorBufferPoolLen] = undefined;
    return buf;
  }
  return new BigUint64Array(length);
}

function releaseIteratorBuffer64(buffer) {
  if (_iteratorBufferPoolLen < _iteratorBufferPoolMax) {
    _iteratorBufferPool[_iteratorBufferPoolLen++] = buffer;
  }
}

/**
 * Creates `{ RoaringBitmap64Iterator, RoaringBitmap64ReverseIterator }`.
 *
 * @param {object} deps
 * @param {() => Function} deps.getRoaringBitmap64 Returns the `RoaringBitmap64` constructor.
 * @param {(bitmap: any, chunk: BigUint64Array, reverse: boolean) => { n?: number, fill: () => number, close?: () => void }} deps.createChunkReader
 *   Creates a stateful chunk reader for `bitmap` writing into `chunk`.
 */
function createIterator64Classes({ getRoaringBitmap64, createChunkReader }) {
  function normalizeIteratorInputs(bitmap, buffer) {
    const RoaringBitmap64 = getRoaringBitmap64();
    let done = false;
    if (bitmap instanceof RoaringBitmap64) {
      done = false;
    } else if (bitmap === undefined || bitmap === null) {
      bitmap = undefined;
      done = true;
    } else {
      throw new TypeError("RoaringBitmap64Iterator constructor expects a RoaringBitmap64 instance");
    }

    let chunk = null;
    let bufferLength = 0;
    let bufferReusable = false;
    if (!done) {
      if (typeof buffer === "number") {
        bufferLength = normalizeIteratorChunkLength(buffer);
        bufferReusable = bufferLength === _iteratorBufferPoolDefaultLen;
      } else if (buffer instanceof BigUint64Array) {
        if (buffer.length === 0) {
          throw new TypeError("RoaringBitmap64Iterator buffer must have a positive length");
        }
        chunk = buffer;
        bufferLength = buffer.length;
        bufferReusable = false;
      } else if (buffer === undefined) {
        bufferLength = _iteratorBufferPoolDefaultLen;
        bufferReusable = true;
      } else {
        throw new TypeError("RoaringBitmap64Iterator buffer must be a number or a BigUint64Array");
      }
    }

    return { bitmap, chunk, bufferLength, bufferReusable, done };
  }

  function defineRoaringBitmap64Iterator(reverse, name) {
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
          releaseIteratorBuffer64(chunk);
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
          result ||= new RoaringBitmap64IteratorResult();
          result.value = undefined;
          result.done = true;
          return result;
        }

        while (bufferIndex >= bufferCount) {
          if (reader === null) {
            if (!chunk) {
              chunk = acquireIteratorBuffer64(bufferLength);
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
              throw new Error("RoaringBitmap64 iterator - bitmap changed while iterating");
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
            result ||= new RoaringBitmap64IteratorResult();
            result.value = undefined;
            result.done = true;
            return result;
          }
        }

        result = result || new RoaringBitmap64IteratorResult();
        result.value = chunk[bufferIndex++];
        result.done = false;
        return result;
      };

      const iteratorReturn = function iteratorReturn(value) {
        result ||= new RoaringBitmap64IteratorResult();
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

  const RoaringBitmap64Iterator = defineRoaringBitmap64Iterator(false, "RoaringBitmap64Iterator");
  const RoaringBitmap64ReverseIterator = defineRoaringBitmap64Iterator(true, "RoaringBitmap64ReverseIterator");

  return {
    RoaringBitmap64Iterator,
    RoaringBitmap64ReverseIterator,
  };
}

module.exports = {
  createIterator64Classes,
};
