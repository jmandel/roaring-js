use crate::croaring::*;
use crate::handle::*;
use crate::kernels::*;
use crate::portable::*;
use crate::MixedView;

fn make_rng(mut seed: u32) -> impl FnMut() -> u32 {
    move || {
        seed = seed.wrapping_add(0x6D2B79F5);
        let mut t = (seed ^ (seed >> 15)).wrapping_mul(1 | seed);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        t ^ (t >> 14)
    }
}

fn to_portable_bytes(bm: &OwnedBitmap) -> Vec<u8> {
    let mut out = Vec::new();
    let mut headers = Vec::new();
    let (s, l) = bm.to_portable(&mut out, &mut headers);
    out[s..s + l].to_vec()
}

fn bm_to_vec(bm: &OwnedBitmap) -> Vec<u32> {
    let mut out = vec![0u32; bm.total_card as usize];
    let n = bitmap_range_u32(bm, 0, bm.total_card as u32, out.as_mut_ptr());
    out.truncate(n as usize);
    out
}

fn bm_from_slice(vals: &[u32]) -> OwnedBitmap {
    let mut sorted = vals.to_vec();
    let mut tmp = Vec::new();
    radix_sort_u32(&mut sorted, &mut tmp);
    let mut sink = OwnedBitmapSink::with_capacity(16);
    let mut scratch = KernelScratch::new();
    emit_sorted_u32(&sorted, &mut sink, &mut scratch);
    sink.finish()
}

fn make_all_3_types_bm() -> OwnedBitmap {
    let mut scratch = KernelScratch::new();
    let mut bm = OwnedBitmap::new();
    // Key 0: Array (100 scattered elements)
    for i in 0..100u32 {
        bm.add(i * 17);
    }
    // Key 1: Bitset (5000 even elements)
    for i in 0..5000u32 {
        bm.add((1 << 16) | (i * 2));
    }
    // Key 2: Run (several ranges)
    bm.add_range((2 << 16) + 100, (2 << 16) + 1000, &mut scratch);
    bm.add_range((2 << 16) + 2000, (2 << 16) + 5000, &mut scratch);
    // Key 65535: includes u32::MAX!
    bm.add(u32::MAX - 10);
    bm.add(u32::MAX);
    assert_eq!(bm.tracked_bytes, bm.compute_heap_bytes());
    bm
}

#[test]
fn test_empty_portable_exact_bytes() {
    let bm = OwnedBitmap::new();
    let bytes = to_portable_bytes(&bm);
    assert_eq!(bytes, vec![0x3a, 0x30, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
    assert_eq!(PortableView::validate(&bytes), Some((0, 8)));
    let rt = OwnedBitmap::from_portable(&bytes).unwrap();
    assert_eq!(rt.total_card, 0);
    assert_eq!(bitmap_minimum(&rt), u32::MAX);
    assert_eq!(bitmap_maximum(&rt), 0);
}

#[test]
fn test_portable_validation_rejects_corrupt_and_accepts_trailing() {
    let bm = make_all_3_types_bm();
    let valid = to_portable_bytes(&bm);
    assert_eq!(
        PortableView::validate(&valid),
        Some((bm.total_card, valid.len()))
    );

    // Trailing bytes accepted (matching CRoaring), exact length reported
    let mut with_trailing = valid.clone();
    with_trailing.extend_from_slice(&[0xde, 0xad, 0xbe, 0xef]);
    assert_eq!(
        PortableView::validate(&with_trailing),
        Some((bm.total_card, valid.len()))
    );

    // Truncated buffers rejected
    for trunc in 0..valid.len() {
        assert_eq!(PortableView::validate(&valid[..trunc]), None, "trunc={}", trunc);
    }

    // Bad cookie rejected
    let mut bad_cookie = valid.clone();
    bad_cookie[0] ^= 0xff;
    assert_eq!(PortableView::validate(&bad_cookie), None);

    // Unsorted / duplicate array elements rejected
    let arr_bm = bm_from_slice(&[10, 20, 30]);
    let arr_bytes = to_portable_bytes(&arr_bm);
    assert_eq!(PortableView::validate(&arr_bytes), Some((3, arr_bytes.len())));
    let mut dup_arr = arr_bytes.clone();
    let n = dup_arr.len();
    dup_arr[n - 2] = 20; // [10, 20, 20]
    dup_arr[n - 1] = 0;
    assert_eq!(PortableView::validate(&dup_arr), None);
    let mut unsort_arr = arr_bytes.clone();
    unsort_arr[n - 2] = 15; // [10, 20, 15]
    unsort_arr[n - 1] = 0;
    assert_eq!(PortableView::validate(&unsort_arr), None);

    // Touching / overlapping / out-of-range runs rejected
    let mut run_bm = OwnedBitmap::new();
    let mut scratch = KernelScratch::new();
    run_bm.add_range(0, 100, &mut scratch);
    run_bm.add_range(200, 300, &mut scratch);
    let run_bytes = to_portable_bytes(&run_bm);
    assert_eq!(PortableView::validate(&run_bytes), Some((200, run_bytes.len())));
    // Touching: change second run start from 200 to 100
    let mut touch = run_bytes.clone();
    let rl = touch.len();
    touch[rl - 4] = 100;
    touch[rl - 3] = 0;
    assert_eq!(PortableView::validate(&touch), None);
    // Out of range: start = 65530, len_m1 = 99 => end = 65629 > 65535
    let mut oor = run_bytes.clone();
    oor[rl - 4] = (65530u16 & 0xFF) as u8;
    oor[rl - 3] = (65530u16 >> 8) as u8;
    assert_eq!(PortableView::validate(&oor), None);
    // Wrong run cardinality
    let mut bad_card = run_bytes.clone();
    bad_card[7] = 50; // card-1 in header
    assert_eq!(PortableView::validate(&bad_card), None);

    // Wrong bitset cardinality rejected
    let mut bs_bm = OwnedBitmap::new();
    for i in 0..5000u32 {
        bs_bm.add(i * 2);
    }
    let mut bs_bytes = to_portable_bytes(&bs_bm);
    assert_eq!(PortableView::validate(&bs_bytes), Some((5000, bs_bytes.len())));
    bs_bytes[10] ^= 1; // corrupt card-1
    assert_eq!(PortableView::validate(&bs_bytes), None);
}

#[test]
fn test_all_9_container_pairs_and_relations() {
    let mut scratch = KernelScratch::new();
    // Build 3 containers of each type (Array, Bitset, Run) with overlapping values in key 0
    let mut arr_a = OwnedBitmap::new();
    for i in 0..300u32 {
        arr_a.add(i * 5);
    }
    let mut arr_b = OwnedBitmap::new();
    for i in 0..400u32 {
        arr_b.add(i * 3);
    }

    let mut bs_a = OwnedBitmap::new();
    for i in 0..5000u32 {
        bs_a.add(i * 2);
    }
    let mut bs_b = OwnedBitmap::new();
    for i in 0..6000u32 {
        bs_b.add(i * 3);
    }

    let mut run_a = OwnedBitmap::new();
    run_a.add_range(100, 6000, &mut scratch);
    run_a.add_range(10000, 12000, &mut scratch);
    let mut run_b = OwnedBitmap::new();
    run_b.add_range(500, 3000, &mut scratch);
    run_b.add_range(5500, 15000, &mut scratch);

    let set_a = [arr_a, bs_a, run_a];
    let set_b = [arr_b, bs_b, run_b];

    for a in &set_a {
        let va = bm_to_vec(a);
        let fa_bytes = to_portable_bytes(a);
        let fa = PortableView::parse_unchecked(&fa_bytes).unwrap();
        for b in &set_b {
            let vb = bm_to_vec(b);
            let fb_bytes = to_portable_bytes(b);
            let fb = PortableView::parse_unchecked(&fb_bytes).unwrap();

            // Reference set operations
            let mut ref_and = Vec::new();
            let mut ref_or = Vec::new();
            let mut ref_andnot = Vec::new();
            let mut ref_xor = Vec::new();
            let (mut i, mut j) = (0, 0);
            while i < va.len() && j < vb.len() {
                if va[i] < vb[j] {
                    ref_or.push(va[i]);
                    ref_andnot.push(va[i]);
                    ref_xor.push(va[i]);
                    i += 1;
                } else if vb[j] < va[i] {
                    ref_or.push(vb[j]);
                    ref_xor.push(vb[j]);
                    j += 1;
                } else {
                    ref_and.push(va[i]);
                    ref_or.push(va[i]);
                    i += 1;
                    j += 1;
                }
            }
            while i < va.len() {
                ref_or.push(va[i]);
                ref_andnot.push(va[i]);
                ref_xor.push(va[i]);
                i += 1;
            }
            while j < vb.len() {
                ref_or.push(vb[j]);
                ref_xor.push(vb[j]);
                j += 1;
            }

            // Test all 4 hybrid combinations: HH, HF, FH, FF
            let pairs: [(MixedView<'_>, MixedView<'_>); 4] = [
                (MixedView::Handle(a), MixedView::Handle(b)),
                (MixedView::Handle(a), MixedView::Flat(PortableView::parse_unchecked(&fb_bytes).unwrap())),
                (MixedView::Flat(PortableView::parse_unchecked(&fa_bytes).unwrap()), MixedView::Handle(b)),
                (
                    MixedView::Flat(PortableView::parse_unchecked(&fa_bytes).unwrap()),
                    MixedView::Flat(PortableView::parse_unchecked(&fb_bytes).unwrap()),
                ),
            ];
            let _ = (&fa, &fb);
            for (ma, mb) in &pairs {
                let mut out_and = OwnedBitmapSink::with_capacity(4);
                bitmap_and(ma, mb, &mut out_and, &mut scratch);
                assert_eq!(bm_to_vec(&out_and.finish()), ref_and);

                let mut out_or = OwnedBitmapSink::with_capacity(4);
                bitmap_or(ma, mb, &mut out_or, &mut scratch);
                assert_eq!(bm_to_vec(&out_or.finish()), ref_or);

                let mut out_an = OwnedBitmapSink::with_capacity(4);
                bitmap_andnot(ma, mb, &mut out_an, &mut scratch);
                assert_eq!(bm_to_vec(&out_an.finish()), ref_andnot);

                let mut out_xor = OwnedBitmapSink::with_capacity(4);
                bitmap_xor(ma, mb, &mut out_xor, &mut scratch);
                assert_eq!(bm_to_vec(&out_xor.finish()), ref_xor);

                assert_eq!(bitmap_and_card(ma, mb), ref_and.len() as u64);
                assert_eq!(bitmap_intersects(ma, mb), !ref_and.is_empty());
                assert_eq!(bitmap_is_equal(ma, mb), va == vb);
                assert_eq!(bitmap_is_subset(ma, mb), ref_and.len() == va.len());
            }
        }
    }
}

#[test]
fn test_cross_type_equality_and_subset() {
    let mut scratch = KernelScratch::new();
    // Same exact elements [0..5000) as Run vs Bitset
    let mut bm_run = OwnedBitmap::new();
    bm_run.add_range(0, 5000, &mut scratch);
    let mut bm_bs = bm_run.clone_bitmap();
    assert!(bm_bs.remove_run_compression());
    assert!(!bm_bs.remove_run_compression());
    assert!(bitmap_is_equal(&bm_run, &bm_bs));
    assert!(bitmap_is_subset(&bm_run, &bm_bs));
    assert!(bitmap_is_subset(&bm_bs, &bm_run));

    // Same exact elements [0..100) as Run vs Array
    let mut bm_r2 = OwnedBitmap::new();
    bm_r2.add_range(0, 100, &mut scratch);
    let mut bm_a2 = bm_r2.clone_bitmap();
    assert!(bm_a2.remove_run_compression());
    assert!(bitmap_is_equal(&bm_r2, &bm_a2));
    assert!(bitmap_is_subset(&bm_a2, &bm_run));
    assert!(bitmap_is_subset(&bm_r2, &bm_bs));
    assert!(!bitmap_is_subset(&bm_run, &bm_a2));
}

#[test]
fn test_full_u32_range_and_u32_max() {
    let mut scratch = KernelScratch::new();
    let mut sink = OwnedBitmapSink::with_capacity(65536);
    bitmap_from_range(0, 1u64 << 32, 1, &mut sink, &mut scratch);
    let mut full = sink.finish();
    assert_eq!(full.total_card, 1u64 << 32);
    assert_eq!(full.num_containers(), 65536);
    assert_eq!(bitmap_minimum(&full), 0);
    assert_eq!(bitmap_maximum(&full), u32::MAX);
    assert!(bitmap_has(&full, 0));
    assert!(bitmap_has(&full, u32::MAX));
    assert!(bitmap_has_range(&full, 0, 1u64 << 32));
    assert_eq!(bitmap_rank(&full, u32::MAX), 1u64 << 32);
    assert_eq!(bitmap_select(&full, u32::MAX), u32::MAX as f64);
    assert_eq!(bitmap_range_cardinality(&full, 0, 1u64 << 32), 1u64 << 32);

    // Pop u32::MAX and shift 0
    assert_eq!(full.pop(), u32::MAX as f64);
    assert_eq!(full.shift(), 0.0);
    assert_eq!(full.total_card, (1u64 << 32) - 2);
    assert_eq!(full.tracked_bytes, full.compute_heap_bytes());
    assert!(!bitmap_has(&full, 0));
    assert!(!bitmap_has(&full, u32::MAX));
    assert!(!bitmap_has_range(&full, 0, 1u64 << 32));
    assert!(bitmap_has_range(&full, 1, (1u64 << 32) - 1));

    // Flip full range -> leaves only {0, u32::MAX}!
    full.flip_range(0, 1u64 << 32, &mut scratch);
    assert_eq!(bm_to_vec(&full), vec![0, u32::MAX]);
    assert_eq!(full.tracked_bytes, full.compute_heap_bytes());
}

#[test]
fn test_add_offset_all_types_and_signs() {
    let bm = make_all_3_types_bm();
    let orig = bm_to_vec(&bm);
    let mut scratch = KernelScratch::new();

    for offset in [
        0i64,
        1,
        -1,
        10,
        -10,
        65000,
        -65000,
        65536,
        -65536,
        100_000,
        -100_000,
        (1i64 << 32) - 1,
        -(1i64 << 32) + 1,
        1i64 << 32,
        -(1i64 << 32),
    ] {
        let mut sink = OwnedBitmapSink::with_capacity(bm.num_containers() + 1);
        bitmap_add_offset(&bm, offset, &mut sink, &mut scratch);
        let shifted = sink.finish();

        let expected: Vec<u32> = orig
            .iter()
            .filter_map(|&v| {
                let s = (v as i64) + offset;
                if (0..=(u32::MAX as i64)).contains(&s) {
                    Some(s as u32)
                } else {
                    None
                }
            })
            .collect();
        assert_eq!(bm_to_vec(&shifted), expected, "offset={}", offset);
        // Also verify portable round-trip
        let p = to_portable_bytes(&shifted);
        assert_eq!(
            PortableView::validate(&p),
            Some((expected.len() as u64, p.len())),
            "portable invalid for offset={}",
            offset
        );
    }
}

#[test]
fn test_run_optimize_matches_croaring_boundaries() {
    let mut scratch = KernelScratch::new();
    // [0..3) -> stays Array (6 vs 6 tie favors array)
    let mut b3 = bm_from_slice(&[0, 1, 2]);
    assert!(!b3.run_optimize(&mut scratch));
    assert!(matches!(b3.containers[0], OwnedContainer::Array(_)));

    // [0..4) -> becomes Run (6 < 8)
    let mut b4 = bm_from_slice(&[0, 1, 2, 3]);
    assert!(b4.run_optimize(&mut scratch));
    assert!(matches!(b4.containers[0], OwnedContainer::Run(_, 4)));

    // Remove 3 -> Run(3) stays Run on run_optimize (6 > 6 is false)
    assert!(b4.remove(3));
    assert!(b4.run_optimize(&mut scratch));
    assert!(matches!(b4.containers[0], OwnedContainer::Run(_, 3)));

    // Remove 2 -> Run(2) converts back to Array (6 > 4 is true)
    assert!(b4.remove(2));
    assert!(!b4.run_optimize(&mut scratch));
    assert!(matches!(b4.containers[0], OwnedContainer::Array(_)));
}

#[test]
fn test_cursor_iter_forward_and_reverse_all_chunk_sizes() {
    let bm = make_all_3_types_bm();
    let expected = bm_to_vec(&bm);
    let mut expected_rev = expected.clone();
    expected_rev.reverse();

    for chunk in [1u32, 2, 3, 7, 16, 63, 64, 65, 256, 2048, 100000] {
        // Forward
        let mut got = Vec::new();
        let mut c_idx = 0u32;
        let mut inner = 0u32;
        let mut buf = vec![0u32; chunk as usize];
        let mut st = [0u32; 2];
        loop {
            let n = bitmap_iter_chunk(&bm, c_idx, inner, buf.as_mut_ptr(), chunk, false, st.as_mut_ptr());
            if n == 0 {
                break;
            }
            got.extend_from_slice(&buf[..n as usize]);
            c_idx = st[0];
            inner = st[1];
        }
        assert_eq!(got, expected, "fwd chunk={}", chunk);

        // Reverse
        let mut got_rev = Vec::new();
        c_idx = u32::MAX;
        inner = u32::MAX;
        loop {
            let n = bitmap_iter_chunk(&bm, c_idx, inner, buf.as_mut_ptr(), chunk, true, st.as_mut_ptr());
            if n == 0 {
                break;
            }
            got_rev.extend_from_slice(&buf[..n as usize]);
            c_idx = st[0];
            inner = st[1];
        }
        assert_eq!(got_rev, expected_rev, "rev chunk={}", chunk);
    }

    // Also test to_u32_reversed with skip_from_end
    for skip in [0u64, 1, 5, 100, expected.len() as u64 - 1, expected.len() as u64, expected.len() as u64 + 10] {
        let mut buf = vec![0u32; 250];
        let n = bitmap_to_u32_reversed(&bm, skip, 250, buf.as_mut_ptr()) as usize;
        let exp_slice: Vec<u32> = expected_rev.iter().skip(skip as usize).take(250).copied().collect();
        assert_eq!(&buf[..n], exp_slice.as_slice(), "skip={}", skip);
    }
}

#[test]
fn test_or_many_and_xor_many() {
    let mut rng = make_rng(0x1234_5678);
    let mut bms = Vec::new();
    let mut ref_vecs = Vec::new();
    for k in 0..15 {
        let mut vals = Vec::new();
        for _ in 0..300 {
            let hi = (rng() % 5) << 16;
            let lo = rng() % 5000;
            vals.push(hi | lo);
        }
        let mut bm = bm_from_slice(&vals);
        if k % 3 == 0 {
            let mut s = KernelScratch::new();
            bm.add_range(((k as u64 % 5) * 65536) + 100, ((k as u64 % 5) * 65536) + 500, &mut s);
        }
        ref_vecs.push(bm_to_vec(&bm));
        bms.push(bm);
    }

    let mut scratch = KernelScratch::new();
    let mut entries = Vec::new();

    // or_many
    let mut or_sink = OwnedBitmapSink::with_capacity(16);
    bitmap_or_many(&bms, &mut or_sink, &mut scratch, &mut entries);
    let or_res = bm_to_vec(&or_sink.finish());

    let mut exp_or = Vec::new();
    for v in &ref_vecs {
        exp_or.extend_from_slice(v);
    }
    exp_or.sort_unstable();
    exp_or.dedup();
    assert_eq!(or_res, exp_or);

    // xor_many
    let mut xor_sink = OwnedBitmapSink::with_capacity(16);
    bitmap_xor_many(&bms, &mut xor_sink, &mut scratch, &mut entries);
    let xor_res = bm_to_vec(&xor_sink.finish());

    let mut counts = std::collections::BTreeMap::<u32, usize>::new();
    for v in &ref_vecs {
        for &x in v {
            *counts.entry(x).or_insert(0) += 1;
        }
    }
    let exp_xor: Vec<u32> = counts
        .into_iter()
        .filter_map(|(k, c)| if c % 2 == 1 { Some(k) } else { None })
        .collect();
    assert_eq!(xor_res, exp_xor);
}

#[test]
fn test_incremental_tracked_bytes_and_slab() {
    let mut slab = HandleSlab::new();
    let mut scratch = KernelScratch::new();
    let h1 = slab.insert(OwnedBitmap::new());
    let h2 = slab.insert(OwnedBitmap::new());
    let mut rng = make_rng(0xCAFE_BABE);

    for _ in 0..2000 {
        let v = (rng() % 3) * 65536 + (rng() % 6000);
        slab.mutate(h1, |bm| {
            bm.add(v);
            assert_eq!(bm.tracked_bytes, bm.compute_heap_bytes());
        });
    }
    // Promote container 0 past 4096 -> Bitset, then remove back below 4096 -> Array
    for i in 0..4200u32 {
        slab.mutate(h2, |bm| {
            bm.add(i * 2);
            assert_eq!(bm.tracked_bytes, bm.compute_heap_bytes());
        });
    }
    for i in 0..200u32 {
        slab.mutate(h2, |bm| {
            bm.remove(i * 2);
            assert_eq!(bm.tracked_bytes, bm.compute_heap_bytes());
        });
    }
    slab.mutate(h1, |bm| {
        bm.add_range(10, 5000, &mut scratch);
        assert_eq!(bm.tracked_bytes, bm.compute_heap_bytes());
        bm.remove_range(100, 300, &mut scratch);
        assert_eq!(bm.tracked_bytes, bm.compute_heap_bytes());
        bm.pop();
        bm.shift();
        assert_eq!(bm.tracked_bytes, bm.compute_heap_bytes());
        bm.shrink_to_fit();
        assert_eq!(bm.tracked_bytes, bm.compute_heap_bytes());
    });

    let expected_live = slab.get(h1).unwrap().compute_heap_bytes()
        + slab.get(h2).unwrap().compute_heap_bytes();
    assert_eq!(slab.live_bytes, expected_live);
    assert_eq!(slab.live_count, 2);

    slab.swap(h1, h2);
    assert_eq!(slab.live_bytes, expected_live);

    slab.free(h1);
    slab.free(h2);
    assert_eq!(slab.live_bytes, 0);
    assert_eq!(slab.live_count, 0);
}

#[test]
fn test_range_queries_and_statistics() {
    let bm = make_all_3_types_bm();
    let elems = bm_to_vec(&bm);

    // Statistics
    let mut stats = [0.0f64; 13];
    bitmap_statistics(&bm, stats.as_mut_ptr());
    assert_eq!(stats[0], 4.0); // containers
    assert_eq!(stats[1], 2.0); // array containers (key 0 and key 65535)
    assert_eq!(stats[2], 1.0); // run container (key 2)
    assert_eq!(stats[3], 1.0); // bitset container (key 1)
    assert_eq!(stats[10], u32::MAX as f64); // maxValue
    assert_eq!(stats[11], 0.0); // minValue
    assert_eq!(stats[12], elems.len() as f64); // size

    // Range queries against brute-force reference
    let ranges: [(u64, u64); 8] = [
        (0, 1),
        (0, 100),
        (65536, 65536 + 10000),
        ((2 << 16) + 100, (2 << 16) + 1000),
        ((2 << 16) + 100, (2 << 16) + 1001),
        ((2 << 16) + 1000, (2 << 16) + 2000),
        ((u32::MAX - 10) as u64, 1u64 << 32),
        (0, 1u64 << 32),
    ];
    for (s, e) in ranges {
        let cnt = elems.iter().filter(|&&v| (v as u64) >= s && (v as u64) < e).count() as u64;
        assert_eq!(bitmap_range_cardinality(&bm, s, e), cnt, "range [{}, {})", s, e);
        assert_eq!(bitmap_intersects_with_range(&bm, s, e), cnt > 0, "intersects [{}, {})", s, e);
        assert_eq!(bitmap_has_range(&bm, s, e), cnt == (e - s), "has_range [{}, {})", s, e);
    }
}

#[test]
fn test_croaring_format_roundtrip_and_modes() {
    let mut out = Vec::new();
    let mut headers = Vec::new();
    let mut scratch = KernelScratch::new();
    let mut radix_tmp = Vec::new();

    // 1. Empty bitmap -> compact array mode: [1, 0, 0, 0, 0] (5 bytes)
    let empty = OwnedBitmap::new();
    assert_eq!(view_croaring_size(&empty), 5);
    let (s, l) = view_serialize_croaring(&empty, &mut out);
    assert_eq!(&out[s..s + l], &[1, 0, 0, 0, 0]);
    let mut rt_out = Vec::new();
    let (rs, rl, rc) =
        deserialize_croaring_to_portable(&out[s..s + l], &mut rt_out, &mut headers, &mut scratch, &mut radix_tmp)
            .unwrap();
    assert_eq!(rc, 0);
    assert_eq!(&rt_out[rs..rs + rl], &[0x3a, 0x30, 0, 0, 0, 0, 0, 0]);

    // 2. Tiny 2-element bitmap -> array mode: portable=8+8+4=20, array=4+8=12 -> 13 bytes
    let tiny = bm_from_slice(&[42, u32::MAX]);
    assert_eq!(view_croaring_size(&tiny), 13);
    let (s, l) = view_serialize_croaring(&tiny, &mut out);
    assert_eq!(l, 13);
    assert_eq!(out[s], CROARING_SERIALIZATION_ARRAY_UINT32);
    let (rs, rl, rc) =
        deserialize_croaring_to_portable(&out[s..s + l], &mut rt_out, &mut headers, &mut scratch, &mut radix_tmp)
            .unwrap();
    assert_eq!(rc, 2);
    let rt_bm = OwnedBitmap::from_portable(&rt_out[rs..rs + rl]).unwrap();
    assert_eq!(bm_to_vec(&rt_bm), vec![42, u32::MAX]);

    // 3. Large mixed bitmap (array + bitset + run) -> container mode (byte[0] == 2)
    let mixed = make_all_3_types_bm();
    let port_bytes = to_portable_bytes(&mixed);
    assert_eq!(view_portable_size(&mixed), port_bytes.len());
    assert_eq!(view_croaring_size(&mixed), port_bytes.len() + 1);
    let (s, l) = view_serialize_croaring(&mixed, &mut out);
    assert_eq!(l, port_bytes.len() + 1);
    assert_eq!(out[s], CROARING_SERIALIZATION_CONTAINER);
    assert_eq!(&out[s + 1..s + l], port_bytes.as_slice());

    let (rs, rl, rc) =
        deserialize_croaring_to_portable(&out[s..s + l], &mut rt_out, &mut headers, &mut scratch, &mut radix_tmp)
            .unwrap();
    assert_eq!(rc, mixed.total_card);
    assert_eq!(&rt_out[rs..rs + rl], port_bytes.as_slice());

    // 4. Reject corrupt croaring buffers
    assert!(deserialize_croaring_to_portable(&[], &mut rt_out, &mut headers, &mut scratch, &mut radix_tmp).is_none());
    assert!(deserialize_croaring_to_portable(&[0], &mut rt_out, &mut headers, &mut scratch, &mut radix_tmp).is_none());
    assert!(deserialize_croaring_to_portable(&[3, 0, 0, 0, 0], &mut rt_out, &mut headers, &mut scratch, &mut radix_tmp).is_none());
    assert!(deserialize_croaring_to_portable(&[1, 0, 0], &mut rt_out, &mut headers, &mut scratch, &mut radix_tmp).is_none());
    assert!(deserialize_croaring_to_portable(&[1, 5, 0, 0, 0, 1, 0, 0, 0], &mut rt_out, &mut headers, &mut scratch, &mut radix_tmp).is_none());
    assert!(deserialize_croaring_to_portable(&[2, 1, 2, 3], &mut rt_out, &mut headers, &mut scratch, &mut radix_tmp).is_none());
}

#[test]
fn test_unsafe_frozen_croaring_roundtrip_and_view_ops() {
    let mut out = Vec::new();
    let mut scratch = KernelScratch::new();

    // 1. Empty frozen croaring = 4 bytes [0xc6, 0x35, 0x00, 0x00]
    let empty = OwnedBitmap::new();
    assert_eq!(view_frozen_size(&empty), 4);
    let (s, l) = view_serialize_frozen(&empty, &mut out);
    assert_eq!(&out[s..s + l], &[0xc6, 0x35, 0x00, 0x00]);
    let fv_empty = FrozenCroaringView::parse(&out[s..s + l]).unwrap();
    assert_eq!(fv_empty.num_containers(), 0);
    assert_eq!(fv_empty.total_cardinality(), 0);
    assert_eq!(bitmap_minimum(&fv_empty), u32::MAX);
    assert_eq!(bitmap_maximum(&fv_empty), 0);

    // 2. Mixed 3-container-type bitmap roundtrip & zero-copy queries
    let a = make_all_3_types_bm();
    let mut b = OwnedBitmap::new();
    for i in 50..150u32 {
        b.add(i * 17);
    }
    for i in 2500..7500u32 {
        b.add((1 << 16) | (i * 2));
    }
    b.add_range((2 << 16) + 500, (2 << 16) + 2500, &mut scratch);
    b.add(u32::MAX);

    let mut frozen_a = Vec::new();
    let (sa, la) = view_serialize_frozen(&a, &mut frozen_a);
    assert_eq!(la, view_frozen_size(&a));
    let frozen_a = frozen_a[sa..sa + la].to_vec();

    let mut frozen_b = Vec::new();
    let (sb, lb) = view_serialize_frozen(&b, &mut frozen_b);
    assert_eq!(lb, view_frozen_size(&b));
    let frozen_b = frozen_b[sb..sb + lb].to_vec();

    let fv_a = FrozenCroaringView::parse(&frozen_a).unwrap();
    let fv_b = FrozenCroaringView::parse(&frozen_b).unwrap();

    assert_eq!(fv_a.total_cardinality(), a.total_card);
    assert_eq!(bitmap_minimum(&fv_a), bitmap_minimum(&a));
    assert_eq!(bitmap_maximum(&fv_a), bitmap_maximum(&a));
    assert!(bitmap_is_equal(&fv_a, &a));
    assert!(bitmap_is_equal(&a, &fv_a));
    assert!(bitmap_is_subset(&fv_a, &a));
    assert!(bitmap_intersects(&fv_a, &fv_b));
    assert_eq!(bitmap_and_card(&fv_a, &fv_b), bitmap_and_card(&a, &b));

    // Convert FrozenCroaringView back to portable bytes and check byte-for-byte identity!
    let mut port_from_fv = Vec::new();
    let (ps, pl) = view_serialize_portable(&fv_a, &mut port_from_fv);
    assert_eq!(&port_from_fv[ps..ps + pl], to_portable_bytes(&a).as_slice());

    // MixedView binary ops (Frozen x Frozen and Frozen x Handle)
    let mv_fa = MixedView::FrozenCroaring(FrozenCroaringView::parse(&frozen_a).unwrap());
    let mv_fb = MixedView::FrozenCroaring(FrozenCroaringView::parse(&frozen_b).unwrap());
    let mv_hb = MixedView::Handle(&b);

    let mut sink_ff = OwnedBitmapSink::with_capacity(8);
    bitmap_and(&mv_fa, &mv_fb, &mut sink_ff, &mut scratch);
    let and_ff = sink_ff.finish();

    let mut sink_hh = OwnedBitmapSink::with_capacity(8);
    bitmap_and(&a, &b, &mut sink_hh, &mut scratch);
    let and_hh = sink_hh.finish();
    assert_eq!(bm_to_vec(&and_ff), bm_to_vec(&and_hh));

    let mut sink_fh = OwnedBitmapSink::with_capacity(8);
    bitmap_or(&mv_fa, &mv_hb, &mut sink_fh, &mut scratch);
    let or_fh = sink_fh.finish();

    let mut sink_or_hh = OwnedBitmapSink::with_capacity(8);
    bitmap_or(&a, &b, &mut sink_or_hh, &mut scratch);
    let or_hh = sink_or_hh.finish();
    assert_eq!(bm_to_vec(&or_fh), bm_to_vec(&or_hh));

    // Corrupt frozen buffers rejected
    assert!(FrozenCroaringView::parse(&[]).is_none());
    assert!(FrozenCroaringView::parse(&[1, 2, 3]).is_none());
    assert!(FrozenCroaringView::parse(&[0, 0, 0, 0]).is_none());
    assert!(FrozenCroaringView::parse(&frozen_a[..frozen_a.len() - 1]).is_none());
    let mut bad_tc = frozen_a.clone();
    let tc_idx = bad_tc.len() - 5;
    bad_tc[tc_idx] = 99;
    assert!(FrozenCroaringView::parse(&bad_tc).is_none());
}

#[test]
fn test_frozen_croaring_rejects_array_over_max_card() {
    // Craft a frozen-croaring buffer with 1 TYPECODE_ARRAY container having cnt = 4096 (card = 4097 > 4096).
    let card = (MAX_ARRAY_CARD as usize) + 1; // 4097
    let cnt = (card - 1) as u16; // 4096
    let mut buf = Vec::with_capacity(card * 2 + 5 + 4);
    for i in 0..card {
        buf.extend_from_slice(&(i as u16).to_le_bytes());
    }
    // Footer: keys (u16[1]), counts (u16[1]), typecodes (u8[1]), header (u32)
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf.extend_from_slice(&cnt.to_le_bytes());
    buf.push(TYPECODE_ARRAY);
    let header = (1u32 << 15) | FROZEN_COOKIE;
    buf.extend_from_slice(&header.to_le_bytes());

    assert!(
        FrozenCroaringView::parse(&buf).is_none(),
        "TYPECODE_ARRAY with card=4097 must be rejected"
    );

    // Boundary check: card = 4096 (cnt = 4095) is valid.
    let valid_card = MAX_ARRAY_CARD as usize;
    let valid_cnt = (valid_card - 1) as u16;
    let mut valid_buf = Vec::with_capacity(valid_card * 2 + 5 + 4);
    for i in 0..valid_card {
        valid_buf.extend_from_slice(&(i as u16).to_le_bytes());
    }
    valid_buf.extend_from_slice(&0u16.to_le_bytes());
    valid_buf.extend_from_slice(&valid_cnt.to_le_bytes());
    valid_buf.push(TYPECODE_ARRAY);
    valid_buf.extend_from_slice(&header.to_le_bytes());

    let parsed = FrozenCroaringView::parse(&valid_buf).expect("card=4096 array must be valid");
    assert_eq!(parsed.total_cardinality(), MAX_ARRAY_CARD as u64);
}

#[test]
fn test_in_place_ops_parity_and_tracked_bytes() {
    let mut scratch = KernelScratch::new();

    // Build all 3 container types plus multi-container bitmaps exercising both binary-search and linear paths.
    let mut arr_a = OwnedBitmap::new();
    for i in 0..300u32 {
        arr_a.add(i * 5);
    }
    let mut arr_b = OwnedBitmap::new();
    for i in 0..400u32 {
        arr_b.add(i * 3);
    }

    let mut bs_a = OwnedBitmap::new();
    for i in 0..5000u32 {
        bs_a.add(i * 2);
    }
    let mut bs_b = OwnedBitmap::new();
    for i in 0..6000u32 {
        bs_b.add(i * 3);
    }

    let mut run_a = OwnedBitmap::new();
    run_a.add_range(100, 6000, &mut scratch);
    run_a.add_range(10000, 12000, &mut scratch);
    let mut run_b = OwnedBitmap::new();
    run_b.add_range(500, 3000, &mut scratch);
    run_b.add_range(5500, 15000, &mut scratch);

    let set_a = [arr_a, bs_a, run_a];
    let set_b = [arr_b, bs_b, run_b];

    for a in &set_a {
        for b in &set_b {
            // Compare exact portable bytes (elements + exact container types!) against out-of-place kernels.
            for op in 0..4u32 {
                let mut sink = OwnedBitmapSink::with_capacity(4);
                match op {
                    0 => bitmap_and(a, b, &mut sink, &mut scratch),
                    1 => bitmap_or(a, b, &mut sink, &mut scratch),
                    2 => bitmap_andnot(a, b, &mut sink, &mut scratch),
                    _ => bitmap_xor(a, b, &mut sink, &mut scratch),
                }
                let expected = sink.finish();

                let mut ip = a.clone_bitmap();
                match op {
                    0 => ip.and_in_place(b, &mut scratch),
                    1 => ip.or_in_place(b, &mut scratch),
                    2 => ip.andnot_in_place(b, &mut scratch),
                    _ => ip.xor_in_place(b, &mut scratch),
                }
                assert_eq!(ip.total_card, expected.total_card, "op={}", op);
                assert_eq!(ip.tracked_bytes, ip.compute_heap_bytes(), "op={}", op);
                assert_eq!(
                    to_portable_bytes(&ip),
                    to_portable_bytes(&expected),
                    "portable bytes mismatch for op={}",
                    op
                );
            }
        }
    }

    // Exercise binary-search path (nb * 8 < na) on a 40-container bitmap with slab live_bytes tracking!
    let mut big = OwnedBitmap::new();
    for c in 0..40u32 {
        let hi = c << 16;
        if c % 3 == 0 {
            for j in 0..5000u32 {
                big.add(hi | (j * 2));
            }
        } else if c % 3 == 1 {
            for j in 0..200u32 {
                big.add(hi | (j * 7));
            }
        } else {
            big.add_range((hi + 100) as u64, (hi + 6000) as u64, &mut scratch);
        }
    }

    let mut small = OwnedBitmap::new();
    // Matches container 0 (bitset), container 1 (array, empty it!), container 2 (run), plus new container 50!
    for j in 0..50u32 {
        small.add(j * 2);
    }
    for j in 0..200u32 {
        small.add((1 << 16) | (j * 7));
    }
    small.add_range(((2 << 16) + 500) as u64, ((2 << 16) + 5500) as u64, &mut scratch);
    small.add((50 << 16) | 42);

    let mut slab = HandleSlab::new();
    let ha = slab.insert(big.clone_bitmap());
    let hb = slab.insert(small.clone_bitmap());

    for op in 0..4u32 {
        slab.replace(ha, big.clone_bitmap());
        let mut sink = OwnedBitmapSink::with_capacity(48);
        match op {
            0 => bitmap_and(&big, &small, &mut sink, &mut scratch),
            1 => bitmap_or(&big, &small, &mut sink, &mut scratch),
            2 => bitmap_andnot(&big, &small, &mut sink, &mut scratch),
            _ => bitmap_xor(&big, &small, &mut sink, &mut scratch),
        }
        let expected = sink.finish();

        slab.mutate_with_other(ha, hb, |a, b| match op {
            0 => a.and_in_place(b, &mut scratch),
            1 => a.or_in_place(b, &mut scratch),
            2 => a.andnot_in_place(b, &mut scratch),
            _ => a.xor_in_place(b, &mut scratch),
        });

        let got = slab.get(ha).unwrap();
        assert_eq!(got.total_card, expected.total_card, "big op={}", op);
        assert_eq!(got.tracked_bytes, got.compute_heap_bytes(), "big op={}", op);
        assert_eq!(
            to_portable_bytes(got),
            to_portable_bytes(&expected),
            "big portable bytes mismatch for op={}",
            op
        );
        let expected_live = got.compute_heap_bytes() + slab.get(hb).unwrap().compute_heap_bytes();
        assert_eq!(slab.live_bytes, expected_live, "slab live_bytes op={}", op);
    }
}
