/**
 * 100% Pure TypeScript Roaring Bitmap library (`RoaringBitmap32` + `RoaringBitmap64`).
 *
 * - Zero Wasm, zero native dependencies, full `roaring@2.7.0` API & wire-format parity
 * - Strict erasable TypeScript syntax (runs natively in Node 24+, Bun, Deno, and browsers)
 */

import type {
  BitmapChunkState,
  BitmapData,
  BitmapStatistics,
  ContainerData,
  ContainerType,
} from "./types.ts";
import {
  DeserializationFormat,
  FileDeserializationFormat,
  FileSerializationFormat,
  FrozenViewFormat,
  SerializationFormat,
  asBuffer,
  bufferAlignedAlloc,
  bufferAlignedAllocShared,
  bufferAlignedAllocSharedUnsafe,
  bufferAlignedAllocUnsafe,
  ensureBufferAligned,
  isBufferAligned,
} from "./formats.ts";
import type {
  DeserializationFormatValue,
  FileDeserializationFormatValue,
  FileSerializationFormatValue,
  FrozenViewFormatValue,
  SerializationFormatValue,
} from "./formats.ts";
import {
  RoaringBitmap32,
  RoaringBitmap32Iterator,
  RoaringBitmap32ReverseIterator,
  getRoaringUsedMemory,
} from "./bitmap32.ts";
import type {
  RoaringBitmap32Constructor,
  RoaringBitmap32Instance,
} from "./bitmap32.ts";
import type {
  RoaringBitmap32IteratorConstructor,
  RoaringBitmap32IteratorInstance,
} from "./iterators32.ts";
import {
  DeserializationFormat64,
  FileDeserializationFormat64,
  FileSerializationFormat64,
  RoaringBitmap64,
  RoaringBitmap64Iterator,
  RoaringBitmap64ReverseIterator,
  SerializationFormat64,
} from "./bitmap64.ts";
import type {
  Bitmap64Statistics,
  RoaringBitmap64Constructor,
  RoaringBitmap64Instance,
  RoaringBitmap64IteratorConstructor,
  RoaringBitmap64IteratorInstance,
  SerializationFormat64Value,
} from "./bitmap64.ts";

export const CRoaringVersion = "4.5.0";
export const PackageVersion = "0.1.0";

/**
 * No-op async initializer for drop-in compatibility with Wasm-backed Roaring builds.
 * Pure TypeScript mode is always synchronously ready with zero Wasm initialization.
 */
export function init(): Promise<void> {
  return Promise.resolve();
}

export function isInitialized(): boolean {
  return true;
}

function getPackageVersion(): string {
  return PackageVersion;
}

const roaring: Record<string, unknown> = {
  RoaringBitmap32,
  RoaringBitmap64,
  RoaringBitmap64Iterator,
  RoaringBitmap64ReverseIterator,
  SerializationFormat64,
  DeserializationFormat64,
  FileSerializationFormat64,
  FileDeserializationFormat64,
  getRoaringUsedMemory,
  asBuffer,
  init,
  isInitialized,
};

function defineOnAll(name: string, descriptor: PropertyDescriptor): void {
  Object.defineProperty(roaring, name, descriptor);
  Object.defineProperty(RoaringBitmap32, name, descriptor);
  Object.defineProperty(RoaringBitmap32.prototype, name, descriptor);
}

const mirroredValues: Record<string, unknown> = {
  RoaringBitmap32Iterator,
  RoaringBitmap32ReverseIterator,
  SerializationFormat,
  FileSerializationFormat,
  DeserializationFormat,
  FileDeserializationFormat,
  FrozenViewFormat,
  bufferAlignedAlloc,
  bufferAlignedAllocUnsafe,
  bufferAlignedAllocShared,
  bufferAlignedAllocSharedUnsafe,
  isBufferAligned,
  ensureBufferAligned,
};

for (const [key, value] of Object.entries(mirroredValues)) {
  defineOnAll(key, {
    value,
    enumerable: true,
    writable: false,
    configurable: false,
  });
}

defineOnAll("PackageVersion", {
  get: getPackageVersion,
  enumerable: true,
  configurable: false,
});

// CRoaringVersion on module and RoaringBitmap32 static only (matches native roaring@2.7.0)
for (const target of [roaring, RoaringBitmap32]) {
  Object.defineProperty(target, "CRoaringVersion", {
    value: CRoaringVersion,
    enumerable: true,
    writable: false,
    configurable: false,
  });
}

// Static-only additions on RoaringBitmap32
RoaringBitmap32.getRoaringUsedMemory = getRoaringUsedMemory;

// Mirror metadata onto RoaringBitmap64
Object.defineProperty(RoaringBitmap64, "CRoaringVersion", {
  value: CRoaringVersion,
  enumerable: true,
  writable: false,
  configurable: false,
});
for (const target of [RoaringBitmap64, RoaringBitmap64.prototype]) {
  Object.defineProperty(target, "PackageVersion", {
    get: getPackageVersion,
    enumerable: true,
    configurable: false,
  });
}
Object.defineProperty(RoaringBitmap64, "FileSerializationFormat", {
  value: FileSerializationFormat64,
  enumerable: true,
  writable: false,
  configurable: false,
});
Object.defineProperty(RoaringBitmap64, "FileDeserializationFormat", {
  value: FileDeserializationFormat64,
  enumerable: true,
  writable: false,
  configurable: false,
});
RoaringBitmap64.getRoaringUsedMemory = getRoaringUsedMemory;

Object.defineProperty(RoaringBitmap32, "default", {
  value: RoaringBitmap32,
  enumerable: false,
  writable: false,
  configurable: false,
});

Object.defineProperty(RoaringBitmap32, "RoaringBitmap32", {
  value: RoaringBitmap32,
  enumerable: false,
  writable: false,
  configurable: false,
});

Object.defineProperty(roaring, "__esModule", {
  value: true,
  enumerable: false,
  writable: false,
  configurable: true,
});

Object.defineProperty(roaring, "default", {
  value: roaring,
  enumerable: false,
  writable: false,
  configurable: false,
});

export {
  RoaringBitmap32,
  RoaringBitmap32Iterator,
  RoaringBitmap32ReverseIterator,
  RoaringBitmap64,
  RoaringBitmap64Iterator,
  RoaringBitmap64ReverseIterator,
  SerializationFormat,
  FileSerializationFormat,
  DeserializationFormat,
  FileDeserializationFormat,
  FrozenViewFormat,
  SerializationFormat64,
  DeserializationFormat64,
  FileSerializationFormat64,
  FileDeserializationFormat64,
  getRoaringUsedMemory,
  bufferAlignedAlloc,
  bufferAlignedAllocUnsafe,
  bufferAlignedAllocShared,
  bufferAlignedAllocSharedUnsafe,
  isBufferAligned,
  ensureBufferAligned,
  asBuffer,
};

export type {
  BitmapChunkState,
  BitmapData,
  BitmapStatistics,
  Bitmap64Statistics,
  ContainerData,
  ContainerType,
  DeserializationFormatValue,
  FileDeserializationFormatValue,
  FileSerializationFormatValue,
  FrozenViewFormatValue,
  RoaringBitmap32Constructor,
  RoaringBitmap32Instance,
  RoaringBitmap32IteratorConstructor,
  RoaringBitmap32IteratorInstance,
  RoaringBitmap64Constructor,
  RoaringBitmap64Instance,
  RoaringBitmap64IteratorConstructor,
  RoaringBitmap64IteratorInstance,
  SerializationFormat64Value,
  SerializationFormatValue,
};

export default roaring;
