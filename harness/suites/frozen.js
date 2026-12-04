"use strict";

/**
 * Frozen views & buffer alignment differential suite.
 * Tests unsafeFrozenView("unsafe_frozen_croaring" & "unsafe_frozen_portable"),
 * full read query surface on frozen views, immutability, set ops using frozen views,
 * and bufferAlignedAlloc* / isBufferAligned / ensureBufferAligned.
 */

const { getStandardArchetypes, applySpec } = require("../generators");
const { getEnabledFormats } = require("../compare");
const { PRNG } = require("../prng");

function runFrozenSuite(ctx) {
  const RefRB = ctx.ref.RoaringBitmap32;
  const CandRB = ctx.cand.RoaringBitmap32;
  const enabled = getEnabledFormats(ctx.opts.formats);

  if (!enabled.unsafe_frozen_croaring && !enabled.unsafe_frozen_portable) {
    ctx.skip("frozen_suite", `disabled by --formats ${ctx.opts.formats}`);
    return;
  }

  const rng = new PRNG("frozen-suite");
  const archetypes = getStandardArchetypes();

  // 1. Buffer alignment helpers
  ctx.test("buffer_alignment_helpers", () => {
    for (const alignment of [16, 32, 64]) {
      const rAlloc = ctx.ref.bufferAlignedAlloc(128, alignment);
      const cAlloc = ctx.cand.bufferAlignedAlloc(128, alignment);
      ctx.checkEqual(`bufferAlignedAlloc(128,${alignment}).length`, rAlloc.length, cAlloc.length);
      ctx.checkEqual(`bufferAlignedAlloc(128,${alignment}) zeroed`, rAlloc, cAlloc);
      ctx.checkEqual(
        `isBufferAligned(alloc,${alignment})`,
        ctx.ref.isBufferAligned(rAlloc, alignment),
        ctx.cand.isBufferAligned(cAlloc, alignment),
      );

      const rUnsafe = ctx.ref.bufferAlignedAllocUnsafe(64, alignment);
      const cUnsafe = ctx.cand.bufferAlignedAllocUnsafe(64, alignment);
      ctx.checkEqual(`bufferAlignedAllocUnsafe(64,${alignment}).length`, rUnsafe.length, cUnsafe.length);
      ctx.checkEqual(
        `isBufferAligned(unsafe,${alignment})`,
        ctx.ref.isBufferAligned(rUnsafe, alignment),
        ctx.cand.isBufferAligned(cUnsafe, alignment),
      );

      const rShared = ctx.ref.bufferAlignedAllocShared(64, alignment);
      const cShared = ctx.cand.bufferAlignedAllocShared(64, alignment);
      ctx.checkEqual(`bufferAlignedAllocShared(64,${alignment}).length`, rShared.length, cShared.length);
      ctx.checkEqual(`bufferAlignedAllocShared(64,${alignment}) zeroed`, rShared, cShared);
      ctx.checkEqual(
        `isBufferAligned(shared,${alignment})`,
        ctx.ref.isBufferAligned(rShared, alignment),
        ctx.cand.isBufferAligned(cShared, alignment),
      );
      ctx.checkEqual(
        `shared backed by SharedArrayBuffer`,
        rShared.buffer instanceof SharedArrayBuffer,
        cShared.buffer instanceof SharedArrayBuffer,
      );
    }

    // ensureBufferAligned preserves content and aligns
    const raw = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const rEnsured = ctx.ref.ensureBufferAligned(raw, 32);
    const cEnsured = ctx.cand.ensureBufferAligned(raw, 32);
    ctx.checkEqual("ensureBufferAligned bytes", rEnsured, cEnsured);
    ctx.checkEqual("ensureBufferAligned isAligned", ctx.ref.isBufferAligned(rEnsured, 32), ctx.cand.isBufferAligned(cEnsured, 32));
  });

  // 2. unsafeFrozenView across all container archetypes and both frozen formats
  const frozenModes = [
    { name: "unsafe_frozen_croaring", serFormat: "unsafe_frozen_croaring", viewFormat: "unsafe_frozen_croaring", enabled: enabled.unsafe_frozen_croaring },
    { name: "unsafe_frozen_portable", serFormat: "portable", viewFormat: "unsafe_frozen_portable", enabled: enabled.unsafe_frozen_portable },
  ];

  for (const mode of frozenModes) {
    if (!mode.enabled) continue;

    for (const spec of archetypes) {
      ctx.test(`unsafeFrozenView:${mode.name}:${spec.name}`, () => {
        const rOrig = applySpec(RefRB, spec);
        const cOrig = applySpec(CandRB, spec);

        const rBuf = rOrig.serialize(mode.serFormat);
        const cBuf = cOrig.serialize(mode.serFormat);
        ctx.checkEqual(`${mode.name}.serialized_bytes`, rBuf, cBuf);

        const rView = RefRB.unsafeFrozenView(rBuf, mode.viewFormat);
        const cView = CandRB.unsafeFrozenView(cBuf, mode.viewFormat);

        // Full query check (size, isEmpty, isFrozen, min, max, has, rank, select, at, indexOf, range queries, rangeUint32Array, toArray, toUint32Array, statistics, serialize)
        ctx.checkBitmaps(`${mode.name}.${spec.name}`, rView, cView, {
          rng: rng.fork(`${mode.name}:${spec.name}`),
        });

        // Cross-check: frozen view created from reference bytes in candidate
        const rBufCopyForCand = mode.viewFormat === "unsafe_frozen_croaring" ? ctx.cand.ensureBufferAligned(rBuf, 32) : Buffer.from(rBuf);
        const cCrossView = CandRB.unsafeFrozenView(rBufCopyForCand, mode.viewFormat);
        ctx.checkBitmaps(`${mode.name}.${spec.name}.cross_view`, rView, cCrossView, { checkSerialization: false });

        // Iterators on frozen view
        ctx.checkEqual(`${mode.name}.iter_fwd`, Array.from(rView), Array.from(cView));
        ctx.checkEqual(`${mode.name}.iter_rev`, Array.from(rView.reverseIterator()), Array.from(cView.reverseIterator()));

        // Clone of frozen view is mutable (isFrozen === false) and equal
        const rClone = rView.clone();
        const cClone = cView.clone();
        ctx.checkBitmaps(`${mode.name}.clone`, rClone, cClone, { checkSerialization: false });

        // Mutating frozen view throws
        ctx.checkCall(`${mode.name}.add_throws`, () => rView.add(12345), () => cView.add(12345));
        ctx.checkCall(`${mode.name}.clear_throws`, () => rView.clear(), () => cView.clear());
        ctx.checkCall(`${mode.name}.andInPlace_throws`, () => rView.andInPlace(rOrig), () => cView.andInPlace(cOrig));
      });
    }

    // 3. Pairwise & static operations involving frozen views + mutable bitmaps
    ctx.test(`unsafeFrozenView_set_ops:${mode.name}`, () => {
      const s1 = archetypes.find((a) => a.name === "mixed_all_container_types");
      const s2 = archetypes.find((a) => a.name === "dense_bitset_multi_chunk");
      const s3 = archetypes.find((a) => a.name === "multi_run_optimized");

      const r1 = applySpec(RefRB, s1);
      const r2 = applySpec(RefRB, s2);
      const r3 = applySpec(RefRB, s3);
      const c1 = applySpec(CandRB, s1);
      const c2 = applySpec(CandRB, s2);
      const c3 = applySpec(CandRB, s3);

      const rf1 = RefRB.unsafeFrozenView(r1.serialize(mode.serFormat), mode.viewFormat);
      const rf2 = RefRB.unsafeFrozenView(r2.serialize(mode.serFormat), mode.viewFormat);
      const cf1 = CandRB.unsafeFrozenView(c1.serialize(mode.serFormat), mode.viewFormat);
      const cf2 = CandRB.unsafeFrozenView(c2.serialize(mode.serFormat), mode.viewFormat);

      ctx.checkPairwise(`${mode.name}.fv_vs_fv`, rf1, rf2, cf1, cf2);
      ctx.checkPairwise(`${mode.name}.fv_vs_mut`, rf1, r3, cf1, c3);
      ctx.checkPairwise(`${mode.name}.mut_vs_fv`, r3, rf2, c3, cf2);

      for (const op of ["and", "or", "xor", "andNot"]) {
        ctx.checkBitmaps(`${mode.name}.${op}(fv,fv)`, RefRB[op](rf1, rf2), CandRB[op](cf1, cf2));
        ctx.checkBitmaps(`${mode.name}.${op}(fv,mut)`, RefRB[op](rf1, r3), CandRB[op](cf1, c3));
      }
      ctx.checkBitmaps(`${mode.name}.orMany`, RefRB.orMany([rf1, rf2, r3]), CandRB.orMany([cf1, cf2, c3]));
      ctx.checkBitmaps(`${mode.name}.xorMany`, RefRB.xorMany([rf1, rf2, r3]), CandRB.xorMany([cf1, cf2, c3]));
      ctx.checkBitmaps(`${mode.name}.addOffset(+77)`, RefRB.addOffset(rf1, 77), CandRB.addOffset(cf1, 77));
      ctx.checkBitmaps(`${mode.name}.addOffset(-77)`, RefRB.addOffset(rf1, -77), CandRB.addOffset(cf1, -77));
    });
  }
}

module.exports = { runFrozenSuite };
