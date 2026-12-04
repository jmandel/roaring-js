"use strict";

/**
 * Serialization & Deserialization formats differential suite.
 * Byte-for-byte comparison across portable, croaring, unsafe_frozen_croaring,
 * uint32_array, plus all DeserializationFormat values (including CSV/TSV/NSV/JSON)
 * and cross-deserialization (ref bytes -> cand, cand bytes -> ref).
 * Respects --formats portable vs --formats all.
 */

const { getStandardArchetypes, applySpec, UINT32_MAX } = require("../generators");
const { getEnabledFormats } = require("../compare");

function runFormatsSuite(ctx) {
  const RefRB = ctx.ref.RoaringBitmap32;
  const CandRB = ctx.cand.RoaringBitmap32;
  const enabled = getEnabledFormats(ctx.opts.formats);
  const archetypes = getStandardArchetypes();

  // Check exported format enums
  ctx.test("format_enums_exported", () => {
    if (enabled.portable && !enabled.croaring) {
      // In portable-only mode, verify portable constant exists on SerializationFormat/DeserializationFormat if exported
      ctx.checkEqual("SerializationFormat.portable", ctx.ref.SerializationFormat.portable, ctx.cand.SerializationFormat?.portable);
      ctx.checkEqual("DeserializationFormat.portable", ctx.ref.DeserializationFormat.portable, ctx.cand.DeserializationFormat?.portable);
    } else {
      ctx.checkEqual("SerializationFormat", ctx.ref.SerializationFormat, ctx.cand.SerializationFormat);
      ctx.checkEqual("DeserializationFormat", ctx.ref.DeserializationFormat, ctx.cand.DeserializationFormat);
      ctx.checkEqual("FrozenViewFormat", ctx.ref.FrozenViewFormat, ctx.cand.FrozenViewFormat);
    }
  });

  // Binary formats to test based on --formats mode
  const binaryFormats = [
    { key: "portable_bool", serArg: true, deserArg: true, enabled: enabled.portable },
    { key: "portable_str", serArg: "portable", deserArg: "portable", enabled: enabled.portable },
    { key: "croaring_bool", serArg: false, deserArg: false, enabled: enabled.croaring },
    { key: "croaring_str", serArg: "croaring", deserArg: "croaring", enabled: enabled.croaring },
    {
      key: "unsafe_frozen_croaring",
      serArg: "unsafe_frozen_croaring",
      deserArg: "unsafe_frozen_croaring",
      enabled: enabled.unsafe_frozen_croaring,
    },
    {
      key: "uint32_array",
      serArg: "uint32_array",
      deserArg: "uint32_array",
      enabled: enabled.uint32_array,
    },
  ];

  for (const fmt of binaryFormats) {
    if (!fmt.enabled) {
      ctx.skip(`format:${fmt.key}`, `disabled by --formats ${ctx.opts.formats}`);
      continue;
    }

    for (const spec of archetypes) {
      ctx.test(`format:${fmt.key}:${spec.name}`, () => {
        const r = applySpec(RefRB, spec);
        const c = applySpec(CandRB, spec);

        // 1. Exact serialized byte size (checkCall handles formats where getSerializationSizeInBytes throws, e.g. uint32_array)
        const sizeRes = ctx.checkCall(
          `${fmt.key}.getSerializationSizeInBytes`,
          () => r.getSerializationSizeInBytes(fmt.serArg),
          () => c.getSerializationSizeInBytes(fmt.serArg),
        );

        // 2. Byte-for-byte serialized bytes
        const rBuf = r.serialize(fmt.serArg);
        const cBuf = c.serialize(fmt.serArg);
        ctx.checkEqual(`${fmt.key}.bytes`, rBuf, cBuf);
        if (!sizeRes.threw) {
          ctx.checkEqual(`${fmt.key}.buf_len_matches_reported_size`, sizeRes.refVal, cBuf.length);
        }

        // 3. Static deserialize round-trip (own bytes)
        const rRT = RefRB.deserialize(rBuf, fmt.deserArg);
        const cRT = CandRB.deserialize(cBuf, fmt.deserArg);
        ctx.checkBitmaps(`${fmt.key}.roundtrip`, rRT, cRT, { checkSerialization: false });

        // 4. Cross-deserialization: ref bytes -> cand, cand bytes -> ref
        const cFromRef = CandRB.deserialize(rBuf, fmt.deserArg);
        const rFromCand = RefRB.deserialize(cBuf, fmt.deserArg);
        ctx.checkBitmaps(`${fmt.key}.cand_from_ref_bytes`, rRT, cFromRef, { checkSerialization: false });
        ctx.checkBitmaps(`${fmt.key}.ref_from_cand_bytes`, rFromCand, cRT, { checkSerialization: false });

        // 5. Instance deserialize (into a non-empty bitmap to ensure old state is cleared)
        const rInst = new RefRB([777, 888, 999999]);
        const cInst = new CandRB([777, 888, 999999]);
        ctx.checkCall(
          `${fmt.key}.instance_deserialize`,
          () => rInst.deserialize(rBuf, fmt.deserArg) === rInst,
          () => cInst.deserialize(cBuf, fmt.deserArg) === cInst,
        );
        ctx.checkBitmaps(`${fmt.key}.instance_deserialize_result`, rInst, cInst, { checkSerialization: false });
      });
    }
  }

  // Test unsafe_frozen_portable deserialization (uses portable bytes)
  if (enabled.unsafe_frozen_portable) {
    for (const spec of archetypes) {
      ctx.test(`format:unsafe_frozen_portable_deser:${spec.name}`, () => {
        const r = applySpec(RefRB, spec);
        const c = applySpec(CandRB, spec);
        const rBuf = r.serialize("portable");
        const cBuf = c.serialize("portable");
        ctx.checkEqual("portable_bytes", rBuf, cBuf);

        const rDeser = RefRB.deserialize(rBuf, "unsafe_frozen_portable");
        const cDeser = CandRB.deserialize(cBuf, "unsafe_frozen_portable");
        ctx.checkBitmaps(`unsafe_frozen_portable.${spec.name}`, rDeser, cDeser, { checkSerialization: false });
      });
    }
  } else {
    ctx.skip("format:unsafe_frozen_portable_deser", `disabled by --formats ${ctx.opts.formats}`);
  }

  // Serialize buffer overloads & input buffer view types (Uint8Array with byteOffset, ArrayBuffer, Buffer)
  ctx.test("serialize_and_deserialize_buffer_overloads", () => {
    const r = applySpec(RefRB, archetypes.find((a) => a.name === "mixed_all_container_types"));
    const c = applySpec(CandRB, archetypes.find((a) => a.name === "mixed_all_container_types"));

    const testFormats = enabled.croaring ? ["portable", "croaring"] : ["portable"];
    for (const fmt of testFormats) {
      const sz = r.getSerializationSizeInBytes(fmt);

      // (format, exactBuffer)
      const rExact = Buffer.alloc(sz);
      const cExact = Buffer.alloc(sz);
      const rOut1 = r.serialize(fmt, rExact);
      const cOut1 = c.serialize(fmt, cExact);
      ctx.checkEqual(`${fmt}.exact_buf_bytes`, rOut1, cOut1);
      ctx.checkEqual(`${fmt}.exact_buf_same_ref`, rOut1 === rExact, cOut1 === cExact);

      // (format, oversizedBuffer) -> returns slice of exact length
      const rOver = Buffer.alloc(sz + 64, 0xaa);
      const cOver = Buffer.alloc(sz + 64, 0xaa);
      const rOut2 = r.serialize(fmt, rOver);
      const cOut2 = c.serialize(fmt, cOver);
      ctx.checkEqual(`${fmt}.over_buf_bytes`, rOut2, cOut2);

      // (outputBuffer, format) swapped overload
      const rSwap = Buffer.alloc(sz + 16);
      const cSwap = Buffer.alloc(sz + 16);
      ctx.checkCall(
        `${fmt}.swapped_args`,
        () => r.serialize(rSwap, fmt),
        () => c.serialize(cSwap, fmt),
      );

      // (format, undersizedBuffer) -> should throw on both
      if (sz > 1) {
        ctx.checkCall(
          `${fmt}.undersized_throws`,
          () => r.serialize(fmt, Buffer.alloc(sz - 1)),
          () => c.serialize(fmt, Buffer.alloc(sz - 1)),
        );
      }

      // Uint8Array with non-zero byteOffset into larger ArrayBuffer
      const bigAB = new ArrayBuffer(sz + 32);
      const view = new Uint8Array(bigAB, 17, sz);
      view.set(rOut1);
      const rFromView = RefRB.deserialize(view, fmt);
      const cFromView = CandRB.deserialize(view, fmt);
      ctx.checkBitmaps(`${fmt}.deserialize_subarray_view`, rFromView, cFromView, { checkSerialization: false });

      // Raw ArrayBuffer
      const exactAB = rOut1.buffer.slice(rOut1.byteOffset, rOut1.byteOffset + rOut1.byteLength);
      const rFromAB = RefRB.deserialize(exactAB, fmt);
      const cFromAB = CandRB.deserialize(exactAB, fmt);
      ctx.checkBitmaps(`${fmt}.deserialize_ArrayBuffer`, rFromAB, cFromAB, { checkSerialization: false });
    }
  });

  // Text DeserializationFormat values (csv, tsv, nsv, json_array)
  if (enabled.text) {
    ctx.test("deserialization_text_formats", () => {
      const cases = [
        ["comma_separated_values", ""],
        ["comma_separated_values", "0"],
        ["comma_separated_values", `10,20,30,10,0,${UINT32_MAX}`],
        ["tab_separated_values", ""],
        ["tab_separated_values", `1\t2\t65536\t${UINT32_MAX}`],
        ["newline_separated_values", ""],
        ["newline_separated_values", `5\n10\n100\n${2 ** 24}\n${UINT32_MAX}\n`],
        ["json_array", "[]"],
        ["json_array", `[0, 1, 65535, 65536, ${2 ** 31}, ${UINT32_MAX}]`],
      ];

      for (const [fmt, text] of cases) {
        const buf = Buffer.from(text, "utf8");
        const rRes = ctx.checkCall(
          `deserialize(${fmt}, ${JSON.stringify(text)})`,
          () => RefRB.deserialize(buf, fmt).toArray(),
          () => CandRB.deserialize(buf, fmt).toArray(),
        );
        void rRes;
      }
    });
  } else {
    ctx.skip("deserialization_text_formats", `disabled by --formats ${ctx.opts.formats}`);
  }

  // Error handling: missing/invalid format, truncated/corrupt buffers
  ctx.test("serialization_error_handling", () => {
    const r = new RefRB([1, 2, 3, 100000]);
    const c = new CandRB([1, 2, 3, 100000]);
    const validPortable = r.serialize("portable");

    // Missing format arg
    ctx.checkCall("serialize()", () => r.serialize(), () => c.serialize());
    ctx.checkCall("serialize('bogus')", () => r.serialize("bogus"), () => c.serialize("bogus"));
    ctx.checkCall("getSerializationSizeInBytes()", () => r.getSerializationSizeInBytes(), () => c.getSerializationSizeInBytes());
    ctx.checkCall("getSerializationSizeInBytes('bogus')", () => r.getSerializationSizeInBytes("bogus"), () => c.getSerializationSizeInBytes("bogus"));
    ctx.checkCall("deserialize(valid)", () => RefRB.deserialize(validPortable), () => CandRB.deserialize(validPortable));
    ctx.checkCall("deserialize(valid, 'bogus')", () => RefRB.deserialize(validPortable, "bogus"), () => CandRB.deserialize(validPortable, "bogus"));

    // Truncated / garbage portable buffers
    for (const bad of [Buffer.alloc(0), Buffer.from([1, 2, 3]), validPortable.subarray(0, validPortable.length - 1), Buffer.alloc(32, 0xff)]) {
      ctx.checkCall(
        `deserialize(bad len=${bad.length}, portable)`,
        () => RefRB.deserialize(bad, "portable").toArray(),
        () => CandRB.deserialize(bad, "portable").toArray(),
      );
    }
    ctx.checkCall("deserialize(null, portable)", () => RefRB.deserialize(null, "portable").toArray(), () => CandRB.deserialize(null, "portable").toArray());
    ctx.checkCall(
      "deserialize(undefined, portable)",
      () => RefRB.deserialize(undefined, "portable").toArray(),
      () => CandRB.deserialize(undefined, "portable").toArray(),
    );
  });
}

module.exports = { runFormatsSuite };
