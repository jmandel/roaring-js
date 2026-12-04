use crate::kernels::*;

pub const SERIAL_COOKIE_NO_RUNCONTAINER: u32 = 12346;
pub const SERIAL_COOKIE: u32 = 12347;
pub const NO_OFFSET_THRESHOLD: usize = 4;

pub struct PortableView<'a> {
    pub bytes: &'a [u8],
    pub num_containers: usize,
    pub has_run: bool,
    pub run_bitset_off: usize,
    pub desc_off: usize,
    pub offsets_off: usize,
    pub has_offsets: bool,
    /// Used only when `has_run && num_containers < 4` (no offsets header).
    pub small_offsets: [u32; 4],
}

impl<'a> PortableView<'a> {
    #[inline]
    pub fn parse_unchecked(bytes: &'a [u8]) -> Option<Self> {
        if bytes.len() < 4 {
            return None;
        }
        let cookie_word = read_u32_le_bytes(bytes, 0);
        let low16 = cookie_word & 0xFFFF;
        if low16 == SERIAL_COOKIE_NO_RUNCONTAINER {
            if bytes.len() < 8 {
                return None;
            }
            let num_containers = read_u32_le_bytes(bytes, 4) as usize;
            let desc_off = 8;
            let offsets_off = desc_off + 4 * num_containers;
            if offsets_off + 4 * num_containers > bytes.len() {
                return None;
            }
            Some(Self {
                bytes,
                num_containers,
                has_run: false,
                run_bitset_off: 0,
                desc_off,
                offsets_off,
                has_offsets: true,
                small_offsets: [0; 4],
            })
        } else if low16 == SERIAL_COOKIE {
            let num_containers = ((cookie_word >> 16) + 1) as usize;
            let run_bitset_off = 4;
            let rb_len = (num_containers + 7) >> 3;
            let desc_off = run_bitset_off + rb_len;
            let has_offsets = num_containers >= NO_OFFSET_THRESHOLD;
            let offsets_off = desc_off + 4 * num_containers;
            let header_end = offsets_off + if has_offsets { 4 * num_containers } else { 0 };
            if header_end > bytes.len() {
                return None;
            }
            let mut small_offsets = [0u32; 4];
            if !has_offsets {
                let mut cur = header_end as u32;
                for i in 0..num_containers {
                    small_offsets[i] = cur;
                    let is_run = ((bytes[run_bitset_off + (i >> 3)] >> (i & 7)) & 1) != 0;
                    if is_run {
                        if (cur as usize) + 2 > bytes.len() {
                            return None;
                        }
                        let n_runs = read_u16_le_bytes(bytes, cur as usize) as u32;
                        cur += 2 + 4 * n_runs;
                    } else {
                        let card = read_u16_le_bytes(bytes, desc_off + 4 * i + 2) as u32 + 1;
                        cur += if card <= MAX_ARRAY_CARD {
                            2 * card
                        } else {
                            BITSET_BYTES as u32
                        };
                    }
                }
            }
            Some(Self {
                bytes,
                num_containers,
                has_run: true,
                run_bitset_off,
                desc_off,
                offsets_off,
                has_offsets,
                small_offsets,
            })
        } else {
            None
        }
    }

    #[inline(always)]
    pub fn is_run(&self, idx: usize) -> bool {
        self.has_run && (((self.bytes[self.run_bitset_off + (idx >> 3)] >> (idx & 7)) & 1) != 0)
    }

    #[inline(always)]
    pub fn payload_offset(&self, idx: usize) -> usize {
        if self.has_offsets {
            read_u32_le_bytes(self.bytes, self.offsets_off + 4 * idx) as usize
        } else {
            self.small_offsets[idx] as usize
        }
    }

    /// Strictly validates a portable Roaring buffer:
    /// - valid cookie & header bounds
    /// - num_containers <= 65536
    /// - strictly increasing container keys
    /// - exact offsets (when offset header is present)
    /// - array elements strictly increasing & within bounds
    /// - run containers non-empty, non-overlapping, non-touching, in-range (<= 65535), exact cardinality
    /// - bitset containers exact SIMD popcnt == cardinality
    /// Trailing bytes after the serialized payload are accepted (matching CRoaring's
    /// `roaring_bitmap_portable_deserialize_safe`), and the exact consumed byte length
    /// is returned alongside total cardinality.
    pub fn validate(bytes: &'a [u8]) -> Option<(u64, usize)> {
        if bytes.len() < 4 {
            return None;
        }
        let cookie_word = read_u32_le_bytes(bytes, 0);
        let low16 = cookie_word & 0xFFFF;
        let (num_c, has_run, run_bitset_off, desc_off, has_offsets, offsets_off, data_start) =
            if low16 == SERIAL_COOKIE_NO_RUNCONTAINER {
                if cookie_word != SERIAL_COOKIE_NO_RUNCONTAINER || bytes.len() < 8 {
                    return None;
                }
                let nc = read_u32_le_bytes(bytes, 4) as usize;
                let d_off = 8usize;
                let o_off = d_off.checked_add(nc.checked_mul(4)?)?;
                let ds = o_off.checked_add(nc.checked_mul(4)?)?;
                (nc, false, 0usize, d_off, true, o_off, ds)
            } else if low16 == SERIAL_COOKIE {
                let nc = ((cookie_word >> 16) + 1) as usize;
                let rb_off = 4usize;
                let rb_len = (nc + 7) >> 3;
                let d_off = rb_off + rb_len;
                let h_off = nc >= NO_OFFSET_THRESHOLD;
                let o_off = d_off + 4 * nc;
                let ds = o_off + if h_off { 4 * nc } else { 0 };
                (nc, true, rb_off, d_off, h_off, o_off, ds)
            } else {
                return None;
            };

        if num_c > 65536 || data_start > bytes.len() {
            return None;
        }

        let mut total_card: u64 = 0;
        let mut cur = data_start;
        let mut prev_key = 0u16;

        for i in 0..num_c {
            let key = read_u16_le_bytes(bytes, desc_off + 4 * i);
            if i > 0 && key <= prev_key {
                return None;
            }
            prev_key = key;

            let card = read_u16_le_bytes(bytes, desc_off + 4 * i + 2) as u32 + 1;
            total_card += card as u64;

            if has_offsets {
                let off = read_u32_le_bytes(bytes, offsets_off + 4 * i) as usize;
                if off != cur {
                    return None;
                }
            }

            let is_run = has_run && (((bytes[run_bitset_off + (i >> 3)] >> (i & 7)) & 1) != 0);
            if is_run {
                if cur + 2 > bytes.len() {
                    return None;
                }
                let n_runs = read_u16_le_bytes(bytes, cur) as usize;
                let sz = 2 + 4 * n_runs;
                if n_runs == 0 || cur + sz > bytes.len() {
                    return None;
                }
                let run_ptr = unsafe { bytes.as_ptr().add(cur + 2) };
                let mut sum_card = 0u32;
                let mut prev_end = 0u32;
                for r in 0..n_runs {
                    let s = read_u16_le(run_ptr, r * 2) as u32;
                    let lm1 = read_u16_le(run_ptr, r * 2 + 1) as u32;
                    let e = s + lm1;
                    if e > 65535 {
                        return None;
                    }
                    if r > 0 && s <= prev_end + 1 {
                        return None;
                    }
                    prev_end = e;
                    sum_card += lm1 + 1;
                }
                if sum_card != card {
                    return None;
                }
                cur += sz;
            } else if card <= MAX_ARRAY_CARD {
                let sz = (card as usize) * 2;
                if cur + sz > bytes.len() {
                    return None;
                }
                let arr_ptr = unsafe { bytes.as_ptr().add(cur) };
                let len = card as usize;
                let mut prev_v = read_u16_le(arr_ptr, 0);
                for j in 1..len {
                    let v = read_u16_le(arr_ptr, j);
                    if v <= prev_v {
                        return None;
                    }
                    prev_v = v;
                }
                cur += sz;
            } else {
                if cur + BITSET_BYTES > bytes.len() {
                    return None;
                }
                let bs_ptr = unsafe { bytes.as_ptr().add(cur) };
                if bitset_popcnt_simd(bs_ptr) != card {
                    return None;
                }
                cur += BITSET_BYTES;
            }
        }
        Some((total_card, cur))
    }
}

impl<'a> BitmapView for PortableView<'a> {
    #[inline(always)]
    fn num_containers(&self) -> usize {
        self.num_containers
    }

    #[inline(always)]
    fn key_at(&self, idx: usize) -> u16 {
        read_u16_le_bytes(self.bytes, self.desc_off + 4 * idx)
    }

    #[inline(always)]
    fn card_at(&self, idx: usize) -> u32 {
        read_u16_le_bytes(self.bytes, self.desc_off + 4 * idx + 2) as u32 + 1
    }

    #[inline(always)]
    fn container_at(&self, idx: usize) -> ContainerRef<'_> {
        let off = self.payload_offset(idx);
        let card = self.card_at(idx);
        if self.is_run(idx) {
            let n_runs = read_u16_le_bytes(self.bytes, off) as usize;
            ContainerRef::Run(&self.bytes[off + 2..off + 2 + 4 * n_runs], card)
        } else if card <= MAX_ARRAY_CARD {
            ContainerRef::Array(&self.bytes[off..off + (card as usize) * 2])
        } else {
            ContainerRef::Bitset(&self.bytes[off..off + BITSET_BYTES], card)
        }
    }
}

// ============================================================================
// Zero-payload-copy PortableWriter (implements ContainerSink)
// ============================================================================

#[derive(Copy, Clone)]
pub struct HeaderEntry {
    pub key: u16,
    pub card_m1: u16,
    pub is_run: bool,
    pub rel_off: u32,
}

pub struct PortableWriter<'a> {
    out: &'a mut Vec<u8>,
    headers: &'a mut Vec<HeaderEntry>,
    payload_start: usize,
    pending_bitset_off: usize,
}

impl<'a> PortableWriter<'a> {
    pub fn new(out: &'a mut Vec<u8>, headers: &'a mut Vec<HeaderEntry>, max_containers: usize) -> Self {
        headers.clear();
        let max_c = max_containers.min(65536);
        let reserve = 8 + ((max_c + 7) >> 3) + 8 * max_c;
        out.clear();
        out.reserve(reserve + 256);
        unsafe {
            out.set_len(reserve);
        }
        Self {
            out,
            headers,
            payload_start: reserve,
            pending_bitset_off: 0,
        }
    }

    /// Writes the portable header right before the payloads and returns `(start_offset, byte_len)`.
    pub fn finish(self) -> (usize, usize) {
        let num_c = self.headers.len();
        if num_c == 0 {
            self.out.resize(8, 0);
            let p = self.out.as_mut_ptr();
            write_u32_le_bytes(p, 0, SERIAL_COOKIE_NO_RUNCONTAINER);
            write_u32_le_bytes(p, 4, 0);
            return (0, 8);
        }

        let mut has_run = false;
        for h in self.headers.iter() {
            if h.is_run {
                has_run = true;
                break;
            }
        }
        let has_offsets = !has_run || num_c >= NO_OFFSET_THRESHOLD;
        let rb_len = if has_run { (num_c + 7) >> 3 } else { 0 };
        let actual_header_len = if has_run {
            4 + rb_len + 4 * num_c + if has_offsets { 4 * num_c } else { 0 }
        } else {
            8 + 4 * num_c + 4 * num_c
        };

        let mut payload_start = self.payload_start;
        if actual_header_len > payload_start {
            let delta = actual_header_len - payload_start;
            let old_len = self.out.len();
            self.out.resize(old_len + delta, 0);
            self.out.copy_within(payload_start..old_len, actual_header_len);
            payload_start = actual_header_len;
        }

        let start_off = payload_start - actual_header_len;
        let p = self.out.as_mut_ptr();
        let mut pos = start_off;

        if has_run {
            write_u32_le_bytes(p, pos, SERIAL_COOKIE | (((num_c - 1) as u32) << 16));
            pos += 4;
            unsafe {
                core::ptr::write_bytes(p.add(pos), 0, rb_len);
            }
            for (i, h) in self.headers.iter().enumerate() {
                if h.is_run {
                    unsafe {
                        *p.add(pos + (i >> 3)) |= 1u8 << (i & 7);
                    }
                }
            }
            pos += rb_len;
        } else {
            write_u32_le_bytes(p, pos, SERIAL_COOKIE_NO_RUNCONTAINER);
            write_u32_le_bytes(p, pos + 4, num_c as u32);
            pos += 8;
        }

        for h in self.headers.iter() {
            write_u16_le_bytes(p, pos, h.key);
            write_u16_le_bytes(p, pos + 2, h.card_m1);
            pos += 4;
        }

        if has_offsets {
            let base = actual_header_len as u32;
            for h in self.headers.iter() {
                write_u32_le_bytes(p, pos, base + h.rel_off);
                pos += 4;
            }
        }

        (start_off, self.out.len() - start_off)
    }
}

impl<'a> ContainerSink for PortableWriter<'a> {
    #[inline]
    fn emit_copy(&mut self, key: u16, c: ContainerRef<'_>) {
        let rel_off = (self.out.len() - self.payload_start) as u32;
        match c {
            ContainerRef::Array(bytes) => {
                let card = (bytes.len() >> 1) as u32;
                self.out.extend_from_slice(bytes);
                self.headers.push(HeaderEntry {
                    key,
                    card_m1: (card - 1) as u16,
                    is_run: false,
                    rel_off,
                });
            }
            ContainerRef::Bitset(bytes, card) => {
                self.out.extend_from_slice(bytes);
                self.headers.push(HeaderEntry {
                    key,
                    card_m1: (card - 1) as u16,
                    is_run: false,
                    rel_off,
                });
            }
            ContainerRef::Run(bytes, card) => {
                let n_runs = (bytes.len() >> 2) as u16;
                let old = self.out.len();
                self.out.reserve(2 + bytes.len());
                unsafe {
                    self.out.set_len(old + 2 + bytes.len());
                    write_u16_le_bytes(self.out.as_mut_ptr(), old, n_runs);
                    core::ptr::copy_nonoverlapping(
                        bytes.as_ptr(),
                        self.out.as_mut_ptr().add(old + 2),
                        bytes.len(),
                    );
                }
                self.headers.push(HeaderEntry {
                    key,
                    card_m1: (card - 1) as u16,
                    is_run: true,
                    rel_off,
                });
            }
        }
    }

    #[inline]
    fn emit_array_bytes(&mut self, key: u16, bytes: &[u8], card: u32) {
        let rel_off = (self.out.len() - self.payload_start) as u32;
        self.out.extend_from_slice(bytes);
        self.headers.push(HeaderEntry {
            key,
            card_m1: (card - 1) as u16,
            is_run: false,
            rel_off,
        });
    }

    #[inline]
    fn emit_run_pairs(&mut self, key: u16, runs: &[(u16, u16)], card: u32) {
        let rel_off = (self.out.len() - self.payload_start) as u32;
        let n_runs = runs.len();
        let old = self.out.len();
        let total = 2 + 4 * n_runs;
        self.out.reserve(total);
        unsafe {
            self.out.set_len(old + total);
            let p = self.out.as_mut_ptr();
            write_u16_le_bytes(p, old, n_runs as u16);
            let mut off = old + 2;
            for &(s, lm1) in runs {
                write_u16_le_bytes(p, off, s);
                write_u16_le_bytes(p, off + 2, lm1);
                off += 4;
            }
        }
        self.headers.push(HeaderEntry {
            key,
            card_m1: (card - 1) as u16,
            is_run: true,
            rel_off,
        });
    }

    #[inline]
    fn reserve_bitset_mut(&mut self) -> *mut u8 {
        let off = self.out.len();
        self.pending_bitset_off = off;
        self.out.reserve(BITSET_BYTES);
        unsafe {
            self.out.set_len(off + BITSET_BYTES);
            self.out.as_mut_ptr().add(off)
        }
    }

    #[inline]
    fn commit_bitset(&mut self, key: u16, card: u32, scratch_arr: &mut [u8; BITSET_BYTES + 16]) {
        let off = self.pending_bitset_off;
        if card == 0 {
            self.out.truncate(off);
            return;
        }
        let rel_off = (off - self.payload_start) as u32;
        if card <= MAX_ARRAY_CARD {
            let bs_ptr = unsafe { self.out.as_ptr().add(off) };
            let written = bitset_to_array(bs_ptr, scratch_arr.as_mut_ptr()) as usize;
            let byte_len = written * 2;
            unsafe {
                core::ptr::copy_nonoverlapping(
                    scratch_arr.as_ptr(),
                    self.out.as_mut_ptr().add(off),
                    byte_len,
                );
            }
            self.out.truncate(off + byte_len);
            self.headers.push(HeaderEntry {
                key,
                card_m1: (written as u32 - 1) as u16,
                is_run: false,
                rel_off,
            });
        } else {
            self.headers.push(HeaderEntry {
                key,
                card_m1: (card - 1) as u16,
                is_run: false,
                rel_off,
            });
        }
    }
}

/// Optimize a PortableView into a PortableWriter (matching CRoaring runOptimize semantics).
/// Returns true iff the resulting bitmap has at least one run container.
pub fn portable_run_optimize(
    view: &PortableView<'_>,
    writer: &mut PortableWriter<'_>,
    scratch: &mut KernelScratch,
) -> bool {
    let nc = view.num_containers();
    let mut has_run = false;
    for i in 0..nc {
        let key = view.key_at(i);
        let c = view.container_at(i);
        match c {
            ContainerRef::Array(ab) => {
                let card = (ab.len() >> 1) as u32;
                let n_runs = count_runs_array(ab);
                if 2 + 4 * n_runs < 2 * card {
                    array_to_runs(ab, &mut scratch.runs);
                    writer.emit_run_pairs(key, &scratch.runs, card);
                    has_run = true;
                } else {
                    writer.emit_copy(key, c);
                }
            }
            ContainerRef::Bitset(bb, card) => {
                let n_runs = count_runs_bitset(bb);
                if 2 + 4 * n_runs < BITSET_BYTES as u32 {
                    bitset_to_runs(bb, &mut scratch.runs);
                    writer.emit_run_pairs(key, &scratch.runs, card);
                    has_run = true;
                } else {
                    writer.emit_copy(key, c);
                }
            }
            ContainerRef::Run(rb, card) => {
                let n_runs = (rb.len() >> 2) as u32;
                let run_bytes = 2 + 4 * n_runs;
                let best_non_run = if card <= MAX_ARRAY_CARD {
                    2 * card
                } else {
                    BITSET_BYTES as u32
                };
                if run_bytes > best_non_run {
                    emit_run_as_non_run(key, rb, card, writer, scratch);
                } else {
                    writer.emit_copy(key, c);
                    has_run = true;
                }
            }
        }
    }
    has_run
}

/// Convert all Run containers in `view` into Array (<=4096) or Bitset (>4096).
/// Returns true iff at least one Run container was converted.
pub fn portable_remove_run_compression(
    view: &PortableView<'_>,
    writer: &mut PortableWriter<'_>,
    scratch: &mut KernelScratch,
) -> bool {
    let nc = view.num_containers();
    let mut converted = false;
    for i in 0..nc {
        let key = view.key_at(i);
        let c = view.container_at(i);
        match c {
            ContainerRef::Run(rb, card) => {
                emit_run_as_non_run(key, rb, card, writer, scratch);
                converted = true;
            }
            _ => writer.emit_copy(key, c),
        }
    }
    converted
}

#[inline]
fn emit_run_as_non_run(
    key: u16,
    rb: &[u8],
    card: u32,
    writer: &mut PortableWriter<'_>,
    scratch: &mut KernelScratch,
) {
    let nr = rb.len() >> 2;
    let pr = rb.as_ptr();
    if card <= MAX_ARRAY_CARD {
        let mut pos = 0usize;
        for r in 0..nr {
            let (s, e) = read_run_pair(pr, r);
            let mut v = s;
            while v <= e {
                write_u16_le(scratch.arr.as_mut_ptr(), pos, v as u16);
                pos += 1;
                v += 1;
            }
        }
        writer.emit_array_bytes(key, &scratch.arr[..pos * 2], card);
    } else {
        let dst = writer.reserve_bitset_mut();
        unsafe {
            core::ptr::write_bytes(dst, 0, BITSET_BYTES);
        }
        for r in 0..nr {
            let (s, e) = read_run_pair(pr, r);
            bitset_set_range(dst, s, e);
        }
        writer.commit_bitset(key, card, &mut scratch.arr);
    }
}
