'use strict';

const path = require('path');
const { pathToFileURL } = require('url');
const { spawnSync } = require('child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..');

function resolveTargetSpec(spec) {
  if (!spec || spec === 'native') {
    const resolvedPath = require.resolve('roaring', { paths: [PROJECT_ROOT] });
    return { label: 'native', spec: 'native', resolvedPath };
  }
  const abs = path.isAbsolute(spec) ? spec : path.resolve(process.cwd(), spec);
  let resolvedPath;
  try {
    resolvedPath = require.resolve(abs);
  } catch {
    resolvedPath = abs;
  }
  const label = path.basename(spec) || spec;
  return { label, spec, resolvedPath };
}

async function importModule(resolvedPath) {
  try {
    return require(resolvedPath);
  } catch (err) {
    if (err && (err.code === 'ERR_REQUIRE_ESM' || err.code === 'ERR_REQUIRE_ASYNC_MODULE')) {
      const mod = await import(pathToFileURL(resolvedPath).href);
      return mod.default && mod.default.RoaringBitmap32 ? mod.default : mod;
    }
    throw err;
  }
}

function probeCapabilities(mod, RoaringBitmap32) {
  const caps = {
    croaring: false,
    frozenViewPortable: false,
    frozenViewCroaring: false,
    usedMemory: typeof mod.getRoaringUsedMemory === 'function',
    instancesCount: typeof RoaringBitmap32.getInstancesCount === 'function',
  };

  const sample = new RoaringBitmap32([1, 2, 3, 100000]);

  try {
    const buf = sample.serialize('croaring');
    const back = RoaringBitmap32.deserialize(buf, 'croaring');
    if (back && back.size === 4) caps.croaring = true;
  } catch {
    caps.croaring = false;
  }

  if (typeof RoaringBitmap32.unsafeFrozenView === 'function') {
    try {
      const pBuf = sample.serialize('portable');
      const v = RoaringBitmap32.unsafeFrozenView(pBuf, 'unsafe_frozen_portable');
      if (v && v.size === 4) caps.frozenViewPortable = true;
    } catch {
      caps.frozenViewPortable = false;
    }

    try {
      const fBuf = sample.serialize('unsafe_frozen_croaring');
      const aligned = typeof mod.ensureBufferAligned === 'function' ? mod.ensureBufferAligned(fBuf) : fBuf;
      const v = RoaringBitmap32.unsafeFrozenView(aligned, 'unsafe_frozen_croaring');
      if (v && v.size === 4) caps.frozenViewCroaring = true;
    } catch {
      caps.frozenViewCroaring = false;
    }
  }

  return caps;
}

async function loadTarget(spec = 'native') {
  const info = resolveTargetSpec(spec);
  const mod = await importModule(info.resolvedPath);
  const RoaringBitmap32 = mod.RoaringBitmap32 || (mod.default && mod.default.RoaringBitmap32);
  if (!RoaringBitmap32) {
    throw new Error(`Target "${spec}" (${info.resolvedPath}) does not export RoaringBitmap32`);
  }

  const capabilities = probeCapabilities(mod, RoaringBitmap32);
  const version = mod.PackageVersion || RoaringBitmap32.PackageVersion || null;
  const croaringVersion = mod.CRoaringVersion || RoaringBitmap32.CRoaringVersion || null;

  return {
    label: info.label,
    spec: info.spec,
    resolvedPath: info.resolvedPath,
    version,
    croaringVersion,
    RoaringBitmap32,
    getRoaringUsedMemory: typeof mod.getRoaringUsedMemory === 'function' ? mod.getRoaringUsedMemory : null,
    ensureBufferAligned: typeof mod.ensureBufferAligned === 'function' ? mod.ensureBufferAligned : null,
    capabilities,
    mod,
  };
}

function measureColdLoad(spec = 'native', runs = 20) {
  const { resolvedPath } = resolveTargetSpec(spec);
  const script = `
    const { pathToFileURL } = require('url');
    (async () => {
      const t0 = process.hrtime.bigint();
      let mod;
      try {
        mod = require(${JSON.stringify(resolvedPath)});
      } catch (err) {
        if (err && (err.code === 'ERR_REQUIRE_ESM' || err.code === 'ERR_REQUIRE_ASYNC_MODULE')) {
          mod = await import(pathToFileURL(${JSON.stringify(resolvedPath)}).href);
        } else {
          throw err;
        }
      }
      const RB = mod.RoaringBitmap32 || (mod.default && mod.default.RoaringBitmap32);
      const bm = new RB([1, 2, 3]);
      if (bm.size !== 3) process.exit(2);
      const t1 = process.hrtime.bigint();
      process.stdout.write(String(t1 - t0));
    })().catch((e) => { console.error(e); process.exit(1); });
  `;

  const samplesNs = [];
  for (let i = 0; i < runs; i++) {
    const res = spawnSync(process.execPath, ['-e', script], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (res.status !== 0) {
      throw new Error(`Cold load child failed (status ${res.status}): ${res.stderr}`);
    }
    samplesNs.push(Number(res.stdout.trim()));
  }
  return samplesNs;
}

module.exports = {
  resolveTargetSpec,
  loadTarget,
  measureColdLoad,
};
