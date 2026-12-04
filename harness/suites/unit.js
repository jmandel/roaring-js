"use strict";

/**
 * Unit & container-transition differential suite.
 * Covers all container archetypes, exact 4095/4096/4097 boundary transitions,
 * runOptimize / removeRunCompression, static ops, mutators, views, and cloning.
 */

const { getStandardArchetypes, applySpec, UINT32_MAX, UINT32_SPAN } = require("../generators");
const { PRNG } = require("../prng");

function runUnitSuite(ctx) {
  const RefRB = ctx.ref.RoaringBitmap32;
  const CandRB = ctx.cand.RoaringBitmap32;
  const rng = new PRNG("unit-suite");

  const archetypes = getStandardArchetypes();

  // 1. All standard container archetypes
  for (const spec of archetypes) {
    ctx.test(`archetype:${spec.name}`, () => {
      const r = applySpec(RefRB, spec);
      const c = applySpec(CandRB, spec);
      ctx.checkBitmaps(spec.name, r, c, { rng: rng.fork(spec.name) });
    });
  }

  // 2. Exact array <-> bitset boundary transitions (4095 <-> 4096 <-> 4097)
  ctx.test("container_transition:4095_4096_4097_up_and_down", () => {
    const r = new RefRB();
    const c = new CandRB();
    const base = 65536 * 5; // chunk 5
    // Insert 4095 non-contiguous elements -> array container
    for (let i = 0; i < 4095; i++) {
      r.add(base + i * 2);
      c.add(base + i * 2);
    }
    ctx.checkBitmaps("at_4095", r, c);

    // 4096 -> still array container in Roaring
    r.add(base + 4095 * 2);
    c.add(base + 4095 * 2);
    ctx.checkBitmaps("at_4096", r, c);

    // 4097 -> converts to bitset container!
    r.add(base + 4096 * 2);
    c.add(base + 4096 * 2);
    ctx.checkBitmaps("at_4097_bitset", r, c);

    // Delete 1 element -> back to 4096 (converts back to array container!)
    ctx.checkCall("delete_4097_to_4096", () => r.delete(base + 4096 * 2), () => c.delete(base + 4096 * 2));
    ctx.checkBitmaps("back_to_4096_array", r, c);

    // Delete another -> 4095
    ctx.checkCall("delete_4096_to_4095", () => r.delete(base + 4095 * 2), () => c.delete(base + 4095 * 2));
    ctx.checkBitmaps("back_to_4095_array", r, c);
  });

  // 3. Run optimization and run compression removal across container types
  ctx.test("runOptimize_and_removeRunCompression_transitions", () => {
    const cases = [
      { name: "empty", setup: () => {} },
      {
        name: "single_run_small",
        setup: (b) => b.addRange(10, 30),
      },
      {
        name: "single_run_large",
        setup: (b) => b.addRange(100, 50000),
      },
      {
        name: "full_chunk",
        setup: (b) => b.addRange(65536, 131072),
      },
      {
        name: "alternating_bits_never_run",
        setup: (b) => {
          const vals = new Uint32Array(5000);
          for (let i = 0; i < 5000; i++) vals[i] = i * 2;
          b.addMany(vals);
        },
      },
      {
        name: "multi_run_mixed_chunks",
        setup: (b) => {
          b.addRange(0, 500);
          b.addRange(1000, 2000);
          b.addMany([65536, 65538, 65540]);
          b.addRange(0xffff0000, 0xffff8000);
        },
      },
    ];

    for (const tc of cases) {
      const r = new RefRB();
      const c = new CandRB();
      tc.setup(r);
      tc.setup(c);
      ctx.checkBitmaps(`${tc.name}.before_opt`, r, c);

      ctx.checkCall(`${tc.name}.runOptimize`, () => r.runOptimize(), () => c.runOptimize());
      ctx.checkBitmaps(`${tc.name}.after_opt`, r, c);

      ctx.checkCall(`${tc.name}.removeRunCompression`, () => r.removeRunCompression(), () => c.removeRunCompression());
      ctx.checkBitmaps(`${tc.name}.after_removeRun`, r, c);

      ctx.checkCall(
        `${tc.name}.shrinkToFit`,
        () => r.shrinkToFit(),
        () => c.shrinkToFit(),
        {
          customCompare: (rv, cv, lbl) => {
            if (typeof rv !== "number" || typeof cv !== "number" || !Number.isInteger(cv) || cv < 0) {
              return `${lbl}: expected non-negative integer, ref=${rv} cand=${cv}`;
            }
            return null;
          },
        },
      );
      ctx.checkBitmaps(`${tc.name}.after_shrink`, r, c);
    }
  });

  // 4. All pairwise static binary ops across container-type matrix (array, bitset, run, full, empty, mixed)
  ctx.test("static_binary_ops_container_matrix", () => {
    const selectedNames = [
      "empty",
      "sparse_array_small",
      "array_4096_boundary",
      "bitset_4097_boundary",
      "single_run_optimized",
      "multi_run_optimized",
      "full_container_run",
      "full_container_bitset",
      "mixed_all_container_types",
    ];
    const selected = archetypes.filter((a) => selectedNames.includes(a.name));
    const rMap = new Map(selected.map((s) => [s.name, applySpec(RefRB, s)]));
    const cMap = new Map(selected.map((s) => [s.name, applySpec(CandRB, s)]));

    for (const a of selected) {
      for (const b of selected) {
        const ra = rMap.get(a.name);
        const rb = rMap.get(b.name);
        const ca = cMap.get(a.name);
        const cb = cMap.get(b.name);
        const tag = `${a.name}_vs_${b.name}`;

        ctx.checkPairwise(tag, ra, rb, ca, cb);

        for (const op of ["and", "or", "xor", "andNot"]) {
          const rr = RefRB[op](ra, rb);
          const cr = CandRB[op](ca, cb);
          ctx.checkBitmaps(`${op}(${tag})`, rr, cr, { checkSerialization: true });
        }
      }
    }
  });

  // 5. orMany & xorMany (array form, variadic form, 0/1/2/many operands)
  ctx.test("static_orMany_and_xorMany", () => {
    const specs = [
      archetypes.find((a) => a.name === "empty"),
      archetypes.find((a) => a.name === "sparse_array_small"),
      archetypes.find((a) => a.name === "bitset_4097_boundary"),
      archetypes.find((a) => a.name === "single_run_optimized"),
      archetypes.find((a) => a.name === "full_container_run"),
      archetypes.find((a) => a.name === "mixed_all_container_types"),
    ];
    const rList = specs.map((s) => applySpec(RefRB, s));
    const cList = specs.map((s) => applySpec(CandRB, s));

    for (const op of ["orMany", "xorMany"]) {
      // Empty call & empty array
      ctx.checkBitmaps(`${op}()`, RefRB[op](), CandRB[op]());
      ctx.checkBitmaps(`${op}([])`, RefRB[op]([]), CandRB[op]([]));
      // Single
      ctx.checkBitmaps(`${op}([1])`, RefRB[op]([rList[5]]), CandRB[op]([cList[5]]));
      ctx.checkBitmaps(`${op}(1)`, RefRB[op](rList[5]), CandRB[op](cList[5]));
      // Many (array & variadic)
      ctx.checkBitmaps(`${op}(array)`, RefRB[op](rList), CandRB[op](cList));
      ctx.checkBitmaps(`${op}(...variadic)`, RefRB[op](...rList), CandRB[op](...cList));
    }
  });

  // 6. Static constructors: from, of, fromRange, constructor overloads
  ctx.test("static_constructors_from_of_fromRange", () => {
    const inputs = [
      { label: "array", val: [30, 10, 20, 10, 0, UINT32_MAX] },
      { label: "uint32array", val: new Uint32Array([0, 65535, 65536, 2 ** 24, 2 ** 31, UINT32_MAX]) },
      { label: "set", val: new Set([5, 100, 100000, 2 ** 30]) },
      { label: "empty_array", val: [] },
    ];
    for (const { label, val } of inputs) {
      ctx.checkBitmaps(`new(${label})`, new RefRB(val), new CandRB(val));
      ctx.checkBitmaps(`from(${label})`, RefRB.from(val), CandRB.from(val));
    }
    // Generator iterable
    const gen = function* () {
      yield 99;
      yield 1;
      yield 2 ** 28;
      yield 99;
    };
    ctx.checkBitmaps("new(generator)", new RefRB(gen()), new CandRB(gen()));
    ctx.checkBitmaps("from(generator)", RefRB.from(gen()), CandRB.from(gen()));

    // Copy constructor from another bitmap
    const rSrc = applySpec(RefRB, archetypes.find((a) => a.name === "mixed_all_container_types"));
    const cSrc = applySpec(CandRB, archetypes.find((a) => a.name === "mixed_all_container_types"));
    ctx.checkBitmaps("new(bitmap)", new RefRB(rSrc), new CandRB(cSrc));
    ctx.checkBitmaps("from(bitmap)", RefRB.from(rSrc), CandRB.from(cSrc));

    // Capacity constructor
    ctx.checkBitmaps("new(capacity=16)", new RefRB(16), new CandRB(16));

    // of()
    ctx.checkBitmaps("of()", RefRB.of(), CandRB.of());
    ctx.checkBitmaps("of(vals)", RefRB.of(10, 20, 0, UINT32_MAX, 10), CandRB.of(10, 20, 0, UINT32_MAX, 10));

    // fromRange
    const ranges = [
      [0, 10, undefined],
      [0, 10, 1],
      [0, 100, 3],
      [65530, 65545, 1],
      [65530, 65545, 2],
      [0xfffffff0, UINT32_SPAN, 1],
      [0xfffffff0, UINT32_SPAN, 3],
      [10, 10, 1],
      [20, 10, 1],
    ];
    for (const [s, e, st] of ranges) {
      const r = st === undefined ? RefRB.fromRange(s, e) : RefRB.fromRange(s, e, st);
      const c = st === undefined ? CandRB.fromRange(s, e) : CandRB.fromRange(s, e, st);
      ctx.checkBitmaps(`fromRange(${s},${e},${st})`, r, c);
    }
  });

  // 7. Mutators: add, tryAdd, addMany, delete, remove, removeMany, pop, shift, clear, copyFrom, swap, dispose
  ctx.test("mutators_and_return_values", () => {
    const r = new RefRB();
    const c = new CandRB();

    // add single & variadic returning this
    const rAdd = r.add(10, 20, 30, 20);
    const cAdd = c.add(10, 20, 30, 20);
    ctx.checkEqual("add returns this", rAdd === r, cAdd === c);
    ctx.checkBitmaps("after add", r, c);

    // tryAdd
    ctx.checkCall("tryAdd existing", () => r.tryAdd(20), () => c.tryAdd(20));
    ctx.checkCall("tryAdd new", () => r.tryAdd(25), () => c.tryAdd(25));
    ctx.checkCall("tryAdd multi partial", () => r.tryAdd(20, 26), () => c.tryAdd(20, 26));
    ctx.checkCall("tryAdd multi all existing", () => r.tryAdd(10, 20), () => c.tryAdd(10, 20));
    ctx.checkBitmaps("after tryAdd", r, c);

    // addMany with Array, Uint32Array, Set, RoaringBitmap32
    const rOther = new RefRB([100, 200, 300]);
    const cOther = new CandRB([100, 200, 300]);
    ctx.checkEqual("addMany(arr) returns this", r.addMany([1, 2]) === r, c.addMany([1, 2]) === c);
    ctx.checkEqual(
      "addMany(u32) returns this",
      r.addMany(new Uint32Array([500, 600])) === r,
      c.addMany(new Uint32Array([500, 600])) === c,
    );
    ctx.checkEqual("addMany(set) returns this", r.addMany(new Set([700, 800])) === r, c.addMany(new Set([700, 800])) === c);
    ctx.checkEqual("addMany(bmp) returns this", r.addMany(rOther) === r, c.addMany(cOther) === c);
    ctx.checkBitmaps("after addMany", r, c);

    // delete & remove
    ctx.checkCall("delete existing", () => r.delete(20), () => c.delete(20));
    ctx.checkCall("delete missing", () => r.delete(9999), () => c.delete(9999));
    ctx.checkCall("remove multi", () => r.remove(10, 9999), () => c.remove(10, 9999));
    ctx.checkBitmaps("after delete/remove", r, c);

    // removeMany
    ctx.checkEqual("removeMany(arr) returns this", r.removeMany([1, 2]) === r, c.removeMany([1, 2]) === c);
    ctx.checkEqual("removeMany(bmp) returns this", r.removeMany(rOther) === r, c.removeMany(cOther) === c);
    ctx.checkBitmaps("after removeMany", r, c);

    // pop & shift
    ctx.checkCall("pop", () => r.pop(), () => c.pop());
    ctx.checkCall("shift", () => r.shift(), () => c.shift());
    ctx.checkBitmaps("after pop/shift", r, c);

    // copyFrom
    ctx.checkEqual("copyFrom(bmp) returns this", r.copyFrom(rOther) === r, c.copyFrom(cOther) === c);
    ctx.checkBitmaps("after copyFrom(bmp)", r, c);
    ctx.checkEqual("copyFrom(u32) returns this", r.copyFrom(new Uint32Array([7, 8, 9])) === r, c.copyFrom(new Uint32Array([7, 8, 9])) === c);
    ctx.checkBitmaps("after copyFrom(u32)", r, c);

    // swap
    ctx.checkCall("swap", () => RefRB.swap(r, rOther), () => CandRB.swap(c, cOther));
    ctx.checkBitmaps("after swap r", r, c);
    ctx.checkBitmaps("after swap rOther", rOther, cOther);

    // clear & dispose
    ctx.checkCall("clear non-empty", () => r.clear(), () => c.clear());
    ctx.checkCall("clear empty", () => r.clear(), () => c.clear());
    ctx.checkBitmaps("after clear", r, c);

    rOther.dispose();
    cOther.dispose();
    ctx.checkBitmaps("after dispose", rOther, cOther);
    if (typeof Symbol.dispose === "symbol") {
      r.add(42);
      c.add(42);
      r[Symbol.dispose]();
      c[Symbol.dispose]();
      ctx.checkBitmaps("after Symbol.dispose", r, c);
    }
  });

  // 8. In-place set operations with bitmap & iterable operands
  ctx.test("in_place_set_ops", () => {
    const ops = ["andInPlace", "orInPlace", "xorInPlace", "andNotInPlace"];
    for (const op of ops) {
      // Against bitmap
      const r1 = new RefRB([1, 2, 3, 100, 65536, UINT32_MAX]);
      const c1 = new CandRB([1, 2, 3, 100, 65536, UINT32_MAX]);
      const r2 = new RefRB([2, 3, 4, 65536, 2 ** 24]);
      const c2 = new CandRB([2, 3, 4, 65536, 2 ** 24]);
      const rRet = r1[op](r2);
      const cRet = c1[op](c2);
      ctx.checkEqual(`${op}(bmp) returns this`, rRet === r1, cRet === c1);
      ctx.checkBitmaps(`${op}(bmp) target`, r1, c1);
      ctx.checkBitmaps(`${op}(bmp) rhs unchanged`, r2, c2);

      // Against Uint32Array & Array
      const u32 = new Uint32Array([3, 4, 5, UINT32_MAX]);
      ctx.checkEqual(`${op}(u32) returns this`, r1[op](u32) === r1, c1[op](u32) === c1);
      ctx.checkBitmaps(`${op}(u32)`, r1, c1);

      const arr = [1, 5, 65536];
      ctx.checkEqual(`${op}(arr) returns this`, r1[op](arr) === r1, c1[op](arr) === c1);
      ctx.checkBitmaps(`${op}(arr)`, r1, c1);
    }
  });

  // 9. freeze(), asReadonlyView(), and new RoaringBitmap32(src, "frozen")
  ctx.test("freeze_and_asReadonlyView", () => {
    const r = new RefRB([10, 20, 30]);
    const c = new CandRB([10, 20, 30]);

    const rView = r.asReadonlyView();
    const cView = c.asReadonlyView();
    // Repeated calls return identical view instance
    ctx.checkEqual("asReadonlyView() stable identity", r.asReadonlyView() === rView, c.asReadonlyView() === cView);
    ctx.checkEqual("view !== source when unfrozen", rView !== r, cView !== c);
    ctx.checkBitmaps("view initial", rView, cView);

    // Mutate source -> view reflects changes live!
    r.addRange(100, 200);
    c.addRange(100, 200);
    ctx.checkBitmaps("view tracks source mutation", rView, cView);

    // Frozen view constructor new RoaringBitmap32(src, "frozen")
    const rFv = new RefRB(r, "frozen");
    const cFv = new CandRB(c, "frozen");
    ctx.checkBitmaps("new(src, frozen) initial", rFv, cFv);
    r.delete(20);
    c.delete(20);
    ctx.checkBitmaps("new(src, frozen) tracks mutation", rFv, cFv);

    // Mutating view throws
    ctx.checkCall("view.add throws", () => rView.add(1), () => cView.add(1));
    ctx.checkCall("fv.add throws", () => rFv.add(1), () => cFv.add(1));

    // Freezing source
    ctx.checkEqual("freeze() returns this", r.freeze() === r, c.freeze() === c);
    ctx.checkEqual("frozen.asReadonlyView() === this", r.asReadonlyView() === r, c.asReadonlyView() === c);
    ctx.checkBitmaps("after freeze", r, c);
    ctx.checkBitmaps("clone of frozen is unfrozen", r.clone(), c.clone());
  });
}

module.exports = { runUnitSuite };
