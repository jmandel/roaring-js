use crate::kernels::*;
use crate::portable::*;

pub const CROARING_SERIALIZATION_ARRAY_UINT32: u8 = 1;
pub const CROARING_SERIALIZATION_CONTAINER: u8 = 2;
pub const MAX_SERIALIZATION_ARRAY_SIZE_IN_BYTES: u64 = 0x00FF_FFFF;

pub const FROZEN_COOKIE: u32 = 13766; // 0x35C6
pub const TYPECODE_BITSET: u8 = 1;
pub const TYPECODE_ARRAY: u8 = 2;
pub const TYPECODE_RUN: u8 = 3;

/// Zero-container-copy view over a CRoaring `unsafe_frozen_croaring` buffer.
///
/// Layout (CRoaring 4.5.0 `roaring_bitmap_frozen_serialize`):
/// - `[0 .. bs_end)`: bitset words (`8192` bytes per bitset container)
/// - `[bs_end .. run_end)`: run pairs (`4 * n_runs` bytes per run container; no leading n_runs)
/// - `[run_end .. arr_end)`: array u16 values (`2 * card` bytes per array container)
/// - `keys`: `u16[num_containers]`
/// - `counts`: `u16[num_containers]` (bitset/array: `card - 1`, run: `n_runs`)
/// - `typecodes`: `u8[num_containers]` (`1` = bitset, `2` = array, `3` = run)
/// - `header`: `u32` (`(num_containers << 15) | 13766`)
pub struct FrozenCroaringView<'a> {
    pub bytes: &'a [u8],
    pub num_containers: usize,
    pub keys_off: usize,
    pub counts_off: usize,
    pub typecodes_off: usize,
    pub offsets: Vec<u32>,
    pub cards: Vec<u32>,
    pub total_card: u64,
}

impl<'a> FrozenCroaringView<'a> {
    /// Validates and indexes a `unsafe_frozen_croaring` buffer without parsing or copying
    /// container payloads. Container payloads are referenced in-place via `ContainerRef`.
    pub fn parse(bytes: &'a [u8]) -> Option<Self> {
        let len = bytes.len();
        if len < 4 {
            return None;
        }
        let header = read_u32_le_bytes(bytes, len - 4);
        if (header & 0x7FFF) != FROZEN_COOKIE {
            return None;
        }
        let num_c = (header >> 15) as usize;
        if num_c > 65536 {
            return None;
        }
        let footer_bytes = 4usize.checked_add(num_c.checked_mul(5)?)?;
        if len < footer_bytes {
            return None;
        }

        let keys_off = len - footer_bytes;
        let counts_off = keys_off + 2 * num_c;
        let typecodes_off = counts_off + 2 * num_c;

        let mut bitset_zone_size = 0usize;
        let mut run_zone_size = 0usize;
        let mut array_zone_size = 0usize;

        for i in 0..num_c {
            let tc = bytes[typecodes_off + i];
            let cnt = read_u16_le_bytes(bytes, counts_off + 2 * i) as usize;
            match tc {
                TYPECODE_BITSET => {
                    bitset_zone_size = bitset_zone_size.checked_add(BITSET_BYTES)?;
                }
                TYPECODE_RUN => {
                    if cnt == 0 {
                        return None;
                    }
                    run_zone_size = run_zone_size.checked_add(cnt * 4)?;
                }
                TYPECODE_ARRAY => {
                    if cnt + 1 > MAX_ARRAY_CARD as usize {
                        return None;
                    }
                    array_zone_size = array_zone_size.checked_add((cnt + 1) * 2)?;
                }
                _ => return None,
            }
        }

        let expected_len = bitset_zone_size
            .checked_add(run_zone_size)?
            .checked_add(array_zone_size)?
            .checked_add(footer_bytes)?;
        if expected_len != len {
            return None;
        }

        let mut offsets = Vec::with_capacity(num_c);
        let mut cards = Vec::with_capacity(num_c);
        let mut bs_pos = 0usize;
        let mut run_pos = bitset_zone_size;
        let mut arr_pos = bitset_zone_size + run_zone_size;
        let mut total_card = 0u64;
        let mut prev_key = 0u16;

        for i in 0..num_c {
            let key = read_u16_le_bytes(bytes, keys_off + 2 * i);
            if i > 0 && key <= prev_key {
                return None;
            }
            prev_key = key;

            let tc = bytes[typecodes_off + i];
            let cnt = read_u16_le_bytes(bytes, counts_off + 2 * i) as u32;
            match tc {
                TYPECODE_BITSET => {
                    let card = cnt + 1;
                    offsets.push(bs_pos as u32);
                    cards.push(card);
                    total_card += card as u64;
                    bs_pos += BITSET_BYTES;
                }
                TYPECODE_RUN => {
                    let n_runs = cnt as usize;
                    offsets.push(run_pos as u32);
                    let run_ptr = unsafe { bytes.as_ptr().add(run_pos) };
                    let mut card = 0u32;
                    for r in 0..n_runs {
                        let s = read_u16_le(run_ptr, r * 2) as u32;
                        let lm1 = read_u16_le(run_ptr, r * 2 + 1) as u32;
                        if s + lm1 > 65535 {
                            return None;
                        }
                        card += lm1 + 1;
                    }
                    cards.push(card);
                    total_card += card as u64;
                    run_pos += n_runs * 4;
                }
                TYPECODE_ARRAY => {
                    let card = cnt + 1;
                    offsets.push(arr_pos as u32);
                    cards.push(card);
                    total_card += card as u64;
                    arr_pos += (card as usize) * 2;
                }
                _ => return None,
            }
        }

        Some(Self {
            bytes,
            num_containers: num_c,
            keys_off,
            counts_off,
            typecodes_off,
            offsets,
            cards,
            total_card,
        })
    }
}

impl<'a> BitmapView for FrozenCroaringView<'a> {
    #[inline(always)]
    fn num_containers(&self) -> usize {
        self.num_containers
    }

    #[inline(always)]
    fn key_at(&self, idx: usize) -> u16 {
        read_u16_le_bytes(self.bytes, self.keys_off + 2 * idx)
    }

    #[inline(always)]
    fn card_at(&self, idx: usize) -> u32 {
        self.cards[idx]
    }

    #[inline(always)]
    fn total_cardinality(&self) -> u64 {
        self.total_card
    }

    #[inline(always)]
    fn container_at(&self, idx: usize) -> ContainerRef<'_> {
        let tc = self.bytes[self.typecodes_off + idx];
        let off = self.offsets[idx] as usize;
        let card = self.cards[idx];
        match tc {
            TYPECODE_BITSET => ContainerRef::Bitset(&self.bytes[off..off + BITSET_BYTES], card),
            TYPECODE_RUN => {
                let n_runs = read_u16_le_bytes(self.bytes, self.counts_off + 2 * idx) as usize;
                ContainerRef::Run(&self.bytes[off..off + n_runs * 4], card)
            }
            _ => ContainerRef::Array(&self.bytes[off..off + (card as usize) * 2]),
        }
    }
}

/// Exact portable serialized byte size of any `BitmapView` in O(num_containers).
pub fn view_portable_size<V: BitmapView>(v: &V) -> usize {
    let nc = v.num_containers();
    if nc == 0 {
        return 8;
    }
    let mut has_run = false;
    let mut payload_bytes = 0usize;
    for i in 0..nc {
        match v.container_at(i) {
            ContainerRef::Array(b) => payload_bytes += b.len(),
            ContainerRef::Bitset(_, _) => payload_bytes += BITSET_BYTES,
            ContainerRef::Run(b, _) => {
                has_run = true;
                payload_bytes += 2 + b.len();
            }
        }
    }
    let header_bytes = if has_run {
        let rb_len = (nc + 7) >> 3;
        4 + rb_len + 4 * nc + if nc >= NO_OFFSET_THRESHOLD { 4 * nc } else { 0 }
    } else {
        8 + 8 * nc
    };
    header_bytes + payload_bytes
}

/// Exact `croaring` (`false` / `"croaring"`) serialized byte size matching `roaring@2.7.0`.
pub fn view_croaring_size<V: BitmapView>(v: &V) -> usize {
    let card = v.total_cardinality();
    let size_as_array = card * 4 + 4;
    let portable_size = view_portable_size(v) as u64;
    if portable_size < size_as_array || size_as_array >= MAX_SERIALIZATION_ARRAY_SIZE_IN_BYTES - 1 {
        (portable_size + 1) as usize
    } else {
        (size_as_array + 1) as usize
    }
}

/// Exact `unsafe_frozen_croaring` serialized byte size matching `roaring_bitmap_frozen_size_in_bytes`.
pub fn view_frozen_size<V: BitmapView>(v: &V) -> usize {
    let nc = v.num_containers();
    let mut bytes = 0usize;
    for i in 0..nc {
        match v.container_at(i) {
            ContainerRef::Bitset(_, _) => bytes += BITSET_BYTES,
            ContainerRef::Run(b, _) => bytes += b.len(),
            ContainerRef::Array(b) => bytes += b.len(),
        }
    }
    bytes + 5 * nc + 4
}

/// Writes a `BitmapView` directly in standard portable format into `out` starting at `prefix_len`
/// (allowing `croaring` container mode to prepend byte `0x02` with zero extra copies).
fn write_portable_at<V: BitmapView>(v: &V, out: &mut Vec<u8>, prefix_len: usize) -> usize {
    let nc = v.num_containers();
    if nc == 0 {
        out.clear();
        out.resize(prefix_len + 8, 0);
        let p = out.as_mut_ptr();
        write_u32_le_bytes(p, prefix_len, SERIAL_COOKIE_NO_RUNCONTAINER);
        write_u32_le_bytes(p, prefix_len + 4, 0);
        return prefix_len + 8;
    }

    let mut has_run = false;
    let mut payload_bytes = 0usize;
    for i in 0..nc {
        match v.container_at(i) {
            ContainerRef::Array(b) => payload_bytes += b.len(),
            ContainerRef::Bitset(_, _) => payload_bytes += BITSET_BYTES,
            ContainerRef::Run(b, _) => {
                has_run = true;
                payload_bytes += 2 + b.len();
            }
        }
    }

    let has_offsets = !has_run || nc >= NO_OFFSET_THRESHOLD;
    let rb_len = if has_run { (nc + 7) >> 3 } else { 0 };
    let header_bytes = if has_run {
        4 + rb_len + 4 * nc + if has_offsets { 4 * nc } else { 0 }
    } else {
        8 + 8 * nc
    };
    let total = prefix_len + header_bytes + payload_bytes;

    out.clear();
    out.resize(total, 0);
    let p = out.as_mut_ptr();
    let mut pos = prefix_len;

    if has_run {
        write_u32_le_bytes(p, pos, SERIAL_COOKIE | (((nc - 1) as u32) << 16));
        pos += 4;
        let rb_off = pos;
        for i in 0..nc {
            if matches!(v.container_at(i), ContainerRef::Run(_, _)) {
                unsafe {
                    *p.add(rb_off + (i >> 3)) |= 1u8 << (i & 7);
                }
            }
        }
        pos += rb_len;
    } else {
        write_u32_le_bytes(p, pos, SERIAL_COOKIE_NO_RUNCONTAINER);
        write_u32_le_bytes(p, pos + 4, nc as u32);
        pos += 8;
    }

    for i in 0..nc {
        let key = v.key_at(i);
        let card_m1 = (v.card_at(i) - 1) as u16;
        write_u16_le_bytes(p, pos, key);
        write_u16_le_bytes(p, pos + 2, card_m1);
        pos += 4;
    }

    let mut cur_rel_off = header_bytes as u32;
    if has_offsets {
        for i in 0..nc {
            write_u32_le_bytes(p, pos, cur_rel_off);
            pos += 4;
            cur_rel_off += match v.container_at(i) {
                ContainerRef::Array(b) => b.len() as u32,
                ContainerRef::Bitset(_, _) => BITSET_BYTES as u32,
                ContainerRef::Run(b, _) => (2 + b.len()) as u32,
            };
        }
    }

    for i in 0..nc {
        match v.container_at(i) {
            ContainerRef::Array(b) => {
                unsafe {
                    core::ptr::copy_nonoverlapping(b.as_ptr(), p.add(pos), b.len());
                }
                pos += b.len();
            }
            ContainerRef::Bitset(b, _) => {
                unsafe {
                    core::ptr::copy_nonoverlapping(b.as_ptr(), p.add(pos), BITSET_BYTES);
                }
                pos += BITSET_BYTES;
            }
            ContainerRef::Run(b, _) => {
                let n_runs = (b.len() >> 2) as u16;
                write_u16_le_bytes(p, pos, n_runs);
                pos += 2;
                unsafe {
                    core::ptr::copy_nonoverlapping(b.as_ptr(), p.add(pos), b.len());
                }
                pos += b.len();
            }
        }
    }

    debug_assert_eq!(pos, total);
    total
}

/// Serializes any `BitmapView` to standard portable bytes in `out`. Returns `(0, len)`.
pub fn view_serialize_portable<V: BitmapView>(v: &V, out: &mut Vec<u8>) -> (usize, usize) {
    let total = write_portable_at(v, out, 0);
    (0, total)
}

/// Writes all sorted `u32` elements of `v` as little-endian bytes to `dst` (may be unaligned).
fn write_view_u32_le_unaligned<V: BitmapView>(v: &V, dst: *mut u8) -> usize {
    let nc = v.num_containers();
    let mut off = 0usize;
    for i in 0..nc {
        let hi = (v.key_at(i) as u32) << 16;
        match v.container_at(i) {
            ContainerRef::Array(ab) => {
                let n = ab.len() >> 1;
                let pa = ab.as_ptr();
                for j in 0..n {
                    let val = hi | (read_u16_le(pa, j) as u32);
                    write_u32_le_bytes(dst, off, val);
                    off += 4;
                }
            }
            ContainerRef::Run(rb, _) => {
                let nr = rb.len() >> 2;
                let pr = rb.as_ptr();
                for r in 0..nr {
                    let (s, e) = read_run_pair(pr, r);
                    let mut x = s;
                    while x <= e {
                        write_u32_le_bytes(dst, off, hi | x);
                        off += 4;
                        x += 1;
                    }
                }
            }
            ContainerRef::Bitset(bb, _) => {
                let pb = bb.as_ptr();
                for w in 0..BITSET_WORDS {
                    let mut word = read_u64_le(pb, w);
                    if word == 0 {
                        continue;
                    }
                    let base = hi | ((w as u32) << 6);
                    while word != 0 {
                        let bit = word.trailing_zeros();
                        write_u32_le_bytes(dst, off, base | bit);
                        off += 4;
                        word &= word - 1;
                    }
                }
            }
        }
    }
    off
}

/// Serializes any `BitmapView` to CRoaring's `croaring` (`false` / `"croaring"`) format,
/// byte-for-byte identical with `roaring@2.7.0`. Returns `(0, len)`.
pub fn view_serialize_croaring<V: BitmapView>(v: &V, out: &mut Vec<u8>) -> (usize, usize) {
    let card = v.total_cardinality();
    let size_as_array = card * 4 + 4;
    let portable_size = view_portable_size(v) as u64;
    if portable_size < size_as_array || size_as_array >= MAX_SERIALIZATION_ARRAY_SIZE_IN_BYTES - 1 {
        let total = write_portable_at(v, out, 1);
        out[0] = CROARING_SERIALIZATION_CONTAINER;
        (0, total)
    } else {
        let total = 5 + (card as usize) * 4;
        out.clear();
        out.resize(total, 0);
        let p = out.as_mut_ptr();
        unsafe {
            *p = CROARING_SERIALIZATION_ARRAY_UINT32;
        }
        write_u32_le_bytes(p, 1, card as u32);
        if card > 0 {
            let written_bytes = write_view_u32_le_unaligned(v, unsafe { p.add(5) });
            debug_assert_eq!(written_bytes, (card as usize) * 4);
        }
        (0, total)
    }
}

/// Serializes any `BitmapView` to CRoaring's `unsafe_frozen_croaring` format,
/// byte-for-byte identical with `roaring_bitmap_frozen_serialize`. Returns `(0, len)`.
pub fn view_serialize_frozen<V: BitmapView>(v: &V, out: &mut Vec<u8>) -> (usize, usize) {
    let nc = v.num_containers();
    let mut bitset_zone_size = 0usize;
    let mut run_zone_size = 0usize;
    let mut array_zone_size = 0usize;

    for i in 0..nc {
        match v.container_at(i) {
            ContainerRef::Bitset(_, _) => bitset_zone_size += BITSET_BYTES,
            ContainerRef::Run(b, _) => run_zone_size += b.len(),
            ContainerRef::Array(b) => array_zone_size += b.len(),
        }
    }

    let total = bitset_zone_size + run_zone_size + array_zone_size + 5 * nc + 4;
    out.clear();
    out.resize(total, 0);
    let p = out.as_mut_ptr();

    let mut bs_pos = 0usize;
    let mut run_pos = bitset_zone_size;
    let mut arr_pos = bitset_zone_size + run_zone_size;
    let key_off = arr_pos + array_zone_size;
    let cnt_off = key_off + 2 * nc;
    let tc_off = cnt_off + 2 * nc;
    let hdr_off = tc_off + nc;

    for i in 0..nc {
        write_u16_le_bytes(p, key_off + 2 * i, v.key_at(i));
        let (cnt, tc) = match v.container_at(i) {
            ContainerRef::Bitset(b, card) => {
                unsafe {
                    core::ptr::copy_nonoverlapping(b.as_ptr(), p.add(bs_pos), BITSET_BYTES);
                }
                bs_pos += BITSET_BYTES;
                ((card - 1) as u16, TYPECODE_BITSET)
            }
            ContainerRef::Run(b, _) => {
                let len = b.len();
                unsafe {
                    core::ptr::copy_nonoverlapping(b.as_ptr(), p.add(run_pos), len);
                }
                run_pos += len;
                ((len >> 2) as u16, TYPECODE_RUN)
            }
            ContainerRef::Array(b) => {
                let len = b.len();
                unsafe {
                    core::ptr::copy_nonoverlapping(b.as_ptr(), p.add(arr_pos), len);
                }
                arr_pos += len;
                (((len >> 1) - 1) as u16, TYPECODE_ARRAY)
            }
        };
        write_u16_le_bytes(p, cnt_off + 2 * i, cnt);
        unsafe {
            *p.add(tc_off + i) = tc;
        }
    }

    let header = ((nc as u32) << 15) | FROZEN_COOKIE;
    write_u32_le_bytes(p, hdr_off, header);
    (0, total)
}

/// Deserializes a CRoaring `croaring` (`false` / `"croaring"`) buffer into portable bytes in `out`.
/// Strictly validates input matching `roaring@2.7.0`.
/// Returns `Some((start, len, cardinality))` on success, or `None` on invalid/corrupt input.
pub fn deserialize_croaring_to_portable(
    bytes: &[u8],
    out: &mut Vec<u8>,
    headers: &mut Vec<HeaderEntry>,
    kscratch: &mut KernelScratch,
    radix_tmp: &mut Vec<u32>,
) -> Option<(usize, usize, u64)> {
    if bytes.is_empty() {
        return None;
    }
    match bytes[0] {
        CROARING_SERIALIZATION_ARRAY_UINT32 => {
            if bytes.len() < 5 {
                return None;
            }
            let card = read_u32_le_bytes(bytes, 1) as usize;
            let expected = card.checked_mul(4)?.checked_add(5)?;
            if expected != bytes.len() {
                return None;
            }
            if card == 0 {
                let writer = PortableWriter::new(out, headers, 0);
                let (s, l) = writer.finish();
                return Some((s, l, 0));
            }
            let mut vals = Vec::with_capacity(card);
            let mut sorted = true;
            let mut prev = 0u32;
            for i in 0..card {
                let v = read_u32_le_bytes(bytes, 5 + i * 4);
                if i > 0 && v < prev {
                    sorted = false;
                }
                prev = v;
                vals.push(v);
            }
            if !sorted {
                radix_sort_u32(&mut vals, radix_tmp);
            }
            let mut writer = PortableWriter::new(out, headers, card.min(2048));
            emit_sorted_u32(&vals, &mut writer, kscratch);
            let (s, l) = writer.finish();
            let final_card = PortableView::parse_unchecked(&out[s..s + l])?.total_cardinality();
            Some((s, l, final_card))
        }
        CROARING_SERIALIZATION_CONTAINER => {
            let payload = &bytes[1..];
            let (card, exact_len) = PortableView::validate(payload)?;
            out.clear();
            out.extend_from_slice(&payload[..exact_len]);
            Some((0, exact_len, card))
        }
        _ => None,
    }
}
