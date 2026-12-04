#![allow(clippy::too_many_arguments)]

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::*;

pub const MAX_ARRAY_CARD: u32 = 4096;
pub const BITSET_WORDS: usize = 1024;
pub const BITSET_BYTES: usize = 8192;

#[derive(Copy, Clone)]
pub enum ContainerRef<'a> {
    /// Raw little-endian u16 values (len = 2 * card). May be unaligned.
    Array(&'a [u8]),
    /// Raw little-endian u64 words (len = 8192). May be unaligned.
    Bitset(&'a [u8], u32),
    /// Raw little-endian (start: u16, len_m1: u16) pairs (len = 4 * n_runs). May be unaligned.
    Run(&'a [u8], u32),
}

impl<'a> ContainerRef<'a> {
    #[inline(always)]
    pub fn cardinality(self) -> u32 {
        match self {
            ContainerRef::Array(b) => (b.len() >> 1) as u32,
            ContainerRef::Bitset(_, c) => c,
            ContainerRef::Run(_, c) => c,
        }
    }
}

pub trait BitmapView {
    fn num_containers(&self) -> usize;
    fn key_at(&self, idx: usize) -> u16;
    fn container_at(&self, idx: usize) -> ContainerRef<'_>;
    fn card_at(&self, idx: usize) -> u32;

    fn total_cardinality(&self) -> u64 {
        let mut total = 0u64;
        for i in 0..self.num_containers() {
            total += self.card_at(i) as u64;
        }
        total
    }

    fn find_key(&self, key: u16) -> Option<usize> {
        let mut lo = 0usize;
        let mut hi = self.num_containers();
        while lo < hi {
            let mid = (lo + hi) >> 1;
            let k = self.key_at(mid);
            if k < key {
                lo = mid + 1;
            } else if k > key {
                hi = mid;
            } else {
                return Some(mid);
            }
        }
        None
    }

    fn lower_bound_key(&self, key: u16) -> usize {
        let mut lo = 0usize;
        let mut hi = self.num_containers();
        while lo < hi {
            let mid = (lo + hi) >> 1;
            if self.key_at(mid) < key {
                lo = mid + 1;
            } else {
                hi = mid;
            }
        }
        lo
    }
}

pub trait ContainerSink {
    fn emit_copy(&mut self, key: u16, c: ContainerRef<'_>);
    fn emit_array_bytes(&mut self, key: u16, bytes: &[u8], card: u32);
    fn emit_run_pairs(&mut self, key: u16, runs: &[(u16, u16)], card: u32);
    fn reserve_bitset_mut(&mut self) -> *mut u8;
    /// Finalize a bitset written to the pointer returned by `reserve_bitset_mut`.
    /// Converts to array if `0 < card <= 4096`, drops if `card == 0`.
    fn commit_bitset(&mut self, key: u16, card: u32, scratch_arr: &mut [u8; BITSET_BYTES + 16]);
    /// Finalize a run container, converting to array/bitset only if inefficient.
    #[inline(never)]
    fn emit_run_efficient(
        &mut self,
        key: u16,
        runs: &[(u16, u16)],
        card: u32,
        scratch_arr: &mut [u8; BITSET_BYTES + 16],
    ) {
        if card == 0 {
            return;
        }
        let n_runs = runs.len() as u32;
        let run_bytes = 2 + 4 * n_runs;
        if card <= MAX_ARRAY_CARD {
            if 2 * card < run_bytes {
                let mut pos = 0usize;
                for &(start, len_m1) in runs {
                    let end = start as u32 + len_m1 as u32;
                    let mut v = start as u32;
                    while v <= end {
                        write_u16_le(scratch_arr.as_mut_ptr(), pos, v as u16);
                        pos += 1;
                        v += 1;
                    }
                }
                self.emit_array_bytes(key, &scratch_arr[..pos * 2], card);
                return;
            }
        } else if BITSET_BYTES as u32 <= run_bytes {
            let dst = self.reserve_bitset_mut();
            unsafe {
                core::ptr::write_bytes(dst, 0, BITSET_BYTES);
            }
            for &(start, len_m1) in runs {
                bitset_set_range(dst, start as u32, start as u32 + len_m1 as u32);
            }
            self.commit_bitset(key, card, scratch_arr);
            return;
        }
        self.emit_run_pairs(key, runs, card);
    }

    #[inline(never)]
    fn emit_run_as_array_or_bitset(
        &mut self,
        key: u16,
        runs: &[(u16, u16)],
        card: u32,
        scratch_arr: &mut [u8; BITSET_BYTES + 16],
    ) {
        if card == 0 {
            return;
        }
        if card <= MAX_ARRAY_CARD {
            let mut pos = 0usize;
            for &(start, len_m1) in runs {
                let end = start as u32 + len_m1 as u32;
                let mut v = start as u32;
                while v <= end {
                    write_u16_le(scratch_arr.as_mut_ptr(), pos, v as u16);
                    pos += 1;
                    v += 1;
                }
            }
            self.emit_array_bytes(key, &scratch_arr[..pos * 2], card);
        } else {
            let dst = self.reserve_bitset_mut();
            unsafe {
                core::ptr::write_bytes(dst, 0, BITSET_BYTES);
            }
            for &(start, len_m1) in runs {
                bitset_set_range(dst, start as u32, start as u32 + len_m1 as u32);
            }
            self.commit_bitset(key, card, scratch_arr);
        }
    }
}

pub struct KernelScratch {
    /// 8192 bytes + 16 bytes slack for SIMD v128 tail stores.
    pub arr: [u8; BITSET_BYTES + 16],
    /// 16384 bytes + 16 bytes slack for array_or / array_xor SIMD stores.
    pub arr2: [u8; BITSET_BYTES * 2 + 16],
    pub runs: Vec<(u16, u16)>,
    pub runs2: Vec<(u16, u16)>,
}

impl KernelScratch {
    pub fn new() -> Self {
        Self {
            arr: [0u8; BITSET_BYTES + 16],
            arr2: [0u8; BITSET_BYTES * 2 + 16],
            runs: Vec::with_capacity(64),
            runs2: Vec::with_capacity(64),
        }
    }
}

// ============================================================================
// 4 KiB Const Shuffle Table for SIMD128 8x u16 compaction (`i8x16_swizzle`)
// ============================================================================

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
const fn make_shuffle_u16x8() -> [[u8; 16]; 256] {
    let mut table = [[0x80u8; 16]; 256];
    let mut mask = 0usize;
    while mask < 256 {
        let mut out_lane = 0usize;
        let mut lane = 0usize;
        while lane < 8 {
            if ((mask >> lane) & 1) != 0 {
                table[mask][out_lane * 2] = (lane * 2) as u8;
                table[mask][out_lane * 2 + 1] = (lane * 2 + 1) as u8;
                out_lane += 1;
            }
            lane += 1;
        }
        mask += 1;
    }
    table
}

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
static SHUFFLE_U16X8: [[u8; 16]; 256] = make_shuffle_u16x8();

// ============================================================================
// Unaligned little-endian memory helpers
// ============================================================================

#[inline(always)]
pub fn read_u16_le(ptr: *const u8, idx: usize) -> u16 {
    unsafe { core::ptr::read_unaligned(ptr.add(idx * 2) as *const u16).to_le() }
}

#[inline(always)]
pub fn write_u16_le(ptr: *mut u8, idx: usize, val: u16) {
    unsafe { core::ptr::write_unaligned(ptr.add(idx * 2) as *mut u16, val.to_le()) }
}

#[inline(always)]
pub fn read_u32_le_bytes(b: &[u8], off: usize) -> u32 {
    unsafe { core::ptr::read_unaligned(b.as_ptr().add(off) as *const u32).to_le() }
}

#[inline(always)]
pub fn read_u16_le_bytes(b: &[u8], off: usize) -> u16 {
    unsafe { core::ptr::read_unaligned(b.as_ptr().add(off) as *const u16).to_le() }
}

#[inline(always)]
pub fn write_u32_le_bytes(ptr: *mut u8, off: usize, val: u32) {
    unsafe { core::ptr::write_unaligned(ptr.add(off) as *mut u32, val.to_le()) }
}

#[inline(always)]
pub fn write_u16_le_bytes(ptr: *mut u8, off: usize, val: u16) {
    unsafe { core::ptr::write_unaligned(ptr.add(off) as *mut u16, val.to_le()) }
}

#[inline(always)]
pub fn read_u64_le(ptr: *const u8, word_idx: usize) -> u64 {
    unsafe { core::ptr::read_unaligned(ptr.add(word_idx * 8) as *const u64).to_le() }
}

#[inline(always)]
pub fn write_u64_le(ptr: *mut u8, word_idx: usize, val: u64) {
    unsafe { core::ptr::write_unaligned(ptr.add(word_idx * 8) as *mut u64, val.to_le()) }
}

#[inline(always)]
pub fn read_run_pair(ptr: *const u8, idx: usize) -> (u32, u32) {
    let start = read_u16_le(ptr, idx * 2) as u32;
    let len_m1 = read_u16_le(ptr, idx * 2 + 1) as u32;
    (start, start + len_m1)
}

// ============================================================================
// Hand-written wasm32::simd128 Bitmap-Bitmap kernels
// ============================================================================

macro_rules! impl_bitset_binary_simd {
    ($fn_name:ident, $simd_op:ident, $scalar_op:expr) => {
        #[inline(never)]
        pub fn $fn_name(a: *const u8, b: *const u8, out: *mut u8) -> u32 {
            #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
            unsafe {
                let mut acc16 = u16x8_splat(0);
                let mut off = 0usize;
                for _chunk in 0..32 {
                    let mut acc8 = u8x16_splat(0);
                    for _i in 0..4 {
                        let va0 = core::ptr::read_unaligned(a.add(off) as *const v128);
                        let vb0 = core::ptr::read_unaligned(b.add(off) as *const v128);
                        let vr0 = $simd_op(va0, vb0);
                        core::ptr::write_unaligned(out.add(off) as *mut v128, vr0);
                        acc8 = i8x16_add(acc8, u8x16_popcnt(vr0));

                        let va1 = core::ptr::read_unaligned(a.add(off + 16) as *const v128);
                        let vb1 = core::ptr::read_unaligned(b.add(off + 16) as *const v128);
                        let vr1 = $simd_op(va1, vb1);
                        core::ptr::write_unaligned(out.add(off + 16) as *mut v128, vr1);
                        acc8 = i8x16_add(acc8, u8x16_popcnt(vr1));

                        let va2 = core::ptr::read_unaligned(a.add(off + 32) as *const v128);
                        let vb2 = core::ptr::read_unaligned(b.add(off + 32) as *const v128);
                        let vr2 = $simd_op(va2, vb2);
                        core::ptr::write_unaligned(out.add(off + 32) as *mut v128, vr2);
                        acc8 = i8x16_add(acc8, u8x16_popcnt(vr2));

                        let va3 = core::ptr::read_unaligned(a.add(off + 48) as *const v128);
                        let vb3 = core::ptr::read_unaligned(b.add(off + 48) as *const v128);
                        let vr3 = $simd_op(va3, vb3);
                        core::ptr::write_unaligned(out.add(off + 48) as *mut v128, vr3);
                        acc8 = i8x16_add(acc8, u8x16_popcnt(vr3));

                        off += 64;
                    }
                    acc16 = u16x8_add(acc16, u16x8_extadd_pairwise_u8x16(acc8));
                }
                let acc32 = u32x4_extadd_pairwise_u16x8(acc16);
                u32x4_extract_lane::<0>(acc32)
                    + u32x4_extract_lane::<1>(acc32)
                    + u32x4_extract_lane::<2>(acc32)
                    + u32x4_extract_lane::<3>(acc32)
            }
            #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
            {
                let mut card = 0u32;
                let op: fn(u64, u64) -> u64 = $scalar_op;
                for i in 0..BITSET_WORDS {
                    let r = op(read_u64_le(a, i), read_u64_le(b, i));
                    write_u64_le(out, i, r);
                    card += r.count_ones();
                }
                card
            }
        }
    };
}

impl_bitset_binary_simd!(bitset_and_simd, v128_and, |x, y| x & y);
impl_bitset_binary_simd!(bitset_or_simd, v128_or, |x, y| x | y);
impl_bitset_binary_simd!(bitset_andnot_simd, v128_andnot, |x, y| x & !y);
impl_bitset_binary_simd!(bitset_xor_simd, v128_xor, |x, y| x ^ y);

#[inline(never)]
pub fn bitset_and_card_simd(a: *const u8, b: *const u8) -> u32 {
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe {
        let mut acc16 = u16x8_splat(0);
        let mut off = 0usize;
        for _chunk in 0..32 {
            let mut acc8 = u8x16_splat(0);
            for _i in 0..4 {
                let vr0 = v128_and(
                    core::ptr::read_unaligned(a.add(off) as *const v128),
                    core::ptr::read_unaligned(b.add(off) as *const v128),
                );
                acc8 = i8x16_add(acc8, u8x16_popcnt(vr0));

                let vr1 = v128_and(
                    core::ptr::read_unaligned(a.add(off + 16) as *const v128),
                    core::ptr::read_unaligned(b.add(off + 16) as *const v128),
                );
                acc8 = i8x16_add(acc8, u8x16_popcnt(vr1));

                let vr2 = v128_and(
                    core::ptr::read_unaligned(a.add(off + 32) as *const v128),
                    core::ptr::read_unaligned(b.add(off + 32) as *const v128),
                );
                acc8 = i8x16_add(acc8, u8x16_popcnt(vr2));

                let vr3 = v128_and(
                    core::ptr::read_unaligned(a.add(off + 48) as *const v128),
                    core::ptr::read_unaligned(b.add(off + 48) as *const v128),
                );
                acc8 = i8x16_add(acc8, u8x16_popcnt(vr3));

                off += 64;
            }
            acc16 = u16x8_add(acc16, u16x8_extadd_pairwise_u8x16(acc8));
        }
        let acc32 = u32x4_extadd_pairwise_u16x8(acc16);
        u32x4_extract_lane::<0>(acc32)
            + u32x4_extract_lane::<1>(acc32)
            + u32x4_extract_lane::<2>(acc32)
            + u32x4_extract_lane::<3>(acc32)
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    {
        let mut card = 0u32;
        for i in 0..BITSET_WORDS {
            card += (read_u64_le(a, i) & read_u64_le(b, i)).count_ones();
        }
        card
    }
}

#[inline(never)]
pub fn bitset_intersects_simd(a: *const u8, b: *const u8) -> bool {
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe {
        let mut off = 0usize;
        while off < BITSET_BYTES {
            let m0 = v128_and(
                core::ptr::read_unaligned(a.add(off) as *const v128),
                core::ptr::read_unaligned(b.add(off) as *const v128),
            );
            let m1 = v128_and(
                core::ptr::read_unaligned(a.add(off + 16) as *const v128),
                core::ptr::read_unaligned(b.add(off + 16) as *const v128),
            );
            let m2 = v128_and(
                core::ptr::read_unaligned(a.add(off + 32) as *const v128),
                core::ptr::read_unaligned(b.add(off + 32) as *const v128),
            );
            let m3 = v128_and(
                core::ptr::read_unaligned(a.add(off + 48) as *const v128),
                core::ptr::read_unaligned(b.add(off + 48) as *const v128),
            );
            if v128_any_true(v128_or(v128_or(m0, m1), v128_or(m2, m3))) {
                return true;
            }
            off += 64;
        }
        false
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    {
        for i in 0..BITSET_WORDS {
            if (read_u64_le(a, i) & read_u64_le(b, i)) != 0 {
                return true;
            }
        }
        false
    }
}

#[inline(never)]
pub fn bitset_is_subset_simd(a: *const u8, b: *const u8) -> bool {
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe {
        let mut off = 0usize;
        while off < BITSET_BYTES {
            let m0 = v128_andnot(
                core::ptr::read_unaligned(a.add(off) as *const v128),
                core::ptr::read_unaligned(b.add(off) as *const v128),
            );
            let m1 = v128_andnot(
                core::ptr::read_unaligned(a.add(off + 16) as *const v128),
                core::ptr::read_unaligned(b.add(off + 16) as *const v128),
            );
            let m2 = v128_andnot(
                core::ptr::read_unaligned(a.add(off + 32) as *const v128),
                core::ptr::read_unaligned(b.add(off + 32) as *const v128),
            );
            let m3 = v128_andnot(
                core::ptr::read_unaligned(a.add(off + 48) as *const v128),
                core::ptr::read_unaligned(b.add(off + 48) as *const v128),
            );
            if v128_any_true(v128_or(v128_or(m0, m1), v128_or(m2, m3))) {
                return false;
            }
            off += 64;
        }
        true
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    {
        for i in 0..BITSET_WORDS {
            if (read_u64_le(a, i) & !read_u64_le(b, i)) != 0 {
                return false;
            }
        }
        true
    }
}

#[inline(never)]
pub fn bitset_or_inplace_no_card_simd(dst: *mut u8, src: *const u8) {
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe {
        let mut off = 0usize;
        while off < BITSET_BYTES {
            let d0 = core::ptr::read_unaligned(dst.add(off) as *const v128);
            let s0 = core::ptr::read_unaligned(src.add(off) as *const v128);
            core::ptr::write_unaligned(dst.add(off) as *mut v128, v128_or(d0, s0));

            let d1 = core::ptr::read_unaligned(dst.add(off + 16) as *const v128);
            let s1 = core::ptr::read_unaligned(src.add(off + 16) as *const v128);
            core::ptr::write_unaligned(dst.add(off + 16) as *mut v128, v128_or(d1, s1));

            let d2 = core::ptr::read_unaligned(dst.add(off + 32) as *const v128);
            let s2 = core::ptr::read_unaligned(src.add(off + 32) as *const v128);
            core::ptr::write_unaligned(dst.add(off + 32) as *mut v128, v128_or(d2, s2));

            let d3 = core::ptr::read_unaligned(dst.add(off + 48) as *const v128);
            let s3 = core::ptr::read_unaligned(src.add(off + 48) as *const v128);
            core::ptr::write_unaligned(dst.add(off + 48) as *mut v128, v128_or(d3, s3));

            off += 64;
        }
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    {
        for i in 0..BITSET_WORDS {
            let v = read_u64_le(dst, i) | read_u64_le(src, i);
            write_u64_le(dst, i, v);
        }
    }
}

#[inline(never)]
pub fn bitset_xor_inplace_no_card_simd(dst: *mut u8, src: *const u8) {
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe {
        let mut off = 0usize;
        while off < BITSET_BYTES {
            let d0 = core::ptr::read_unaligned(dst.add(off) as *const v128);
            let s0 = core::ptr::read_unaligned(src.add(off) as *const v128);
            core::ptr::write_unaligned(dst.add(off) as *mut v128, v128_xor(d0, s0));

            let d1 = core::ptr::read_unaligned(dst.add(off + 16) as *const v128);
            let s1 = core::ptr::read_unaligned(src.add(off + 16) as *const v128);
            core::ptr::write_unaligned(dst.add(off + 16) as *mut v128, v128_xor(d1, s1));

            let d2 = core::ptr::read_unaligned(dst.add(off + 32) as *const v128);
            let s2 = core::ptr::read_unaligned(src.add(off + 32) as *const v128);
            core::ptr::write_unaligned(dst.add(off + 32) as *mut v128, v128_xor(d2, s2));

            let d3 = core::ptr::read_unaligned(dst.add(off + 48) as *const v128);
            let s3 = core::ptr::read_unaligned(src.add(off + 48) as *const v128);
            core::ptr::write_unaligned(dst.add(off + 48) as *mut v128, v128_xor(d3, s3));

            off += 64;
        }
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    {
        for i in 0..BITSET_WORDS {
            let v = read_u64_le(dst, i) ^ read_u64_le(src, i);
            write_u64_le(dst, i, v);
        }
    }
}

#[inline(never)]
pub fn bitset_popcnt_simd(src: *const u8) -> u32 {
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe {
        let mut acc16 = u16x8_splat(0);
        let mut off = 0usize;
        for _chunk in 0..32 {
            let mut acc8 = u8x16_splat(0);
            for _i in 0..4 {
                acc8 = i8x16_add(
                    acc8,
                    u8x16_popcnt(core::ptr::read_unaligned(src.add(off) as *const v128)),
                );
                acc8 = i8x16_add(
                    acc8,
                    u8x16_popcnt(core::ptr::read_unaligned(src.add(off + 16) as *const v128)),
                );
                acc8 = i8x16_add(
                    acc8,
                    u8x16_popcnt(core::ptr::read_unaligned(src.add(off + 32) as *const v128)),
                );
                acc8 = i8x16_add(
                    acc8,
                    u8x16_popcnt(core::ptr::read_unaligned(src.add(off + 48) as *const v128)),
                );
                off += 64;
            }
            acc16 = u16x8_add(acc16, u16x8_extadd_pairwise_u8x16(acc8));
        }
        let acc32 = u32x4_extadd_pairwise_u16x8(acc16);
        u32x4_extract_lane::<0>(acc32)
            + u32x4_extract_lane::<1>(acc32)
            + u32x4_extract_lane::<2>(acc32)
            + u32x4_extract_lane::<3>(acc32)
    }
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    {
        let mut card = 0u32;
        for i in 0..BITSET_WORDS {
            card += read_u64_le(src, i).count_ones();
        }
        card
    }
}

#[inline(never)]
pub fn bitset_to_array(bitset: *const u8, out_u16: *mut u8) -> u32 {
    let mut pos = 0usize;
    for w_idx in 0..BITSET_WORDS {
        let mut w = read_u64_le(bitset, w_idx);
        let base = (w_idx << 6) as u16;
        while w != 0 {
            let tz = w.trailing_zeros() as u16;
            write_u16_le(out_u16, pos, base + tz);
            pos += 1;
            w &= w - 1;
        }
    }
    pos as u32
}

// ============================================================================
// Bitset bit-range helpers
// ============================================================================

#[inline]
pub fn bitset_set_range(dst: *mut u8, start: u32, end_inc: u32) {
    let first_word = (start >> 6) as usize;
    let last_word = (end_inc >> 6) as usize;
    let first_mask = !0u64 << (start & 63);
    let last_mask = !0u64 >> (63 - (end_inc & 63));
    if first_word == last_word {
        let w = read_u64_le(dst, first_word) | (first_mask & last_mask);
        write_u64_le(dst, first_word, w);
    } else {
        write_u64_le(dst, first_word, read_u64_le(dst, first_word) | first_mask);
        for wi in (first_word + 1)..last_word {
            write_u64_le(dst, wi, !0u64);
        }
        write_u64_le(dst, last_word, read_u64_le(dst, last_word) | last_mask);
    }
}

#[inline]
pub fn bitset_flip_range(dst: *mut u8, start: u32, end_inc: u32) {
    let first_word = (start >> 6) as usize;
    let last_word = (end_inc >> 6) as usize;
    let first_mask = !0u64 << (start & 63);
    let last_mask = !0u64 >> (63 - (end_inc & 63));
    if first_word == last_word {
        let w = read_u64_le(dst, first_word) ^ (first_mask & last_mask);
        write_u64_le(dst, first_word, w);
    } else {
        write_u64_le(dst, first_word, read_u64_le(dst, first_word) ^ first_mask);
        for wi in (first_word + 1)..last_word {
            write_u64_le(dst, wi, !read_u64_le(dst, wi));
        }
        write_u64_le(dst, last_word, read_u64_le(dst, last_word) ^ last_mask);
    }
}

#[inline]
pub fn bitset_set_range_count_added(dst: *mut u8, start: u32, end_inc: u32) -> u32 {
    let first_word = (start >> 6) as usize;
    let last_word = (end_inc >> 6) as usize;
    let first_mask = !0u64 << (start & 63);
    let last_mask = !0u64 >> (63 - (end_inc & 63));
    if first_word == last_word {
        let m = first_mask & last_mask;
        let old = read_u64_le(dst, first_word);
        let added = (m & !old).count_ones();
        write_u64_le(dst, first_word, old | m);
        added
    } else {
        let mut added = 0u32;
        let old_f = read_u64_le(dst, first_word);
        added += (first_mask & !old_f).count_ones();
        write_u64_le(dst, first_word, old_f | first_mask);
        for wi in (first_word + 1)..last_word {
            let old = read_u64_le(dst, wi);
            added += (!old).count_ones();
            write_u64_le(dst, wi, !0u64);
        }
        let old_l = read_u64_le(dst, last_word);
        added += (last_mask & !old_l).count_ones();
        write_u64_le(dst, last_word, old_l | last_mask);
        added
    }
}

#[inline]
pub fn bitset_clear_range_count_removed(dst: *mut u8, start: u32, end_inc: u32) -> u32 {
    let first_word = (start >> 6) as usize;
    let last_word = (end_inc >> 6) as usize;
    let first_mask = !0u64 << (start & 63);
    let last_mask = !0u64 >> (63 - (end_inc & 63));
    if first_word == last_word {
        let m = first_mask & last_mask;
        let old = read_u64_le(dst, first_word);
        let removed = (old & m).count_ones();
        write_u64_le(dst, first_word, old & !m);
        removed
    } else {
        let mut removed = 0u32;
        let old_f = read_u64_le(dst, first_word);
        removed += (old_f & first_mask).count_ones();
        write_u64_le(dst, first_word, old_f & !first_mask);
        for wi in (first_word + 1)..last_word {
            let old = read_u64_le(dst, wi);
            removed += old.count_ones();
            write_u64_le(dst, wi, 0);
        }
        let old_l = read_u64_le(dst, last_word);
        removed += (old_l & last_mask).count_ones();
        write_u64_le(dst, last_word, old_l & !last_mask);
        removed
    }
}

#[inline]
pub fn bitset_flip_range_delta(dst: *mut u8, start: u32, end_inc: u32) -> i32 {
    let first_word = (start >> 6) as usize;
    let last_word = (end_inc >> 6) as usize;
    let first_mask = !0u64 << (start & 63);
    let last_mask = !0u64 >> (63 - (end_inc & 63));
    if first_word == last_word {
        let m = first_mask & last_mask;
        let old = read_u64_le(dst, first_word);
        let new = old ^ m;
        write_u64_le(dst, first_word, new);
        (new & m).count_ones() as i32 - (old & m).count_ones() as i32
    } else {
        let mut delta = 0i32;
        let old_f = read_u64_le(dst, first_word);
        let new_f = old_f ^ first_mask;
        write_u64_le(dst, first_word, new_f);
        delta += (new_f & first_mask).count_ones() as i32 - (old_f & first_mask).count_ones() as i32;
        for wi in (first_word + 1)..last_word {
            let old = read_u64_le(dst, wi);
            let new = !old;
            write_u64_le(dst, wi, new);
            delta += 64 - 2 * (old.count_ones() as i32);
        }
        let old_l = read_u64_le(dst, last_word);
        let new_l = old_l ^ last_mask;
        write_u64_le(dst, last_word, new_l);
        delta += (new_l & last_mask).count_ones() as i32 - (old_l & last_mask).count_ones() as i32;
        delta
    }
}

#[inline]
pub fn bitset_range_popcnt(src: *const u8, start: u32, end_inc: u32) -> u32 {
    let first_word = (start >> 6) as usize;
    let last_word = (end_inc >> 6) as usize;
    let first_mask = !0u64 << (start & 63);
    let last_mask = !0u64 >> (63 - (end_inc & 63));
    if first_word == last_word {
        (read_u64_le(src, first_word) & first_mask & last_mask).count_ones()
    } else {
        let mut cnt = (read_u64_le(src, first_word) & first_mask).count_ones();
        for wi in (first_word + 1)..last_word {
            cnt += read_u64_le(src, wi).count_ones();
        }
        cnt += (read_u64_le(src, last_word) & last_mask).count_ones();
        cnt
    }
}

#[inline]
pub fn bitset_range_all_set(src: *const u8, start: u32, end_inc: u32) -> bool {
    let first_word = (start >> 6) as usize;
    let last_word = (end_inc >> 6) as usize;
    let first_mask = !0u64 << (start & 63);
    let last_mask = !0u64 >> (63 - (end_inc & 63));
    if first_word == last_word {
        let m = first_mask & last_mask;
        (read_u64_le(src, first_word) & m) == m
    } else {
        if (read_u64_le(src, first_word) & first_mask) != first_mask {
            return false;
        }
        for wi in (first_word + 1)..last_word {
            if read_u64_le(src, wi) != !0u64 {
                return false;
            }
        }
        (read_u64_le(src, last_word) & last_mask) == last_mask
    }
}

#[inline]
pub fn bitset_range_any_set(src: *const u8, start: u32, end_inc: u32) -> bool {
    let first_word = (start >> 6) as usize;
    let last_word = (end_inc >> 6) as usize;
    let first_mask = !0u64 << (start & 63);
    let last_mask = !0u64 >> (63 - (end_inc & 63));
    if first_word == last_word {
        (read_u64_le(src, first_word) & first_mask & last_mask) != 0
    } else {
        if (read_u64_le(src, first_word) & first_mask) != 0 {
            return true;
        }
        for wi in (first_word + 1)..last_word {
            if read_u64_le(src, wi) != 0 {
                return true;
            }
        }
        (read_u64_le(src, last_word) & last_mask) != 0
    }
}

#[inline]
fn bitset_copy_masked_range(
    src: *const u8,
    dst: *mut u8,
    start: u32,
    end_inc: u32,
    invert_src: bool,
) -> u32 {
    let first_word = (start >> 6) as usize;
    let last_word = (end_inc >> 6) as usize;
    let first_mask = !0u64 << (start & 63);
    let last_mask = !0u64 >> (63 - (end_inc & 63));
    let get = |wi: usize| -> u64 {
        let w = read_u64_le(src, wi);
        if invert_src { !w } else { w }
    };
    if first_word == last_word {
        let m = first_mask & last_mask;
        let bits = get(first_word) & m;
        let cur = read_u64_le(dst, first_word);
        write_u64_le(dst, first_word, cur | bits);
        bits.count_ones()
    } else {
        let mut cnt = 0u32;
        let b_f = get(first_word) & first_mask;
        write_u64_le(dst, first_word, read_u64_le(dst, first_word) | b_f);
        cnt += b_f.count_ones();
        for wi in (first_word + 1)..last_word {
            let b = get(wi);
            write_u64_le(dst, wi, b);
            cnt += b.count_ones();
        }
        let b_l = get(last_word) & last_mask;
        write_u64_le(dst, last_word, read_u64_le(dst, last_word) | b_l);
        cnt += b_l.count_ones();
        cnt
    }
}

// ============================================================================
// Upgraded Array-Array kernels (SIMD128 8x8 + Bitonic Merge + Galloping)
// ============================================================================

#[inline]
pub fn gallop_u16(ptr: *const u8, len: usize, mut pos: usize, target: u16) -> usize {
    if pos >= len || read_u16_le(ptr, pos) >= target {
        return pos;
    }
    let mut step = 1usize;
    while pos + step < len && read_u16_le(ptr, pos + step) < target {
        pos += step;
        step <<= 1;
    }
    let mut hi = (pos + step + 1).min(len);
    let mut lo = pos + 1;
    while lo < hi {
        let mid = (lo + hi) >> 1;
        if read_u16_le(ptr, mid) < target {
            lo = mid + 1;
        } else {
            hi = mid;
        }
    }
    lo
}

fn array_and_gallop(
    small: *const u8,
    s_len: usize,
    large: *const u8,
    l_len: usize,
    out: *mut u8,
) -> u32 {
    let mut pos = 0usize;
    let mut out_len = 0usize;
    for i in 0..s_len {
        let v = read_u16_le(small, i);
        pos = gallop_u16(large, l_len, pos, v);
        if pos >= l_len {
            break;
        }
        if read_u16_le(large, pos) == v {
            write_u16_le(out, out_len, v);
            out_len += 1;
            pos += 1;
        }
    }
    out_len as u32
}

fn array_and_card_gallop(small: *const u8, s_len: usize, large: *const u8, l_len: usize) -> u32 {
    let mut pos = 0usize;
    let mut count = 0u32;
    for i in 0..s_len {
        let v = read_u16_le(small, i);
        pos = gallop_u16(large, l_len, pos, v);
        if pos >= l_len {
            break;
        }
        if read_u16_le(large, pos) == v {
            count += 1;
            pos += 1;
        }
    }
    count
}

fn array_andnot_gallop(
    a: *const u8,
    la: usize,
    b: *const u8,
    lb: usize,
    out: *mut u8,
) -> u32 {
    let mut pos = 0usize;
    let mut out_len = 0usize;
    for i in 0..la {
        let v = read_u16_le(a, i);
        pos = gallop_u16(b, lb, pos, v);
        if pos >= lb {
            let rem = la - i;
            unsafe {
                core::ptr::copy_nonoverlapping(a.add(i * 2), out.add(out_len * 2), rem * 2);
            }
            out_len += rem;
            break;
        }
        if read_u16_le(b, pos) != v {
            write_u16_le(out, out_len, v);
            out_len += 1;
        } else {
            pos += 1;
        }
    }
    out_len as u32
}

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
#[inline(always)]
unsafe fn simd_match_mask_8x8(va: v128, vb: v128) -> u32 {
    let mut eq = i16x8_eq(va, vb);
    let r1 = i8x16_shuffle::<2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0, 1>(vb, vb);
    eq = v128_or(eq, i16x8_eq(va, r1));
    let r2 = i8x16_shuffle::<4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0, 1, 2, 3>(vb, vb);
    eq = v128_or(eq, i16x8_eq(va, r2));
    let r3 = i8x16_shuffle::<6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0, 1, 2, 3, 4, 5>(vb, vb);
    eq = v128_or(eq, i16x8_eq(va, r3));
    let r4 = i8x16_shuffle::<8, 9, 10, 11, 12, 13, 14, 15, 0, 1, 2, 3, 4, 5, 6, 7>(vb, vb);
    eq = v128_or(eq, i16x8_eq(va, r4));
    let r5 = i8x16_shuffle::<10, 11, 12, 13, 14, 15, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9>(vb, vb);
    eq = v128_or(eq, i16x8_eq(va, r5));
    let r6 = i8x16_shuffle::<12, 13, 14, 15, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11>(vb, vb);
    eq = v128_or(eq, i16x8_eq(va, r6));
    let r7 = i8x16_shuffle::<14, 15, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13>(vb, vb);
    eq = v128_or(eq, i16x8_eq(va, r7));
    i16x8_bitmask(eq) as u32
}

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
#[inline(always)]
unsafe fn bitonic_sort_8_u16(mut v: v128) -> v128 {
    // Stride 4
    let v4 = i8x16_shuffle::<8, 9, 10, 11, 12, 13, 14, 15, 0, 1, 2, 3, 4, 5, 6, 7>(v, v);
    let mn4 = u16x8_min(v, v4);
    let mx4 = u16x8_max(v, v4);
    v = i8x16_shuffle::<0, 1, 2, 3, 4, 5, 6, 7, 24, 25, 26, 27, 28, 29, 30, 31>(mn4, mx4);

    // Stride 2
    let v2 = i8x16_shuffle::<4, 5, 6, 7, 0, 1, 2, 3, 12, 13, 14, 15, 8, 9, 10, 11>(v, v);
    let mn2 = u16x8_min(v, v2);
    let mx2 = u16x8_max(v, v2);
    v = i8x16_shuffle::<0, 1, 2, 3, 20, 21, 22, 23, 8, 9, 10, 11, 28, 29, 30, 31>(mn2, mx2);

    // Stride 1
    let v1 = i8x16_shuffle::<2, 3, 0, 1, 6, 7, 4, 5, 10, 11, 8, 9, 14, 15, 12, 13>(v, v);
    let mn1 = u16x8_min(v, v1);
    let mx1 = u16x8_max(v, v1);
    i8x16_shuffle::<0, 1, 18, 19, 4, 5, 22, 23, 8, 9, 26, 27, 12, 13, 30, 31>(mn1, mx1)
}

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
#[inline(always)]
unsafe fn bitonic_merge_8x8_u16(a: v128, b: v128) -> (v128, v128) {
    let b_rev = i8x16_shuffle::<14, 15, 12, 13, 10, 11, 8, 9, 6, 7, 4, 5, 2, 3, 0, 1>(b, b);
    let lo = u16x8_min(a, b_rev);
    let hi = u16x8_max(a, b_rev);
    (bitonic_sort_8_u16(lo), bitonic_sort_8_u16(hi))
}

#[inline(never)]
pub fn array_and(a: &[u8], b: &[u8], out: *mut u8) -> u32 {
    let la = a.len() >> 1;
    let lb = b.len() >> 1;
    if la == 0 || lb == 0 {
        return 0;
    }
    let pa = a.as_ptr();
    let pb = b.as_ptr();
    if lb >= la * 16 {
        return array_and_gallop(pa, la, pb, lb, out);
    }
    if la >= lb * 16 {
        return array_and_gallop(pb, lb, pa, la, out);
    }

    let mut ia = 0usize;
    let mut ib = 0usize;
    let mut out_len = 0usize;

    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe {
        let la8 = la & !7;
        let lb8 = lb & !7;
        while ia < la8 && ib < lb8 {
            let a_max = read_u16_le(pa, ia + 7);
            let b_min = read_u16_le(pb, ib);
            if a_max < b_min {
                ia += 8;
                continue;
            }
            let b_max = read_u16_le(pb, ib + 7);
            let a_min = read_u16_le(pa, ia);
            if b_max < a_min {
                ib += 8;
                continue;
            }
            let va = core::ptr::read_unaligned(pa.add(ia * 2) as *const v128);
            let vb = core::ptr::read_unaligned(pb.add(ib * 2) as *const v128);
            let mask = simd_match_mask_8x8(va, vb);
            if mask != 0 {
                let shuf = *(SHUFFLE_U16X8.as_ptr().add(mask as usize) as *const v128);
                let packed = i8x16_swizzle(va, shuf);
                core::ptr::write_unaligned(out.add(out_len * 2) as *mut v128, packed);
                out_len += mask.count_ones() as usize;
            }
            if a_max <= b_max {
                ia += 8;
            }
            if b_max <= a_max {
                ib += 8;
            }
        }
    }

    while ia < la && ib < lb {
        let va = read_u16_le(pa, ia);
        let vb = read_u16_le(pb, ib);
        if va < vb {
            ia += 1;
        } else if vb < va {
            ib += 1;
        } else {
            write_u16_le(out, out_len, va);
            out_len += 1;
            ia += 1;
            ib += 1;
        }
    }
    out_len as u32
}

#[inline(never)]
pub fn array_and_card(a: &[u8], b: &[u8]) -> u32 {
    let la = a.len() >> 1;
    let lb = b.len() >> 1;
    if la == 0 || lb == 0 {
        return 0;
    }
    let pa = a.as_ptr();
    let pb = b.as_ptr();
    if lb >= la * 16 {
        return array_and_card_gallop(pa, la, pb, lb);
    }
    if la >= lb * 16 {
        return array_and_card_gallop(pb, lb, pa, la);
    }

    let mut ia = 0usize;
    let mut ib = 0usize;
    let mut count = 0u32;

    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe {
        let la8 = la & !7;
        let lb8 = lb & !7;
        while ia < la8 && ib < lb8 {
            let a_max = read_u16_le(pa, ia + 7);
            let b_min = read_u16_le(pb, ib);
            if a_max < b_min {
                ia += 8;
                continue;
            }
            let b_max = read_u16_le(pb, ib + 7);
            let a_min = read_u16_le(pa, ia);
            if b_max < a_min {
                ib += 8;
                continue;
            }
            let va = core::ptr::read_unaligned(pa.add(ia * 2) as *const v128);
            let vb = core::ptr::read_unaligned(pb.add(ib * 2) as *const v128);
            let mask = simd_match_mask_8x8(va, vb);
            count += mask.count_ones();
            if a_max <= b_max {
                ia += 8;
            }
            if b_max <= a_max {
                ib += 8;
            }
        }
    }

    while ia < la && ib < lb {
        let va = read_u16_le(pa, ia);
        let vb = read_u16_le(pb, ib);
        if va < vb {
            ia += 1;
        } else if vb < va {
            ib += 1;
        } else {
            count += 1;
            ia += 1;
            ib += 1;
        }
    }
    count
}

#[inline(never)]
pub fn array_intersects(a: &[u8], b: &[u8]) -> bool {
    let la = a.len() >> 1;
    let lb = b.len() >> 1;
    if la == 0 || lb == 0 {
        return false;
    }
    let pa = a.as_ptr();
    let pb = b.as_ptr();
    // Quick disjoint range check
    if read_u16_le(pa, la - 1) < read_u16_le(pb, 0) || read_u16_le(pb, lb - 1) < read_u16_le(pa, 0)
    {
        return false;
    }
    if lb >= la * 16 {
        let mut pos = 0usize;
        for i in 0..la {
            let v = read_u16_le(pa, i);
            pos = gallop_u16(pb, lb, pos, v);
            if pos >= lb {
                return false;
            }
            if read_u16_le(pb, pos) == v {
                return true;
            }
        }
        return false;
    }
    if la >= lb * 16 {
        let mut pos = 0usize;
        for i in 0..lb {
            let v = read_u16_le(pb, i);
            pos = gallop_u16(pa, la, pos, v);
            if pos >= la {
                return false;
            }
            if read_u16_le(pa, pos) == v {
                return true;
            }
        }
        return false;
    }

    let mut ia = 0usize;
    let mut ib = 0usize;
    while ia < la && ib < lb {
        let va = read_u16_le(pa, ia);
        let vb = read_u16_le(pb, ib);
        if va < vb {
            ia += 1;
        } else if vb < va {
            ib += 1;
        } else {
            return true;
        }
    }
    false
}

#[inline(never)]
pub fn array_andnot(a: &[u8], b: &[u8], out: *mut u8) -> u32 {
    let la = a.len() >> 1;
    let lb = b.len() >> 1;
    if la == 0 {
        return 0;
    }
    let pa = a.as_ptr();
    let pb = b.as_ptr();
    if lb == 0
        || read_u16_le(pa, la - 1) < read_u16_le(pb, 0)
        || read_u16_le(pb, lb - 1) < read_u16_le(pa, 0)
    {
        unsafe {
            core::ptr::copy_nonoverlapping(pa, out, la * 2);
        }
        return la as u32;
    }
    if lb >= la * 16 {
        return array_andnot_gallop(pa, la, pb, lb, out);
    }

    let mut ia = 0usize;
    let mut ib = 0usize;
    let mut out_len = 0usize;

    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    unsafe {
        let la8 = la & !7;
        let lb8 = lb & !7;
        while ia < la8 && ib < lb8 {
            let a_max = read_u16_le(pa, ia + 7);
            let b_min = read_u16_le(pb, ib);
            if a_max < b_min {
                let va = core::ptr::read_unaligned(pa.add(ia * 2) as *const v128);
                core::ptr::write_unaligned(out.add(out_len * 2) as *mut v128, va);
                out_len += 8;
                ia += 8;
                continue;
            }
            let b_max = read_u16_le(pb, ib + 7);
            let a_min = read_u16_le(pa, ia);
            if b_max < a_min {
                ib += 8;
                continue;
            }
            let va = core::ptr::read_unaligned(pa.add(ia * 2) as *const v128);
            let mut eq_mask = 0u32;
            loop {
                let vb = core::ptr::read_unaligned(pb.add(ib * 2) as *const v128);
                eq_mask |= simd_match_mask_8x8(va, vb);
                let cur_b_max = read_u16_le(pb, ib + 7);
                if cur_b_max <= a_max {
                    ib += 8;
                    if ib >= lb8 || read_u16_le(pb, ib) > a_max {
                        break;
                    }
                } else {
                    break;
                }
            }
            if ib == lb8 && ib < lb && read_u16_le(pb, ib) <= a_max {
                let mut tb = ib;
                while tb < lb {
                    let bv = read_u16_le(pb, tb);
                    if bv > a_max {
                        break;
                    }
                    let bv_splat = u16x8_splat(bv);
                    eq_mask |= i16x8_bitmask(i16x8_eq(va, bv_splat)) as u32;
                    tb += 1;
                }
            }
            let keep_mask = (!eq_mask) & 0xFF;
            if keep_mask != 0 {
                let shuf = *(SHUFFLE_U16X8.as_ptr().add(keep_mask as usize) as *const v128);
                let packed = i8x16_swizzle(va, shuf);
                core::ptr::write_unaligned(out.add(out_len * 2) as *mut v128, packed);
                out_len += keep_mask.count_ones() as usize;
            }
            ia += 8;
        }
    }

    while ia < la && ib < lb {
        let va = read_u16_le(pa, ia);
        let vb = read_u16_le(pb, ib);
        if va < vb {
            write_u16_le(out, out_len, va);
            out_len += 1;
            ia += 1;
        } else if vb < va {
            ib += 1;
        } else {
            ia += 1;
            ib += 1;
        }
    }
    if ia < la {
        let rem = la - ia;
        unsafe {
            core::ptr::copy_nonoverlapping(pa.add(ia * 2), out.add(out_len * 2), rem * 2);
        }
        out_len += rem;
    }
    out_len as u32
}

#[inline]
fn scalar_or_merge(
    pa: *const u8,
    mut ia: usize,
    la: usize,
    pb: *const u8,
    mut ib: usize,
    lb: usize,
    out: *mut u8,
    mut out_len: usize,
) -> usize {
    if ia < la && ib < lb {
        let mut va = read_u16_le(pa, ia);
        let mut vb = read_u16_le(pb, ib);
        loop {
            if va < vb {
                write_u16_le(out, out_len, va);
                out_len += 1;
                ia += 1;
                if ia == la {
                    break;
                }
                va = read_u16_le(pa, ia);
            } else if vb < va {
                write_u16_le(out, out_len, vb);
                out_len += 1;
                ib += 1;
                if ib == lb {
                    break;
                }
                vb = read_u16_le(pb, ib);
            } else {
                write_u16_le(out, out_len, va);
                out_len += 1;
                ia += 1;
                ib += 1;
                if ia == la || ib == lb {
                    break;
                }
                va = read_u16_le(pa, ia);
                vb = read_u16_le(pb, ib);
            }
        }
    }
    if ia < la {
        let rem = la - ia;
        unsafe {
            core::ptr::copy_nonoverlapping(pa.add(ia * 2), out.add(out_len * 2), rem * 2);
        }
        out_len += rem;
    } else if ib < lb {
        let rem = lb - ib;
        unsafe {
            core::ptr::copy_nonoverlapping(pb.add(ib * 2), out.add(out_len * 2), rem * 2);
        }
        out_len += rem;
    }
    out_len
}

/// Fast SIMD128 bitonic union into `out` (capacity >= (la + lb) * 2 + 16 bytes). Returns count.
#[inline(never)]
pub fn array_or_raw(a: &[u8], b: &[u8], out: *mut u8) -> u32 {
    let la = a.len() >> 1;
    let lb = b.len() >> 1;
    let pa = a.as_ptr();
    let pb = b.as_ptr();
    if la == 0 {
        unsafe {
            core::ptr::copy_nonoverlapping(pb, out, lb * 2);
        }
        return lb as u32;
    }
    if lb == 0 {
        unsafe {
            core::ptr::copy_nonoverlapping(pa, out, la * 2);
        }
        return la as u32;
    }
    // Fast disjoint concatenation
    if read_u16_le(pa, la - 1) < read_u16_le(pb, 0) {
        unsafe {
            core::ptr::copy_nonoverlapping(pa, out, la * 2);
            core::ptr::copy_nonoverlapping(pb, out.add(la * 2), lb * 2);
        }
        return (la + lb) as u32;
    }
    if read_u16_le(pb, lb - 1) < read_u16_le(pa, 0) {
        unsafe {
            core::ptr::copy_nonoverlapping(pb, out, lb * 2);
            core::ptr::copy_nonoverlapping(pa, out.add(lb * 2), la * 2);
        }
        return (la + lb) as u32;
    }

    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    if la >= 8 && lb >= 8 {
        unsafe {
            let mut va = core::ptr::read_unaligned(pa as *const v128);
            let mut max_a = read_u16_le(pa, 7);
            let mut ia = 8usize;
            let mut vb = core::ptr::read_unaligned(pb as *const v128);
            let mut max_b = read_u16_le(pb, 7);
            let mut ib = 8usize;
            let mut out_len = 0usize;
            let mut prev_last = 0x10000u32;

            let (hi_vec, a_exhausted) = loop {
                let (lo, hi) = bitonic_merge_8x8_u16(va, vb);
                let lo_first = u16x8_extract_lane::<0>(lo) as u32;
                let lo_shifted =
                    i8x16_shuffle::<0, 1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13>(lo, lo);
                let mut dup_mask = (i16x8_bitmask(i16x8_eq(lo, lo_shifted)) as u32) & 0xFE;
                if lo_first == prev_last {
                    dup_mask |= 1;
                }
                let keep_mask = (!dup_mask) & 0xFF;
                if keep_mask != 0 {
                    let shuf = *(SHUFFLE_U16X8.as_ptr().add(keep_mask as usize) as *const v128);
                    let packed = i8x16_swizzle(lo, shuf);
                    core::ptr::write_unaligned(out.add(out_len * 2) as *mut v128, packed);
                    out_len += keep_mask.count_ones() as usize;
                }
                prev_last = u16x8_extract_lane::<7>(lo) as u32;

                if max_a <= max_b {
                    if ia + 8 <= la {
                        va = core::ptr::read_unaligned(pa.add(ia * 2) as *const v128);
                        max_a = read_u16_le(pa, ia + 7);
                        ia += 8;
                        vb = hi;
                    } else {
                        break (hi, true);
                    }
                } else if ib + 8 <= lb {
                    vb = core::ptr::read_unaligned(pb.add(ib * 2) as *const v128);
                    max_b = read_u16_le(pb, ib + 7);
                    ib += 8;
                    va = hi;
                } else {
                    break (hi, false);
                }
            };

            let mut hi_raw = [0u16; 8];
            core::ptr::write_unaligned(hi_raw.as_mut_ptr() as *mut v128, hi_vec);
            let mut clean_hi = [0u16; 8];
            let mut clean_len = 0usize;
            for j in 0..8 {
                let v = hi_raw[j].to_le();
                if v as u32 != prev_last {
                    clean_hi[clean_len] = v;
                    clean_len += 1;
                    prev_last = v as u32;
                }
            }

            // Merge clean_hi with the exhausted stream's remaining tail (<= 7 elements),
            // then merge remaining tail with the non-exhausted stream.
            let mut ih = 0usize;
            if a_exhausted {
                while ih < clean_len && ia < la {
                    let vh = clean_hi[ih];
                    let va_s = read_u16_le(pa, ia);
                    if vh < va_s {
                        write_u16_le(out, out_len, vh);
                        out_len += 1;
                        ih += 1;
                    } else if va_s < vh {
                        write_u16_le(out, out_len, va_s);
                        out_len += 1;
                        ia += 1;
                    } else {
                        write_u16_le(out, out_len, vh);
                        out_len += 1;
                        ih += 1;
                        ia += 1;
                    }
                }
                while ih < clean_len {
                    write_u16_le(out, out_len, clean_hi[ih]);
                    out_len += 1;
                    ih += 1;
                }
            } else {
                while ih < clean_len && ib < lb {
                    let vh = clean_hi[ih];
                    let vb_s = read_u16_le(pb, ib);
                    if vh < vb_s {
                        write_u16_le(out, out_len, vh);
                        out_len += 1;
                        ih += 1;
                    } else if vb_s < vh {
                        write_u16_le(out, out_len, vb_s);
                        out_len += 1;
                        ib += 1;
                    } else {
                        write_u16_le(out, out_len, vh);
                        out_len += 1;
                        ih += 1;
                        ib += 1;
                    }
                }
                while ih < clean_len {
                    write_u16_le(out, out_len, clean_hi[ih]);
                    out_len += 1;
                    ih += 1;
                }
            }
            return scalar_or_merge(pa, ia, la, pb, ib, lb, out, out_len) as u32;
        }
    }

    scalar_or_merge(pa, 0, la, pb, 0, lb, out, 0) as u32
}

#[inline]
fn scalar_xor_merge(
    pa: *const u8,
    mut ia: usize,
    la: usize,
    pb: *const u8,
    mut ib: usize,
    lb: usize,
    out: *mut u8,
    mut out_len: usize,
) -> usize {
    if ia < la && ib < lb {
        let mut va = read_u16_le(pa, ia);
        let mut vb = read_u16_le(pb, ib);
        loop {
            if va < vb {
                write_u16_le(out, out_len, va);
                out_len += 1;
                ia += 1;
                if ia == la {
                    break;
                }
                va = read_u16_le(pa, ia);
            } else if vb < va {
                write_u16_le(out, out_len, vb);
                out_len += 1;
                ib += 1;
                if ib == lb {
                    break;
                }
                vb = read_u16_le(pb, ib);
            } else {
                ia += 1;
                ib += 1;
                if ia == la || ib == lb {
                    break;
                }
                va = read_u16_le(pa, ia);
                vb = read_u16_le(pb, ib);
            }
        }
    }
    if ia < la {
        let rem = la - ia;
        unsafe {
            core::ptr::copy_nonoverlapping(pa.add(ia * 2), out.add(out_len * 2), rem * 2);
        }
        out_len += rem;
    } else if ib < lb {
        let rem = lb - ib;
        unsafe {
            core::ptr::copy_nonoverlapping(pb.add(ib * 2), out.add(out_len * 2), rem * 2);
        }
        out_len += rem;
    }
    out_len
}

/// Fast SIMD128 bitonic symmetric difference into `out` (capacity >= (la + lb) * 2 + 16 bytes).
#[inline(never)]
pub fn array_xor_raw(a: &[u8], b: &[u8], out: *mut u8) -> u32 {
    let la = a.len() >> 1;
    let lb = b.len() >> 1;
    let pa = a.as_ptr();
    let pb = b.as_ptr();
    if la == 0 {
        unsafe {
            core::ptr::copy_nonoverlapping(pb, out, lb * 2);
        }
        return lb as u32;
    }
    if lb == 0 {
        unsafe {
            core::ptr::copy_nonoverlapping(pa, out, la * 2);
        }
        return la as u32;
    }
    if read_u16_le(pa, la - 1) < read_u16_le(pb, 0) {
        unsafe {
            core::ptr::copy_nonoverlapping(pa, out, la * 2);
            core::ptr::copy_nonoverlapping(pb, out.add(la * 2), lb * 2);
        }
        return (la + lb) as u32;
    }
    if read_u16_le(pb, lb - 1) < read_u16_le(pa, 0) {
        unsafe {
            core::ptr::copy_nonoverlapping(pb, out, lb * 2);
            core::ptr::copy_nonoverlapping(pa, out.add(lb * 2), la * 2);
        }
        return (la + lb) as u32;
    }

    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    if la >= 8 && lb >= 8 {
        unsafe {
            let mut va = core::ptr::read_unaligned(pa as *const v128);
            let mut max_a = read_u16_le(pa, 7);
            let mut ia = 8usize;
            let mut vb = core::ptr::read_unaligned(pb as *const v128);
            let mut max_b = read_u16_le(pb, 7);
            let mut ib = 8usize;
            let mut out_len = 0usize;
            let mut prev_last = 0x10000u32;

            let (hi_vec, a_exhausted) = loop {
                let (lo, hi) = bitonic_merge_8x8_u16(va, vb);
                let lo_first = u16x8_extract_lane::<0>(lo) as u32;
                let lo_shifted =
                    i8x16_shuffle::<0, 1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13>(lo, lo);
                let eq_prev = (i16x8_bitmask(i16x8_eq(lo, lo_shifted)) as u32) & 0xFE;
                let mut drop_mask = eq_prev | (eq_prev >> 1);
                if lo_first == prev_last {
                    out_len -= 1;
                    drop_mask |= 1;
                }
                let keep_mask = (!drop_mask) & 0xFF;
                if keep_mask != 0 {
                    let shuf = *(SHUFFLE_U16X8.as_ptr().add(keep_mask as usize) as *const v128);
                    let packed = i8x16_swizzle(lo, shuf);
                    core::ptr::write_unaligned(out.add(out_len * 2) as *mut v128, packed);
                    out_len += keep_mask.count_ones() as usize;
                }
                prev_last = if (drop_mask & 0x80) != 0 {
                    0x10000
                } else {
                    u16x8_extract_lane::<7>(lo) as u32
                };

                if max_a <= max_b {
                    if ia + 8 <= la {
                        va = core::ptr::read_unaligned(pa.add(ia * 2) as *const v128);
                        max_a = read_u16_le(pa, ia + 7);
                        ia += 8;
                        vb = hi;
                    } else {
                        break (hi, true);
                    }
                } else if ib + 8 <= lb {
                    vb = core::ptr::read_unaligned(pb.add(ib * 2) as *const v128);
                    max_b = read_u16_le(pb, ib + 7);
                    ib += 8;
                    va = hi;
                } else {
                    break (hi, false);
                }
            };

            let mut hi_raw = [0u16; 8];
            core::ptr::write_unaligned(hi_raw.as_mut_ptr() as *mut v128, hi_vec);
            let mut clean_hi = [0u16; 8];
            let mut clean_len = 0usize;
            let mut j = 0usize;
            if hi_raw[0].to_le() as u32 == prev_last {
                out_len -= 1;
                j = 1;
            }
            while j < 8 {
                let v = hi_raw[j].to_le();
                if j + 1 < 8 && hi_raw[j + 1].to_le() == v {
                    j += 2;
                } else {
                    clean_hi[clean_len] = v;
                    clean_len += 1;
                    j += 1;
                }
            }

            let mut ih = 0usize;
            if a_exhausted {
                while ih < clean_len && ia < la {
                    let vh = clean_hi[ih];
                    let va_s = read_u16_le(pa, ia);
                    if vh < va_s {
                        write_u16_le(out, out_len, vh);
                        out_len += 1;
                        ih += 1;
                    } else if va_s < vh {
                        write_u16_le(out, out_len, va_s);
                        out_len += 1;
                        ia += 1;
                    } else {
                        ih += 1;
                        ia += 1;
                    }
                }
                while ih < clean_len {
                    write_u16_le(out, out_len, clean_hi[ih]);
                    out_len += 1;
                    ih += 1;
                }
            } else {
                while ih < clean_len && ib < lb {
                    let vh = clean_hi[ih];
                    let vb_s = read_u16_le(pb, ib);
                    if vh < vb_s {
                        write_u16_le(out, out_len, vh);
                        out_len += 1;
                        ih += 1;
                    } else if vb_s < vh {
                        write_u16_le(out, out_len, vb_s);
                        out_len += 1;
                        ib += 1;
                    } else {
                        ih += 1;
                        ib += 1;
                    }
                }
                while ih < clean_len {
                    write_u16_le(out, out_len, clean_hi[ih]);
                    out_len += 1;
                    ih += 1;
                }
            }
            return scalar_xor_merge(pa, ia, la, pb, ib, lb, out, out_len) as u32;
        }
    }

    scalar_xor_merge(pa, 0, la, pb, 0, lb, out, 0) as u32
}

#[inline]
pub fn array_to_bitset(arr_ptr: *const u8, card: usize, dst_bitset: *mut u8) {
    unsafe {
        core::ptr::write_bytes(dst_bitset, 0, BITSET_BYTES);
    }
    for i in 0..card {
        let v = read_u16_le(arr_ptr, i) as usize;
        let wi = v >> 6;
        let w = read_u64_le(dst_bitset, wi) | (1u64 << (v & 63));
        write_u64_le(dst_bitset, wi, w);
    }
}

#[inline]
pub fn arrays_or_into_bitset(a: &[u8], b: &[u8], dst_bitset: *mut u8) -> u32 {
    unsafe {
        core::ptr::write_bytes(dst_bitset, 0, BITSET_BYTES);
    }
    let la = a.len() >> 1;
    let pa = a.as_ptr();
    for i in 0..la {
        let v = read_u16_le(pa, i) as usize;
        let wi = v >> 6;
        let w = read_u64_le(dst_bitset, wi) | (1u64 << (v & 63));
        write_u64_le(dst_bitset, wi, w);
    }
    let lb = b.len() >> 1;
    let pb = b.as_ptr();
    for i in 0..lb {
        let v = read_u16_le(pb, i) as usize;
        let wi = v >> 6;
        let w = read_u64_le(dst_bitset, wi) | (1u64 << (v & 63));
        write_u64_le(dst_bitset, wi, w);
    }
    bitset_popcnt_simd(dst_bitset)
}

// ============================================================================
// Array-Bitset kernels
// ============================================================================

#[inline(never)]
pub fn array_and_bitset(arr: &[u8], bs: &[u8], out: *mut u8) -> u32 {
    let la = arr.len() >> 1;
    let pa = arr.as_ptr();
    let pb = bs.as_ptr();
    let mut out_len = 0usize;
    for i in 0..la {
        let v = read_u16_le(pa, i);
        let bit = ((read_u64_le(pb, (v >> 6) as usize) >> (v & 63)) & 1) as usize;
        write_u16_le(out, out_len, v);
        out_len += bit;
    }
    out_len as u32
}

#[inline(never)]
pub fn array_and_bitset_card(arr: &[u8], bs: &[u8]) -> u32 {
    let la = arr.len() >> 1;
    let pa = arr.as_ptr();
    let pb = bs.as_ptr();
    let mut count = 0u32;
    for i in 0..la {
        let v = read_u16_le(pa, i);
        count += ((read_u64_le(pb, (v >> 6) as usize) >> (v & 63)) & 1) as u32;
    }
    count
}

#[inline(never)]
pub fn array_intersects_bitset(arr: &[u8], bs: &[u8]) -> bool {
    let la = arr.len() >> 1;
    let pa = arr.as_ptr();
    let pb = bs.as_ptr();
    for i in 0..la {
        let v = read_u16_le(pa, i);
        if ((read_u64_le(pb, (v >> 6) as usize) >> (v & 63)) & 1) != 0 {
            return true;
        }
    }
    false
}

#[inline(never)]
pub fn array_is_subset_bitset(arr: &[u8], bs: &[u8]) -> bool {
    let la = arr.len() >> 1;
    let pa = arr.as_ptr();
    let pb = bs.as_ptr();
    for i in 0..la {
        let v = read_u16_le(pa, i);
        if ((read_u64_le(pb, (v >> 6) as usize) >> (v & 63)) & 1) == 0 {
            return false;
        }
    }
    true
}

#[inline(never)]
pub fn array_andnot_bitset(arr: &[u8], bs: &[u8], out: *mut u8) -> u32 {
    let la = arr.len() >> 1;
    let pa = arr.as_ptr();
    let pb = bs.as_ptr();
    let mut out_len = 0usize;
    for i in 0..la {
        let v = read_u16_le(pa, i);
        let absent = (((read_u64_le(pb, (v >> 6) as usize) >> (v & 63)) & 1) ^ 1) as usize;
        write_u16_le(out, out_len, v);
        out_len += absent;
    }
    out_len as u32
}

#[inline(never)]
pub fn bitset_or_array(bs: &[u8], bs_card: u32, arr: &[u8], dst: *mut u8) -> u32 {
    unsafe {
        core::ptr::copy_nonoverlapping(bs.as_ptr(), dst, BITSET_BYTES);
    }
    let la = arr.len() >> 1;
    let pa = arr.as_ptr();
    let mut card = bs_card;
    for i in 0..la {
        let v = read_u16_le(pa, i) as usize;
        let wi = v >> 6;
        let mask = 1u64 << (v & 63);
        let old = read_u64_le(dst, wi);
        card += ((old & mask) == 0) as u32;
        write_u64_le(dst, wi, old | mask);
    }
    card
}

#[inline(never)]
pub fn bitset_andnot_array(bs: &[u8], bs_card: u32, arr: &[u8], dst: *mut u8) -> u32 {
    unsafe {
        core::ptr::copy_nonoverlapping(bs.as_ptr(), dst, BITSET_BYTES);
    }
    let la = arr.len() >> 1;
    let pa = arr.as_ptr();
    let mut card = bs_card;
    for i in 0..la {
        let v = read_u16_le(pa, i) as usize;
        let wi = v >> 6;
        let mask = 1u64 << (v & 63);
        let old = read_u64_le(dst, wi);
        card -= ((old & mask) != 0) as u32;
        write_u64_le(dst, wi, old & !mask);
    }
    card
}

#[inline(never)]
pub fn bitset_xor_array(bs: &[u8], bs_card: u32, arr: &[u8], dst: *mut u8) -> u32 {
    unsafe {
        core::ptr::copy_nonoverlapping(bs.as_ptr(), dst, BITSET_BYTES);
    }
    let la = arr.len() >> 1;
    let pa = arr.as_ptr();
    let mut card = bs_card as i32;
    for i in 0..la {
        let v = read_u16_le(pa, i) as usize;
        let wi = v >> 6;
        let mask = 1u64 << (v & 63);
        let old = read_u64_le(dst, wi);
        card += if (old & mask) == 0 { 1 } else { -1 };
        write_u64_le(dst, wi, old ^ mask);
    }
    card as u32
}

// ============================================================================
// Run-container kernels
// ============================================================================

#[inline]
pub fn push_run_merged(out: &mut Vec<(u16, u16)>, start: u32, end_inc: u32) {
    if let Some(last) = out.last_mut() {
        let last_end = last.0 as u32 + last.1 as u32;
        if start <= last_end + 1 {
            if end_inc > last_end {
                last.1 = (end_inc - last.0 as u32) as u16;
            }
            return;
        }
    }
    out.push((start as u16, (end_inc - start) as u16));
}

pub fn run_and_run(a: &[u8], b: &[u8], out: &mut Vec<(u16, u16)>) -> u32 {
    out.clear();
    let na = a.len() >> 2;
    let nb = b.len() >> 2;
    let pa = a.as_ptr();
    let pb = b.as_ptr();
    let mut ia = 0usize;
    let mut ib = 0usize;
    let mut card = 0u32;
    while ia < na && ib < nb {
        let (sa, ea) = read_run_pair(pa, ia);
        let (sb, eb) = read_run_pair(pb, ib);
        if ea < sb {
            ia += 1;
        } else if eb < sa {
            ib += 1;
        } else {
            let s = sa.max(sb);
            let e = ea.min(eb);
            out.push((s as u16, (e - s) as u16));
            card += e - s + 1;
            if ea <= eb {
                ia += 1;
            }
            if eb <= ea {
                ib += 1;
            }
        }
    }
    card
}

pub fn run_and_run_card(a: &[u8], b: &[u8]) -> u32 {
    let na = a.len() >> 2;
    let nb = b.len() >> 2;
    let pa = a.as_ptr();
    let pb = b.as_ptr();
    let mut ia = 0usize;
    let mut ib = 0usize;
    let mut card = 0u32;
    while ia < na && ib < nb {
        let (sa, ea) = read_run_pair(pa, ia);
        let (sb, eb) = read_run_pair(pb, ib);
        if ea < sb {
            ia += 1;
        } else if eb < sa {
            ib += 1;
        } else {
            let s = sa.max(sb);
            let e = ea.min(eb);
            card += e - s + 1;
            if ea <= eb {
                ia += 1;
            }
            if eb <= ea {
                ib += 1;
            }
        }
    }
    card
}

pub fn run_intersects_run(a: &[u8], b: &[u8]) -> bool {
    let na = a.len() >> 2;
    let nb = b.len() >> 2;
    let pa = a.as_ptr();
    let pb = b.as_ptr();
    let mut ia = 0usize;
    let mut ib = 0usize;
    while ia < na && ib < nb {
        let (sa, ea) = read_run_pair(pa, ia);
        let (sb, eb) = read_run_pair(pb, ib);
        if ea < sb {
            ia += 1;
        } else if eb < sa {
            ib += 1;
        } else {
            return true;
        }
    }
    false
}

pub fn run_or_run(a: &[u8], b: &[u8], out: &mut Vec<(u16, u16)>) -> u32 {
    out.clear();
    let na = a.len() >> 2;
    let nb = b.len() >> 2;
    let pa = a.as_ptr();
    let pb = b.as_ptr();
    let mut ia = 0usize;
    let mut ib = 0usize;
    while ia < na && ib < nb {
        let (sa, ea) = read_run_pair(pa, ia);
        let (sb, eb) = read_run_pair(pb, ib);
        if sa <= sb {
            push_run_merged(out, sa, ea);
            ia += 1;
        } else {
            push_run_merged(out, sb, eb);
            ib += 1;
        }
    }
    while ia < na {
        let (sa, ea) = read_run_pair(pa, ia);
        push_run_merged(out, sa, ea);
        ia += 1;
    }
    while ib < nb {
        let (sb, eb) = read_run_pair(pb, ib);
        push_run_merged(out, sb, eb);
        ib += 1;
    }
    let mut card = 0u32;
    for &(_, len_m1) in out.iter() {
        card += len_m1 as u32 + 1;
    }
    card
}

pub fn run_andnot_run(a: &[u8], b: &[u8], out: &mut Vec<(u16, u16)>) -> u32 {
    out.clear();
    let na = a.len() >> 2;
    let nb = b.len() >> 2;
    let pa = a.as_ptr();
    let pb = b.as_ptr();
    let mut ia = 0usize;
    let mut ib = 0usize;
    let mut card = 0u32;
    while ia < na {
        let (mut sa, ea) = read_run_pair(pa, ia);
        ia += 1;
        while ib < nb {
            let (sb, eb) = read_run_pair(pb, ib);
            if eb < sa {
                ib += 1;
                continue;
            }
            if sb > ea {
                break;
            }
            if sb > sa {
                let end = sb - 1;
                out.push((sa as u16, (end - sa) as u16));
                card += end - sa + 1;
            }
            if eb >= ea {
                sa = ea + 1;
                break;
            } else {
                sa = eb + 1;
                ib += 1;
            }
        }
        if sa <= ea {
            out.push((sa as u16, (ea - sa) as u16));
            card += ea - sa + 1;
        }
    }
    card
}

pub fn run_xor_run(a: &[u8], b: &[u8], out: &mut Vec<(u16, u16)>) -> u32 {
    out.clear();
    let na = a.len() >> 2;
    let nb = b.len() >> 2;
    let pa = a.as_ptr();
    let pb = b.as_ptr();
    let mut ia = 0usize;
    let mut ib = 0usize;
    let mut sa = if na > 0 { read_run_pair(pa, 0).0 } else { 65537 };
    let mut ea = if na > 0 { read_run_pair(pa, 0).1 } else { 65537 };
    let mut sb = if nb > 0 { read_run_pair(pb, 0).0 } else { 65537 };
    let mut eb = if nb > 0 { read_run_pair(pb, 0).1 } else { 65537 };

    while ia < na || ib < nb {
        if ia >= na {
            push_run_merged(out, sb, eb);
            ib += 1;
            if ib < nb {
                let p = read_run_pair(pb, ib);
                sb = p.0;
                eb = p.1;
            }
            continue;
        }
        if ib >= nb {
            push_run_merged(out, sa, ea);
            ia += 1;
            if ia < na {
                let p = read_run_pair(pa, ia);
                sa = p.0;
                ea = p.1;
            }
            continue;
        }
        if ea < sb {
            push_run_merged(out, sa, ea);
            ia += 1;
            if ia < na {
                let p = read_run_pair(pa, ia);
                sa = p.0;
                ea = p.1;
            }
        } else if eb < sa {
            push_run_merged(out, sb, eb);
            ib += 1;
            if ib < nb {
                let p = read_run_pair(pb, ib);
                sb = p.0;
                eb = p.1;
            }
        } else {
            if sa < sb {
                push_run_merged(out, sa, sb - 1);
            } else if sb < sa {
                push_run_merged(out, sb, sa - 1);
            }
            if ea < eb {
                sb = ea + 1;
                ia += 1;
                if ia < na {
                    let p = read_run_pair(pa, ia);
                    sa = p.0;
                    ea = p.1;
                }
            } else if eb < ea {
                sa = eb + 1;
                ib += 1;
                if ib < nb {
                    let p = read_run_pair(pb, ib);
                    sb = p.0;
                    eb = p.1;
                }
            } else {
                ia += 1;
                ib += 1;
                if ia < na {
                    let p = read_run_pair(pa, ia);
                    sa = p.0;
                    ea = p.1;
                }
                if ib < nb {
                    let p = read_run_pair(pb, ib);
                    sb = p.0;
                    eb = p.1;
                }
            }
        }
    }
    let mut card = 0u32;
    for &(_, len_m1) in out.iter() {
        card += len_m1 as u32 + 1;
    }
    card
}

pub fn array_and_run(arr: &[u8], run: &[u8], out: *mut u8) -> u32 {
    let la = arr.len() >> 1;
    let nr = run.len() >> 2;
    let pa = arr.as_ptr();
    let pr = run.as_ptr();
    let mut ia = 0usize;
    let mut ir = 0usize;
    let mut out_len = 0usize;
    while ia < la && ir < nr {
        let (sr, er) = read_run_pair(pr, ir);
        let v = read_u16_le(pa, ia) as u32;
        if v < sr {
            ia = gallop_u16(pa, la, ia + 1, sr as u16);
        } else if v > er {
            ir += 1;
        } else {
            write_u16_le(out, out_len, v as u16);
            out_len += 1;
            ia += 1;
        }
    }
    out_len as u32
}

pub fn array_and_run_card(arr: &[u8], run: &[u8]) -> u32 {
    let la = arr.len() >> 1;
    let nr = run.len() >> 2;
    let pa = arr.as_ptr();
    let pr = run.as_ptr();
    let mut ia = 0usize;
    let mut ir = 0usize;
    let mut count = 0u32;
    while ia < la && ir < nr {
        let (sr, er) = read_run_pair(pr, ir);
        let v = read_u16_le(pa, ia) as u32;
        if v < sr {
            ia = gallop_u16(pa, la, ia + 1, sr as u16);
        } else if v > er {
            ir += 1;
        } else {
            count += 1;
            ia += 1;
        }
    }
    count
}

pub fn array_intersects_run(arr: &[u8], run: &[u8]) -> bool {
    let la = arr.len() >> 1;
    let nr = run.len() >> 2;
    let pa = arr.as_ptr();
    let pr = run.as_ptr();
    let mut ia = 0usize;
    let mut ir = 0usize;
    while ia < la && ir < nr {
        let (sr, er) = read_run_pair(pr, ir);
        let v = read_u16_le(pa, ia) as u32;
        if v < sr {
            ia = gallop_u16(pa, la, ia + 1, sr as u16);
        } else if v > er {
            ir += 1;
        } else {
            return true;
        }
    }
    false
}

pub fn array_andnot_run(arr: &[u8], run: &[u8], out: *mut u8) -> u32 {
    let la = arr.len() >> 1;
    let nr = run.len() >> 2;
    let pa = arr.as_ptr();
    let pr = run.as_ptr();
    let mut ia = 0usize;
    let mut ir = 0usize;
    let mut out_len = 0usize;
    while ia < la && ir < nr {
        let (sr, er) = read_run_pair(pr, ir);
        let v = read_u16_le(pa, ia) as u32;
        if v < sr {
            write_u16_le(out, out_len, v as u16);
            out_len += 1;
            ia += 1;
        } else if v > er {
            ir += 1;
        } else {
            ia += 1;
        }
    }
    while ia < la {
        write_u16_le(out, out_len, read_u16_le(pa, ia));
        out_len += 1;
        ia += 1;
    }
    out_len as u32
}

pub fn run_or_array(run: &[u8], arr: &[u8], out: &mut Vec<(u16, u16)>) -> u32 {
    out.clear();
    let nr = run.len() >> 2;
    let la = arr.len() >> 1;
    let pr = run.as_ptr();
    let pa = arr.as_ptr();
    let mut ir = 0usize;
    let mut ia = 0usize;
    while ir < nr && ia < la {
        let (sr, er) = read_run_pair(pr, ir);
        let v = read_u16_le(pa, ia) as u32;
        if sr <= v {
            push_run_merged(out, sr, er);
            ir += 1;
        } else {
            push_run_merged(out, v, v);
            ia += 1;
        }
    }
    while ir < nr {
        let (sr, er) = read_run_pair(pr, ir);
        push_run_merged(out, sr, er);
        ir += 1;
    }
    while ia < la {
        let v = read_u16_le(pa, ia) as u32;
        push_run_merged(out, v, v);
        ia += 1;
    }
    let mut card = 0u32;
    for &(_, len_m1) in out.iter() {
        card += len_m1 as u32 + 1;
    }
    card
}

pub fn run_andnot_array(run: &[u8], arr: &[u8], out: &mut Vec<(u16, u16)>) -> u32 {
    out.clear();
    let nr = run.len() >> 2;
    let la = arr.len() >> 1;
    let pr = run.as_ptr();
    let pa = arr.as_ptr();
    let mut ia = 0usize;
    let mut card = 0u32;
    for ir in 0..nr {
        let (mut sr, er) = read_run_pair(pr, ir);
        while ia < la {
            let v = read_u16_le(pa, ia) as u32;
            if v < sr {
                ia += 1;
                continue;
            }
            if v > er {
                break;
            }
            if v > sr {
                let end = v - 1;
                out.push((sr as u16, (end - sr) as u16));
                card += end - sr + 1;
            }
            sr = v + 1;
            ia += 1;
            if sr > er {
                break;
            }
        }
        if sr <= er {
            out.push((sr as u16, (er - sr) as u16));
            card += er - sr + 1;
        }
    }
    card
}

pub fn run_xor_array(run: &[u8], arr: &[u8], out: &mut Vec<(u16, u16)>) -> u32 {
    out.clear();
    let nr = run.len() >> 2;
    let la = arr.len() >> 1;
    let pr = run.as_ptr();
    let pa = arr.as_ptr();
    let mut ia = 0usize;
    for ir in 0..nr {
        let (mut sr, er) = read_run_pair(pr, ir);
        while ia < la {
            let v = read_u16_le(pa, ia) as u32;
            if v < sr {
                push_run_merged(out, v, v);
                ia += 1;
            } else if v <= er {
                if v > sr {
                    push_run_merged(out, sr, v - 1);
                }
                sr = v + 1;
                ia += 1;
                if sr > er {
                    break;
                }
            } else {
                break;
            }
        }
        if sr <= er {
            push_run_merged(out, sr, er);
        }
    }
    while ia < la {
        let v = read_u16_le(pa, ia) as u32;
        push_run_merged(out, v, v);
        ia += 1;
    }
    let mut card = 0u32;
    for &(_, len_m1) in out.iter() {
        card += len_m1 as u32 + 1;
    }
    card
}

pub fn bitset_and_run_card(bs: &[u8], run: &[u8]) -> u32 {
    let nr = run.len() >> 2;
    let pr = run.as_ptr();
    let pb = bs.as_ptr();
    let mut card = 0u32;
    for ir in 0..nr {
        let (sr, er) = read_run_pair(pr, ir);
        card += bitset_range_popcnt(pb, sr, er);
    }
    card
}

pub fn bitset_intersects_run(bs: &[u8], run: &[u8]) -> bool {
    let nr = run.len() >> 2;
    let pr = run.as_ptr();
    let pb = bs.as_ptr();
    for ir in 0..nr {
        let (sr, er) = read_run_pair(pr, ir);
        if bitset_range_any_set(pb, sr, er) {
            return true;
        }
    }
    false
}

pub fn bitset_and_run(bs: &[u8], run: &[u8], dst: *mut u8) -> u32 {
    unsafe {
        core::ptr::write_bytes(dst, 0, BITSET_BYTES);
    }
    let nr = run.len() >> 2;
    let pr = run.as_ptr();
    let pb = bs.as_ptr();
    let mut card = 0u32;
    for ir in 0..nr {
        let (sr, er) = read_run_pair(pr, ir);
        card += bitset_copy_masked_range(pb, dst, sr, er, false);
    }
    card
}

pub fn run_andnot_bitset(run: &[u8], bs: &[u8], dst: *mut u8) -> u32 {
    unsafe {
        core::ptr::write_bytes(dst, 0, BITSET_BYTES);
    }
    let nr = run.len() >> 2;
    let pr = run.as_ptr();
    let pb = bs.as_ptr();
    let mut card = 0u32;
    for ir in 0..nr {
        let (sr, er) = read_run_pair(pr, ir);
        card += bitset_copy_masked_range(pb, dst, sr, er, true);
    }
    card
}

pub fn bitset_or_run(bs: &[u8], bs_card: u32, run: &[u8], dst: *mut u8) -> u32 {
    unsafe {
        core::ptr::copy_nonoverlapping(bs.as_ptr(), dst, BITSET_BYTES);
    }
    let nr = run.len() >> 2;
    let pr = run.as_ptr();
    let mut card = bs_card;
    for ir in 0..nr {
        let (sr, er) = read_run_pair(pr, ir);
        card += bitset_set_range_count_added(dst, sr, er);
    }
    card
}

pub fn bitset_andnot_run(bs: &[u8], bs_card: u32, run: &[u8], dst: *mut u8) -> u32 {
    unsafe {
        core::ptr::copy_nonoverlapping(bs.as_ptr(), dst, BITSET_BYTES);
    }
    let nr = run.len() >> 2;
    let pr = run.as_ptr();
    let mut card = bs_card;
    for ir in 0..nr {
        let (sr, er) = read_run_pair(pr, ir);
        card -= bitset_clear_range_count_removed(dst, sr, er);
    }
    card
}

pub fn bitset_xor_run(bs: &[u8], bs_card: u32, run: &[u8], dst: *mut u8) -> u32 {
    unsafe {
        core::ptr::copy_nonoverlapping(bs.as_ptr(), dst, BITSET_BYTES);
    }
    let nr = run.len() >> 2;
    let pr = run.as_ptr();
    let mut card = bs_card as i32;
    for ir in 0..nr {
        let (sr, er) = read_run_pair(pr, ir);
        card += bitset_flip_range_delta(dst, sr, er);
    }
    card as u32
}

// ============================================================================
// Unified Container-Pair Dispatch
// ============================================================================

#[inline(never)]
pub fn op_container_and(
    key: u16,
    a: ContainerRef<'_>,
    b: ContainerRef<'_>,
    sink: &mut dyn ContainerSink,
    scratch: &mut KernelScratch,
) {
    match (a, b) {
        (ContainerRef::Bitset(ba, _), ContainerRef::Bitset(bb, _)) => {
            let dst = sink.reserve_bitset_mut();
            let card = bitset_and_simd(ba.as_ptr(), bb.as_ptr(), dst);
            sink.commit_bitset(key, card, &mut scratch.arr);
        }
        (ContainerRef::Array(aa), ContainerRef::Array(ab)) => {
            let card = array_and(aa, ab, scratch.arr.as_mut_ptr());
            if card > 0 {
                sink.emit_array_bytes(key, &scratch.arr[..(card as usize) * 2], card);
            }
        }
        (ContainerRef::Array(aa), ContainerRef::Bitset(bb, _))
        | (ContainerRef::Bitset(bb, _), ContainerRef::Array(aa)) => {
            let card = array_and_bitset(aa, bb, scratch.arr.as_mut_ptr());
            if card > 0 {
                sink.emit_array_bytes(key, &scratch.arr[..(card as usize) * 2], card);
            }
        }
        (ContainerRef::Run(ra, _), ContainerRef::Run(rb, _)) => {
            let card = run_and_run(ra, rb, &mut scratch.runs);
            if card > 0 {
                sink.emit_run_efficient(key, &scratch.runs, card, &mut scratch.arr);
            }
        }
        (ContainerRef::Array(aa), ContainerRef::Run(rb, _))
        | (ContainerRef::Run(rb, _), ContainerRef::Array(aa)) => {
            let card = array_and_run(aa, rb, scratch.arr.as_mut_ptr());
            if card > 0 {
                sink.emit_array_bytes(key, &scratch.arr[..(card as usize) * 2], card);
            }
        }
        (ContainerRef::Bitset(ba, _), ContainerRef::Run(rb, _))
        | (ContainerRef::Run(rb, _), ContainerRef::Bitset(ba, _)) => {
            let dst = sink.reserve_bitset_mut();
            let card = bitset_and_run(ba, rb, dst);
            sink.commit_bitset(key, card, &mut scratch.arr);
        }
    }
}

#[inline(never)]
pub fn op_container_and_card(a: ContainerRef<'_>, b: ContainerRef<'_>) -> u32 {
    match (a, b) {
        (ContainerRef::Bitset(ba, _), ContainerRef::Bitset(bb, _)) => {
            bitset_and_card_simd(ba.as_ptr(), bb.as_ptr())
        }
        (ContainerRef::Array(aa), ContainerRef::Array(ab)) => array_and_card(aa, ab),
        (ContainerRef::Array(aa), ContainerRef::Bitset(bb, _))
        | (ContainerRef::Bitset(bb, _), ContainerRef::Array(aa)) => array_and_bitset_card(aa, bb),
        (ContainerRef::Run(ra, _), ContainerRef::Run(rb, _)) => run_and_run_card(ra, rb),
        (ContainerRef::Array(aa), ContainerRef::Run(rb, _))
        | (ContainerRef::Run(rb, _), ContainerRef::Array(aa)) => array_and_run_card(aa, rb),
        (ContainerRef::Bitset(ba, _), ContainerRef::Run(rb, _))
        | (ContainerRef::Run(rb, _), ContainerRef::Bitset(ba, _)) => bitset_and_run_card(ba, rb),
    }
}

#[inline(never)]
pub fn op_container_intersects(a: ContainerRef<'_>, b: ContainerRef<'_>) -> bool {
    match (a, b) {
        (ContainerRef::Bitset(ba, _), ContainerRef::Bitset(bb, _)) => {
            bitset_intersects_simd(ba.as_ptr(), bb.as_ptr())
        }
        (ContainerRef::Array(aa), ContainerRef::Array(ab)) => array_intersects(aa, ab),
        (ContainerRef::Array(aa), ContainerRef::Bitset(bb, _))
        | (ContainerRef::Bitset(bb, _), ContainerRef::Array(aa)) => array_intersects_bitset(aa, bb),
        (ContainerRef::Run(ra, _), ContainerRef::Run(rb, _)) => run_intersects_run(ra, rb),
        (ContainerRef::Array(aa), ContainerRef::Run(rb, _))
        | (ContainerRef::Run(rb, _), ContainerRef::Array(aa)) => array_intersects_run(aa, rb),
        (ContainerRef::Bitset(ba, _), ContainerRef::Run(rb, _))
        | (ContainerRef::Run(rb, _), ContainerRef::Bitset(ba, _)) => bitset_intersects_run(ba, rb),
    }
}

#[inline(never)]
pub fn op_container_is_equal(a: ContainerRef<'_>, b: ContainerRef<'_>) -> bool {
    let ca = a.cardinality();
    if ca != b.cardinality() {
        return false;
    }
    match (a, b) {
        (ContainerRef::Array(aa), ContainerRef::Array(ab)) => aa == ab,
        (ContainerRef::Bitset(ba, _), ContainerRef::Bitset(bb, _)) => ba == bb,
        (ContainerRef::Run(ra, _), ContainerRef::Run(rb, _)) => ra == rb,
        _ => op_container_and_card(a, b) == ca,
    }
}

#[inline(never)]
pub fn op_container_is_subset(a: ContainerRef<'_>, b: ContainerRef<'_>) -> bool {
    let ca = a.cardinality();
    let cb = b.cardinality();
    if ca > cb {
        return false;
    }
    if cb == 65536 {
        return true;
    }
    match (a, b) {
        (ContainerRef::Bitset(ba, _), ContainerRef::Bitset(bb, _)) => {
            bitset_is_subset_simd(ba.as_ptr(), bb.as_ptr())
        }
        (ContainerRef::Array(aa), ContainerRef::Bitset(bb, _)) => array_is_subset_bitset(aa, bb),
        (ContainerRef::Array(aa), ContainerRef::Array(ab)) => {
            let la = aa.len() >> 1;
            let lb = ab.len() >> 1;
            let pa = aa.as_ptr();
            let pb = ab.as_ptr();
            let mut ib = 0usize;
            for ia in 0..la {
                let v = read_u16_le(pa, ia);
                ib = gallop_u16(pb, lb, ib, v);
                if ib >= lb || read_u16_le(pb, ib) != v {
                    return false;
                }
                ib += 1;
            }
            true
        }
        (ContainerRef::Array(aa), ContainerRef::Run(rb, _)) => {
            let la = aa.len() >> 1;
            let nr = rb.len() >> 2;
            let pa = aa.as_ptr();
            let pr = rb.as_ptr();
            let mut ir = 0usize;
            for ia in 0..la {
                let v = read_u16_le(pa, ia) as u32;
                while ir < nr {
                    let (sr, er) = read_run_pair(pr, ir);
                    if v < sr {
                        return false;
                    }
                    if v <= er {
                        break;
                    }
                    ir += 1;
                }
                if ir >= nr {
                    return false;
                }
            }
            true
        }
        (ContainerRef::Run(ra, _), ContainerRef::Run(rb, _)) => {
            let na = ra.len() >> 2;
            let nb = rb.len() >> 2;
            let pa = ra.as_ptr();
            let pb = rb.as_ptr();
            let mut ib = 0usize;
            for ia in 0..na {
                let (sa, ea) = read_run_pair(pa, ia);
                while ib < nb && read_run_pair(pb, ib).1 < sa {
                    ib += 1;
                }
                if ib >= nb {
                    return false;
                }
                let (sb, eb) = read_run_pair(pb, ib);
                if sa < sb || ea > eb {
                    return false;
                }
            }
            true
        }
        (ContainerRef::Run(ra, _), ContainerRef::Bitset(bb, _)) => {
            let na = ra.len() >> 2;
            let pa = ra.as_ptr();
            let pb = bb.as_ptr();
            for ia in 0..na {
                let (sa, ea) = read_run_pair(pa, ia);
                if !bitset_range_all_set(pb, sa, ea) {
                    return false;
                }
            }
            true
        }
        (ContainerRef::Run(_, _), ContainerRef::Array(_))
        | (ContainerRef::Bitset(_, _), ContainerRef::Run(_, _)) => {
            op_container_and_card(a, b) == ca
        }
        (ContainerRef::Bitset(_, _), ContainerRef::Array(_)) => false,
    }
}

#[inline(never)]
pub fn op_container_or(
    key: u16,
    a: ContainerRef<'_>,
    b: ContainerRef<'_>,
    sink: &mut dyn ContainerSink,
    scratch: &mut KernelScratch,
) {
    match (a, b) {
        (ContainerRef::Bitset(ba, _), ContainerRef::Bitset(bb, _)) => {
            let dst = sink.reserve_bitset_mut();
            let card = bitset_or_simd(ba.as_ptr(), bb.as_ptr(), dst);
            sink.commit_bitset(key, card, &mut scratch.arr);
        }
        (ContainerRef::Array(aa), ContainerRef::Array(ab)) => {
            let la = aa.len() >> 1;
            let lb = ab.len() >> 1;
            if la + lb > MAX_ARRAY_CARD as usize {
                // Scatter directly into 8 KiB bitset (1 pass instead of merge + scatter).
                let dst = sink.reserve_bitset_mut();
                let card = arrays_or_into_bitset(aa, ab, dst);
                sink.commit_bitset(key, card, &mut scratch.arr);
            } else {
                let card = array_or_raw(aa, ab, scratch.arr2.as_mut_ptr());
                sink.emit_array_bytes(key, &scratch.arr2[..(card as usize) * 2], card);
            }
        }
        (ContainerRef::Bitset(ba, ca), ContainerRef::Array(ab))
        | (ContainerRef::Array(ab), ContainerRef::Bitset(ba, ca)) => {
            let dst = sink.reserve_bitset_mut();
            let card = bitset_or_array(ba, ca, ab, dst);
            sink.commit_bitset(key, card, &mut scratch.arr);
        }
        (ContainerRef::Run(ra, _), ContainerRef::Run(rb, _)) => {
            let card = run_or_run(ra, rb, &mut scratch.runs);
            if card == 65536 {
                sink.emit_run_pairs(key, &[(0, 65535)], 65536);
            } else {
                sink.emit_run_efficient(key, &scratch.runs, card, &mut scratch.arr);
            }
        }
        (ContainerRef::Run(ra, _), ContainerRef::Array(ab))
        | (ContainerRef::Array(ab), ContainerRef::Run(ra, _)) => {
            let card = run_or_array(ra, ab, &mut scratch.runs);
            if card == 65536 {
                sink.emit_run_pairs(key, &[(0, 65535)], 65536);
            } else {
                sink.emit_run_efficient(key, &scratch.runs, card, &mut scratch.arr);
            }
        }
        (ContainerRef::Bitset(ba, ca), ContainerRef::Run(rb, _))
        | (ContainerRef::Run(rb, _), ContainerRef::Bitset(ba, ca)) => {
            let dst = sink.reserve_bitset_mut();
            let card = bitset_or_run(ba, ca, rb, dst);
            if card == 65536 {
                sink.commit_bitset(key, 0, &mut scratch.arr);
                sink.emit_run_pairs(key, &[(0, 65535)], 65536);
            } else {
                sink.commit_bitset(key, card, &mut scratch.arr);
            }
        }
    }
}

#[inline(never)]
pub fn op_container_andnot(
    key: u16,
    a: ContainerRef<'_>,
    b: ContainerRef<'_>,
    sink: &mut dyn ContainerSink,
    scratch: &mut KernelScratch,
) {
    match (a, b) {
        (ContainerRef::Bitset(ba, _), ContainerRef::Bitset(bb, _)) => {
            let dst = sink.reserve_bitset_mut();
            let card = bitset_andnot_simd(ba.as_ptr(), bb.as_ptr(), dst);
            sink.commit_bitset(key, card, &mut scratch.arr);
        }
        (ContainerRef::Array(aa), ContainerRef::Array(ab)) => {
            let card = array_andnot(aa, ab, scratch.arr.as_mut_ptr());
            if card > 0 {
                sink.emit_array_bytes(key, &scratch.arr[..(card as usize) * 2], card);
            }
        }
        (ContainerRef::Array(aa), ContainerRef::Bitset(bb, _)) => {
            let card = array_andnot_bitset(aa, bb, scratch.arr.as_mut_ptr());
            if card > 0 {
                sink.emit_array_bytes(key, &scratch.arr[..(card as usize) * 2], card);
            }
        }
        (ContainerRef::Bitset(ba, ca), ContainerRef::Array(ab)) => {
            let dst = sink.reserve_bitset_mut();
            let card = bitset_andnot_array(ba, ca, ab, dst);
            sink.commit_bitset(key, card, &mut scratch.arr);
        }
        (ContainerRef::Run(ra, _), ContainerRef::Run(rb, _)) => {
            let card = run_andnot_run(ra, rb, &mut scratch.runs);
            if card > 0 {
                sink.emit_run_efficient(key, &scratch.runs, card, &mut scratch.arr);
            }
        }
        (ContainerRef::Array(aa), ContainerRef::Run(rb, _)) => {
            let card = array_andnot_run(aa, rb, scratch.arr.as_mut_ptr());
            if card > 0 {
                sink.emit_array_bytes(key, &scratch.arr[..(card as usize) * 2], card);
            }
        }
        (ContainerRef::Run(ra, ca), ContainerRef::Array(ab)) => {
            let card = run_andnot_array(ra, ab, &mut scratch.runs);
            if card > 0 {
                if ca <= 32 {
                    sink.emit_run_efficient(key, &scratch.runs, card, &mut scratch.arr);
                } else {
                    sink.emit_run_as_array_or_bitset(key, &scratch.runs, card, &mut scratch.arr);
                }
            }
        }
        (ContainerRef::Bitset(ba, ca), ContainerRef::Run(rb, _)) => {
            let dst = sink.reserve_bitset_mut();
            let card = bitset_andnot_run(ba, ca, rb, dst);
            sink.commit_bitset(key, card, &mut scratch.arr);
        }
        (ContainerRef::Run(ra, _), ContainerRef::Bitset(bb, _)) => {
            let dst = sink.reserve_bitset_mut();
            let card = run_andnot_bitset(ra, bb, dst);
            sink.commit_bitset(key, card, &mut scratch.arr);
        }
    }
}

#[inline(never)]
pub fn op_container_xor(
    key: u16,
    a: ContainerRef<'_>,
    b: ContainerRef<'_>,
    sink: &mut dyn ContainerSink,
    scratch: &mut KernelScratch,
) {
    match (a, b) {
        (ContainerRef::Bitset(ba, _), ContainerRef::Bitset(bb, _)) => {
            let dst = sink.reserve_bitset_mut();
            let card = bitset_xor_simd(ba.as_ptr(), bb.as_ptr(), dst);
            sink.commit_bitset(key, card, &mut scratch.arr);
        }
        (ContainerRef::Array(aa), ContainerRef::Array(ab)) => {
            let card = array_xor_raw(aa, ab, scratch.arr2.as_mut_ptr());
            if card == 0 {
                return;
            }
            if card <= MAX_ARRAY_CARD {
                sink.emit_array_bytes(key, &scratch.arr2[..(card as usize) * 2], card);
            } else {
                let dst = sink.reserve_bitset_mut();
                array_to_bitset(scratch.arr2.as_ptr(), card as usize, dst);
                sink.commit_bitset(key, card, &mut scratch.arr);
            }
        }
        (ContainerRef::Bitset(ba, ca), ContainerRef::Array(ab))
        | (ContainerRef::Array(ab), ContainerRef::Bitset(ba, ca)) => {
            let dst = sink.reserve_bitset_mut();
            let card = bitset_xor_array(ba, ca, ab, dst);
            sink.commit_bitset(key, card, &mut scratch.arr);
        }
        (ContainerRef::Run(ra, _), ContainerRef::Run(rb, _)) => {
            let card = run_xor_run(ra, rb, &mut scratch.runs);
            if card > 0 {
                sink.emit_run_efficient(key, &scratch.runs, card, &mut scratch.arr);
            }
        }
        (ContainerRef::Run(ra, _), ContainerRef::Array(ab))
        | (ContainerRef::Array(ab), ContainerRef::Run(ra, _)) => {
            let card = run_xor_array(ra, ab, &mut scratch.runs);
            if card > 0 {
                if (ab.len() >> 1) < 32 {
                    sink.emit_run_efficient(key, &scratch.runs, card, &mut scratch.arr);
                } else {
                    sink.emit_run_as_array_or_bitset(key, &scratch.runs, card, &mut scratch.arr);
                }
            }
        }
        (ContainerRef::Bitset(ba, ca), ContainerRef::Run(rb, _))
        | (ContainerRef::Run(rb, _), ContainerRef::Bitset(ba, ca)) => {
            let dst = sink.reserve_bitset_mut();
            let card = bitset_xor_run(ba, ca, rb, dst);
            sink.commit_bitset(key, card, &mut scratch.arr);
        }
    }
}

// ============================================================================
// Bitmap-level binary ops, cardinalities & relations
// ============================================================================

#[inline(never)]
pub fn bitmap_and<A: BitmapView, B: BitmapView>(
    a: &A,
    b: &B,
    sink: &mut dyn ContainerSink,
    scratch: &mut KernelScratch,
) {
    let na = a.num_containers();
    let nb = b.num_containers();
    let mut ia = 0usize;
    let mut ib = 0usize;
    while ia < na && ib < nb {
        let ka = a.key_at(ia);
        let kb = b.key_at(ib);
        if ka < kb {
            ia += 1;
        } else if kb < ka {
            ib += 1;
        } else {
            op_container_and(ka, a.container_at(ia), b.container_at(ib), sink, scratch);
            ia += 1;
            ib += 1;
        }
    }
}

#[inline(never)]
pub fn bitmap_and_card<A: BitmapView, B: BitmapView>(a: &A, b: &B) -> u64 {
    let na = a.num_containers();
    let nb = b.num_containers();
    let mut ia = 0usize;
    let mut ib = 0usize;
    let mut total = 0u64;
    while ia < na && ib < nb {
        let ka = a.key_at(ia);
        let kb = b.key_at(ib);
        if ka < kb {
            ia += 1;
        } else if kb < ka {
            ib += 1;
        } else {
            total += op_container_and_card(a.container_at(ia), b.container_at(ib)) as u64;
            ia += 1;
            ib += 1;
        }
    }
    total
}

#[inline(never)]
pub fn bitmap_intersects(a: &dyn BitmapView, b: &dyn BitmapView) -> bool {
    let na = a.num_containers();
    let nb = b.num_containers();
    let mut ia = 0usize;
    let mut ib = 0usize;
    while ia < na && ib < nb {
        let ka = a.key_at(ia);
        let kb = b.key_at(ib);
        if ka < kb {
            ia += 1;
        } else if kb < ka {
            ib += 1;
        } else {
            if op_container_intersects(a.container_at(ia), b.container_at(ib)) {
                return true;
            }
            ia += 1;
            ib += 1;
        }
    }
    false
}

#[inline(never)]
pub fn bitmap_is_equal(a: &dyn BitmapView, b: &dyn BitmapView) -> bool {
    let na = a.num_containers();
    if na != b.num_containers() {
        return false;
    }
    for i in 0..na {
        if a.key_at(i) != b.key_at(i) || a.card_at(i) != b.card_at(i) {
            return false;
        }
    }
    for i in 0..na {
        if !op_container_is_equal(a.container_at(i), b.container_at(i)) {
            return false;
        }
    }
    true
}

#[inline(never)]
pub fn bitmap_is_subset(a: &dyn BitmapView, b: &dyn BitmapView) -> bool {
    let na = a.num_containers();
    let nb = b.num_containers();
    if na > nb {
        return false;
    }
    let mut ia = 0usize;
    let mut ib = 0usize;
    while ia < na {
        if ib >= nb {
            return false;
        }
        let ka = a.key_at(ia);
        let kb = b.key_at(ib);
        if ka < kb {
            return false;
        } else if kb < ka {
            ib += 1;
        } else {
            if !op_container_is_subset(a.container_at(ia), b.container_at(ib)) {
                return false;
            }
            ia += 1;
            ib += 1;
        }
    }
    true
}

#[inline(never)]
pub fn bitmap_or<A: BitmapView, B: BitmapView>(
    a: &A,
    b: &B,
    sink: &mut dyn ContainerSink,
    scratch: &mut KernelScratch,
) {
    let na = a.num_containers();
    let nb = b.num_containers();
    let mut ia = 0usize;
    let mut ib = 0usize;
    while ia < na && ib < nb {
        let ka = a.key_at(ia);
        let kb = b.key_at(ib);
        if ka < kb {
            sink.emit_copy(ka, a.container_at(ia));
            ia += 1;
        } else if kb < ka {
            sink.emit_copy(kb, b.container_at(ib));
            ib += 1;
        } else {
            op_container_or(ka, a.container_at(ia), b.container_at(ib), sink, scratch);
            ia += 1;
            ib += 1;
        }
    }
    while ia < na {
        sink.emit_copy(a.key_at(ia), a.container_at(ia));
        ia += 1;
    }
    while ib < nb {
        sink.emit_copy(b.key_at(ib), b.container_at(ib));
        ib += 1;
    }
}

#[inline(never)]
pub fn bitmap_andnot<A: BitmapView, B: BitmapView>(
    a: &A,
    b: &B,
    sink: &mut dyn ContainerSink,
    scratch: &mut KernelScratch,
) {
    let na = a.num_containers();
    let nb = b.num_containers();
    let mut ia = 0usize;
    let mut ib = 0usize;
    while ia < na && ib < nb {
        let ka = a.key_at(ia);
        let kb = b.key_at(ib);
        if ka < kb {
            sink.emit_copy(ka, a.container_at(ia));
            ia += 1;
        } else if kb < ka {
            ib += 1;
        } else {
            op_container_andnot(ka, a.container_at(ia), b.container_at(ib), sink, scratch);
            ia += 1;
            ib += 1;
        }
    }
    while ia < na {
        sink.emit_copy(a.key_at(ia), a.container_at(ia));
        ia += 1;
    }
}

#[inline(never)]
pub fn bitmap_xor<A: BitmapView, B: BitmapView>(
    a: &A,
    b: &B,
    sink: &mut dyn ContainerSink,
    scratch: &mut KernelScratch,
) {
    let na = a.num_containers();
    let nb = b.num_containers();
    let mut ia = 0usize;
    let mut ib = 0usize;
    while ia < na && ib < nb {
        let ka = a.key_at(ia);
        let kb = b.key_at(ib);
        if ka < kb {
            sink.emit_copy(ka, a.container_at(ia));
            ia += 1;
        } else if kb < ka {
            sink.emit_copy(kb, b.container_at(ib));
            ib += 1;
        } else {
            op_container_xor(ka, a.container_at(ia), b.container_at(ib), sink, scratch);
            ia += 1;
            ib += 1;
        }
    }
    while ia < na {
        sink.emit_copy(a.key_at(ia), a.container_at(ia));
        ia += 1;
    }
    while ib < nb {
        sink.emit_copy(b.key_at(ib), b.container_at(ib));
        ib += 1;
    }
}

// ============================================================================
// Multi-way union (or_many) & symmetric difference (xor_many)
// ============================================================================

/// Simulates CRoaring's `roaring_bitmap_or_many_heap` container-type merge order ONCE for all
/// keys using a binary min-heap (`O(N log N)`), skipping empty views, and returns the sorted list
/// of 16-bit keys whose final lazy container type is `Run` (`t == 2`).
#[inline(never)]
fn or_many_heap_run_keys<V: BitmapView>(views: &[V]) -> Vec<u16> {
    use core::cmp::Reverse;
    use std::collections::BinaryHeap;

    // Container type codes: 1 = Array(card), 2 = Run(bytes), 3 = Bitset(8192)
    fn lazy_portable_size(cs: &[(u16, u8, u32)]) -> u64 {
        let nc = cs.len();
        if nc == 0 {
            return 8;
        }
        let mut has_run = false;
        let mut payload = 0u64;
        for &(_, t, v) in cs {
            match t {
                1 => payload += (v as u64) * 2,
                2 => {
                    has_run = true;
                    payload += 2 + v as u64;
                }
                _ => payload += BITSET_BYTES as u64,
            }
        }
        let hdr = if has_run {
            4 + ((nc + 7) >> 3) as u64 + (nc * 4) as u64 + if nc >= 4 { (nc * 4) as u64 } else { 0 }
        } else {
            8 + (nc * 8) as u64
        };
        hdr + payload
    }

    fn merge_summaries(a: &[(u16, u8, u32)], b: &[(u16, u8, u32)]) -> Vec<(u16, u8, u32)> {
        let mut out = Vec::with_capacity(a.len() + b.len());
        let (mut ia, mut ib) = (0usize, 0usize);
        while ia < a.len() && ib < b.len() {
            let (ka, ta, va) = a[ia];
            let (kb, tb, vb) = b[ib];
            if ka < kb {
                out.push((ka, ta, va));
                ia += 1;
            } else if ka > kb {
                out.push((kb, tb, vb));
                ib += 1;
            } else {
                let (nt, nv) = match (ta, tb) {
                    (3, _) | (_, 3) => (3, BITSET_BYTES as u32),
                    (2, 2) => (2, va.max(vb)),
                    (2, 1) => (2, va),
                    (1, 2) => (2, vb),
                    (1, 1) => {
                        if va + vb > 1024 {
                            (3, BITSET_BYTES as u32)
                        } else {
                            (1, va + vb)
                        }
                    }
                    _ => (3, BITSET_BYTES as u32),
                };
                out.push((ka, nt, nv));
                ia += 1;
                ib += 1;
            }
        }
        out.extend_from_slice(&a[ia..]);
        out.extend_from_slice(&b[ib..]);
        out
    }

    let mut slots: Vec<Vec<(u16, u8, u32)>> = Vec::with_capacity(views.len());
    let mut heap: BinaryHeap<Reverse<(u64, usize)>> = BinaryHeap::with_capacity(views.len());
    for v in views {
        let nc = v.num_containers();
        if nc == 0 {
            continue;
        }
        let mut cs = Vec::with_capacity(nc);
        for ci in 0..nc {
            let k = v.key_at(ci);
            let (t, val) = match v.container_at(ci) {
                ContainerRef::Array(ab) => (1u8, (ab.len() >> 1) as u32),
                ContainerRef::Run(rb, _) => (2u8, rb.len() as u32),
                ContainerRef::Bitset(_, _) => (3u8, BITSET_BYTES as u32),
            };
            cs.push((k, t, val));
        }
        let sz = lazy_portable_size(&cs);
        let id = slots.len();
        slots.push(cs);
        heap.push(Reverse((sz, id)));
    }

    while heap.len() > 1 {
        let Reverse((_, id1)) = heap.pop().unwrap();
        let Reverse((_, id2)) = heap.pop().unwrap();
        let merged = merge_summaries(&slots[id1], &slots[id2]);
        let sz = lazy_portable_size(&merged);
        slots[id2] = Vec::new();
        slots[id1] = merged;
        heap.push(Reverse((sz, id1)));
    }

    let mut run_keys = Vec::new();
    if let Some(Reverse((_, last_id))) = heap.pop() {
        for &(k, t, _) in &slots[last_id] {
            if t == 2 {
                run_keys.push(k);
            }
        }
    }
    run_keys
}

#[inline(never)]
pub fn bitmap_or_many<V: BitmapView>(
    views: &[V],
    sink: &mut dyn ContainerSink,
    scratch: &mut KernelScratch,
    entries: &mut Vec<(u16, u32, u32)>,
) {
    if views.is_empty() {
        return;
    }
    if views.len() == 1 {
        let v = &views[0];
        for i in 0..v.num_containers() {
            sink.emit_copy(v.key_at(i), v.container_at(i));
        }
        return;
    }

    entries.clear();
    for (bi, v) in views.iter().enumerate() {
        let nc = v.num_containers();
        for ci in 0..nc {
            entries.push((v.key_at(ci), bi as u32, ci as u32));
        }
    }
    if entries.is_empty() {
        return;
    }
    entries.sort_unstable_by_key(|e| e.0);

    let len = entries.len();
    let mut heap_run_keys: Option<Vec<u16>> = None;
    let mut i = 0usize;
    while i < len {
        let key = entries[i].0;
        let start = i;
        i += 1;
        while i < len && entries[i].0 == key {
            i += 1;
        }
        let group_len = i - start;
        if group_len == 1 {
            let (_, bi, ci) = entries[start];
            let c = views[bi as usize].container_at(ci as usize);
            if let ContainerRef::Run(rb, card) = c {
                scratch.runs.clear();
                let nr = rb.len() >> 2;
                let pr = rb.as_ptr();
                for r in 0..nr {
                    let (s, e) = read_run_pair(pr, r);
                    scratch.runs.push((s as u16, (e - s) as u16));
                }
                sink.emit_run_efficient(key, &scratch.runs, card, &mut scratch.arr);
            } else {
                sink.emit_copy(key, c);
            }
        } else if group_len == 2 {
            let (_, b0, c0) = entries[start];
            let (_, b1, c1) = entries[start + 1];
            op_container_or(
                key,
                views[b0 as usize].container_at(c0 as usize),
                views[b1 as usize].container_at(c1 as usize),
                sink,
                scratch,
            );
        } else {
            let mut any_full = false;
            let mut any_run = false;
            let mut any_bitset = false;
            let mut num_arrays = 0u32;
            let mut total_array_card = 0u32;
            for k in start..i {
                let (_, bi, ci) = entries[k];
                let c = views[bi as usize].container_at(ci as usize);
                if c.cardinality() == 65536 {
                    any_full = true;
                    break;
                }
                match c {
                    ContainerRef::Run(_, _) => any_run = true,
                    ContainerRef::Bitset(_, _) => any_bitset = true,
                    ContainerRef::Array(ab) => {
                        num_arrays += 1;
                        total_array_card += (ab.len() >> 1) as u32;
                    }
                }
            }
            if any_full {
                sink.emit_run_pairs(key, &[(0, 65535)], 65536);
                continue;
            }
            if any_run
                && !any_bitset
                && group_len <= 64
                && (num_arrays < 2 || total_array_card <= 1024)
            {
                scratch.runs2.clear();
                for k in start..i {
                    let (_, bi, ci) = entries[k];
                    match views[bi as usize].container_at(ci as usize) {
                        ContainerRef::Run(rb, _) => {
                            let nr = rb.len() >> 2;
                            let pr = rb.as_ptr();
                            for r in 0..nr {
                                let (s, e) = read_run_pair(pr, r);
                                scratch.runs2.push((s as u16, (e - s) as u16));
                            }
                        }
                        ContainerRef::Array(ab) => {
                            let la = ab.len() >> 1;
                            let pa = ab.as_ptr();
                            for j in 0..la {
                                let v = read_u16_le(pa, j);
                                scratch.runs2.push((v, 0));
                            }
                        }
                        ContainerRef::Bitset(_, _) => unreachable!(),
                    }
                }
                scratch.runs2.sort_unstable_by_key(|&(s, _)| s);
                scratch.runs.clear();
                for &(s, lm1) in &scratch.runs2 {
                    push_run_merged(&mut scratch.runs, s as u32, s as u32 + lm1 as u32);
                }
                let mut card = 0u32;
                for &(_, lm1) in &scratch.runs {
                    card += lm1 as u32 + 1;
                }
                if card == 65536 {
                    sink.emit_run_pairs(key, &[(0, 65535)], 65536);
                } else {
                    sink.emit_run_efficient(key, &scratch.runs, card, &mut scratch.arr);
                }
                continue;
            }

            let dst = sink.reserve_bitset_mut();
            let mut first_bs_idx = usize::MAX;
            for k in start..i {
                let (_, bi, ci) = entries[k];
                if let ContainerRef::Bitset(bb, _) = views[bi as usize].container_at(ci as usize) {
                    unsafe {
                        core::ptr::copy_nonoverlapping(bb.as_ptr(), dst, BITSET_BYTES);
                    }
                    first_bs_idx = k;
                    break;
                }
            }
            if first_bs_idx == usize::MAX {
                unsafe {
                    core::ptr::write_bytes(dst, 0, BITSET_BYTES);
                }
            }
            for k in start..i {
                if k == first_bs_idx {
                    continue;
                }
                let (_, bi, ci) = entries[k];
                match views[bi as usize].container_at(ci as usize) {
                    ContainerRef::Bitset(bb, _) => {
                        bitset_or_inplace_no_card_simd(dst, bb.as_ptr());
                    }
                    ContainerRef::Array(ab) => {
                        let la = ab.len() >> 1;
                        let pa = ab.as_ptr();
                        for j in 0..la {
                            let v = read_u16_le(pa, j) as usize;
                            let wi = v >> 6;
                            let w = read_u64_le(dst, wi) | (1u64 << (v & 63));
                            write_u64_le(dst, wi, w);
                        }
                    }
                    ContainerRef::Run(rb, _) => {
                        let nr = rb.len() >> 2;
                        let pr = rb.as_ptr();
                        for r in 0..nr {
                            let (s, e) = read_run_pair(pr, r);
                            bitset_set_range(dst, s, e);
                        }
                    }
                }
            }
            let card = bitset_popcnt_simd(dst);
            if any_run && !any_bitset {
                let bs_slice = unsafe { core::slice::from_raw_parts(dst as *const u8, BITSET_BYTES) };
                let run_is_smaller = if card == 65536 {
                    true
                } else {
                    let n_runs = count_runs_bitset(bs_slice);
                    if card <= MAX_ARRAY_CARD {
                        2 + 4 * n_runs < 2 * card
                    } else {
                        2 + 4 * n_runs < BITSET_BYTES as u32
                    }
                };
                if run_is_smaller {
                    let stays_run = if num_arrays < 2 || total_array_card <= 1024 {
                        true
                    } else {
                        let keys = heap_run_keys.get_or_insert_with(|| or_many_heap_run_keys(views));
                        keys.binary_search(&key).is_ok()
                    };
                    if stays_run {
                        if card == 65536 {
                            sink.commit_bitset(key, 0, &mut scratch.arr);
                            sink.emit_run_pairs(key, &[(0, 65535)], 65536);
                        } else {
                            bitset_to_runs(bs_slice, &mut scratch.runs);
                            sink.commit_bitset(key, 0, &mut scratch.arr);
                            sink.emit_run_pairs(key, &scratch.runs, card);
                        }
                        continue;
                    }
                }
            }
            sink.commit_bitset(key, card, &mut scratch.arr);
        }
    }
}

#[inline(never)]
pub fn bitmap_xor_many<V: BitmapView>(
    views: &[V],
    sink: &mut dyn ContainerSink,
    scratch: &mut KernelScratch,
    entries: &mut Vec<(u16, u32, u32)>,
) {
    if views.is_empty() {
        return;
    }
    if views.len() == 1 {
        let v = &views[0];
        for i in 0..v.num_containers() {
            sink.emit_copy(v.key_at(i), v.container_at(i));
        }
        return;
    }

    entries.clear();
    for (bi, v) in views.iter().enumerate() {
        let nc = v.num_containers();
        for ci in 0..nc {
            entries.push((v.key_at(ci), bi as u32, ci as u32));
        }
    }
    if entries.is_empty() {
        return;
    }
    entries.sort_unstable_by_key(|e| (e.0, e.1));

    let len = entries.len();
    let mut i = 0usize;
    while i < len {
        let key = entries[i].0;
        let start = i;
        i += 1;
        while i < len && entries[i].0 == key {
            i += 1;
        }
        let group_len = i - start;
        if group_len == 1 {
            let (_, bi, ci) = entries[start];
            let c = views[bi as usize].container_at(ci as usize);
            if let ContainerRef::Run(rb, card) = c {
                scratch.runs.clear();
                let nr = rb.len() >> 2;
                let pr = rb.as_ptr();
                for r in 0..nr {
                    let (s, e) = read_run_pair(pr, r);
                    scratch.runs.push((s as u16, (e - s) as u16));
                }
                sink.emit_run_efficient(key, &scratch.runs, card, &mut scratch.arr);
            } else {
                sink.emit_copy(key, c);
            }
        } else if group_len == 2 {
            let (_, b0, c0) = entries[start];
            let (_, b1, c1) = entries[start + 1];
            let ca = views[b0 as usize].container_at(c0 as usize);
            let cb = views[b1 as usize].container_at(c1 as usize);
            if b0 == 0 && b1 == 1 {
                // Matches CRoaring container_lazy_xor + repair_after_lazy (no < 32 array threshold)
                match (ca, cb) {
                    (ContainerRef::Run(ra, _), ContainerRef::Array(ab))
                    | (ContainerRef::Array(ab), ContainerRef::Run(ra, _)) => {
                        let card = run_xor_array(ra, ab, &mut scratch.runs);
                        if card > 0 {
                            sink.emit_run_efficient(key, &scratch.runs, card, &mut scratch.arr);
                        }
                    }
                    _ => op_container_xor(key, ca, cb, sink, scratch),
                }
            } else {
                op_container_xor(key, ca, cb, sink, scratch);
            }
        } else {
            let mut any_run = false;
            let mut any_bitset = false;
            let mut first_bs_idx = usize::MAX;
            for k in start..i {
                let (_, bi, ci) = entries[k];
                match views[bi as usize].container_at(ci as usize) {
                    ContainerRef::Run(_, _) => any_run = true,
                    ContainerRef::Bitset(_, _) => {
                        if first_bs_idx == usize::MAX {
                            first_bs_idx = k;
                        }
                        any_bitset = true;
                    }
                    ContainerRef::Array(_) => {}
                }
            }

            let dst = sink.reserve_bitset_mut();
            if first_bs_idx != usize::MAX {
                let (_, bi, ci) = entries[first_bs_idx];
                if let ContainerRef::Bitset(bb, _) = views[bi as usize].container_at(ci as usize) {
                    unsafe {
                        core::ptr::copy_nonoverlapping(bb.as_ptr(), dst, BITSET_BYTES);
                    }
                }
            } else {
                unsafe {
                    core::ptr::write_bytes(dst, 0, BITSET_BYTES);
                }
            }
            for k in start..i {
                if k == first_bs_idx {
                    continue;
                }
                let (_, bi, ci) = entries[k];
                match views[bi as usize].container_at(ci as usize) {
                    ContainerRef::Bitset(bb, _) => {
                        bitset_xor_inplace_no_card_simd(dst, bb.as_ptr());
                    }
                    ContainerRef::Array(ab) => {
                        let la = ab.len() >> 1;
                        let pa = ab.as_ptr();
                        for j in 0..la {
                            let v = read_u16_le(pa, j) as usize;
                            let wi = v >> 6;
                            let w = read_u64_le(dst, wi) ^ (1u64 << (v & 63));
                            write_u64_le(dst, wi, w);
                        }
                    }
                    ContainerRef::Run(rb, _) => {
                        let nr = rb.len() >> 2;
                        let pr = rb.as_ptr();
                        for r in 0..nr {
                            let (s, e) = read_run_pair(pr, r);
                            bitset_flip_range(dst, s, e);
                        }
                    }
                }
            }
            let card = bitset_popcnt_simd(dst);
            if card == 0 {
                sink.commit_bitset(key, 0, &mut scratch.arr);
                continue;
            }
            if any_run && !any_bitset {
                let bs_slice =
                    unsafe { core::slice::from_raw_parts(dst as *const u8, BITSET_BYTES) };
                let run_is_smaller = if card == 65536 {
                    true
                } else {
                    let n_runs = count_runs_bitset(bs_slice);
                    if card <= MAX_ARRAY_CARD {
                        2 + 4 * n_runs <= 2 * card
                    } else {
                        2 + 4 * n_runs < BITSET_BYTES as u32
                    }
                };
                if run_is_smaller {
                    // Track CRoaring's exact left-to-right container type transition:
                    // (bi=0, bi=1) uses container_lazy_xor (Run^Array stays Run); later steps use container_ixor.
                    // Type codes: 0 = Array (exact bytes in scratch.arr[..cur_arr_len]), 1 = Run, 2 = Bitset, 3 = Empty
                    let (_, b_first, c_first) = entries[start];
                    let mut cur_type: u8;
                    let mut cur_arr_len: usize = 0;
                    match views[b_first as usize].container_at(c_first as usize) {
                        ContainerRef::Array(ab) => {
                            cur_type = 0;
                            cur_arr_len = ab.len();
                            scratch.arr[..cur_arr_len].copy_from_slice(ab);
                        }
                        ContainerRef::Run(_, _) => {
                            cur_type = 1;
                        }
                        ContainerRef::Bitset(_, _) => unreachable!(),
                    }
                    for k in (start + 1)..i {
                        let (_, bk, ck) = entries[k];
                        let is_lazy_pair = k == start + 1 && b_first == 0 && bk == 1;
                        match (cur_type, views[bk as usize].container_at(ck as usize)) {
                            (3, ContainerRef::Array(ab)) => {
                                cur_type = 0;
                                cur_arr_len = ab.len();
                                scratch.arr[..cur_arr_len].copy_from_slice(ab);
                            }
                            (3, ContainerRef::Run(_, _)) => {
                                cur_type = 1;
                            }
                            (0, ContainerRef::Array(ab)) => {
                                let out_card = array_xor_raw(
                                    &scratch.arr[..cur_arr_len],
                                    ab,
                                    scratch.arr2.as_mut_ptr(),
                                ) as usize;
                                if out_card == 0 {
                                    cur_type = 3;
                                    cur_arr_len = 0;
                                } else if out_card > MAX_ARRAY_CARD as usize {
                                    cur_type = 2;
                                    break;
                                } else {
                                    cur_arr_len = out_card * 2;
                                    scratch.arr[..cur_arr_len]
                                        .copy_from_slice(&scratch.arr2[..cur_arr_len]);
                                }
                            }
                            (0, ContainerRef::Run(_, _)) => {
                                let acc_arr_card = (cur_arr_len >> 1) as u32;
                                if is_lazy_pair || acc_arr_card < 32 {
                                    cur_type = 1;
                                } else {
                                    cur_type = 2;
                                    break;
                                }
                            }
                            (1, ContainerRef::Array(ab)) => {
                                let c = (ab.len() >> 1) as u32;
                                if !is_lazy_pair && c >= 32 {
                                    cur_type = 2;
                                    break;
                                }
                            }
                            (1, ContainerRef::Run(_, _)) => {
                                cur_type = 1;
                            }
                            _ => {
                                cur_type = 2;
                                break;
                            }
                        }
                    }
                    if cur_type == 1 {
                        if card == 65536 {
                            sink.commit_bitset(key, 0, &mut scratch.arr);
                            sink.emit_run_pairs(key, &[(0, 65535)], 65536);
                        } else {
                            bitset_to_runs(bs_slice, &mut scratch.runs);
                            sink.commit_bitset(key, 0, &mut scratch.arr);
                            sink.emit_run_pairs(key, &scratch.runs, card);
                        }
                        continue;
                    }
                }
            }
            sink.commit_bitset(key, card, &mut scratch.arr);
        }
    }
}

// ============================================================================
// Range Construction (`from_range`) & Offset Shift (`add_offset`)
// ============================================================================

/// Emit half-open `[start, end)` with `step >= 1` into `sink`.
/// Matches CRoaring: step == 1 uses Run for >= 2 elements in a container and Array for 1 element.
#[inline(never)]
pub fn bitmap_from_range(
    start: u64,
    end: u64,
    step: u32,
    sink: &mut dyn ContainerSink,
    scratch: &mut KernelScratch,
) {
    if start >= end || start >= (1u64 << 32) {
        return;
    }
    let end = end.min(1u64 << 32);
    let step = if step == 0 { 1u64 } else { step as u64 };

    if step == 1 {
        let last = end - 1;
        let first_hi = (start >> 16) as u32;
        let last_hi = (last >> 16) as u32;
        for hi in first_hi..=last_hi {
            let lo_start = if hi == first_hi { (start & 0xFFFF) as u32 } else { 0 };
            let lo_end = if hi == last_hi { (last & 0xFFFF) as u32 } else { 65535 };
            if lo_start == lo_end {
                write_u16_le(scratch.arr.as_mut_ptr(), 0, lo_start as u16);
                sink.emit_array_bytes(hi as u16, &scratch.arr[..2], 1);
            } else {
                let len_m1 = (lo_end - lo_start) as u16;
                sink.emit_run_pairs(hi as u16, &[(lo_start as u16, len_m1)], lo_end - lo_start + 1);
            }
        }
        return;
    }

    let mut cur = start;
    while cur < end {
        let hi = (cur >> 16) as u16;
        let hi_limit = (((hi as u64) + 1) << 16).min(end);
        // Count how many elements land in this container
        let count = ((hi_limit - 1 - cur) / step + 1) as u32;
        if count <= MAX_ARRAY_CARD {
            let mut pos = 0usize;
            while cur < hi_limit {
                write_u16_le(scratch.arr.as_mut_ptr(), pos, (cur & 0xFFFF) as u16);
                pos += 1;
                cur += step;
            }
            sink.emit_array_bytes(hi, &scratch.arr[..pos * 2], pos as u32);
        } else {
            let dst = sink.reserve_bitset_mut();
            unsafe {
                core::ptr::write_bytes(dst, 0, BITSET_BYTES);
            }
            let mut written = 0u32;
            while cur < hi_limit {
                let lo = (cur & 0xFFFF) as usize;
                let wi = lo >> 6;
                let w = read_u64_le(dst, wi) | (1u64 << (lo & 63));
                write_u64_le(dst, wi, w);
                written += 1;
                cur += step;
            }
            sink.commit_bitset(hi, written, &mut scratch.arr);
        }
    }
}

enum ShiftedPart {
    Empty,
    Array(Vec<u16>),
    Bitset(Box<[u64; BITSET_WORDS]>, u32),
    Run(Vec<(u16, u16)>, u32),
}

impl ShiftedPart {
    fn as_ref(&self) -> Option<ContainerRef<'_>> {
        match self {
            ShiftedPart::Empty => None,
            ShiftedPart::Array(v) => Some(ContainerRef::Array(unsafe {
                core::slice::from_raw_parts(v.as_ptr() as *const u8, v.len() * 2)
            })),
            ShiftedPart::Bitset(b, c) => Some(ContainerRef::Bitset(
                unsafe { core::slice::from_raw_parts(b.as_ptr() as *const u8, BITSET_BYTES) },
                *c,
            )),
            ShiftedPart::Run(v, c) => Some(ContainerRef::Run(
                unsafe { core::slice::from_raw_parts(v.as_ptr() as *const u8, v.len() * 4) },
                *c,
            )),
        }
    }
}

fn split_shift_container(c: ContainerRef<'_>, lo_shift: u32) -> (ShiftedPart, ShiftedPart) {
    let split = 65536 - lo_shift; // values < split go to lo_part (+lo_shift), >= split go to hi_part (-split)
    match c {
        ContainerRef::Array(b) => {
            let len = b.len() >> 1;
            let ptr = b.as_ptr();
            let mut l = 0usize;
            let mut r = len;
            while l < r {
                let mid = (l + r) >> 1;
                if (read_u16_le(ptr, mid) as u32) < split {
                    l = mid + 1;
                } else {
                    r = mid;
                }
            }
            let low = if l > 0 {
                let mut v = Vec::with_capacity(l);
                for i in 0..l {
                    v.push((read_u16_le(ptr, i) as u32 + lo_shift) as u16);
                }
                ShiftedPart::Array(v)
            } else {
                ShiftedPart::Empty
            };
            let high = if l < len {
                let mut v = Vec::with_capacity(len - l);
                for i in l..len {
                    v.push((read_u16_le(ptr, i) as u32 - split) as u16);
                }
                ShiftedPart::Array(v)
            } else {
                ShiftedPart::Empty
            };
            (low, high)
        }
        ContainerRef::Run(b, _) => {
            let nr = b.len() >> 2;
            let ptr = b.as_ptr();
            let mut low_runs = Vec::new();
            let mut low_card = 0u32;
            let mut high_runs = Vec::new();
            let mut high_card = 0u32;
            for i in 0..nr {
                let (s, e) = read_run_pair(ptr, i);
                if e < split {
                    let ns = (s + lo_shift) as u16;
                    let lm1 = (e - s) as u16;
                    low_runs.push((ns, lm1));
                    low_card += e - s + 1;
                } else if s >= split {
                    let ns = (s - split) as u16;
                    let lm1 = (e - s) as u16;
                    high_runs.push((ns, lm1));
                    high_card += e - s + 1;
                } else {
                    // Straddles split
                    let ns_l = (s + lo_shift) as u16;
                    let lm1_l = (65535 - (s + lo_shift)) as u16;
                    low_runs.push((ns_l, lm1_l));
                    low_card += lm1_l as u32 + 1;

                    let lm1_h = (e - split) as u16;
                    high_runs.push((0u16, lm1_h));
                    high_card += lm1_h as u32 + 1;
                }
            }
            let low = if low_card == 0 {
                ShiftedPart::Empty
            } else {
                ShiftedPart::Run(low_runs, low_card)
            };
            let high = if high_card == 0 {
                ShiftedPart::Empty
            } else {
                ShiftedPart::Run(high_runs, high_card)
            };
            (low, high)
        }
        ContainerRef::Bitset(b, _) => {
            let pb = b.as_ptr();
            let mut low_bs = crate::handle::alloc_zeroed_bitset();
            let mut high_bs = crate::handle::alloc_zeroed_bitset();
            let word_shift = (lo_shift >> 6) as usize;
            let bit_shift = lo_shift & 63;

            let mut low_card = 0u32;
            let mut high_card = 0u32;

            if bit_shift == 0 {
                // Pure word shift
                let split_w = BITSET_WORDS - word_shift;
                for w in 0..split_w {
                    let v = read_u64_le(pb, w);
                    low_bs[w + word_shift] = v;
                    low_card += v.count_ones();
                }
                for w in split_w..BITSET_WORDS {
                    let v = read_u64_le(pb, w);
                    high_bs[w - split_w] = v;
                    high_card += v.count_ones();
                }
            } else {
                let rshift = 64 - bit_shift;
                for w in 0..BITSET_WORDS {
                    let v = read_u64_le(pb, w);
                    if v == 0 {
                        continue;
                    }
                    let lo_bits = v << bit_shift;
                    let hi_bits = v >> rshift;
                    let dst_lo = w + word_shift;
                    if dst_lo < BITSET_WORDS {
                        low_bs[dst_lo] |= lo_bits;
                    } else {
                        high_bs[dst_lo - BITSET_WORDS] |= lo_bits;
                    }
                    let dst_hi = dst_lo + 1;
                    if dst_hi < BITSET_WORDS {
                        low_bs[dst_hi] |= hi_bits;
                    } else {
                        high_bs[dst_hi - BITSET_WORDS] |= hi_bits;
                    }
                }
                low_card = bitset_popcnt_simd(low_bs.as_ptr() as *const u8);
                high_card = bitset_popcnt_simd(high_bs.as_ptr() as *const u8);
            }

            let make_part = |bs: Box<[u64; BITSET_WORDS]>, card: u32| -> ShiftedPart {
                if card == 0 {
                    ShiftedPart::Empty
                } else if card <= MAX_ARRAY_CARD {
                    let mut v = Vec::with_capacity(card as usize);
                    unsafe {
                        v.set_len(card as usize);
                        bitset_to_array(bs.as_ptr() as *const u8, v.as_mut_ptr() as *mut u8);
                    }
                    ShiftedPart::Array(v)
                } else {
                    ShiftedPart::Bitset(bs, card)
                }
            };
            (make_part(low_bs, low_card), make_part(high_bs, high_card))
        }
    }
}

#[inline(never)]
pub fn bitmap_add_offset(
    v: &dyn BitmapView,
    offset: i64,
    sink: &mut dyn ContainerSink,
    scratch: &mut KernelScratch,
) {
    let nc = v.num_containers();
    if nc == 0 || offset >= (1i64 << 32) || offset <= -(1i64 << 32) {
        return;
    }
    if offset == 0 {
        for i in 0..nc {
            sink.emit_copy(v.key_at(i), v.container_at(i));
        }
        return;
    }

    let key_shift = offset.div_euclid(65536);
    let lo_shift = offset.rem_euclid(65536) as u32;

    if lo_shift == 0 {
        for i in 0..nc {
            let k = v.key_at(i) as i64 + key_shift;
            if (0..=65535).contains(&k) {
                sink.emit_copy(k as u16, v.container_at(i));
            }
        }
        return;
    }

    let emit_shifted = |k: u16, part: &ShiftedPart, sink: &mut dyn ContainerSink, scratch: &mut KernelScratch| {
        match part {
            ShiftedPart::Empty => {}
            ShiftedPart::Run(runs, card) => {
                sink.emit_run_efficient(k, runs, *card, &mut scratch.arr);
            }
            _ => {
                if let Some(cr) = part.as_ref() {
                    sink.emit_copy(k, cr);
                }
            }
        }
    };

    let mut carry: Option<(u16, ShiftedPart)> = None;

    for i in 0..nc {
        let hi = v.key_at(i) as i64;
        let k0 = hi + key_shift;
        let k1 = k0 + 1;
        if k1 < 0 {
            continue;
        }
        if k0 > 65535 {
            break;
        }

        // Flush carry if it belongs to a key strictly less than k0
        if let Some((ck, _)) = carry {
            if (ck as i64) < k0 {
                let (ck, cp) = carry.take().unwrap();
                emit_shifted(ck, &cp, sink, scratch);
            }
        }

        let (low_part, high_part) = split_shift_container(v.container_at(i), lo_shift);

        if (0..=65535).contains(&k0) {
            let k0_u16 = k0 as u16;
            if let Some((ck, cp)) = carry.take() {
                debug_assert_eq!(ck, k0_u16);
                match (cp.as_ref(), low_part.as_ref()) {
                    (Some(cr), Some(lr)) => {
                        op_container_or(k0_u16, cr, lr, sink, scratch);
                    }
                    (Some(_), None) => emit_shifted(k0_u16, &cp, sink, scratch),
                    (None, Some(_)) => emit_shifted(k0_u16, &low_part, sink, scratch),
                    (None, None) => {}
                }
            } else {
                emit_shifted(k0_u16, &low_part, sink, scratch);
            }
        }

        if (0..=65535).contains(&k1) && high_part.as_ref().is_some() {
            carry = Some((k1 as u16, high_part));
        }
    }

    if let Some((ck, cp)) = carry {
        emit_shifted(ck, &cp, sink, scratch);
    }
}

// ============================================================================
// Point Queries, Range Queries, Pagination, Reverse, Cursor & Statistics
// ============================================================================

#[inline]
pub fn container_has(c: ContainerRef<'_>, lo: u16) -> bool {
    match c {
        ContainerRef::Array(b) => {
            let len = b.len() >> 1;
            let ptr = b.as_ptr();
            let mut l = 0usize;
            let mut r = len;
            while l < r {
                let mid = (l + r) >> 1;
                let v = read_u16_le(ptr, mid);
                if v < lo {
                    l = mid + 1;
                } else if v > lo {
                    r = mid;
                } else {
                    return true;
                }
            }
            false
        }
        ContainerRef::Bitset(b, _) => {
            let w = read_u64_le(b.as_ptr(), (lo >> 6) as usize);
            ((w >> (lo & 63)) & 1) != 0
        }
        ContainerRef::Run(b, _) => {
            let nr = b.len() >> 2;
            let ptr = b.as_ptr();
            let target = lo as u32;
            let mut l = 0usize;
            let mut r = nr;
            while l < r {
                let mid = (l + r) >> 1;
                let (s, e) = read_run_pair(ptr, mid);
                if target < s {
                    r = mid;
                } else if target > e {
                    l = mid + 1;
                } else {
                    return true;
                }
            }
            false
        }
    }
}

#[inline]
pub fn container_rank(c: ContainerRef<'_>, lo: u16) -> u32 {
    match c {
        ContainerRef::Array(b) => {
            let len = b.len() >> 1;
            let ptr = b.as_ptr();
            let mut l = 0usize;
            let mut r = len;
            while l < r {
                let mid = (l + r) >> 1;
                if read_u16_le(ptr, mid) <= lo {
                    l = mid + 1;
                } else {
                    r = mid;
                }
            }
            l as u32
        }
        ContainerRef::Bitset(b, _) => {
            let ptr = b.as_ptr();
            let wi = (lo >> 6) as usize;
            let mut rank = 0u32;
            for i in 0..wi {
                rank += read_u64_le(ptr, i).count_ones();
            }
            let mask = !0u64 >> (63 - (lo & 63));
            rank + (read_u64_le(ptr, wi) & mask).count_ones()
        }
        ContainerRef::Run(b, _) => {
            let nr = b.len() >> 2;
            let ptr = b.as_ptr();
            let target = lo as u32;
            let mut rank = 0u32;
            for i in 0..nr {
                let (s, e) = read_run_pair(ptr, i);
                if e <= target {
                    rank += e - s + 1;
                } else if s <= target {
                    rank += target - s + 1;
                    break;
                } else {
                    break;
                }
            }
            rank
        }
    }
}

#[inline]
pub fn container_select(c: ContainerRef<'_>, mut rank: u32) -> u16 {
    match c {
        ContainerRef::Array(b) => read_u16_le(b.as_ptr(), rank as usize),
        ContainerRef::Bitset(b, _) => {
            let ptr = b.as_ptr();
            for wi in 0..BITSET_WORDS {
                let mut w = read_u64_le(ptr, wi);
                let cnt = w.count_ones();
                if rank < cnt {
                    while rank > 0 {
                        w &= w - 1;
                        rank -= 1;
                    }
                    return ((wi << 6) as u16) + (w.trailing_zeros() as u16);
                }
                rank -= cnt;
            }
            0
        }
        ContainerRef::Run(b, _) => {
            let nr = b.len() >> 2;
            let ptr = b.as_ptr();
            for i in 0..nr {
                let (s, e) = read_run_pair(ptr, i);
                let len = e - s + 1;
                if rank < len {
                    return (s + rank) as u16;
                }
                rank -= len;
            }
            0
        }
    }
}

#[inline]
pub fn container_minimum(c: ContainerRef<'_>) -> u16 {
    match c {
        ContainerRef::Array(b) => read_u16_le(b.as_ptr(), 0),
        ContainerRef::Bitset(b, _) => {
            let ptr = b.as_ptr();
            for wi in 0..BITSET_WORDS {
                let w = read_u64_le(ptr, wi);
                if w != 0 {
                    return ((wi << 6) as u16) + (w.trailing_zeros() as u16);
                }
            }
            0
        }
        ContainerRef::Run(b, _) => read_u16_le(b.as_ptr(), 0),
    }
}

#[inline]
pub fn container_maximum(c: ContainerRef<'_>) -> u16 {
    match c {
        ContainerRef::Array(b) => {
            let len = b.len() >> 1;
            read_u16_le(b.as_ptr(), len - 1)
        }
        ContainerRef::Bitset(b, _) => {
            let ptr = b.as_ptr();
            for wi in (0..BITSET_WORDS).rev() {
                let w = read_u64_le(ptr, wi);
                if w != 0 {
                    return ((wi << 6) as u16) + (63 - w.leading_zeros() as u16);
                }
            }
            0
        }
        ContainerRef::Run(b, _) => {
            let nr = b.len() >> 2;
            let (s, e) = read_run_pair(b.as_ptr(), nr - 1);
            let _ = s;
            e as u16
        }
    }
}

#[inline]
pub fn container_has_range(c: ContainerRef<'_>, lo_start: u32, lo_end: u32) -> bool {
    let needed = lo_end - lo_start + 1;
    if c.cardinality() < needed {
        return false;
    }
    if c.cardinality() == 65536 {
        return true;
    }
    match c {
        ContainerRef::Array(b) => {
            let len = b.len() >> 1;
            let ptr = b.as_ptr();
            let target = lo_start as u16;
            let mut l = 0usize;
            let mut r = len;
            while l < r {
                let mid = (l + r) >> 1;
                if read_u16_le(ptr, mid) < target {
                    l = mid + 1;
                } else {
                    r = mid;
                }
            }
            let span = (lo_end - lo_start) as usize;
            l + span < len
                && read_u16_le(ptr, l) == target
                && read_u16_le(ptr, l + span) == lo_end as u16
        }
        ContainerRef::Bitset(b, _) => bitset_range_all_set(b.as_ptr(), lo_start, lo_end),
        ContainerRef::Run(b, _) => {
            let nr = b.len() >> 2;
            let ptr = b.as_ptr();
            let mut l = 0usize;
            let mut r = nr;
            while l < r {
                let mid = (l + r) >> 1;
                let (s, e) = read_run_pair(ptr, mid);
                if lo_start < s {
                    r = mid;
                } else if lo_start > e {
                    l = mid + 1;
                } else {
                    return e >= lo_end;
                }
            }
            false
        }
    }
}

#[inline]
pub fn container_intersects_range(c: ContainerRef<'_>, lo_start: u32, lo_end: u32) -> bool {
    if lo_start == 0 && lo_end == 65535 {
        return c.cardinality() > 0;
    }
    match c {
        ContainerRef::Array(b) => {
            let len = b.len() >> 1;
            let ptr = b.as_ptr();
            let target = lo_start as u16;
            let mut l = 0usize;
            let mut r = len;
            while l < r {
                let mid = (l + r) >> 1;
                if read_u16_le(ptr, mid) < target {
                    l = mid + 1;
                } else {
                    r = mid;
                }
            }
            l < len && (read_u16_le(ptr, l) as u32) <= lo_end
        }
        ContainerRef::Bitset(b, _) => bitset_range_any_set(b.as_ptr(), lo_start, lo_end),
        ContainerRef::Run(b, _) => {
            let nr = b.len() >> 2;
            let ptr = b.as_ptr();
            // Find first run with e >= lo_start
            let mut l = 0usize;
            let mut r = nr;
            while l < r {
                let mid = (l + r) >> 1;
                let (_, e) = read_run_pair(ptr, mid);
                if e < lo_start {
                    l = mid + 1;
                } else {
                    r = mid;
                }
            }
            l < nr && read_run_pair(ptr, l).0 <= lo_end
        }
    }
}

#[inline]
pub fn container_range_cardinality(c: ContainerRef<'_>, lo_start: u32, lo_end: u32) -> u32 {
    if lo_start == 0 && lo_end == 65535 {
        return c.cardinality();
    }
    match c {
        ContainerRef::Array(b) => {
            let len = b.len() >> 1;
            let ptr = b.as_ptr();
            // lower_bound(lo_start)
            let mut l = 0usize;
            let mut r = len;
            while l < r {
                let mid = (l + r) >> 1;
                if (read_u16_le(ptr, mid) as u32) < lo_start {
                    l = mid + 1;
                } else {
                    r = mid;
                }
            }
            let start_idx = l;
            // upper_bound(lo_end)
            let mut l2 = start_idx;
            let mut r2 = len;
            while l2 < r2 {
                let mid = (l2 + r2) >> 1;
                if (read_u16_le(ptr, mid) as u32) <= lo_end {
                    l2 = mid + 1;
                } else {
                    r2 = mid;
                }
            }
            (l2 - start_idx) as u32
        }
        ContainerRef::Bitset(b, _) => bitset_range_popcnt(b.as_ptr(), lo_start, lo_end),
        ContainerRef::Run(b, _) => {
            let nr = b.len() >> 2;
            let ptr = b.as_ptr();
            let mut cnt = 0u32;
            for i in 0..nr {
                let (s, e) = read_run_pair(ptr, i);
                if e < lo_start {
                    continue;
                }
                if s > lo_end {
                    break;
                }
                cnt += e.min(lo_end) - s.max(lo_start) + 1;
            }
            cnt
        }
    }
}

#[inline(never)]
pub fn bitmap_has(v: &dyn BitmapView, val: u32) -> bool {
    let hi = (val >> 16) as u16;
    let lo = (val & 0xFFFF) as u16;
    if let Some(idx) = v.find_key(hi) {
        container_has(v.container_at(idx), lo)
    } else {
        false
    }
}

#[inline(never)]
pub fn bitmap_minimum(v: &dyn BitmapView) -> u32 {
    if v.num_containers() == 0 {
        return u32::MAX;
    }
    let hi = (v.key_at(0) as u32) << 16;
    hi | (container_minimum(v.container_at(0)) as u32)
}

#[inline(never)]
pub fn bitmap_maximum(v: &dyn BitmapView) -> u32 {
    let nc = v.num_containers();
    if nc == 0 {
        return 0;
    }
    let last = nc - 1;
    let hi = (v.key_at(last) as u32) << 16;
    hi | (container_maximum(v.container_at(last)) as u32)
}

#[inline(never)]
pub fn bitmap_rank(v: &dyn BitmapView, val: u32) -> u64 {
    let hi = (val >> 16) as u16;
    let lo = (val & 0xFFFF) as u16;
    let nc = v.num_containers();
    let mut total = 0u64;
    for i in 0..nc {
        let k = v.key_at(i);
        if k < hi {
            total += v.card_at(i) as u64;
        } else if k == hi {
            total += container_rank(v.container_at(i), lo) as u64;
            break;
        } else {
            break;
        }
    }
    total
}

#[inline(never)]
pub fn bitmap_select(v: &dyn BitmapView, mut rank: u32) -> f64 {
    let nc = v.num_containers();
    for i in 0..nc {
        let card = v.card_at(i);
        if rank < card {
            let hi = (v.key_at(i) as u32) << 16;
            let lo = container_select(v.container_at(i), rank) as u32;
            return (hi | lo) as f64;
        }
        rank -= card;
    }
    -1.0
}

#[inline(never)]
pub fn bitmap_has_range(v: &dyn BitmapView, start: u64, end: u64) -> bool {
    if start >= end || end > (1u64 << 32) {
        return false;
    }
    let last = end - 1;
    let first_hi = (start >> 16) as u32;
    let last_hi = (last >> 16) as u32;
    let mut idx = match v.find_key(first_hi as u16) {
        Some(i) => i,
        None => return false,
    };
    let nc = v.num_containers();
    for hi in first_hi..=last_hi {
        if idx >= nc || v.key_at(idx) as u32 != hi {
            return false;
        }
        let lo_start = if hi == first_hi { (start & 0xFFFF) as u32 } else { 0 };
        let lo_end = if hi == last_hi { (last & 0xFFFF) as u32 } else { 65535 };
        if lo_start == 0 && lo_end == 65535 {
            if v.card_at(idx) != 65536 {
                return false;
            }
        } else if !container_has_range(v.container_at(idx), lo_start, lo_end) {
            return false;
        }
        idx += 1;
    }
    true
}

#[inline(never)]
pub fn bitmap_intersects_with_range(v: &dyn BitmapView, start: u64, end: u64) -> bool {
    if start >= end || start >= (1u64 << 32) {
        return false;
    }
    let last = end.min(1u64 << 32) - 1;
    let first_hi = (start >> 16) as u32;
    let last_hi = (last >> 16) as u32;
    let nc = v.num_containers();
    let mut idx = v.lower_bound_key(first_hi as u16);
    while idx < nc {
        let hi = v.key_at(idx) as u32;
        if hi > last_hi {
            return false;
        }
        if hi > first_hi && hi < last_hi {
            return true;
        }
        let lo_start = if hi == first_hi { (start & 0xFFFF) as u32 } else { 0 };
        let lo_end = if hi == last_hi { (last & 0xFFFF) as u32 } else { 65535 };
        if container_intersects_range(v.container_at(idx), lo_start, lo_end) {
            return true;
        }
        idx += 1;
    }
    false
}

#[inline(never)]
pub fn bitmap_range_cardinality(v: &dyn BitmapView, start: u64, end: u64) -> u64 {
    if start >= end || start >= (1u64 << 32) {
        return 0;
    }
    let last = end.min(1u64 << 32) - 1;
    let first_hi = (start >> 16) as u32;
    let last_hi = (last >> 16) as u32;
    let nc = v.num_containers();
    let mut idx = v.lower_bound_key(first_hi as u16);
    let mut total = 0u64;
    while idx < nc {
        let hi = v.key_at(idx) as u32;
        if hi > last_hi {
            break;
        }
        if hi > first_hi && hi < last_hi {
            total += v.card_at(idx) as u64;
        } else {
            let lo_start = if hi == first_hi { (start & 0xFFFF) as u32 } else { 0 };
            let lo_end = if hi == last_hi { (last & 0xFFFF) as u32 } else { 65535 };
            total += container_range_cardinality(v.container_at(idx), lo_start, lo_end) as u64;
        }
        idx += 1;
    }
    total
}

#[inline(never)]
pub fn bitmap_range_u32(v: &dyn BitmapView, mut offset: u64, limit: u32, out: *mut u32) -> u32 {
    if limit == 0 {
        return 0;
    }
    let nc = v.num_containers();
    let mut written = 0usize;
    let lim = limit as usize;

    for ci in 0..nc {
        if written >= lim {
            break;
        }
        let card = v.card_at(ci) as u64;
        if offset >= card {
            offset -= card;
            continue;
        }
        let hi = (v.key_at(ci) as u32) << 16;
        match v.container_at(ci) {
            ContainerRef::Array(b) => {
                let len = b.len() >> 1;
                let pa = b.as_ptr();
                let start = offset as usize;
                let take = (len - start).min(lim - written);
                for j in 0..take {
                    let val = hi | (read_u16_le(pa, start + j) as u32);
                    unsafe {
                        core::ptr::write_unaligned(out.add(written + j), val.to_le());
                    }
                }
                written += take;
                offset = 0;
            }
            ContainerRef::Bitset(b, _) => {
                let pb = b.as_ptr();
                let mut skip = offset as u32;
                offset = 0;
                for wi in 0..BITSET_WORDS {
                    let mut w = read_u64_le(pb, wi);
                    if w == 0 {
                        continue;
                    }
                    if skip > 0 {
                        let cnt = w.count_ones();
                        if skip >= cnt {
                            skip -= cnt;
                            continue;
                        }
                        while skip > 0 {
                            w &= w - 1;
                            skip -= 1;
                        }
                    }
                    let base = hi | ((wi << 6) as u32);
                    while w != 0 && written < lim {
                        let tz = w.trailing_zeros();
                        unsafe {
                            core::ptr::write_unaligned(out.add(written), (base | tz).to_le());
                        }
                        written += 1;
                        w &= w - 1;
                    }
                    if written >= lim {
                        break;
                    }
                }
            }
            ContainerRef::Run(b, _) => {
                let nr = b.len() >> 2;
                let pr = b.as_ptr();
                let mut skip = offset as u32;
                offset = 0;
                for ri in 0..nr {
                    let (mut s, e) = read_run_pair(pr, ri);
                    let rlen = e - s + 1;
                    if skip >= rlen {
                        skip -= rlen;
                        continue;
                    }
                    s += skip;
                    skip = 0;
                    let avail = (e - s + 1) as usize;
                    let take = avail.min(lim - written);
                    for j in 0..take {
                        unsafe {
                            core::ptr::write_unaligned(
                                out.add(written + j),
                                (hi | (s + j as u32)).to_le(),
                            );
                        }
                    }
                    written += take;
                    if written >= lim {
                        break;
                    }
                }
            }
        }
    }
    written as u32
}

#[inline(never)]
pub fn bitmap_to_u32_reversed(
    v: &dyn BitmapView,
    mut skip_from_end: u64,
    limit: u32,
    out: *mut u32,
) -> u32 {
    if limit == 0 {
        return 0;
    }
    let nc = v.num_containers();
    let mut written = 0usize;
    let lim = limit as usize;

    for ci in (0..nc).rev() {
        if written >= lim {
            break;
        }
        let card = v.card_at(ci) as u64;
        if skip_from_end >= card {
            skip_from_end -= card;
            continue;
        }
        let hi = (v.key_at(ci) as u32) << 16;
        match v.container_at(ci) {
            ContainerRef::Array(b) => {
                let len = b.len() >> 1;
                let pa = b.as_ptr();
                let avail = len - (skip_from_end as usize);
                skip_from_end = 0;
                let take = avail.min(lim - written);
                for j in 0..take {
                    let val = hi | (read_u16_le(pa, avail - 1 - j) as u32);
                    unsafe {
                        core::ptr::write_unaligned(out.add(written + j), val.to_le());
                    }
                }
                written += take;
            }
            ContainerRef::Bitset(b, _) => {
                let pb = b.as_ptr();
                let mut skip = skip_from_end as u32;
                skip_from_end = 0;
                for wi in (0..BITSET_WORDS).rev() {
                    let mut w = read_u64_le(pb, wi);
                    if w == 0 {
                        continue;
                    }
                    if skip > 0 {
                        let cnt = w.count_ones();
                        if skip >= cnt {
                            skip -= cnt;
                            continue;
                        }
                        while skip > 0 {
                            let bit = 63 - w.leading_zeros();
                            w &= !(1u64 << bit);
                            skip -= 1;
                        }
                    }
                    let base = hi | ((wi << 6) as u32);
                    while w != 0 && written < lim {
                        let bit = 63 - w.leading_zeros();
                        unsafe {
                            core::ptr::write_unaligned(out.add(written), (base | bit).to_le());
                        }
                        written += 1;
                        w &= !(1u64 << bit);
                    }
                    if written >= lim {
                        break;
                    }
                }
            }
            ContainerRef::Run(b, _) => {
                let nr = b.len() >> 2;
                let pr = b.as_ptr();
                let mut skip = skip_from_end as u32;
                skip_from_end = 0;
                for ri in (0..nr).rev() {
                    let (s, mut e) = read_run_pair(pr, ri);
                    let rlen = e - s + 1;
                    if skip >= rlen {
                        skip -= rlen;
                        continue;
                    }
                    e -= skip;
                    skip = 0;
                    let avail = (e - s + 1) as usize;
                    let take = avail.min(lim - written);
                    for j in 0..take {
                        unsafe {
                            core::ptr::write_unaligned(
                                out.add(written + j),
                                (hi | (e - j as u32)).to_le(),
                            );
                        }
                    }
                    written += take;
                    if written >= lim {
                        break;
                    }
                }
            }
        }
    }
    written as u32
}

/// Fast O(N) chunked cursor iterator (forward and reverse).
/// Writes up to `limit` u32 elements into `out`, and writes `[next_c_idx, next_inner_idx]` to `state_out`.
///
/// Initial state:
/// - Forward (`reverse == false`): `c_idx = 0, inner_idx = 0`. Done when `next_c_idx >= num_containers`.
/// - Reverse (`reverse == true`): `c_idx = 0xFFFF_FFFF, inner_idx = 0xFFFF_FFFF`. Done when `next_c_idx == 0xFFFF_FFFE`.
#[inline(never)]
pub fn bitmap_iter_chunk(
    v: &dyn BitmapView,
    mut c_idx: u32,
    mut inner_idx: u32,
    out: *mut u32,
    limit: u32,
    reverse: bool,
    state_out: *mut u32,
) -> u32 {
    let nc = v.num_containers();
    let lim = limit as usize;
    let mut written = 0usize;

    if !reverse {
        while written < lim && (c_idx as usize) < nc {
            let ci = c_idx as usize;
            let hi = (v.key_at(ci) as u32) << 16;
            match v.container_at(ci) {
                ContainerRef::Array(b) => {
                    let len = b.len() >> 1;
                    let pa = b.as_ptr();
                    let pos = inner_idx as usize;
                    if pos >= len {
                        c_idx += 1;
                        inner_idx = 0;
                        continue;
                    }
                    let take = (len - pos).min(lim - written);
                    for j in 0..take {
                        let val = hi | (read_u16_le(pa, pos + j) as u32);
                        unsafe {
                            core::ptr::write_unaligned(out.add(written + j), val.to_le());
                        }
                    }
                    written += take;
                    if pos + take >= len {
                        c_idx += 1;
                        inner_idx = 0;
                    } else {
                        inner_idx = (pos + take) as u32;
                    }
                }
                ContainerRef::Bitset(b, _) => {
                    let pb = b.as_ptr();
                    if inner_idx >= 65536 {
                        c_idx += 1;
                        inner_idx = 0;
                        continue;
                    }
                    let mut wi = (inner_idx >> 6) as usize;
                    let start_bit = inner_idx & 63;
                    let mut w = read_u64_le(pb, wi) & (!0u64 << start_bit);
                    let mut finished_container = false;
                    loop {
                        while w == 0 {
                            wi += 1;
                            if wi >= BITSET_WORDS {
                                finished_container = true;
                                break;
                            }
                            w = read_u64_le(pb, wi);
                        }
                        if finished_container {
                            c_idx += 1;
                            inner_idx = 0;
                            break;
                        }
                        let base = hi | ((wi << 6) as u32);
                        while w != 0 && written < lim {
                            let tz = w.trailing_zeros();
                            unsafe {
                                core::ptr::write_unaligned(out.add(written), (base | tz).to_le());
                            }
                            written += 1;
                            w &= w - 1;
                            if written == lim {
                                let next_bit = ((wi << 6) as u32) + tz + 1;
                                if next_bit >= 65536 {
                                    c_idx += 1;
                                    inner_idx = 0;
                                } else {
                                    inner_idx = next_bit;
                                }
                                break;
                            }
                        }
                        if written == lim {
                            break;
                        }
                    }
                }
                ContainerRef::Run(b, _) => {
                    let nr = b.len() >> 2;
                    let pr = b.as_ptr();
                    let mut ri = (inner_idx >> 16) as usize;
                    let mut cur_v = inner_idx & 0xFFFF;
                    if ri == 0 && cur_v == 0 {
                        cur_v = read_run_pair(pr, 0).0;
                    }
                    while ri < nr && written < lim {
                        let (s, e) = read_run_pair(pr, ri);
                        if cur_v < s {
                            cur_v = s;
                        }
                        let avail = (e - cur_v + 1) as usize;
                        let take = avail.min(lim - written);
                        for j in 0..take {
                            unsafe {
                                core::ptr::write_unaligned(
                                    out.add(written + j),
                                    (hi | (cur_v + j as u32)).to_le(),
                                );
                            }
                        }
                        written += take;
                        cur_v += take as u32;
                        if cur_v > e {
                            ri += 1;
                            if ri < nr {
                                cur_v = read_run_pair(pr, ri).0;
                            }
                        }
                    }
                    if ri >= nr {
                        c_idx += 1;
                        inner_idx = 0;
                    } else {
                        inner_idx = ((ri as u32) << 16) | cur_v;
                    }
                }
            }
        }
    } else {
        // Reverse iteration
        if c_idx == 0xFFFF_FFFE || nc == 0 {
            c_idx = 0xFFFF_FFFE;
            inner_idx = 0;
        } else {
            if c_idx == 0xFFFF_FFFF {
                c_idx = (nc - 1) as u32;
                inner_idx = 0xFFFF_FFFF;
            }
            while written < lim && c_idx != 0xFFFF_FFFE {
                let ci = c_idx as usize;
                let hi = (v.key_at(ci) as u32) << 16;
                match v.container_at(ci) {
                    ContainerRef::Array(b) => {
                        let len = b.len() >> 1;
                        let pa = b.as_ptr();
                        let pos = if inner_idx == 0xFFFF_FFFF {
                            len - 1
                        } else {
                            inner_idx as usize
                        };
                        let avail = pos + 1;
                        let take = avail.min(lim - written);
                        for j in 0..take {
                            let val = hi | (read_u16_le(pa, pos - j) as u32);
                            unsafe {
                                core::ptr::write_unaligned(out.add(written + j), val.to_le());
                            }
                        }
                        written += take;
                        if take == avail {
                            if c_idx == 0 {
                                c_idx = 0xFFFF_FFFE;
                                inner_idx = 0;
                            } else {
                                c_idx -= 1;
                                inner_idx = 0xFFFF_FFFF;
                            }
                        } else {
                            inner_idx = (pos - take) as u32;
                        }
                    }
                    ContainerRef::Bitset(b, _) => {
                        let pb = b.as_ptr();
                        let cur_bit = if inner_idx == 0xFFFF_FFFF {
                            65535u32
                        } else {
                            inner_idx
                        };
                        let mut wi = (cur_bit >> 6) as usize;
                        let top_bit = cur_bit & 63;
                        let mut w = read_u64_le(pb, wi) & (!0u64 >> (63 - top_bit));
                        let mut finished_container = false;
                        loop {
                            while w == 0 {
                                if wi == 0 {
                                    finished_container = true;
                                    break;
                                }
                                wi -= 1;
                                w = read_u64_le(pb, wi);
                            }
                            if finished_container {
                                if c_idx == 0 {
                                    c_idx = 0xFFFF_FFFE;
                                    inner_idx = 0;
                                } else {
                                    c_idx -= 1;
                                    inner_idx = 0xFFFF_FFFF;
                                }
                                break;
                            }
                            let base = hi | ((wi << 6) as u32);
                            while w != 0 && written < lim {
                                let bit = 63 - w.leading_zeros();
                                unsafe {
                                    core::ptr::write_unaligned(
                                        out.add(written),
                                        (base | bit).to_le(),
                                    );
                                }
                                written += 1;
                                w &= !(1u64 << bit);
                                if written == lim {
                                    let emitted = ((wi << 6) as u32) + bit;
                                    if emitted == 0 {
                                        if c_idx == 0 {
                                            c_idx = 0xFFFF_FFFE;
                                            inner_idx = 0;
                                        } else {
                                            c_idx -= 1;
                                            inner_idx = 0xFFFF_FFFF;
                                        }
                                    } else {
                                        inner_idx = emitted - 1;
                                    }
                                    break;
                                }
                            }
                            if written == lim {
                                break;
                            }
                        }
                    }
                    ContainerRef::Run(b, _) => {
                        let nr = b.len() >> 2;
                        let pr = b.as_ptr();
                        let (mut ri, mut cur_v) = if inner_idx == 0xFFFF_FFFF {
                            let last_r = nr - 1;
                            (last_r, read_run_pair(pr, last_r).1)
                        } else {
                            ((inner_idx >> 16) as usize, inner_idx & 0xFFFF)
                        };
                        let mut finished_container = false;
                        while written < lim {
                            let (s, _e) = read_run_pair(pr, ri);
                            let avail = (cur_v - s + 1) as usize;
                            let take = avail.min(lim - written);
                            for j in 0..take {
                                unsafe {
                                    core::ptr::write_unaligned(
                                        out.add(written + j),
                                        (hi | (cur_v - j as u32)).to_le(),
                                    );
                                }
                            }
                            written += take;
                            if take == avail {
                                if ri == 0 {
                                    finished_container = true;
                                    break;
                                }
                                ri -= 1;
                                cur_v = read_run_pair(pr, ri).1;
                            } else {
                                cur_v -= take as u32;
                                break;
                            }
                        }
                        if finished_container {
                            if c_idx == 0 {
                                c_idx = 0xFFFF_FFFE;
                                inner_idx = 0;
                            } else {
                                c_idx -= 1;
                                inner_idx = 0xFFFF_FFFF;
                            }
                        } else {
                            inner_idx = ((ri as u32) << 16) | cur_v;
                        }
                    }
                }
            }
        }
    }

    unsafe {
        core::ptr::write_unaligned(state_out, c_idx.to_le());
        core::ptr::write_unaligned(state_out.add(1), inner_idx.to_le());
    }
    written as u32
}

/// Writes 13 f64 statistics fields to `out_f64`:
/// `[0]` containers
/// `[1]` arrayContainers
/// `[2]` runContainers
/// `[3]` bitsetContainers
/// `[4]` valuesInArrayContainers
/// `[5]` valuesInRunContainers
/// `[6]` valuesInBitsetContainers
/// `[7]` bytesInArrayContainers
/// `[8]` bytesInRunContainers
/// `[9]` bytesInBitsetContainers
/// `[10]` maxValue (0 if empty)
/// `[11]` minValue (4294967295 if empty)
/// `[12]` size
#[inline(never)]
pub fn bitmap_statistics(v: &dyn BitmapView, out_f64: *mut f64) {
    let nc = v.num_containers();
    let mut array_c = 0u64;
    let mut run_c = 0u64;
    let mut bitset_c = 0u64;
    let mut vals_arr = 0u64;
    let mut vals_run = 0u64;
    let mut vals_bs = 0u64;
    let mut bytes_arr = 0u64;
    let mut bytes_run = 0u64;
    let mut bytes_bs = 0u64;

    for i in 0..nc {
        match v.container_at(i) {
            ContainerRef::Array(b) => {
                let card = (b.len() >> 1) as u64;
                array_c += 1;
                vals_arr += card;
                bytes_arr += card * 2;
            }
            ContainerRef::Bitset(_, card) => {
                bitset_c += 1;
                vals_bs += card as u64;
                bytes_bs += BITSET_BYTES as u64;
            }
            ContainerRef::Run(b, card) => {
                let nr = (b.len() >> 2) as u64;
                run_c += 1;
                vals_run += card as u64;
                bytes_run += 2 + nr * 4;
            }
        }
    }

    let size = vals_arr + vals_run + vals_bs;
    let min_v = bitmap_minimum(v) as u64;
    let max_v = bitmap_maximum(v) as u64;

    let stats: [f64; 13] = [
        nc as f64,
        array_c as f64,
        run_c as f64,
        bitset_c as f64,
        vals_arr as f64,
        vals_run as f64,
        vals_bs as f64,
        bytes_arr as f64,
        bytes_run as f64,
        bytes_bs as f64,
        max_v as f64,
        min_v as f64,
        size as f64,
    ];
    unsafe {
        core::ptr::copy_nonoverlapping(stats.as_ptr(), out_f64, 13);
    }
}

// ============================================================================
// Run optimization helpers
// ============================================================================

pub fn count_runs_array(arr: &[u8]) -> u32 {
    let len = arr.len() >> 1;
    if len == 0 {
        return 0;
    }
    let pa = arr.as_ptr();
    let mut prev = read_u16_le(pa, 0) as u32;
    let mut runs = 1u32;
    for i in 1..len {
        let cur = read_u16_le(pa, i) as u32;
        if cur != prev + 1 {
            runs += 1;
        }
        prev = cur;
    }
    runs
}

pub fn array_to_runs(arr: &[u8], out: &mut Vec<(u16, u16)>) {
    out.clear();
    let len = arr.len() >> 1;
    if len == 0 {
        return;
    }
    let pa = arr.as_ptr();
    let mut start = read_u16_le(pa, 0) as u32;
    let mut prev = start;
    for i in 1..len {
        let cur = read_u16_le(pa, i) as u32;
        if cur == prev + 1 {
            prev = cur;
        } else {
            out.push((start as u16, (prev - start) as u16));
            start = cur;
            prev = cur;
        }
    }
    out.push((start as u16, (prev - start) as u16));
}

pub fn count_runs_bitset(bs: &[u8]) -> u32 {
    let pb = bs.as_ptr();
    let mut runs = 0u32;
    let mut prev_high_bit = 0u64;
    for wi in 0..BITSET_WORDS {
        let w = read_u64_le(pb, wi);
        let shifted = (w << 1) | prev_high_bit;
        runs += (w & !shifted).count_ones();
        prev_high_bit = w >> 63;
    }
    runs
}

pub fn bitset_to_runs(bs: &[u8], out: &mut Vec<(u16, u16)>) {
    out.clear();
    let pb = bs.as_ptr();
    let mut in_run = false;
    let mut run_start = 0u32;
    for wi in 0..BITSET_WORDS {
        let mut w = read_u64_le(pb, wi);
        let base = (wi << 6) as u32;
        if w == 0 {
            if in_run {
                out.push((run_start as u16, (base - 1 - run_start) as u16));
                in_run = false;
            }
            continue;
        }
        if w == !0u64 {
            if !in_run {
                run_start = base;
                in_run = true;
            }
            continue;
        }
        let mut bit = 0u32;
        while bit < 64 {
            if in_run {
                let inv = !w;
                let ones = inv.trailing_zeros().min(64 - bit);
                bit += ones;
                if bit < 64 {
                    out.push((run_start as u16, (base + bit - 1 - run_start) as u16));
                    in_run = false;
                    w >>= ones;
                }
            } else {
                let zeros = w.trailing_zeros().min(64 - bit);
                bit += zeros;
                if bit < 64 {
                    run_start = base + bit;
                    in_run = true;
                    w >>= zeros;
                }
            }
        }
    }
    if in_run {
        out.push((run_start as u16, (65535 - run_start) as u16));
    }
}

// ============================================================================
// Fast 3-pass 11-11-10 bit LSD Radix Sort for unsorted u32 construction
// ============================================================================

pub fn radix_sort_u32(data: &mut [u32], tmp: &mut Vec<u32>) {
    let n = data.len();
    if n <= 64 {
        data.sort_unstable();
        return;
    }
    tmp.resize(n, 0);

    let mut max_v = 0u32;
    for &v in data.iter() {
        if v > max_v {
            max_v = v;
        }
    }

    // Pass 1: bits 0..11 (2048 buckets)
    let mut counts = [0u32; 2048];
    for &v in data.iter() {
        counts[(v & 0x7FF) as usize] += 1;
    }
    let mut sum = 0u32;
    for c in counts.iter_mut() {
        let v = *c;
        *c = sum;
        sum += v;
    }
    for &v in data.iter() {
        let b = (v & 0x7FF) as usize;
        let idx = counts[b] as usize;
        counts[b] = (idx + 1) as u32;
        unsafe {
            *tmp.get_unchecked_mut(idx) = v;
        }
    }

    if max_v < (1 << 11) {
        data.copy_from_slice(&tmp[..n]);
        return;
    }

    // Pass 2: bits 11..22 (2048 buckets)
    counts.fill(0);
    for &v in &tmp[..n] {
        counts[((v >> 11) & 0x7FF) as usize] += 1;
    }
    sum = 0;
    for c in counts.iter_mut() {
        let v = *c;
        *c = sum;
        sum += v;
    }
    for &v in &tmp[..n] {
        let b = ((v >> 11) & 0x7FF) as usize;
        let idx = counts[b] as usize;
        counts[b] = (idx + 1) as u32;
        unsafe {
            *data.get_unchecked_mut(idx) = v;
        }
    }

    if max_v < (1 << 22) {
        return;
    }

    // Pass 3: bits 22..32 (1024 buckets)
    let mut counts10 = [0u32; 1024];
    for &v in data.iter() {
        counts10[(v >> 22) as usize] += 1;
    }
    sum = 0;
    for c in counts10.iter_mut() {
        let v = *c;
        *c = sum;
        sum += v;
    }
    for &v in data.iter() {
        let b = (v >> 22) as usize;
        let idx = counts10[b] as usize;
        counts10[b] = (idx + 1) as u32;
        unsafe {
            *tmp.get_unchecked_mut(idx) = v;
        }
    }
    data.copy_from_slice(&tmp[..n]);
}

/// Emit sorted (possibly with duplicates) u32 values into any ContainerSink.
#[inline(never)]
pub fn emit_sorted_u32(sorted: &[u32], sink: &mut dyn ContainerSink, scratch: &mut KernelScratch) {
    let n = sorted.len();
    if n == 0 {
        return;
    }
    let mut i = 0usize;
    while i < n {
        let hi = (sorted[i] >> 16) as u16;
        let mut count = 0usize;
        let mut prev_lo = u32::MAX;
        let mut bitset_dst: *mut u8 = core::ptr::null_mut();

        while i < n && (sorted[i] >> 16) as u16 == hi {
            let lo = sorted[i] & 0xFFFF;
            i += 1;
            if lo == prev_lo {
                continue;
            }
            prev_lo = lo;
            if bitset_dst.is_null() {
                if count < MAX_ARRAY_CARD as usize {
                    write_u16_le(scratch.arr.as_mut_ptr(), count, lo as u16);
                    count += 1;
                } else {
                    bitset_dst = sink.reserve_bitset_mut();
                    array_to_bitset(scratch.arr.as_ptr(), MAX_ARRAY_CARD as usize, bitset_dst);
                    let wi = (lo >> 6) as usize;
                    write_u64_le(
                        bitset_dst,
                        wi,
                        read_u64_le(bitset_dst, wi) | (1u64 << (lo & 63)),
                    );
                    count += 1;
                }
            } else {
                let wi = (lo >> 6) as usize;
                write_u64_le(
                    bitset_dst,
                    wi,
                    read_u64_le(bitset_dst, wi) | (1u64 << (lo & 63)),
                );
                count += 1;
            }
        }

        if bitset_dst.is_null() {
            if count > 0 {
                sink.emit_array_bytes(hi, &scratch.arr[..count * 2], count as u32);
            }
        } else {
            sink.commit_bitset(hi, count as u32, &mut scratch.arr);
        }
    }
}
