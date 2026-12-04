/**
 * Exact native-parity `RoaringBitmap32Iterator` and `RoaringBitmap32ReverseIterator` factory.
 *
 * Matches `roaring@2.7.0`'s iterator semantics:
 * - Callable with or without `new`
 * - Reusable 2048-element `Uint32Array` buffer pool (max 32 buffers)
 * - Identical argument validation and error types/messages
 * - Single reused `RoaringBitmap32IteratorResult` per iterator instance
 * - Lazy reader initialization on first `next()` and mutation detection on refill/EOF
 * - `[Symbol.iterator]`, `return(value)`, `dispose(value)`, `[Symbol.dispose]`, `.name`, `.default`
 */

const { defineProperty } = Reflect;

export interface IteratorChunkReader32 {
  n?: number;
  fill(): number;
  close?(): void;
}

export interface RoaringBitmap32Like {
  readonly _version: number;
}

export interface RoaringBitmap32IteratorResultObj {
  value: number | undefined;
  done: boolean;
}

export interface RoaringBitmap32IteratorInstance
  extends IterableIterator<number> {
  next(): IteratorResult<number, undefined>;
  return(value?: unknown): IteratorResult<number, unknown>;
  dispose(value?: unknown): IteratorResult<number, unknown>;
  [Symbol.iterator](): RoaringBitmap32IteratorInstance;
}

export interface RoaringBitmap32IteratorConstructor {
  new (
    bitmap?: RoaringBitmap32Like | null,
    buffer?: number | Uint32Array,
  ): RoaringBitmap32IteratorInstance;
  (
    bitmap?: RoaringBitmap32Like | null,
    buffer?: number | Uint32Array,
  ): RoaringBitmap32IteratorInstance;
  readonly prototype: RoaringBitmap32IteratorInstance;
  readonly default: RoaringBitmap32IteratorConstructor;
}

class RoaringBitmap32IteratorResult implements RoaringBitmap32IteratorResultObj {
  value: number | undefined;
  done: boolean;

  constructor() {
    this.value = undefined;
    this.done = true;
  }
}

const _iteratorBufferPoolMax = 32;
const _iteratorBufferPoolDefaultLen = 2048;
const _iteratorBufferPool: Array<Uint32Array | undefined> = new Array(_iteratorBufferPoolMax);
let _iteratorBufferPoolLen = 0;
const _symbolDispose: symbol | undefined = (Symbol as unknown as { dispose?: symbol }).dispose;

export function normalizeIteratorChunkLength(length: number): number {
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

function acquireIteratorBuffer(length: number): Uint32Array {
  if (length === _iteratorBufferPoolDefaultLen && _iteratorBufferPoolLen > 0) {
    const buf = _iteratorBufferPool[--_iteratorBufferPoolLen]!;
    _iteratorBufferPool[_iteratorBufferPoolLen] = undefined;
    return buf;
  }
  return new Uint32Array(length);
}

function releaseIteratorBuffer(buffer: Uint32Array): void {
  if (_iteratorBufferPoolLen < _iteratorBufferPoolMax) {
    _iteratorBufferPool[_iteratorBufferPoolLen++] = buffer;
  }
}

export interface CreateIterator32Deps<TBitmap extends RoaringBitmap32Like> {
  getRoaringBitmap32: () => { prototype: unknown };
  createChunkReader: (
    bitmap: TBitmap,
    chunk: Uint32Array,
    reverse: boolean,
  ) => IteratorChunkReader32;
}

export function createIterator32Classes<TBitmap extends RoaringBitmap32Like>(
  deps: CreateIterator32Deps<TBitmap>,
): {
  RoaringBitmap32Iterator: RoaringBitmap32IteratorConstructor;
  RoaringBitmap32ReverseIterator: RoaringBitmap32IteratorConstructor;
} {
  const { getRoaringBitmap32, createChunkReader } = deps;

  function normalizeIteratorInputs(
    bitmap: unknown,
    buffer: unknown,
  ): {
    bitmap: TBitmap | null;
    chunk: Uint32Array | null;
    bufferLength: number;
    bufferReusable: boolean;
    done: boolean;
  } {
    const RoaringBitmap32Ctor = getRoaringBitmap32() as unknown as new (...args: never[]) => unknown;
    let done = false;
    let resolvedBitmap: TBitmap | null = null;
    if (bitmap instanceof RoaringBitmap32Ctor) {
      resolvedBitmap = bitmap as TBitmap;
      done = false;
    } else if (bitmap === undefined || bitmap === null) {
      resolvedBitmap = null;
      done = true;
    } else {
      throw new TypeError("RoaringBitmap32Iterator constructor expects a RoaringBitmap32 instance");
    }

    let chunk: Uint32Array | null = null;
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

    return { bitmap: resolvedBitmap, chunk, bufferLength, bufferReusable, done };
  }

  function defineRoaringBitmap32Iterator(
    reverse: boolean,
    name: string,
  ): RoaringBitmap32IteratorConstructor {
    function Iterator(
      this: RoaringBitmap32IteratorInstance,
      bitmapArg?: unknown,
      bufferArg: unknown = _iteratorBufferPoolDefaultLen,
    ): RoaringBitmap32IteratorInstance {
      if (!new.target) {
        return new (Iterator as unknown as RoaringBitmap32IteratorConstructor)(
          bitmapArg as RoaringBitmap32Like | null | undefined,
          bufferArg as number | Uint32Array | undefined,
        );
      }

      let result: RoaringBitmap32IteratorResult | null = null;
      let reader: IteratorChunkReader32 | null = null;
      let chunk: Uint32Array | null = null;
      let bufferReusable = false;
      let bufferLength = 0;
      let bufferIndex = 0;
      let bufferCount = 0;
      let done = false;
      let trackedBitmap: TBitmap | null = null;
      let snapshotVersion: number | undefined = undefined;

      const init = normalizeIteratorInputs(bitmapArg, bufferArg);
      let pendingBitmap: TBitmap | null = init.bitmap;
      chunk = init.chunk;
      bufferLength = init.bufferLength;
      bufferReusable = init.bufferReusable;
      done = init.done;

      function cleanup(): void {
        if (reader !== null) {
          if (typeof reader.close === "function") {
            reader.close();
          }
          reader = null;
        }
        if (bufferReusable && chunk !== null) {
          releaseIteratorBuffer(chunk);
        }
        pendingBitmap = null;
        trackedBitmap = null;
        snapshotVersion = undefined;
        chunk = null;
        bufferReusable = false;
        done = true;
      }

      this.next = function next(): IteratorResult<number, undefined> {
        if (done) {
          result ||= new RoaringBitmap32IteratorResult();
          result.value = undefined;
          result.done = true;
          return result as IteratorResult<number, undefined>;
        }

        while (bufferIndex >= bufferCount) {
          if (reader === null) {
            if (chunk === null) {
              chunk = acquireIteratorBuffer(bufferLength);
            }
            trackedBitmap = pendingBitmap;
            snapshotVersion = pendingBitmap !== null ? pendingBitmap._version : undefined;
            try {
              reader = createChunkReader(pendingBitmap!, chunk, reverse);
              bufferCount = typeof reader.n === "number" ? reader.n : reader.fill();
            } catch (err) {
              cleanup();
              throw err;
            }
            pendingBitmap = null;
          } else {
            if (
              snapshotVersion !== undefined &&
              trackedBitmap !== null &&
              trackedBitmap._version !== snapshotVersion
            ) {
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
            return result as IteratorResult<number, undefined>;
          }
        }

        result = result || new RoaringBitmap32IteratorResult();
        result.value = chunk![bufferIndex++];
        result.done = false;
        return result as IteratorResult<number, undefined>;
      };

      const iteratorReturn = function iteratorReturn(
        value?: unknown,
      ): IteratorResult<number, unknown> {
        result ||= new RoaringBitmap32IteratorResult();
        if (!done) {
          cleanup();
        }
        (result as unknown as { value: unknown; done: boolean }).value = value;
        result.done = true;
        return result as unknown as IteratorResult<number, unknown>;
      };

      this.return = iteratorReturn;
      return this;
    }

    defineProperty(Iterator, "name", {
      value: name,
      configurable: true,
      enumerable: false,
      writable: false,
    });

    const proto = Iterator.prototype as unknown as Record<PropertyKey, unknown>;

    proto[Symbol.iterator] = function (this: RoaringBitmap32IteratorInstance) {
      return this;
    };

    proto.dispose = function dispose(
      this: RoaringBitmap32IteratorInstance,
      value?: unknown,
    ): IteratorResult<number, unknown> {
      return this.return(value);
    };

    if (_symbolDispose !== undefined) {
      proto[_symbolDispose] = proto.dispose;
    }

    defineProperty(Iterator, "default", {
      value: Iterator,
      writable: false,
      configurable: false,
      enumerable: true,
    });

    return Iterator as unknown as RoaringBitmap32IteratorConstructor;
  }

  const RoaringBitmap32Iterator = defineRoaringBitmap32Iterator(false, "RoaringBitmap32Iterator");
  const RoaringBitmap32ReverseIterator = defineRoaringBitmap32Iterator(
    true,
    "RoaringBitmap32ReverseIterator",
  );

  return {
    RoaringBitmap32Iterator,
    RoaringBitmap32ReverseIterator,
  };
}
