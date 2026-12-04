"use strict";

/**
 * Iterators & JavaScript collection / Set / Array-like methods differential suite.
 */

const { getStandardArchetypes, applySpec } = require("../generators");

function runIteratorsSuite(ctx) {
  const RefRB = ctx.ref.RoaringBitmap32;
  const CandRB = ctx.cand.RoaringBitmap32;
  const RefIter = ctx.ref.RoaringBitmap32Iterator;
  const CandIter = ctx.cand.RoaringBitmap32Iterator;
  const RefRevIter = ctx.ref.RoaringBitmap32ReverseIterator;
  const CandRevIter = ctx.cand.RoaringBitmap32ReverseIterator;

  const archetypes = getStandardArchetypes();

  // 1. Forward & reverse iterators across all container archetypes
  for (const spec of archetypes) {
    ctx.test(`iterators:archetype:${spec.name}`, () => {
      const r = applySpec(RefRB, spec);
      const c = applySpec(CandRB, spec);

      ctx.checkEqual("Symbol.iterator", Array.from(r), Array.from(c));
      ctx.checkEqual("iterator()", Array.from(r.iterator()), Array.from(c.iterator()));
      ctx.checkEqual("keys()", Array.from(r.keys()), Array.from(c.keys()));
      ctx.checkEqual("values()", Array.from(r.values()), Array.from(c.values()));
      ctx.checkEqual("reverseIterator()", Array.from(r.reverseIterator()), Array.from(c.reverseIterator()));

      // entries() on reasonably sized sets
      if (r.size <= 10000) {
        ctx.checkEqual("entries()", Array.from(r.entries()), Array.from(c.entries()));
      }
    });
  }

  // 2. Iterator constructors, buffer sizes, Uint32Array buffers, early return() / dispose()
  ctx.test("iterators:constructors_buffers_and_early_close", () => {
    const r = applySpec(RefRB, archetypes.find((a) => a.name === "bitset_4097_boundary"));
    const c = applySpec(CandRB, archetypes.find((a) => a.name === "bitset_4097_boundary"));

    // Custom numeric buffer sizes including small & invalid/edge sizes
    for (const bufSize of [1, 2, 3, 7, 64, 512, 2048, 4096, 0, -5, NaN, Infinity]) {
      ctx.checkCall(
        `fwd(bufSize=${bufSize})`,
        () => Array.from(new RefIter(r, bufSize)),
        () => Array.from(new CandIter(c, bufSize)),
      );
      ctx.checkCall(
        `rev(bufSize=${bufSize})`,
        () => Array.from(new RefRevIter(r, bufSize)),
        () => Array.from(new CandRevIter(c, bufSize)),
      );
    }

    // Custom Uint32Array buffers
    for (const len of [1, 3, 17, 1024, 5000]) {
      ctx.checkCall(
        `fwd(Uint32Array(${len}))`,
        () => Array.from(new RefIter(r, new Uint32Array(len))),
        () => Array.from(new CandIter(c, new Uint32Array(len))),
      );
      ctx.checkCall(
        `rev(Uint32Array(${len}))`,
        () => Array.from(new RefRevIter(r, new Uint32Array(len))),
        () => Array.from(new CandRevIter(c, new Uint32Array(len))),
      );
    }

    // Invalid buffer / bitmap inputs
    ctx.checkCall(
      "fwd(Uint32Array(0)) throws",
      () => new RefIter(r, new Uint32Array(0)),
      () => new CandIter(c, new Uint32Array(0)),
    );
    ctx.checkCall(
      "rev(Uint32Array(0)) throws",
      () => new RefRevIter(r, new Uint32Array(0)),
      () => new CandRevIter(c, new Uint32Array(0)),
    );
    ctx.checkCall("fwd(null)", () => Array.from(new RefIter(null)), () => Array.from(new CandIter(null)));
    ctx.checkCall("fwd(undefined)", () => Array.from(new RefIter(undefined)), () => Array.from(new CandIter(undefined)));
    ctx.checkCall("rev(null)", () => Array.from(new RefRevIter(null)), () => Array.from(new CandRevIter(null)));
    ctx.checkCall("fwd(123) throws", () => new RefIter(123), () => new CandIter(123));
    ctx.checkCall("fwd(r, 'bad') throws", () => new RefIter(r, "bad"), () => new CandIter(c, "bad"));

    // Calling without `new`
    const rSmall = new RefRB([1, 2, 3]);
    const cSmall = new CandRB([1, 2, 3]);
    ctx.checkCall("Iter(bmp) without new", () => Array.from(RefIter(rSmall)), () => Array.from(CandIter(cSmall)));
    ctx.checkCall("RevIter(bmp) without new", () => Array.from(RefRevIter(rSmall)), () => Array.from(CandRevIter(cSmall)));

    // Iterator self-iterable & early return() / dispose() / Symbol.dispose
    for (const [label, mkRef, mkCand] of [
      ["fwd", () => new RefIter(r, 4), () => new CandIter(c, 4)],
      ["rev", () => new RefRevIter(r, 4), () => new CandRevIter(c, 4)],
    ]) {
      const ri = mkRef();
      const ci = mkCand();
      ctx.checkEqual(`${label}[Symbol.iterator]() === self`, ri[Symbol.iterator]() === ri, ci[Symbol.iterator]() === ci);

      // Step 3 elements then return(999)
      for (let i = 0; i < 3; i++) {
        const rn = ri.next();
        const cn = ci.next();
        ctx.checkEqual(`${label}.next[${i}]`, { value: rn.value, done: rn.done }, { value: cn.value, done: cn.done });
      }
      const rRet = ri.return(999);
      const cRet = ci.return(999);
      ctx.checkEqual(`${label}.return(999)`, { value: rRet.value, done: rRet.done }, { value: cRet.value, done: cRet.done });
      const rAfter = ri.next();
      const cAfter = ci.next();
      ctx.checkEqual(`${label}.next_after_return`, { value: rAfter.value, done: rAfter.done }, { value: cAfter.value, done: cAfter.done });

      // dispose() early
      const ri2 = mkRef();
      const ci2 = mkCand();
      ri2.next();
      ci2.next();
      const rDisp = ri2.dispose(77);
      const cDisp = ci2.dispose(77);
      ctx.checkEqual(`${label}.dispose(77)`, { value: rDisp.value, done: rDisp.done }, { value: cDisp.value, done: cDisp.done });
      ctx.checkEqual(`${label}.after_dispose`, ri2.next().done, ci2.next().done);

      // Symbol.dispose
      if (typeof Symbol.dispose === "symbol") {
        const ri3 = mkRef();
        const ci3 = mkCand();
        ri3.next();
        ci3.next();
        ri3[Symbol.dispose]();
        ci3[Symbol.dispose]();
        ctx.checkEqual(`${label}.after_Symbol.dispose`, ri3.next().done, ci3.next().done);
      }

      // break inside for..of
      const rBreak = [];
      for (const v of mkRef()) {
        rBreak.push(v);
        if (rBreak.length === 5) break;
      }
      const cBreak = [];
      for (const v of mkCand()) {
        cBreak.push(v);
        if (cBreak.length === 5) break;
      }
      ctx.checkEqual(`${label}.for_of_break`, rBreak, cBreak);
    }
  });

  // 3. Array-like higher-order methods: forEach, map, filter, every, some, reduce, reduceRight, find, findIndex
  ctx.test("collection:higher_order_methods", () => {
    const sets = [
      { label: "empty", vals: [] },
      { label: "normal", vals: [5, 10, 15, 20, 100, 65536, 2 ** 31] },
    ];

    for (const { label, vals } of sets) {
      const r = new RefRB(vals);
      const c = new CandRB(vals);
      const thisObj = { mult: 3 };

      // forEach
      const rLog = [];
      const cLog = [];
      const rFE = r.forEach(function (v, idx, self) {
        rLog.push([v, idx, self === r, this?.mult]);
      }, thisObj);
      const cFE = c.forEach(function (v, idx, self) {
        cLog.push([v, idx, self === c, this?.mult]);
      }, thisObj);
      ctx.checkEqual(`${label}.forEach returns this`, rFE === r, cFE === c);
      ctx.checkEqual(`${label}.forEach log`, rLog, cLog);

      // map (default & with output array & thisArg)
      ctx.checkEqual(
        `${label}.map`,
        r.map(function (v, i) {
          return v * this.mult + i;
        }, thisObj),
        c.map(function (v, i) {
          return v * this.mult + i;
        }, thisObj),
      );
      const rOutMap = [-1];
      const cOutMap = [-1];
      ctx.checkEqual(
        `${label}.map(output)`,
        r.map((v) => v + 1, undefined, rOutMap),
        c.map((v) => v + 1, undefined, cOutMap),
      );

      // filter (default & with output array)
      ctx.checkEqual(
        `${label}.filter`,
        r.filter((v, i) => v % 2 === 0 || i === 0),
        c.filter((v, i) => v % 2 === 0 || i === 0),
      );
      ctx.checkEqual(
        `${label}.filter(output)`,
        r.filter((v) => v > 10, undefined, [999]),
        c.filter((v) => v > 10, undefined, [999]),
      );

      // every & some (including early exit call count)
      let rEveryCalls = 0;
      let cEveryCalls = 0;
      ctx.checkEqual(
        `${label}.every(stop)`,
        r.every((v) => {
          rEveryCalls++;
          return v < 20;
        }),
        c.every((v) => {
          cEveryCalls++;
          return v < 20;
        }),
      );
      ctx.checkEqual(`${label}.every call count`, rEveryCalls, cEveryCalls);
      ctx.checkEqual(`${label}.every(all true)`, r.every(() => true), c.every(() => true));

      let rSomeCalls = 0;
      let cSomeCalls = 0;
      ctx.checkEqual(
        `${label}.some(stop)`,
        r.some((v) => {
          rSomeCalls++;
          return v >= 15;
        }),
        c.some((v) => {
          cSomeCalls++;
          return v >= 15;
        }),
      );
      ctx.checkEqual(`${label}.some call count`, rSomeCalls, cSomeCalls);
      ctx.checkEqual(`${label}.some(none)`, r.some(() => false), c.some(() => false));

      // reduce & reduceRight (with and without initialValue)
      const rRedLog = [];
      const cRedLog = [];
      ctx.checkEqual(
        `${label}.reduce(default)`,
        r.reduce((acc, v, i, s) => {
          rRedLog.push([acc, v, i, s === r]);
          return acc + v;
        }),
        c.reduce((acc, v, i, s) => {
          cRedLog.push([acc, v, i, s === c]);
          return acc + v;
        }),
      );
      ctx.checkEqual(`${label}.reduce log`, rRedLog, cRedLog);
      ctx.checkEqual(
        `${label}.reduce(init=':')`,
        r.reduce((acc, v) => `${acc},${v}`, ":"),
        c.reduce((acc, v) => `${acc},${v}`, ":"),
      );

      const rRRLog = [];
      const cRRLog = [];
      ctx.checkEqual(
        `${label}.reduceRight(default)`,
        r.reduceRight((acc, v, i, s) => {
          rRRLog.push([acc, v, i, s === r]);
          return acc + v;
        }),
        c.reduceRight((acc, v, i, s) => {
          cRRLog.push([acc, v, i, s === c]);
          return acc + v;
        }),
      );
      ctx.checkEqual(`${label}.reduceRight log`, rRRLog, cRRLog);
      ctx.checkEqual(
        `${label}.reduceRight(init=':')`,
        r.reduceRight((acc, v) => `${acc},${v}`, ":"),
        c.reduceRight((acc, v) => `${acc},${v}`, ":"),
      );

      // find & findIndex
      ctx.checkEqual(`${label}.find(hit)`, r.find((v) => v > 12), c.find((v) => v > 12));
      ctx.checkEqual(`${label}.find(miss)`, r.find((v) => v === 99999), c.find((v) => v === 99999));
      ctx.checkEqual(`${label}.findIndex(hit)`, r.findIndex((v) => v > 12), c.findIndex((v) => v > 12));
      ctx.checkEqual(`${label}.findIndex(miss)`, r.findIndex((v) => v === 99999), c.findIndex((v) => v === 99999));
    }

    // Non-function callback throws TypeError
    const r = new RefRB([1, 2]);
    const c = new CandRB([1, 2]);
    for (const m of ["forEach", "map", "filter", "every", "some", "reduce", "reduceRight", "find", "findIndex"]) {
      ctx.checkCall(`${m}(null) throws`, () => r[m](null), () => c[m](null));
    }
  });

  // 4. ES Set methods: union, intersection, difference, symmetricDifference, isSupersetOf, isSubsetOf, isDisjointFrom
  ctx.test("collection:set_methods_bitmap_and_Set_and_SetLike", () => {
    const r1 = new RefRB([1, 2, 3, 10, 20]);
    const r2 = new RefRB([2, 3, 4, 20, 30]);
    const c1 = new CandRB([1, 2, 3, 10, 20]);
    const c2 = new CandRB([2, 3, 4, 20, 30]);

    // Against RoaringBitmap32 -> returns RoaringBitmap32
    for (const m of ["union", "intersection", "difference", "symmetricDifference"]) {
      const rr = r1[m](r2);
      const cr = c1[m](c2);
      ctx.checkEqual(`${m}(bmp) instanceof RB`, rr instanceof RefRB, cr instanceof CandRB);
      ctx.checkBitmaps(`${m}(bmp)`, rr, cr, { checkSerialization: false });
    }
    for (const m of ["isSupersetOf", "isSubsetOf", "isDisjointFrom"]) {
      ctx.checkEqual(`${m}(bmp)`, r1[m](r2), c1[m](c2));
      ctx.checkEqual(`${m}(self)`, r1[m](r1), c1[m](c1));
    }

    // Against JS Set -> returns JS Set (for set algebra) or boolean
    const jsSet = new Set([2, 3, 99, "str"]);
    const jsSubset = new Set([1, 3]);
    const jsSuperset = new Set([1, 2, 3, 10, 20, 99]);
    const jsDisjoint = new Set([50, 60]);

    for (const other of [jsSet, jsSubset, jsSuperset, jsDisjoint, new Set()]) {
      for (const m of ["union", "intersection", "difference", "symmetricDifference"]) {
        ctx.checkEqual(`${m}(Set)`, r1[m](other), c1[m](other));
      }
      for (const m of ["isSupersetOf", "isSubsetOf", "isDisjointFrom"]) {
        ctx.checkEqual(`${m}(Set)`, r1[m](other), c1[m](other));
      }
    }

    // Custom ReadonlySetLike object
    const setLike = {
      size: 2,
      has(v) {
        return v === 2 || v === 77;
      },
      *keys() {
        yield 2;
        yield 77;
      },
    };
    for (const m of ["union", "intersection", "difference", "symmetricDifference", "isSupersetOf", "isSubsetOf", "isDisjointFrom"]) {
      ctx.checkEqual(`${m}(SetLike)`, r1[m](setLike), c1[m](setLike));
    }
  });

  // 5. toSorted, toReversed, toSet, toJSON, join, contentToString, toString
  ctx.test("collection:conversions_and_string_formatting", () => {
    const r = new RefRB([10, 20, 30, 40, 50, 2 ** 31]);
    const c = new CandRB([10, 20, 30, 40, 50, 2 ** 31]);

    // toSorted
    ctx.checkEqual("toSorted()", r.toSorted(), c.toSorted());
    ctx.checkEqual("toSorted(desc)", r.toSorted((a, b) => b - a), c.toSorted((a, b) => b - a));
    ctx.checkCall("toSorted(123) throws", () => r.toSorted(123), () => c.toSorted(123));

    // toReversed overloads
    ctx.checkEqual("toReversed()", r.toReversed(), c.toReversed());
    ctx.checkEqual("toReversed(3)", r.toReversed(3), c.toReversed(3));
    ctx.checkEqual("toReversed(0)", r.toReversed(0), c.toReversed(0));
    ctx.checkEqual("toReversed(3, 2)", r.toReversed(3, 2), c.toReversed(3, 2));
    ctx.checkEqual("toReversed(10, 4)", r.toReversed(10, 4), c.toReversed(10, 4));
    ctx.checkEqual("toReversed([99], 3)", r.toReversed([99], 3), c.toReversed([99], 3));
    ctx.checkEqual("toReversed([99,98,97], 2, 1, 1)", r.toReversed([99, 98, 97], 2, 1, 1), c.toReversed([99, 98, 97], 2, 1, 1));

    // toSet overloads
    ctx.checkEqual("toSet()", r.toSet(), c.toSet());
    ctx.checkEqual("toSet(3)", r.toSet(3), c.toSet(3));
    ctx.checkEqual("toSet(existing, 2)", r.toSet(new Set([999]), 2), c.toSet(new Set([999]), 2));

    // toJSON & JSON.stringify
    ctx.checkEqual("toJSON()", r.toJSON(), c.toJSON());
    ctx.checkEqual("JSON.stringify", JSON.stringify(r), JSON.stringify(c));

    // join
    ctx.checkEqual("join()", r.join(), c.join());
    ctx.checkEqual("join('|')", r.join("|"), c.join("|"));
    ctx.checkEqual("join('')", r.join(""), c.join(""));

    // contentToString & toString
    ctx.checkEqual("contentToString()", r.contentToString(), c.contentToString());
    ctx.checkEqual("contentToString(8)", r.contentToString(8), c.contentToString(8));
    ctx.checkEqual("contentToString(0)", r.contentToString(0), c.contentToString(0));
    ctx.checkEqual("toString()", r.toString(), c.toString());
  });
}

module.exports = { runIteratorsSuite };
