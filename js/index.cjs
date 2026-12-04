"use strict";

const { init, isInitialized } = require("./wasm-loader");
const {
  RoaringBitmap32,
  RoaringBitmap32Iterator,
  RoaringBitmap32ReverseIterator,
  getRoaringUsedMemory,
} = require("./bitmap32");
const {
  RoaringBitmap64,
  RoaringBitmap64Iterator,
  RoaringBitmap64ReverseIterator,
  SerializationFormat64,
  DeserializationFormat64,
  FileSerializationFormat64,
  FileDeserializationFormat64,
} = require("./bitmap64");
const {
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
  asBuffer,
} = require("./formats");

const CRoaringVersion = "4.5.0";

let _cachedPackageVersion = null;
function getPackageVersion() {
  if (_cachedPackageVersion === null) {
    try {
      _cachedPackageVersion = require("../package.json").version || "0.0.0";
    } catch {
      _cachedPackageVersion = "0.0.0";
    }
  }
  return _cachedPackageVersion;
}

const roaring = {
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

function defineOnAll(name, descriptor) {
  Object.defineProperty(roaring, name, descriptor);
  Object.defineProperty(RoaringBitmap32, name, descriptor);
  Object.defineProperty(RoaringBitmap32.prototype, name, descriptor);
}

const mirroredValues = {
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

// ESM interop flags & hidden self-reference on module exports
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

module.exports = roaring;
