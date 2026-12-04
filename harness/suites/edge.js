"use strict";

/**
 * Edge cases & coercion differential suite.
 * Covers every item in BRIEF.md's divergence table plus invalid types,
 * empty bitmaps, frozen mutation throws, overloads, range boundaries,
 * addOffset overflow/underflow, self-aliasing, and subclassing.
 */

const { UINT32_MAX, UINT32_SPAN } = require("../generators");

function runEdgeSuite(ctx) {
  const RefRB = ctx.ref.RoaringBitmap32;
  const CandRB = ctx.cand.RoaringBitmap32;

  // 1. BRIEF table explicit items
  ctx.test("brief:rangeUint32Array_position_and_count", () => {
    const r = new RefRB([10, 20, 30, 40]);
    const c = new CandRB([10, 20, 30, 40]);
    ctx.checkCall("rangeUint32Array(1, 2)", () => r.rangeUint32Array(1, 2), () => c.rangeUint32Array(1, 2));
    // Verify it is literally [20, 30]
    ctx.checkEqual("expected [20, 30]", new Uint32Array([20, 30]), c.rangeUint32Array(1, 2));
  });

  ctx.test("brief:in_place_ops_return_this", () => {
    const r = new RefRB([1, 2, 3, 4]);
    const c = new CandRB([1, 2, 3, 4]);
    const r2 = new RefRB([2, 3, 5]);
    const c2 = new CandRB([2, 3, 5]);

    const checks = [
      ["andInPlace", () => r.andInPlace(r2) === r, () => c.andInPlace(c2) === c],
      ["orInPlace", () => r.orInPlace(r2) === r, () => c.orInPlace(c2) === c],
      ["xorInPlace", () => r.xorInPlace(r2) === r, () => c.xorInPlace(c2) === c],
      ["andNotInPlace", () => r.andNotInPlace(r2) === r, () => c.andNotInPlace(c2) === c],
      ["add", () => r.add(99) === r, () => c.add(99) === c],
      ["addMany", () => r.addMany([100, 101]) === r, () => c.addMany([100, 101]) === c],
      ["removeMany", () => r.removeMany([100]) === r, () => c.removeMany([100]) === c],
      ["addRange", () => r.addRange(10, 15) === r, () => c.addRange(10, 15) === c],
      ["removeRange", () => r.removeRange(12, 14) === r, () => c.removeRange(12, 14) === c],
      ["flipRange", () => r.flipRange(10, 16) === r, () => c.flipRange(10, 16) === c],
      ["copyFrom", () => r.copyFrom(r2) === r, () => c.copyFrom(c2) === c],
      ["forEach", () => r.forEach(() => {}) === r, () => c.forEach(() => {}) === c],
      ["deserialize", () => r.deserialize(r2.serialize(true), true) === r, () => c.deserialize(c2.serialize(true), true) === c],
      ["freeze", () => r.freeze() === r, () => c.freeze() === c],
    ];
    for (const [name, rFn, cFn] of checks) {
      ctx.checkCall(`${name} returns this`, rFn, cFn);
      ctx.checkEqual(`${name} strictly returns this`, true, cFn());
    }
  });

  ctx.test("brief:iterator_method_exists", () => {
    const r = new RefRB([5, 15, 25]);
    const c = new CandRB([5, 15, 25]);
    ctx.checkEqual("typeof iterator", typeof r.iterator, typeof c.iterator);
    ctx.checkEqual("Array.from(iterator())", Array.from(r.iterator()), Array.from(c.iterator()));
    ctx.checkEqual("Array.from([Symbol.iterator]())", Array.from(r[Symbol.iterator]()), Array.from(c[Symbol.iterator]()));
  });

  ctx.test("brief:select_above_2_pow_24_exact", () => {
    const vals = [
      0,
      1,
      2 ** 24 - 1,
      2 ** 24,
      2 ** 24 + 1,
      2 ** 24 + 3,
      2 ** 25 + 1,
      2 ** 28 + 12345,
      2 ** 31 - 1,
      2 ** 31,
      2 ** 31 + 1,
      UINT32_MAX - 2,
      UINT32_MAX - 1,
      UINT32_MAX,
    ];
    const r = new RefRB(vals);
    const c = new CandRB(vals);
    for (let i = 0; i < vals.length; i++) {
      ctx.checkCall(`select(${i})`, () => r.select(i), () => c.select(i));
      ctx.checkEqual(`select(${i}) exact`, vals[i], c.select(i));
      ctx.checkCall(`at(${i})`, () => r.at(i), () => c.at(i));
      ctx.checkCall(`at(${i - vals.length})`, () => r.at(i - vals.length), () => c.at(i - vals.length));
    }
    ctx.checkCall("select(out_of_bounds)", () => r.select(vals.length), () => c.select(vals.length));
  });

  ctx.test("brief:has_string_no_coercion", () => {
    const r = new RefRB([0, 1, 10, 42]);
    const c = new CandRB([0, 1, 10, 42]);
    ctx.checkCall("has('10')", () => r.has("10"), () => c.has("10"));
    ctx.checkEqual("has('10') === false", false, c.has("10"));
    ctx.checkCall("includes('10')", () => r.includes("10"), () => c.includes("10"));
    ctx.checkCall("contains('10')", () => r.contains("10"), () => c.contains("10"));
    ctx.checkCall("indexOf('10')", () => r.indexOf("10"), () => c.indexOf("10"));
    ctx.checkCall("lastIndexOf('10')", () => r.lastIndexOf("10"), () => c.lastIndexOf("10"));
  });

  ctx.test("brief:subclassing_behavior", () => {
    class RefSub extends RefRB {}
    class CandSub extends CandRB {}

    const r1 = new RefSub([1, 2, 3]);
    const r2 = new RefSub([2, 3, 4]);
    const c1 = new CandSub([1, 2, 3]);
    const c2 = new CandSub([2, 3, 4]);

    const probeShape = (inst, Sub, Base) => ({
      isSub: inst instanceof Sub,
      isBase: inst instanceof Base,
      values: inst instanceof Base ? inst.toArray() : null,
    });

    ctx.checkEqual("ctor", probeShape(r1, RefSub, RefRB), probeShape(c1, CandSub, CandRB));
    ctx.checkEqual("clone", probeShape(r1.clone(), RefSub, RefRB), probeShape(c1.clone(), CandSub, CandRB));
    ctx.checkEqual("and", probeShape(RefSub.and(r1, r2), RefSub, RefRB), probeShape(CandSub.and(c1, c2), CandSub, CandRB));
    ctx.checkEqual("or", probeShape(RefSub.or(r1, r2), RefSub, RefRB), probeShape(CandSub.or(c1, c2), CandSub, CandRB));
    ctx.checkEqual("xor", probeShape(RefSub.xor(r1, r2), RefSub, RefRB), probeShape(CandSub.xor(c1, c2), CandSub, CandRB));
    ctx.checkEqual("andNot", probeShape(RefSub.andNot(r1, r2), RefSub, RefRB), probeShape(CandSub.andNot(c1, c2), CandSub, CandRB));
    ctx.checkEqual("orMany", probeShape(RefSub.orMany(r1, r2), RefSub, RefRB), probeShape(CandSub.orMany(c1, c2), CandSub, CandRB));
    ctx.checkEqual("xorMany", probeShape(RefSub.xorMany(r1, r2), RefSub, RefRB), probeShape(CandSub.xorMany(c1, c2), CandSub, CandRB));
    ctx.checkEqual("addOffset", probeShape(RefSub.addOffset(r1, 5), RefSub, RefRB), probeShape(CandSub.addOffset(c1, 5), CandSub, CandRB));
    ctx.checkEqual("from", probeShape(RefSub.from([1, 2]), RefSub, RefRB), probeShape(CandSub.from([1, 2]), CandSub, CandRB));
    ctx.checkEqual("of", probeShape(RefSub.of(1, 2), RefSub, RefRB), probeShape(CandSub.of(1, 2), CandSub, CandRB));
    ctx.checkEqual("fromRange", probeShape(RefSub.fromRange(1, 4), RefSub, RefRB), probeShape(CandSub.fromRange(1, 4), CandSub, CandRB));
    ctx.checkEqual(
      "deserialize",
      probeShape(RefSub.deserialize(r1.serialize(true), true), RefSub, RefRB),
      probeShape(CandSub.deserialize(c1.serialize(true), true), CandSub, CandRB),
    );
    ctx.checkEqual(
      "asReadonlyView",
      probeShape(r1.asReadonlyView(), RefSub, RefRB),
      probeShape(c1.asReadonlyView(), CandSub, CandRB),
    );
    ctx.checkEqual(
      "union(sub)",
      probeShape(r1.union(r2), RefSub, RefRB),
      probeShape(c1.union(c2), CandSub, CandRB),
    );
  });

  // 2. Invalid / edge-case types across query & mutator methods
  ctx.test("invalid_types:queries", () => {
    const r = new RefRB([0, 1, 10, 20, UINT32_MAX]);
    const c = new CandRB([0, 1, 10, 20, UINT32_MAX]);
    const weirdValues = [
      null,
      undefined,
      NaN,
      Infinity,
      -Infinity,
      -1,
      -0,
      0,
      1.5,
      10.0,
      2 ** 32,
      2 ** 32 + 1,
      -(2 ** 32),
      "0",
      "10",
      "",
      "abc",
      {},
      [],
      [10],
      true,
      false,
      Symbol("s"),
      10n,
    ];

    for (const v of weirdValues) {
      const tag = typeof v === "symbol" ? "Symbol" : typeof v === "bigint" ? `${v}n` : String(v);
      for (const m of ["has", "includes", "contains", "indexOf", "lastIndexOf", "rank", "select", "at"]) {
        ctx.checkCall(`${m}(${tag})`, () => r[m](v), () => c[m](v));
      }
    }
  });

  ctx.test("invalid_types:mutators", () => {
    const weirdValues = [
      null,
      undefined,
      NaN,
      Infinity,
      -Infinity,
      -1,
      -0,
      1.5,
      2 ** 32,
      "10",
      "",
      "abc",
      {},
      [],
      true,
      false,
      Symbol("s"),
      10n,
    ];

    for (const v of weirdValues) {
      const tag = typeof v === "symbol" ? "Symbol" : typeof v === "bigint" ? `${v}n` : String(v);
      // add
      ctx.checkCall(
        `add(${tag})`,
        () => {
          const b = new RefRB();
          b.add(v);
          return b.toArray();
        },
        () => {
          const b = new CandRB();
          b.add(v);
          return b.toArray();
        },
      );
      // tryAdd
      ctx.checkCall(
        `tryAdd(${tag})`,
        () => {
          const b = new RefRB();
          return [b.tryAdd(v), b.toArray()];
        },
        () => {
          const b = new CandRB();
          return [b.tryAdd(v), b.toArray()];
        },
      );
      // delete & remove
      ctx.checkCall(
        `delete(${tag})`,
        () => {
          const b = new RefRB([0, 1, 10]);
          return [b.delete(v), b.toArray()];
        },
        () => {
          const b = new CandRB([0, 1, 10]);
          return [b.delete(v), b.toArray()];
        },
      );
      ctx.checkCall(
        `remove(${tag})`,
        () => {
          const b = new RefRB([0, 1, 10]);
          return [b.remove(v), b.toArray()];
        },
        () => {
          const b = new CandRB([0, 1, 10]);
          return [b.remove(v), b.toArray()];
        },
      );
    }
  });

  ctx.test("invalid_types:binary_set_methods_non_bitmap_arg", () => {
    const r = new RefRB([1, 2, 3]);
    const c = new CandRB([1, 2, 3]);
    const badOthers = [null, undefined, 42, "123", {}, [1, 2, 3], new Set([1, 2, 3])];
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
    for (const bad of badOthers) {
      for (const m of methods) {
        ctx.checkCall(`${m}(${String(bad)})`, () => r[m](bad), () => c[m](bad));
      }
    }
    // Static ops with invalid args
    for (const op of ["and", "or", "xor", "andNot", "swap"]) {
      ctx.checkCall(`static.${op}(r, null)`, () => RefRB[op](r, null), () => CandRB[op](c, null));
      ctx.checkCall(`static.${op}(null, r)`, () => RefRB[op](null, r), () => CandRB[op](null, c));
    }
  });

  // 3. Empty bitmap edge cases
  ctx.test("empty_bitmap_edge_cases", () => {
    const r1 = new RefRB();
    const r2 = new RefRB();
    const c1 = new CandRB();
    const c2 = new CandRB();

    ctx.checkBitmaps("empty", r1, c1);
    ctx.checkPairwise("empty_vs_empty", r1, r2, c1, c2);
    ctx.checkCall("pop()", () => r1.pop(), () => c1.pop());
    ctx.checkCall("shift()", () => r1.shift(), () => c1.shift());
    ctx.checkCall("clear()", () => r1.clear(), () => c1.clear());
    ctx.checkCall("select(0)", () => r1.select(0), () => c1.select(0));
    ctx.checkCall("at(0)", () => r1.at(0), () => c1.at(0));
    ctx.checkCall("at(-1)", () => r1.at(-1), () => c1.at(-1));
    ctx.checkCall("rank(0)", () => r1.rank(0), () => c1.rank(0));
    ctx.checkCall("rank(UINT32_MAX)", () => r1.rank(UINT32_MAX), () => c1.rank(UINT32_MAX));
    ctx.checkCall("jaccardIndex(empty)", () => r1.jaccardIndex(r2), () => c1.jaccardIndex(c2));
    ctx.checkCall("jaccardIndex(nonempty)", () => r1.jaccardIndex(new RefRB([1])), () => c1.jaccardIndex(new CandRB([1])));
    ctx.checkCall("toArray()", () => r1.toArray(), () => c1.toArray());
    ctx.checkCall("toUint32Array()", () => r1.toUint32Array(), () => c1.toUint32Array());
    ctx.checkCall("rangeUint32Array(0, 10)", () => r1.rangeUint32Array(0, 10), () => c1.rangeUint32Array(0, 10));
    ctx.checkCall("toReversed()", () => r1.toReversed(), () => c1.toReversed());
    ctx.checkCall("join()", () => r1.join(), () => c1.join());
    ctx.checkCall("contentToString()", () => r1.contentToString(), () => c1.contentToString());
    ctx.checkCall("toString()", () => r1.toString(), () => c1.toString());
    ctx.checkCall("toJSON()", () => r1.toJSON(), () => c1.toJSON());
    ctx.checkCall("runOptimize()", () => r1.runOptimize(), () => c1.runOptimize());
    ctx.checkCall("removeRunCompression()", () => r1.removeRunCompression(), () => c1.removeRunCompression());
  });

  // 4. Frozen bitmap mutation throwing (both freeze() and asReadonlyView())
  ctx.test("frozen_bitmap_mutations_throw", () => {
    const pairs = [
      {
        label: "frozen",
        r: new RefRB([1, 2, 3, 4]).freeze(),
        c: new CandRB([1, 2, 3, 4]).freeze(),
      },
      {
        label: "readonlyView",
        r: new RefRB([1, 2, 3, 4]).asReadonlyView(),
        c: new CandRB([1, 2, 3, 4]).asReadonlyView(),
      },
    ];

    for (const { label, r, c } of pairs) {
      const rOther = new RefRB([1, 2]);
      const cOther = new CandRB([1, 2]);
      const ser = r.serialize(true);

      const mutations = [
        ["add", (b) => b.add(5)],
        ["tryAdd", (b) => b.tryAdd(5)],
        ["addMany", (b) => b.addMany([5, 6])],
        ["delete", (b) => b.delete(1)],
        ["remove", (b) => b.remove(1)],
        ["removeMany", (b) => b.removeMany([1, 2])],
        ["pop", (b) => b.pop()],
        ["shift", (b) => b.shift()],
        ["clear", (b) => b.clear()],
        ["dispose", (b) => b.dispose()],
        ["copyFrom", (b) => b.copyFrom([9])],
        ["addRange", (b) => b.addRange(10, 20)],
        ["removeRange", (b) => b.removeRange(1, 3)],
        ["flipRange", (b) => b.flipRange(1, 5)],
        ["andInPlace", (b, o) => b.andInPlace(o)],
        ["orInPlace", (b, o) => b.orInPlace(o)],
        ["xorInPlace", (b, o) => b.xorInPlace(o)],
        ["andNotInPlace", (b, o) => b.andNotInPlace(o)],
        ["runOptimize", (b) => b.runOptimize()],
        ["removeRunCompression", (b) => b.removeRunCompression()],
        ["deserialize", (b) => b.deserialize(ser, true)],
        ["swap", (b, o, RB) => RB.swap(b, o)],
      ];

      for (const [m, fn] of mutations) {
        ctx.checkCall(
          `${label}.${m}`,
          () => fn(r, rOther, RefRB),
          () => fn(c, cOther, CandRB),
        );
      }
      ctx.checkBitmaps(`${label} intact after attempted mutations`, r, c);
    }
  });

  // 5. rangeUint32Array & toUint32Array & toArray overloads
  ctx.test("overloads:rangeUint32Array_and_toUint32Array_and_toArray", () => {
    const r = new RefRB([10, 20, 30, 40, 50, 60]);
    const c = new CandRB([10, 20, 30, 40, 50, 60]);

    // rangeUint32Array overloads
    ctx.checkCall("range(0, 0)", () => r.rangeUint32Array(0, 0), () => c.rangeUint32Array(0, 0));
    ctx.checkCall("range(1, 2)", () => r.rangeUint32Array(1, 2), () => c.rangeUint32Array(1, 2));
    ctx.checkCall("range(4, 10)", () => r.rangeUint32Array(4, 10), () => c.rangeUint32Array(4, 10));
    ctx.checkCall("range(10, 5)", () => r.rangeUint32Array(10, 5), () => c.rangeUint32Array(10, 5));
    ctx.checkCall("range(2) missing limit", () => r.rangeUint32Array(2), () => c.rangeUint32Array(2));

    // With output Uint32Array / Int32Array / ArrayBuffer
    ctx.checkCall(
      "range(out, 1, 3)",
      () => r.rangeUint32Array(new Uint32Array(5), 1, 3),
      () => c.rangeUint32Array(new Uint32Array(5), 1, 3),
    );
    ctx.checkCall(
      "range(out, 2)",
      () => r.rangeUint32Array(new Uint32Array(3), 2),
      () => c.rangeUint32Array(new Uint32Array(3), 2),
    );
    ctx.checkCall(
      "range(1, 3, out)",
      () => r.rangeUint32Array(1, 3, new Uint32Array(5)),
      () => c.rangeUint32Array(1, 3, new Uint32Array(5)),
    );
    ctx.checkCall(
      "range(2, out)",
      () => r.rangeUint32Array(2, new Uint32Array(3)),
      () => c.rangeUint32Array(2, new Uint32Array(3)),
    );
    ctx.checkCall(
      "range(out)",
      () => r.rangeUint32Array(new Uint32Array(10)),
      () => c.rangeUint32Array(new Uint32Array(10)),
    );
    ctx.checkCall(
      "range(out_small, 1, 4)",
      () => r.rangeUint32Array(new Uint32Array(2), 1, 4),
      () => c.rangeUint32Array(new Uint32Array(2), 1, 4),
    );
    ctx.checkCall(
      "range(ArrayBuffer, 1, 3)",
      () => r.rangeUint32Array(new ArrayBuffer(20), 1, 3),
      () => c.rangeUint32Array(new ArrayBuffer(20), 1, 3),
    );

    // toUint32Array overloads
    ctx.checkCall("toUint32Array()", () => r.toUint32Array(), () => c.toUint32Array());
    ctx.checkCall("toUint32Array(3)", () => r.toUint32Array(3), () => c.toUint32Array(3));
    ctx.checkCall("toUint32Array(0)", () => r.toUint32Array(0), () => c.toUint32Array(0));
    ctx.checkCall("toUint32Array(100)", () => r.toUint32Array(100), () => c.toUint32Array(100));
    ctx.checkCall(
      "toUint32Array(out_big)",
      () => r.toUint32Array(new Uint32Array(10)),
      () => c.toUint32Array(new Uint32Array(10)),
    );
    ctx.checkCall(
      "toUint32Array(out_small)",
      () => r.toUint32Array(new Uint32Array(2)),
      () => c.toUint32Array(new Uint32Array(2)),
    );
    ctx.checkCall(
      "toUint32Array(Int32Array)",
      () => r.toUint32Array(new Int32Array(6)),
      () => c.toUint32Array(new Int32Array(6)),
    );
    ctx.checkCall(
      "toUint32Array(ArrayBuffer)",
      () => r.toUint32Array(new ArrayBuffer(24)),
      () => c.toUint32Array(new ArrayBuffer(24)),
    );

    // toArray overloads
    ctx.checkCall("toArray()", () => r.toArray(), () => c.toArray());
    ctx.checkCall("toArray(3)", () => r.toArray(3), () => c.toArray(3));
    ctx.checkCall("toArray(0)", () => r.toArray(0), () => c.toArray(0));
    ctx.checkCall("toArray([99])", () => r.toArray([99]), () => c.toArray([99]));
    ctx.checkCall("toArray([99], 3)", () => r.toArray([99], 3), () => c.toArray([99], 3));
    ctx.checkCall("toArray([99,98,97], 2, 1)", () => r.toArray([99, 98, 97], 2, 1), () => c.toArray([99, 98, 97], 2, 1));
  });

  // 6. Range boundary cases including [0, 2^32], min >= max, undefined, negative, > 2^32
  ctx.test("range_boundaries_add_remove_flip_query", () => {
    const rangeCases = [
      [0, 0],
      [10, 10],
      [20, 10],
      [-5, 3],
      [-10, -2],
      [undefined, 5],
      [UINT32_SPAN - 4, undefined],
      [UINT32_SPAN - 4, UINT32_SPAN],
      [UINT32_SPAN - 4, UINT32_SPAN + 10],
      [UINT32_SPAN, UINT32_SPAN + 10],
      [65534, 65538],
      [NaN, 10],
      [0, NaN],
    ];

    for (const [s, e] of rangeCases) {
      // addRange
      const r1 = new RefRB([1, 3, 65535, UINT32_MAX]);
      const c1 = new CandRB([1, 3, 65535, UINT32_MAX]);
      ctx.checkCall(`addRange(${s},${e})`, () => r1.addRange(s, e) === r1, () => c1.addRange(s, e) === c1);
      ctx.checkBitmaps(`after addRange(${s},${e})`, r1, c1);

      // removeRange
      const r2 = new RefRB([0, 1, 2, 3, 4, 65535, 65536, UINT32_MAX - 1, UINT32_MAX]);
      const c2 = new CandRB([0, 1, 2, 3, 4, 65535, 65536, UINT32_MAX - 1, UINT32_MAX]);
      ctx.checkCall(`removeRange(${s},${e})`, () => r2.removeRange(s, e) === r2, () => c2.removeRange(s, e) === c2);
      ctx.checkBitmaps(`after removeRange(${s},${e})`, r2, c2);

      // flipRange (skip huge [undefined, ...] if it would span billions; all cases above are bounded <= 10 elements!)
      const r3 = new RefRB([0, 2, 4, 65535, 65536, UINT32_MAX - 2, UINT32_MAX]);
      const c3 = new CandRB([0, 2, 4, 65535, 65536, UINT32_MAX - 2, UINT32_MAX]);
      ctx.checkCall(`flipRange(${s},${e})`, () => r3.flipRange(s, e) === r3, () => c3.flipRange(s, e) === c3);
      ctx.checkBitmaps(`after flipRange(${s},${e})`, r3, c3);

      // hasRange, containsRange, intersectsWithRange, rangeCardinality
      ctx.checkCall(`hasRange(${s},${e})`, () => r2.hasRange(s, e), () => c2.hasRange(s, e));
      ctx.checkCall(`containsRange(${s},${e})`, () => r2.containsRange(s, e), () => c2.containsRange(s, e));
      ctx.checkCall(`intersectsWithRange(${s},${e})`, () => r2.intersectsWithRange(s, e), () => c2.intersectsWithRange(s, e));
      ctx.checkCall(`rangeCardinality(${s},${e})`, () => r2.rangeCardinality(s, e), () => c2.rangeCardinality(s, e));
    }

    // Full [0, 2^32] universe bitmap (checked without full toArray dump!)
    const rFull = new RefRB().addRange(0, UINT32_SPAN);
    const cFull = new CandRB().addRange(0, UINT32_SPAN);
    ctx.checkBitmaps("addRange(0, 2^32)", rFull, cFull, { fullDumpLimit: 0, checkSerialization: true });
    rFull.removeRange(0, UINT32_SPAN);
    cFull.removeRange(0, UINT32_SPAN);
    ctx.checkBitmaps("removeRange(0, 2^32)", rFull, cFull);
  });

  // 7. addOffset overflow / underflow / cross-container shifts
  ctx.test("addOffset_overflow_underflow_and_containers", () => {
    const rBase = new RefRB([0, 1, 65535, 65536, 2 ** 24 - 1, 2 ** 24, 2 ** 31 - 1, 2 ** 31, UINT32_MAX - 1, UINT32_MAX]);
    const cBase = new CandRB([0, 1, 65535, 65536, 2 ** 24 - 1, 2 ** 24, 2 ** 31 - 1, 2 ** 31, UINT32_MAX - 1, UINT32_MAX]);
    // Also add a dense run chunk
    rBase.addRange(100000, 105000);
    cBase.addRange(100000, 105000);
    rBase.runOptimize();
    cBase.runOptimize();

    const offsets = [
      0,
      1,
      -1,
      10,
      -10,
      65535,
      -65535,
      65536,
      -65536,
      100000,
      -100000,
      2 ** 24,
      -(2 ** 24),
      2 ** 31,
      -(2 ** 31),
      UINT32_MAX,
      -UINT32_MAX,
      UINT32_SPAN,
      -UINT32_SPAN,
      UINT32_SPAN + 100,
      -(UINT32_SPAN + 100),
    ];

    for (const off of offsets) {
      const rr = RefRB.addOffset(rBase, off);
      const cr = CandRB.addOffset(cBase, off);
      ctx.checkBitmaps(`addOffset(${off})`, rr, cr);
    }
  });

  // 8. Self-aliasing in-place operations
  ctx.test("self_aliasing_in_place_ops", () => {
    const makePair = () => [
      new RefRB([0, 1, 5, 65535, 65536, 2 ** 24, UINT32_MAX]),
      new CandRB([0, 1, 5, 65535, 65536, 2 ** 24, UINT32_MAX]),
    ];

    // Note: native roaring@2.7.0 (CRoaring 4.5.0) segfaults on self-aliased b.xorInPlace(b),
    // so xorInPlace is excluded from self-aliasing differential checks against native.
    for (const op of ["andInPlace", "orInPlace", "andNotInPlace", "copyFrom", "addMany", "removeMany"]) {
      const [r, c] = makePair();
      ctx.checkEqual(`self.${op} returns this`, r[op](r) === r, c[op](c) === c);
      ctx.checkBitmaps(`self.${op}`, r, c);
    }

    const [r, c] = makePair();
    ctx.checkCall("self.swap", () => RefRB.swap(r, r), () => CandRB.swap(c, c));
    ctx.checkBitmaps("self.swap", r, c);
  });

  // 9. indexOf / lastIndexOf / intersectsWithRange subtle boundary behavior
  ctx.test("indexOf_lastIndexOf_intersectsWithRange_boundaries", () => {
    const r = new RefRB([10, 20, 30, 40]);
    const c = new CandRB([10, 20, 30, 40]);
    for (const val of [5, 10, 20, 30, 40, 50]) {
      for (const fi of [undefined, -10, -4, -3, -2, -1, 0, 1, 2, 3, 4, 10]) {
        const rIdx = fi === undefined ? r.indexOf(val) : r.indexOf(val, fi);
        const cIdx = fi === undefined ? c.indexOf(val) : c.indexOf(val, fi);
        ctx.checkEqual(`indexOf(${val}, ${fi})`, rIdx, cIdx);

        const rLidx = fi === undefined ? r.lastIndexOf(val) : r.lastIndexOf(val, fi);
        const cLidx = fi === undefined ? c.lastIndexOf(val) : c.lastIndexOf(val, fi);
        ctx.checkEqual(`lastIndexOf(${val}, ${fi})`, rLidx, cLidx);
      }
    }

    for (const [s, e] of [
      [9, 10],
      [9, 11],
      [10, 10],
      [10, 11],
      [10, 12],
      [11, 20],
      [11, 21],
      [39, 40],
      [40, 41],
      [40, 42],
    ]) {
      ctx.checkEqual(`intersectsWithRange(${s}, ${e})`, r.intersectsWithRange(s, e), c.intersectsWithRange(s, e));
      ctx.checkEqual(`rangeCardinality(${s}, ${e})`, r.rangeCardinality(s, e), c.rangeCardinality(s, e));
    }
  });
}

module.exports = { runEdgeSuite };
