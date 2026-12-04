"use strict";

/**
 * Randomized differential fuzzer for RoaringBitmap32.
 * Maintains a pool of N bitmaps in both reference and candidate, executes
 * deterministic PRNG-driven operation sequences, checks return values + full
 * query/serialization invariants after EVERY step, and emits exact seed,
 * step index, operation history, and runnable JS repro on failure.
 */

const { PRNG } = require("../prng");
const {
  INTERESTING_CHUNKS,
  UINT32_SPAN,
  applySpec,
  specToCode,
  generateRandomSpec,
  pickRandomU32,
  pickBoundedRange,
} = require("../generators");
const { compareCall, compareBitmaps, comparePairwise, diffValues, getEnabledFormats } = require("../compare");
const { FailureError } = require("../context");

function formatArrayLiteral(arr) {
  if (arr.length <= 32) {
    return `[${Array.from(arr).join(", ")}]`;
  }
  return `new Uint32Array([${Array.from(arr).join(", ")}])`;
}

function buildReproReport({ seed, step, label, diff, history, candidateArg, formats }) {
  const cliCmd =
    `node harness/run.js --candidate ${candidateArg} --suite fuzz --formats ${formats} --seed ${seed} --steps ${step + 1}`;
  const recentLimit = 60;
  const shown = history.length > recentLimit ? history.slice(-recentLimit) : history;
  const truncatedNote =
    history.length > recentLimit ? `  // ... (${history.length - recentLimit} earlier steps omitted; run CLI command above for full seed)\n` : "";

  const lines = [
    "",
    "  === FUZZ FAILURE REPRO ===",
    `  Seed     : ${seed}`,
    `  Step     : ${step}`,
    `  Check    : ${label}`,
    `  CLI Repro: ${cliCmd}`,
    "  --- Operation History (JS snippet) ---",
    `  const refMod = require("roaring");`,
    `  const candMod = require(${JSON.stringify(candidateArg === "native" ? "roaring" : candidateArg)});`,
    `  function run(RoaringBitmap32) {`,
    `    const b = [];`,
    `    const views = [];`,
    truncatedNote + shown.map((h) => `    /* step ${h.step} */ ${h.code.replace(/\n/g, "\n    ")}`).join("\n"),
    `    return { b, views };`,
    `  }`,
    "  ==========================",
  ];
  return new FailureError(diff, lines.join("\n"));
}

function runFuzzSeed(ctx, seed, steps, poolSize) {
  const RefRB = ctx.ref.RoaringBitmap32;
  const CandRB = ctx.cand.RoaringBitmap32;
  const rng = new PRNG(seed);
  const enabled = getEnabledFormats(ctx.opts.formats);

  // Pick a per-seed subset of active chunks so bitmaps overlap heavily while still spanning 0..0xFFFF
  const seedChunks = [
    0,
    1,
    256, // 2^24
    32768, // 2^31
    65535, // 0xFFFF
    rng.int(2, 100),
    rng.int(1000, 60000),
  ];

  const refPool = new Array(poolSize);
  const candPool = new Array(poolSize);
  const refViews = new Array(poolSize).fill(null);
  const candViews = new Array(poolSize).fill(null);
  const history = [];

  // Initialize pool with diverse container archetypes
  for (let i = 0; i < poolSize; i++) {
    const spec = i === 0 ? { name: "empty", ops: [] } : generateRandomSpec(rng, { chunks: seedChunks });
    refPool[i] = applySpec(RefRB, spec);
    candPool[i] = applySpec(CandRB, spec);
    const initCode = spec.ops.length === 0 ? `b[${i}] = new RoaringBitmap32();` : `(() => { ${specToCode(spec, "t")} b[${i}] = t; })();`;
    history.push({ step: -1, op: `init[${i}]:${spec.name}`, code: initCode });

    const initDiff = compareBitmaps(refPool[i], candPool[i], `init[${i}]`, {
      formats: ctx.opts.formats,
      relaxedStats: ctx.opts.relaxedStats,
      rng: rng.fork(`init-${i}`),
    });
    if (initDiff) {
      throw buildReproReport({
        seed,
        step: -1,
        label: `init[${i}]`,
        diff: initDiff,
        history,
        candidateArg: ctx.opts.candidateArg,
        formats: ctx.opts.formats,
      });
    }
  }

  const pickSlot = () => rng.int(0, poolSize - 1);
  const countUnfrozen = () => {
    let n = 0;
    for (let i = 0; i < poolSize; i++) {
      if (!refPool[i].isFrozen) n++;
    }
    return n;
  };
  const pickTargetSlot = (preferMutable = true) => {
    if (preferMutable && rng.chance(0.9)) {
      const muts = [];
      for (let i = 0; i < poolSize; i++) {
        if (!refPool[i].isFrozen) muts.push(i);
      }
      if (muts.length > 0) return rng.pick(muts);
    }
    return pickSlot();
  };

  const opTable = [
    { weight: 10, value: "add" },
    { weight: 6, value: "tryAdd" },
    { weight: 8, value: "addMany" },
    { weight: 8, value: "delete" },
    { weight: 5, value: "removeMany" },
    { weight: 5, value: "pop_shift" },
    { weight: 3, value: "clear" },
    { weight: 8, value: "addRange" },
    { weight: 6, value: "removeRange" },
    { weight: 6, value: "flipRange" },
    { weight: 7, value: "andInPlace" },
    { weight: 7, value: "orInPlace" },
    { weight: 7, value: "xorInPlace" },
    { weight: 7, value: "andNotInPlace" },
    { weight: 6, value: "static_and" },
    { weight: 6, value: "static_or" },
    { weight: 6, value: "static_xor" },
    { weight: 6, value: "static_andNot" },
    { weight: 5, value: "static_orMany" },
    { weight: 5, value: "static_xorMany" },
    { weight: 5, value: "static_addOffset" },
    { weight: 4, value: "static_swap" },
    { weight: 4, value: "static_fromRange" },
    { weight: 6, value: "runOptimize" },
    { weight: 5, value: "removeRunCompression" },
    { weight: 4, value: "shrinkToFit" },
    { weight: 4, value: "clone" },
    { weight: 5, value: "copyFrom" },
    { weight: 3, value: "freeze" },
    { weight: 3, value: "asReadonlyView" },
    { weight: 7, value: "serde_roundtrip" },
    { weight: 4, value: "reseed_archetype" },
  ];

  for (let step = 0; step < steps; step++) {
    const op = rng.weightedPick(opTable);
    let affectedSlots = [];
    let code = "";
    let callCheck = null;

    const fail = (label, diff) => {
      throw buildReproReport({
        seed,
        step,
        label,
        diff,
        history,
        candidateArg: ctx.opts.candidateArg,
        formats: ctx.opts.formats,
      });
    };

    if (op === "add") {
      const i = pickTargetSlot();
      const count = rng.chance(0.7) ? 1 : rng.int(2, 5);
      const vals = Array.from({ length: count }, () => pickRandomU32(rng, seedChunks));
      code = `b[${i}].add(${vals.join(", ")});`;
      callCheck = compareCall(
        () => refPool[i].add(...vals) === refPool[i],
        () => candPool[i].add(...vals) === candPool[i],
        `step ${step}: b[${i}].add(...) returns this`,
      );
      affectedSlots = [i];
    } else if (op === "tryAdd") {
      const i = pickTargetSlot();
      const count = rng.chance(0.75) ? 1 : rng.int(2, 4);
      const vals = Array.from({ length: count }, () => {
        if (refPool[i].size > 0 && rng.chance(0.4)) {
          return refPool[i].select(rng.int(0, refPool[i].size - 1));
        }
        return pickRandomU32(rng, seedChunks);
      });
      code = `b[${i}].tryAdd(${vals.join(", ")});`;
      callCheck = compareCall(
        () => refPool[i].tryAdd(...vals),
        () => candPool[i].tryAdd(...vals),
        `step ${step}: b[${i}].tryAdd(...)`,
      );
      affectedSlots = [i];
    } else if (op === "addMany") {
      const i = pickTargetSlot();
      const mode = rng.pick(["array", "u32", "set", "bmp"]);
      if (mode === "bmp") {
        const j = pickSlot();
        code = `b[${i}].addMany(b[${j}]);`;
        callCheck = compareCall(
          () => refPool[i].addMany(refPool[j]) === refPool[i],
          () => candPool[i].addMany(candPool[j]) === candPool[i],
          `step ${step}: b[${i}].addMany(b[${j}])`,
        );
      } else {
        const len = rng.int(0, 64);
        const vals = Array.from({ length: len }, () => pickRandomU32(rng, seedChunks));
        const input = mode === "u32" ? Uint32Array.from(vals) : mode === "set" ? new Set(vals) : vals;
        const lit = mode === "set" ? `new Set([${vals.join(", ")}])` : formatArrayLiteral(input);
        code = `b[${i}].addMany(${lit});`;
        callCheck = compareCall(
          () => refPool[i].addMany(input) === refPool[i],
          () => candPool[i].addMany(input) === candPool[i],
          `step ${step}: b[${i}].addMany(${mode})`,
        );
      }
      affectedSlots = [i];
    } else if (op === "delete") {
      const i = pickTargetSlot();
      const method = rng.chance(0.5) ? "delete" : "remove";
      const val =
        refPool[i].size > 0 && rng.chance(0.65)
          ? refPool[i].select(rng.int(0, refPool[i].size - 1))
          : pickRandomU32(rng, seedChunks);
      code = `b[${i}].${method}(${val});`;
      callCheck = compareCall(
        () => refPool[i][method](val),
        () => candPool[i][method](val),
        `step ${step}: b[${i}].${method}(${val})`,
      );
      affectedSlots = [i];
    } else if (op === "removeMany") {
      const i = pickTargetSlot();
      if (rng.chance(0.5)) {
        const j = pickSlot();
        code = `b[${i}].removeMany(b[${j}]);`;
        callCheck = compareCall(
          () => refPool[i].removeMany(refPool[j]) === refPool[i],
          () => candPool[i].removeMany(candPool[j]) === candPool[i],
          `step ${step}: b[${i}].removeMany(b[${j}])`,
        );
      } else {
        const len = rng.int(0, 40);
        const vals = new Uint32Array(len);
        for (let k = 0; k < len; k++) {
          vals[k] =
            refPool[i].size > 0 && rng.chance(0.5)
              ? refPool[i].select(rng.int(0, refPool[i].size - 1))
              : pickRandomU32(rng, seedChunks);
        }
        code = `b[${i}].removeMany(${formatArrayLiteral(vals)});`;
        callCheck = compareCall(
          () => refPool[i].removeMany(vals) === refPool[i],
          () => candPool[i].removeMany(vals) === candPool[i],
          `step ${step}: b[${i}].removeMany(u32)`,
        );
      }
      affectedSlots = [i];
    } else if (op === "pop_shift") {
      const i = pickTargetSlot();
      const method = rng.chance(0.5) ? "pop" : "shift";
      code = `b[${i}].${method}();`;
      callCheck = compareCall(
        () => refPool[i][method](),
        () => candPool[i][method](),
        `step ${step}: b[${i}].${method}()`,
      );
      affectedSlots = [i];
    } else if (op === "clear") {
      const i = pickTargetSlot();
      code = `b[${i}].clear();`;
      callCheck = compareCall(() => refPool[i].clear(), () => candPool[i].clear(), `step ${step}: b[${i}].clear()`);
      affectedSlots = [i];
    } else if (op === "addRange" || op === "removeRange" || op === "flipRange") {
      const i = pickTargetSlot();
      const [s, e] = pickBoundedRange(rng, seedChunks, op === "flipRange" ? 30000 : 70000);
      code = `b[${i}].${op}(${s}, ${e});`;
      callCheck = compareCall(
        () => refPool[i][op](s, e) === refPool[i],
        () => candPool[i][op](s, e) === candPool[i],
        `step ${step}: b[${i}].${op}(${s}, ${e})`,
      );
      affectedSlots = [i];
    } else if (op === "andInPlace" || op === "orInPlace" || op === "xorInPlace" || op === "andNotInPlace") {
      const i = pickTargetSlot();
      if (rng.chance(0.75)) {
        let j = pickSlot();
        // Avoid self-aliased xorInPlace(b, b) which segfaults native roaring@2.7.0
        if (op === "xorInPlace" && j === i) {
          j = (i + 1) % poolSize;
        }
        code = `b[${i}].${op}(b[${j}]);`;
        callCheck = compareCall(
          () => refPool[i][op](refPool[j]) === refPool[i],
          () => candPool[i][op](candPool[j]) === candPool[i],
          `step ${step}: b[${i}].${op}(b[${j}])`,
        );
      } else {
        const len = rng.int(0, 32);
        const vals = Uint32Array.from({ length: len }, () => pickRandomU32(rng, seedChunks));
        const input = rng.chance(0.5) ? vals : Array.from(vals);
        code = `b[${i}].${op}(${formatArrayLiteral(input)});`;
        callCheck = compareCall(
          () => refPool[i][op](input) === refPool[i],
          () => candPool[i][op](input) === candPool[i],
          `step ${step}: b[${i}].${op}(iterable)`,
        );
      }
      affectedSlots = [i];
    } else if (op === "static_and" || op === "static_or" || op === "static_xor" || op === "static_andNot") {
      const method = op.slice("static_".length);
      const a = pickSlot();
      const b = pickSlot();
      const dst = pickSlot();
      code = `b[${dst}] = RoaringBitmap32.${method}(b[${a}], b[${b}]);`;
      refPool[dst] = RefRB[method](refPool[a], refPool[b]);
      candPool[dst] = CandRB[method](candPool[a], candPool[b]);
      refViews[dst] = null;
      candViews[dst] = null;
      affectedSlots = [dst];
    } else if (op === "static_orMany" || op === "static_xorMany") {
      const method = op.slice("static_".length);
      const count = rng.int(0, Math.min(5, poolSize));
      const idxs = Array.from({ length: count }, () => pickSlot());
      const dst = pickSlot();
      const asArray = rng.chance(0.5);
      if (asArray) {
        code = `b[${dst}] = RoaringBitmap32.${method}([${idxs.map((x) => `b[${x}]`).join(", ")}]);`;
        refPool[dst] = RefRB[method](idxs.map((x) => refPool[x]));
        candPool[dst] = CandRB[method](idxs.map((x) => candPool[x]));
      } else {
        code = `b[${dst}] = RoaringBitmap32.${method}(${idxs.map((x) => `b[${x}]`).join(", ")});`;
        refPool[dst] = RefRB[method](...idxs.map((x) => refPool[x]));
        candPool[dst] = CandRB[method](...idxs.map((x) => candPool[x]));
      }
      refViews[dst] = null;
      candViews[dst] = null;
      affectedSlots = [dst];
    } else if (op === "static_addOffset") {
      const src = pickSlot();
      const dst = pickSlot();
      const offset = rng.pick([
        0,
        1,
        -1,
        rng.int(-100000, 100000),
        65536,
        -65536,
        2 ** 24,
        -(2 ** 24),
        2 ** 31,
        -(2 ** 31),
        UINT32_SPAN,
        -UINT32_SPAN,
      ]);
      code = `b[${dst}] = RoaringBitmap32.addOffset(b[${src}], ${offset});`;
      refPool[dst] = RefRB.addOffset(refPool[src], offset);
      candPool[dst] = CandRB.addOffset(candPool[src], offset);
      refViews[dst] = null;
      candViews[dst] = null;
      affectedSlots = [dst];
    } else if (op === "static_swap") {
      // Note: native roaring@2.7.0 has a C++ heap-overflow bug when RoaringBitmap32.swap() is
      // called on a bitmap that has an active asReadonlyView() (view.size desyncs from view->roaring).
      const swappable = [];
      for (let k = 0; k < poolSize; k++) {
        if (!refViews[k]) swappable.push(k);
      }
      if (swappable.length >= 2) {
        const a = rng.pick(swappable);
        const b = rng.pick(swappable);
        code = `RoaringBitmap32.swap(b[${a}], b[${b}]);`;
        callCheck = compareCall(
          () => RefRB.swap(refPool[a], refPool[b]),
          () => CandRB.swap(candPool[a], candPool[b]),
          `step ${step}: swap(b[${a}], b[${b}])`,
        );
        affectedSlots = a === b ? [a] : [a, b];
      } else {
        code = `// skipped swap (all slots have active readonly views; native roaring@2.7.0 bug)`;
      }
    } else if (op === "static_fromRange") {
      const dst = pickSlot();
      const [s, e] = pickBoundedRange(rng, seedChunks, 40000);
      const stepVal = rng.pick([1, 1, 2, 3, 7, 17]);
      code = `b[${dst}] = RoaringBitmap32.fromRange(${s}, ${e}, ${stepVal});`;
      refPool[dst] = RefRB.fromRange(s, e, stepVal);
      candPool[dst] = CandRB.fromRange(s, e, stepVal);
      refViews[dst] = null;
      candViews[dst] = null;
      affectedSlots = [dst];
    } else if (op === "runOptimize" || op === "removeRunCompression") {
      const i = pickSlot();
      code = `b[${i}].${op}();`;
      callCheck = compareCall(
        () => refPool[i][op](),
        () => candPool[i][op](),
        `step ${step}: b[${i}].${op}()`,
      );
      affectedSlots = [i];
    } else if (op === "shrinkToFit") {
      const i = pickSlot();
      code = `b[${i}].shrinkToFit();`;
      callCheck = compareCall(
        () => refPool[i].shrinkToFit(),
        () => candPool[i].shrinkToFit(),
        `step ${step}: b[${i}].shrinkToFit()`,
        {
          customCompare: (rv, cv, lbl) => {
            if (typeof rv !== "number" || typeof cv !== "number" || !Number.isInteger(cv) || cv < 0) {
              return `${lbl}: expected non-negative integer, ref=${rv} cand=${cv}`;
            }
            return null;
          },
        },
      );
      affectedSlots = [i];
    } else if (op === "clone") {
      const src = pickSlot();
      const dst = pickSlot();
      code = `b[${dst}] = b[${src}].clone();`;
      refPool[dst] = refPool[src].clone();
      candPool[dst] = candPool[src].clone();
      refViews[dst] = null;
      candViews[dst] = null;
      affectedSlots = [dst];
    } else if (op === "copyFrom") {
      const i = pickTargetSlot();
      const j = pickSlot();
      code = `b[${i}].copyFrom(b[${j}]);`;
      callCheck = compareCall(
        () => refPool[i].copyFrom(refPool[j]) === refPool[i],
        () => candPool[i].copyFrom(candPool[j]) === candPool[i],
        `step ${step}: b[${i}].copyFrom(b[${j}])`,
      );
      affectedSlots = [i];
    } else if (op === "freeze") {
      // Keep at least 2 slots mutable so mutations continue
      const i = pickSlot();
      if (countUnfrozen() > 2 || refPool[i].isFrozen) {
        code = `b[${i}].freeze();`;
        callCheck = compareCall(
          () => refPool[i].freeze() === refPool[i],
          () => candPool[i].freeze() === candPool[i],
          `step ${step}: b[${i}].freeze()`,
        );
        affectedSlots = [i];
      } else {
        code = `// skipped freeze to preserve mutable pool slots`;
      }
    } else if (op === "asReadonlyView") {
      const i = pickSlot();
      code = `views[${i}] = b[${i}].asReadonlyView();`;
      refViews[i] = refPool[i].asReadonlyView();
      candViews[i] = candPool[i].asReadonlyView();
      // Check identity consistency
      const idDiff = diffValues(
        refViews[i] === refPool[i],
        candViews[i] === candPool[i],
        `step ${step}: b[${i}].asReadonlyView() === b[${i}]`,
      );
      if (idDiff) {
        history.push({ step, op, code });
        fail(`step ${step}: asReadonlyView identity`, idDiff);
      }
      affectedSlots = [i];
    } else if (op === "serde_roundtrip") {
      const src = pickSlot();
      const dst = pickSlot();
      const availFormats = ["portable"];
      if (enabled.croaring) availFormats.push("croaring");
      if (enabled.unsafe_frozen_croaring) availFormats.push("unsafe_frozen_croaring", "frozen_view_croaring");
      if (enabled.unsafe_frozen_portable) availFormats.push("frozen_view_portable");
      if (enabled.uint32_array && refPool[src].size <= 30000) availFormats.push("uint32_array");

      const mode = rng.pick(availFormats);
      if (mode === "frozen_view_croaring" || mode === "frozen_view_portable") {
        const serFmt = mode === "frozen_view_croaring" ? "unsafe_frozen_croaring" : "portable";
        const viewFmt = mode === "frozen_view_croaring" ? "unsafe_frozen_croaring" : "unsafe_frozen_portable";
        const rBuf = refPool[src].serialize(serFmt);
        const cBuf = candPool[src].serialize(serFmt);
        code = `b[${dst}] = RoaringBitmap32.unsafeFrozenView(b[${src}].serialize(${JSON.stringify(serFmt)}), ${JSON.stringify(viewFmt)});`;
        history.push({ step, op: `${op}:${mode}`, code });
        const bDiff = diffValues(rBuf, cBuf, `step ${step}: serialize(${serFmt})`);
        if (bDiff) fail(`step ${step}: serialize(${serFmt})`, bDiff);
        if (countUnfrozen() > 2) {
          refPool[dst] = RefRB.unsafeFrozenView(rBuf, viewFmt);
          candPool[dst] = CandRB.unsafeFrozenView(cBuf, viewFmt);
          refViews[dst] = null;
          candViews[dst] = null;
          affectedSlots = [dst];
        } else {
          // Verify frozen view transiently without consuming a mutable slot
          const rFv = RefRB.unsafeFrozenView(rBuf, viewFmt);
          const cFv = CandRB.unsafeFrozenView(cBuf, viewFmt);
          const fvDiff = compareBitmaps(rFv, cFv, `step ${step}: transient unsafeFrozenView(${viewFmt})`, {
            formats: ctx.opts.formats,
            relaxedStats: ctx.opts.relaxedStats,
            rng: rng.fork(`fv-${step}`),
          });
          if (fvDiff) fail(`step ${step}: transient unsafeFrozenView`, fvDiff);
          affectedSlots = [];
        }
      } else {
        const rBuf = refPool[src].serialize(mode);
        const cBuf = candPool[src].serialize(mode);
        const cross = rng.chance(0.5);
        code = `b[${dst}] = RoaringBitmap32.deserialize(b[${src}].serialize(${JSON.stringify(mode)}), ${JSON.stringify(mode)});`;
        history.push({ step, op: `${op}:${mode}`, code });
        const bDiff = diffValues(rBuf, cBuf, `step ${step}: serialize(${mode})`);
        if (bDiff) fail(`step ${step}: serialize(${mode})`, bDiff);

        // If mode produces a frozen bitmap (unsafe_frozen_croaring), only store in pool if enough mutable slots remain
        if (mode === "unsafe_frozen_croaring" && countUnfrozen() <= 2) {
          const rDes = RefRB.deserialize(cross ? cBuf : rBuf, mode);
          const cDes = CandRB.deserialize(cross ? rBuf : cBuf, mode);
          const dDiff = compareBitmaps(rDes, cDes, `step ${step}: transient deserialize(${mode})`, {
            formats: ctx.opts.formats,
            relaxedStats: ctx.opts.relaxedStats,
          });
          if (dDiff) fail(`step ${step}: transient deserialize(${mode})`, dDiff);
          affectedSlots = [];
        } else {
          // Cross-deserialize half the time (ref reads cand bytes, cand reads ref bytes)
          refPool[dst] = RefRB.deserialize(cross ? cBuf : rBuf, mode);
          candPool[dst] = CandRB.deserialize(cross ? rBuf : cBuf, mode);
          refViews[dst] = null;
          candViews[dst] = null;
          affectedSlots = [dst];
        }
      }
      // Already pushed history for serde_roundtrip
      code = null;
    } else if (op === "reseed_archetype") {
      const dst = pickSlot();
      const spec = generateRandomSpec(rng, { chunks: seedChunks });
      code = `(() => { ${specToCode(spec, "t")} b[${dst}] = t; })();`;
      refPool[dst] = applySpec(RefRB, spec);
      candPool[dst] = applySpec(CandRB, spec);
      refViews[dst] = null;
      candViews[dst] = null;
      affectedSlots = [dst];
    }

    if (code !== null) {
      history.push({ step, op, code });
    }

    // Verify return value / throw parity
    if (callCheck && !callCheck.ok) {
      fail(`step ${step}: ${op} return/throw`, callCheck.diff);
    }

    // After EVERY step: verify affected slot(s), their readonly views, and pairwise relations
    for (const idx of affectedSlots) {
      ctx.checks++;
      const diff = compareBitmaps(refPool[idx], candPool[idx], `step ${step} (${op}) b[${idx}]`, {
        formats: ctx.opts.formats,
        relaxedStats: ctx.opts.relaxedStats,
        rng: rng.fork(`step-${step}-b${idx}`),
        querySamples: 6,
      });
      if (diff) fail(`step ${step}: b[${idx}] state`, diff);

      if (refViews[idx]) {
        ctx.checks++;
        const vDiff = compareBitmaps(refViews[idx], candViews[idx], `step ${step} (${op}) views[${idx}]`, {
          formats: ctx.opts.formats,
          relaxedStats: ctx.opts.relaxedStats,
          rng: rng.fork(`step-${step}-v${idx}`),
          querySamples: 4,
          checkSerialization: false,
        });
        if (vDiff) fail(`step ${step}: views[${idx}] state`, vDiff);
      }

      // Pairwise set relations & cardinalities against another random pool slot
      const other = pickSlot();
      ctx.checks++;
      const pDiff = comparePairwise(
        refPool[idx],
        refPool[other],
        candPool[idx],
        candPool[other],
        `step ${step} (${op}) b[${idx}] vs b[${other}]`,
      );
      if (pDiff) fail(`step ${step}: pairwise b[${idx}] vs b[${other}]`, pDiff);
    }
  }

  // Final full pool sweep & all-pairs check
  for (let i = 0; i < poolSize; i++) {
    ctx.checks++;
    const diff = compareBitmaps(refPool[i], candPool[i], `final b[${i}]`, {
      formats: ctx.opts.formats,
      relaxedStats: ctx.opts.relaxedStats,
      rng: rng.fork(`final-${i}`),
    });
    if (diff) {
      throw buildReproReport({
        seed,
        step: steps,
        label: `final b[${i}]`,
        diff,
        history,
        candidateArg: ctx.opts.candidateArg,
        formats: ctx.opts.formats,
      });
    }
    for (let j = 0; j < poolSize; j++) {
      ctx.checks++;
      const pDiff = comparePairwise(refPool[i], refPool[j], candPool[i], candPool[j], `final b[${i}] vs b[${j}]`);
      if (pDiff) {
        throw buildReproReport({
          seed,
          step: steps,
          label: `final pairwise b[${i}] vs b[${j}]`,
          diff: pDiff,
          history,
          candidateArg: ctx.opts.candidateArg,
          formats: ctx.opts.formats,
        });
      }
    }
  }
}

function runFuzzSuite(ctx) {
  const { seeds, steps, singleSeed, poolSize } = ctx.opts;
  const seedList =
    singleSeed !== null && singleSeed !== undefined
      ? [singleSeed]
      : Array.from({ length: seeds }, (_, i) => i + 1);

  for (const seed of seedList) {
    if (ctx.aborted) break;
    ctx.test(`seed=${seed} (${steps} steps, pool=${poolSize})`, () => {
      runFuzzSeed(ctx, seed, steps, poolSize);
    });
  }
}

module.exports = { runFuzzSuite, runFuzzSeed };
