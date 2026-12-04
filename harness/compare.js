"use strict";

/**
 * Deep differential comparison utilities for RoaringBitmap32 reference vs candidate.
 */

const { BOUNDARY_VALUES, UINT32_MAX, UINT32_SPAN } = require("./generators");

function formatHexSlice(buf, offset, radius = 8) {
  const start = Math.max(0, offset - radius);
  const end = Math.min(buf.length, offset + radius);
  const parts = [];
  for (let i = start; i < end; i++) {
    const hex = buf[i].toString(16).padStart(2, "0");
    parts.push(i === offset ? `[${hex}]` : hex);
  }
  return `offset ${start}..${end}: ${parts.join(" ")}`;
}

function isBinaryView(v) {
  return Buffer.isBuffer(v) || v instanceof Uint8Array;
}

/**
 * Deeply compares two values and returns null if equal, or a descriptive diff string.
 */
function diffValues(refVal, candVal, label = "value", opts = {}) {
  // Handle exact equality including NaN === NaN
  if (Object.is(refVal, candVal)) return null;
  // Treat +0 and -0 as equal for numeric results
  if (typeof refVal === "number" && typeof candVal === "number" && refVal === 0 && candVal === 0) {
    return null;
  }

  // Float tolerance (for jaccardIndex if ever tiny ULP diff? Native uses IEEE 754 double, so exact by default)
  if (typeof refVal === "number" && typeof candVal === "number") {
    if (opts.floatEpsilon && Math.abs(refVal - candVal) <= opts.floatEpsilon) {
      return null;
    }
    return `${label}: ref=${refVal} vs cand=${candVal}`;
  }

  if (refVal === null || candVal === null || typeof refVal !== "object" || typeof candVal !== "object") {
    return `${label}: ref=${formatShort(refVal)} vs cand=${formatShort(candVal)}`;
  }

  // Uint32Array
  if (refVal instanceof Uint32Array || candVal instanceof Uint32Array) {
    if (!(refVal instanceof Uint32Array) || !(candVal instanceof Uint32Array)) {
      return `${label}: type mismatch ref=${refVal.constructor?.name} vs cand=${candVal.constructor?.name}`;
    }
    if (refVal.length !== candVal.length) {
      return `${label}: Uint32Array length ref=${refVal.length} vs cand=${candVal.length}`;
    }
    for (let i = 0; i < refVal.length; i++) {
      if (refVal[i] !== candVal[i]) {
        return `${label}[${i}]: ref=${refVal[i]} vs cand=${candVal[i]} (len=${refVal.length})`;
      }
    }
    return null;
  }

  // Buffer / Uint8Array byte-for-byte comparison
  if (isBinaryView(refVal) || isBinaryView(candVal)) {
    if (!isBinaryView(refVal) || !isBinaryView(candVal)) {
      return `${label}: type mismatch ref=${refVal.constructor?.name} vs cand=${candVal.constructor?.name}`;
    }
    if (refVal.length !== candVal.length) {
      return `${label}: byte length ref=${refVal.length} vs cand=${candVal.length}`;
    }
    for (let i = 0; i < refVal.length; i++) {
      if (refVal[i] !== candVal[i]) {
        return (
          `${label}: byte mismatch at offset ${i} (len=${refVal.length})\n` +
          `  ref : ${formatHexSlice(refVal, i)}\n` +
          `  cand: ${formatHexSlice(candVal, i)}`
        );
      }
    }
    return null;
  }

  // Plain Arrays
  if (Array.isArray(refVal) || Array.isArray(candVal)) {
    if (!Array.isArray(refVal) || !Array.isArray(candVal)) {
      return `${label}: array mismatch ref=${refVal.constructor?.name} vs cand=${candVal.constructor?.name}`;
    }
    if (refVal.length !== candVal.length) {
      return `${label}: Array length ref=${refVal.length} vs cand=${candVal.length}`;
    }
    for (let i = 0; i < refVal.length; i++) {
      const d = diffValues(refVal[i], candVal[i], `${label}[${i}]`, opts);
      if (d) return d;
    }
    return null;
  }

  // Set
  if (refVal instanceof Set || candVal instanceof Set) {
    if (!(refVal instanceof Set) || !(candVal instanceof Set)) {
      return `${label}: Set mismatch ref=${refVal.constructor?.name} vs cand=${candVal.constructor?.name}`;
    }
    if (refVal.size !== candVal.size) {
      return `${label}: Set size ref=${refVal.size} vs cand=${candVal.size}`;
    }
    const rArr = Array.from(refVal);
    const cArr = Array.from(candVal);
    for (let i = 0; i < rArr.length; i++) {
      const d = diffValues(rArr[i], cArr[i], `${label}.Set[${i}]`, opts);
      if (d) return d;
    }
    return null;
  }

  // Plain objects (e.g., statistics())
  const refKeys = Object.keys(refVal).sort();
  const candKeys = Object.keys(candVal).sort();
  const keyDiff = diffValues(refKeys, candKeys, `${label}.keys`);
  if (keyDiff) return keyDiff;
  for (const k of refKeys) {
    const d = diffValues(refVal[k], candVal[k], `${label}.${k}`, opts);
    if (d) return d;
  }
  return null;
}

function formatShort(v) {
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "bigint") return `${v}n`;
  if (typeof v === "symbol") return v.toString();
  if (v === null || v === undefined || typeof v !== "object") return String(v);
  if (v instanceof Uint32Array) return `Uint32Array(${v.length})[${Array.from(v.slice(0, 8)).join(",")}${v.length > 8 ? ",..." : ""}]`;
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return `${v.constructor.name}(${v.length})`;
  if (Array.isArray(v)) return `[${v.slice(0, 8).map(formatShort).join(",")}${v.length > 8 ? ",..." : ""}]`;
  try {
    return JSON.stringify(v);
  } catch {
    return Object.prototype.toString.call(v);
  }
}

/**
 * Executes refFn() and candFn(), verifying both either throw or both return equal values.
 * Returns { ok, diff, refRes, candRes, threw }.
 */
function compareCall(refFn, candFn, label, opts = {}) {
  let refThrew = false;
  let refErr = null;
  let refVal;
  try {
    refVal = refFn();
  } catch (e) {
    refThrew = true;
    refErr = e;
  }

  let candThrew = false;
  let candErr = null;
  let candVal;
  try {
    candVal = candFn();
  } catch (e) {
    candThrew = true;
    candErr = e;
  }

  if (refThrew !== candThrew) {
    const detail = refThrew
      ? `${label}: ref THREW (${refErr?.constructor?.name}: ${refErr?.message}) but cand RETURNED ${formatShort(candVal)}`
      : `${label}: ref RETURNED ${formatShort(refVal)} but cand THREW (${candErr?.constructor?.name}: ${candErr?.message})`;
    return { ok: false, diff: detail, refVal, candVal, refErr, candErr, threw: refThrew || candThrew };
  }

  if (refThrew && candThrew) {
    if (opts.checkErrorType && refErr?.constructor?.name !== candErr?.constructor?.name) {
      return {
        ok: false,
        diff: `${label}: error type mismatch ref=${refErr?.constructor?.name} ("${refErr?.message}") vs cand=${candErr?.constructor?.name} ("${candErr?.message}")`,
        refErr,
        candErr,
        threw: true,
      };
    }
    return { ok: true, diff: null, refErr, candErr, threw: true };
  }

  if (opts.customCompare) {
    const diff = opts.customCompare(refVal, candVal, label);
    return { ok: !diff, diff, refVal, candVal, threw: false };
  }

  const diff = diffValues(refVal, candVal, label, opts);
  return { ok: !diff, diff, refVal, candVal, threw: false };
}

/**
 * Compares statistics() objects, respecting relaxedStats option.
 */
function diffStatistics(refStats, candStats, label, relaxedStats = false) {
  // Always check internal invariants on candidate
  if (
    candStats.arrayContainers + candStats.runContainers + candStats.bitsetContainers !== candStats.containers
  ) {
    return `${label}: candidate container count invariant broken: ${JSON.stringify(candStats)}`;
  }
  // Note: for a full 2^32 bitmap, CRoaring's uint32 valuesIn* sum wraps to 0 while size is 2^32
  const sumVals =
    candStats.valuesInArrayContainers + candStats.valuesInRunContainers + candStats.valuesInBitsetContainers;
  if (sumVals !== candStats.size && !(candStats.size === UINT32_SPAN && sumVals === 0)) {
    return `${label}: candidate values sum invariant broken: ${JSON.stringify(candStats)}`;
  }

  if (relaxedStats) {
    for (const k of ["size", "minValue", "maxValue", "isFrozen", "containers"]) {
      const d = diffValues(refStats[k], candStats[k], `${label}.${k}`);
      if (d) return d;
    }
    return null;
  }

  return diffValues(refStats, candStats, label);
}

/**
 * Determines which serialization formats to compare based on opts.formats ("all" | "portable").
 */
function getEnabledFormats(formatsMode = "all") {
  if (formatsMode === "portable") {
    return {
      portable: true,
      croaring: false,
      unsafe_frozen_croaring: false,
      unsafe_frozen_portable: false,
      uint32_array: false,
      text: false,
    };
  }
  return {
    portable: true,
    croaring: true,
    unsafe_frozen_croaring: true,
    unsafe_frozen_portable: true,
    uint32_array: true,
    text: true,
  };
}

/**
 * Comprehensive differential state + query + serialization verification of two bitmaps.
 * Returns null if all checks pass, or the first mismatch message string.
 */
function compareBitmaps(refBmp, candBmp, label = "bitmap", opts = {}) {
  const {
    formats = "all",
    relaxedStats = false,
    rng = null,
    fullDumpLimit = 200000,
    querySamples = 12,
    checkSerialization = true,
  } = opts;

  const enabled = getEnabledFormats(formats);

  // 1. Core properties
  for (const prop of ["size", "isEmpty", "isFrozen"]) {
    const d = diffValues(refBmp[prop], candBmp[prop], `${label}.${prop}`);
    if (d) return d;
  }

  // 2. minimum / maximum
  let d = diffValues(refBmp.minimum(), candBmp.minimum(), `${label}.minimum()`);
  if (d) return d;
  d = diffValues(refBmp.maximum(), candBmp.maximum(), `${label}.maximum()`);
  if (d) return d;

  // 3. statistics()
  const rStats = refBmp.statistics();
  const cStats = candBmp.statistics();
  d = diffStatistics(rStats, cStats, `${label}.statistics()`, relaxedStats);
  if (d) return d;

  // 4. Full content comparison via toUint32Array & toArray (for reasonable sizes)
  const size = refBmp.size;
  if (size <= fullDumpLimit) {
    const rU32 = refBmp.toUint32Array();
    const cU32 = candBmp.toUint32Array();
    d = diffValues(rU32, cU32, `${label}.toUint32Array()`);
    if (d) return d;

    if (size <= 25000) {
      d = diffValues(refBmp.toArray(), candBmp.toArray(), `${label}.toArray()`);
      if (d) return d;
    }
  }

  // 5. Serialization byte-for-byte comparison
  if (checkSerialization) {
    if (enabled.portable) {
      d = diffValues(
        refBmp.getSerializationSizeInBytes(true),
        candBmp.getSerializationSizeInBytes(true),
        `${label}.getSerializationSizeInBytes(true)`,
      );
      if (d) return d;
      const rSer = refBmp.serialize(true);
      const cSer = candBmp.serialize(true);
      d = diffValues(rSer, cSer, `${label}.serialize(true) [portable]`);
      if (d) return d;
    }
    if (enabled.croaring) {
      d = diffValues(
        refBmp.getSerializationSizeInBytes(false),
        candBmp.getSerializationSizeInBytes(false),
        `${label}.getSerializationSizeInBytes(false)`,
      );
      if (d) return d;
      const rSer = refBmp.serialize(false);
      const cSer = candBmp.serialize(false);
      d = diffValues(rSer, cSer, `${label}.serialize(false) [croaring]`);
      if (d) return d;
    }
  }

  // 6. Query probes: has, includes, rank, select, at, indexOf, lastIndexOf
  const probeVals = [0, 1, 65535, 65536, 16777216, 2147483648, UINT32_MAX];
  if (size > 0) {
    const min = refBmp.minimum();
    const max = refBmp.maximum();
    probeVals.push(min, max);
    if (min > 0) probeVals.push(min - 1);
    if (min < UINT32_MAX) probeVals.push(min + 1);
    if (max > 0) probeVals.push(max - 1);
    if (max < UINT32_MAX) probeVals.push(max + 1);
    const midVal = refBmp.select(Math.floor(size / 2));
    if (midVal !== undefined) probeVals.push(midVal);
  }
  if (rng) {
    for (let i = 0; i < querySamples; i++) {
      if (size > 0 && rng.chance(0.5)) {
        const idx = rng.int(0, size - 1);
        const v = refBmp.select(idx);
        if (v !== undefined) probeVals.push(v);
      } else {
        probeVals.push(rng.chance(0.4) ? rng.pick(BOUNDARY_VALUES) : rng.nextU32());
      }
    }
  }

  for (const v of probeVals) {
    d = diffValues(refBmp.has(v), candBmp.has(v), `${label}.has(${v})`);
    if (d) return d;
    d = diffValues(refBmp.rank(v), candBmp.rank(v), `${label}.rank(${v})`);
    if (d) return d;
    d = diffValues(refBmp.indexOf(v), candBmp.indexOf(v), `${label}.indexOf(${v})`);
    if (d) return d;
    d = diffValues(refBmp.lastIndexOf(v), candBmp.lastIndexOf(v), `${label}.lastIndexOf(${v})`);
    if (d) return d;
  }

  // select & at probes
  const idxProbes = [0, 1, size > 0 ? size - 1 : 0, size, -1];
  if (size > 2) {
    idxProbes.push(Math.floor(size / 2));
    idxProbes.push(-Math.floor(size / 2));
    idxProbes.push(-size);
    idxProbes.push(-size - 1);
  }
  if (rng && size > 0) {
    for (let i = 0; i < 4; i++) {
      idxProbes.push(rng.int(0, size - 1));
    }
  }
  for (const idx of idxProbes) {
    if (idx >= 0) {
      d = diffValues(refBmp.select(idx), candBmp.select(idx), `${label}.select(${idx})`);
      if (d) return d;
    }
    d = diffValues(refBmp.at(idx), candBmp.at(idx), `${label}.at(${idx})`);
    if (d) return d;
  }

  // indexOf / lastIndexOf with fromIndex
  if (size > 0) {
    const sampleVal = refBmp.select(Math.floor(size / 2));
    const fromIndices = [0, Math.floor(size / 2), Math.floor(size / 2) + 1, -1, -size];
    for (const fi of fromIndices) {
      d = diffValues(
        refBmp.indexOf(sampleVal, fi),
        candBmp.indexOf(sampleVal, fi),
        `${label}.indexOf(${sampleVal}, ${fi})`,
      );
      if (d) return d;
      d = diffValues(
        refBmp.lastIndexOf(sampleVal, fi),
        candBmp.lastIndexOf(sampleVal, fi),
        `${label}.lastIndexOf(${sampleVal}, ${fi})`,
      );
      if (d) return d;
    }
  }

  // Range queries: hasRange, intersectsWithRange, rangeCardinality
  const rangePairs = [
    [0, 0],
    [0, 10],
    [0, UINT32_SPAN],
    [UINT32_MAX - 10, UINT32_SPAN],
  ];
  if (size > 0) {
    const min = refBmp.minimum();
    const max = refBmp.maximum();
    rangePairs.push([min, Math.min(UINT32_SPAN, min + 1)]);
    rangePairs.push([min, Math.min(UINT32_SPAN, min + 100)]);
    rangePairs.push([max, Math.min(UINT32_SPAN, max + 1)]);
    rangePairs.push([min, Math.min(UINT32_SPAN, max + 1)]);
  }
  if (rng) {
    for (let i = 0; i < 4; i++) {
      const a = rng.chance(0.5) && size > 0 ? refBmp.select(rng.int(0, size - 1)) : rng.nextU32();
      const b = Math.min(UINT32_SPAN, a + rng.int(0, 70000));
      rangePairs.push([a, b]);
    }
  }
  for (const [s, e] of rangePairs) {
    d = diffValues(refBmp.hasRange(s, e), candBmp.hasRange(s, e), `${label}.hasRange(${s}, ${e})`);
    if (d) return d;
    d = diffValues(
      refBmp.intersectsWithRange(s, e),
      candBmp.intersectsWithRange(s, e),
      `${label}.intersectsWithRange(${s}, ${e})`,
    );
    if (d) return d;
    d = diffValues(
      refBmp.rangeCardinality(s, e),
      candBmp.rangeCardinality(s, e),
      `${label}.rangeCardinality(${s}, ${e})`,
    );
    if (d) return d;
  }

  // rangeUint32Array pagination probes
  const pageProbes = [
    [0, 0],
    [0, 10],
    [size > 1 ? Math.floor(size / 2) : 0, 16],
    [size > 5 ? size - 5 : 0, 10],
    [size + 1, 5],
  ];
  for (const [off, lim] of pageProbes) {
    d = diffValues(
      refBmp.rangeUint32Array(off, lim),
      candBmp.rangeUint32Array(off, lim),
      `${label}.rangeUint32Array(${off}, ${lim})`,
    );
    if (d) return d;
  }

  return null;
}

/**
 * Compares all pairwise binary relation & cardinality queries between (refA, refB) and (candA, candB).
 */
function comparePairwise(refA, refB, candA, candB, label = "pair") {
  const methods = [
    "isEqual",
    "isSubset",
    "isStrictSubset",
    "isSuperset",
    "isStrictSuperset",
    "intersects",
    "andCardinality",
    "orCardinality",
    "xorCardinality",
    "andNotCardinality",
    "jaccardIndex",
  ];
  for (const m of methods) {
    const d = diffValues(refA[m](refB), candA[m](candB), `${label}.${m}()`);
    if (d) return d;
  }
  return null;
}

module.exports = {
  diffValues,
  diffStatistics,
  compareCall,
  compareBitmaps,
  comparePairwise,
  getEnabledFormats,
  formatShort,
};
