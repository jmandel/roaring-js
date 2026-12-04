use crate::kernels::*;
use crate::portable::{HeaderEntry, PortableView, PortableWriter};
use std::alloc::{alloc, alloc_zeroed, handle_alloc_error, Layout};

#[inline]
pub(crate) fn alloc_zeroed_bitset() -> Box<[u64; BITSET_WORDS]> {
    let layout = Layout::new::<[u64; BITSET_WORDS]>();
    unsafe {
        let ptr = alloc_zeroed(layout) as *mut [u64; BITSET_WORDS];
        if ptr.is_null() {
            handle_alloc_error(layout);
        }
        Box::from_raw(ptr)
    }
}

#[inline]
fn alloc_bitset_from_bytes(src: *const u8) -> Box<[u64; BITSET_WORDS]> {
    let layout = Layout::new::<[u64; BITSET_WORDS]>();
    unsafe {
        let ptr = alloc(layout);
        if ptr.is_null() {
            handle_alloc_error(layout);
        }
        core::ptr::copy_nonoverlapping(src, ptr, BITSET_BYTES);
        Box::from_raw(ptr as *mut [u64; BITSET_WORDS])
    }
}

#[inline(never)]
fn bitset_box_to_array(bs: &[u64; BITSET_WORDS], card: u32) -> OwnedContainer {
    let c = card as usize;
    let mut v = Vec::with_capacity(c);
    unsafe {
        v.set_len(c);
        bitset_to_array(bs.as_ptr() as *const u8, v.as_mut_ptr() as *mut u8);
    }
    OwnedContainer::Array(v)
}

#[inline(never)]
fn array_from_bytes(bytes: &[u8], card: u32) -> OwnedContainer {
    let len = card as usize;
    let mut v = Vec::with_capacity(len);
    unsafe {
        v.set_len(len);
        core::ptr::copy_nonoverlapping(bytes.as_ptr(), v.as_mut_ptr() as *mut u8, len * 2);
    }
    OwnedContainer::Array(v)
}

#[inline(never)]
fn array_vec_set_from_bytes(v: &mut Vec<u16>, bytes_ptr: *const u8, card: u32) {
    let len = card as usize;
    v.clear();
    v.reserve(len);
    unsafe {
        core::ptr::copy_nonoverlapping(bytes_ptr, v.as_mut_ptr() as *mut u8, len * 2);
        v.set_len(len);
    }
}

pub enum OwnedContainer {
    Array(Vec<u16>),
    Bitset(Box<[u64; BITSET_WORDS]>, u32),
    Run(Vec<(u16, u16)>, u32),
}

impl OwnedContainer {
    #[inline]
    pub fn as_ref(&self) -> ContainerRef<'_> {
        match self {
            OwnedContainer::Array(v) => {
                let bytes =
                    unsafe { core::slice::from_raw_parts(v.as_ptr() as *const u8, v.len() * 2) };
                ContainerRef::Array(bytes)
            }
            OwnedContainer::Bitset(b, card) => {
                let bytes = unsafe {
                    core::slice::from_raw_parts(b.as_ptr() as *const u8, BITSET_BYTES)
                };
                ContainerRef::Bitset(bytes, *card)
            }
            OwnedContainer::Run(v, card) => {
                let bytes =
                    unsafe { core::slice::from_raw_parts(v.as_ptr() as *const u8, v.len() * 4) };
                ContainerRef::Run(bytes, *card)
            }
        }
    }

    #[inline]
    pub fn cardinality(&self) -> u32 {
        match self {
            OwnedContainer::Array(v) => v.len() as u32,
            OwnedContainer::Bitset(_, c) => *c,
            OwnedContainer::Run(_, c) => *c,
        }
    }

    #[inline]
    pub fn heap_bytes(&self) -> usize {
        match self {
            OwnedContainer::Array(v) => v.capacity() * 2,
            OwnedContainer::Bitset(_, _) => BITSET_BYTES,
            OwnedContainer::Run(v, _) => v.capacity() * 4,
        }
    }

    pub fn shrink_to_fit(&mut self) {
        match self {
            OwnedContainer::Array(v) => v.shrink_to_fit(),
            OwnedContainer::Bitset(_, _) => {}
            OwnedContainer::Run(v, _) => v.shrink_to_fit(),
        }
    }

    pub fn clone_from_ref(c: ContainerRef<'_>) -> Self {
        match c {
            ContainerRef::Array(bytes) => {
                let len = bytes.len() >> 1;
                let mut v = Vec::with_capacity(len);
                unsafe {
                    v.set_len(len);
                    core::ptr::copy_nonoverlapping(
                        bytes.as_ptr(),
                        v.as_mut_ptr() as *mut u8,
                        bytes.len(),
                    );
                }
                OwnedContainer::Array(v)
            }
            ContainerRef::Bitset(bytes, card) => {
                OwnedContainer::Bitset(alloc_bitset_from_bytes(bytes.as_ptr()), card)
            }
            ContainerRef::Run(bytes, card) => {
                let nr = bytes.len() >> 2;
                let mut v = Vec::with_capacity(nr);
                unsafe {
                    v.set_len(nr);
                    core::ptr::copy_nonoverlapping(
                        bytes.as_ptr(),
                        v.as_mut_ptr() as *mut u8,
                        bytes.len(),
                    );
                }
                OwnedContainer::Run(v, card)
            }
        }
    }

    pub fn add_lo(&mut self, lo: u16) -> bool {
        match self {
            OwnedContainer::Array(v) => match v.binary_search(&lo) {
                Ok(_) => false,
                Err(idx) => {
                    if v.len() < MAX_ARRAY_CARD as usize {
                        v.insert(idx, lo);
                    } else {
                        let mut bs = alloc_zeroed_bitset();
                        for &x in v.iter() {
                            bs[(x >> 6) as usize] |= 1u64 << (x & 63);
                        }
                        bs[(lo >> 6) as usize] |= 1u64 << (lo & 63);
                        *self = OwnedContainer::Bitset(bs, (v.len() + 1) as u32);
                    }
                    true
                }
            },
            OwnedContainer::Bitset(bs, card) => {
                let wi = (lo >> 6) as usize;
                let mask = 1u64 << (lo & 63);
                if (bs[wi] & mask) != 0 {
                    false
                } else {
                    bs[wi] |= mask;
                    *card += 1;
                    true
                }
            }
            OwnedContainer::Run(runs, card) => {
                let target = lo as u32;
                let mut l = 0usize;
                let mut r = runs.len();
                while l < r {
                    let mid = (l + r) >> 1;
                    if (runs[mid].0 as u32) <= target {
                        l = mid + 1;
                    } else {
                        r = mid;
                    }
                }
                if l > 0 {
                    let prev_s = runs[l - 1].0 as u32;
                    let prev_e = prev_s + runs[l - 1].1 as u32;
                    if target <= prev_e {
                        return false;
                    }
                    if target == prev_e + 1 {
                        runs[l - 1].1 += 1;
                        *card += 1;
                        if l < runs.len() && (runs[l].0 as u32) == target + 1 {
                            let next_e = runs[l].0 as u32 + runs[l].1 as u32;
                            runs[l - 1].1 = (next_e - prev_s) as u16;
                            runs.remove(l);
                        }
                        return true;
                    }
                }
                if l < runs.len() && (runs[l].0 as u32) == target + 1 {
                    runs[l].0 -= 1;
                    runs[l].1 += 1;
                    *card += 1;
                    return true;
                }
                runs.insert(l, (lo, 0));
                *card += 1;
                true
            }
        }
    }

    /// Removes `lo`. Returns `(was_removed, is_now_empty)`.
    pub fn remove_lo(&mut self, lo: u16) -> (bool, bool) {
        match self {
            OwnedContainer::Array(v) => match v.binary_search(&lo) {
                Ok(idx) => {
                    v.remove(idx);
                    (true, v.is_empty())
                }
                Err(_) => (false, false),
            },
            OwnedContainer::Bitset(bs, card) => {
                let wi = (lo >> 6) as usize;
                let mask = 1u64 << (lo & 63);
                if (bs[wi] & mask) == 0 {
                    return (false, false);
                }
                bs[wi] &= !mask;
                *card -= 1;
                if *card <= MAX_ARRAY_CARD {
                    let c = *card as usize;
                    let mut v = Vec::with_capacity(c);
                    unsafe {
                        v.set_len(c);
                        bitset_to_array(bs.as_ptr() as *const u8, v.as_mut_ptr() as *mut u8);
                    }
                    *self = OwnedContainer::Array(v);
                }
                (true, false)
            }
            OwnedContainer::Run(runs, card) => {
                let target = lo as u32;
                let mut l = 0usize;
                let mut r = runs.len();
                while l < r {
                    let mid = (l + r) >> 1;
                    let s = runs[mid].0 as u32;
                    let e = s + runs[mid].1 as u32;
                    if target < s {
                        r = mid;
                    } else if target > e {
                        l = mid + 1;
                    } else {
                        // Found in runs[mid]
                        if s == e {
                            runs.remove(mid);
                        } else if target == s {
                            runs[mid].0 += 1;
                            runs[mid].1 -= 1;
                        } else if target == e {
                            runs[mid].1 -= 1;
                        } else {
                            let right_s = (target + 1) as u16;
                            let right_lm1 = (e - (target + 1)) as u16;
                            runs[mid].1 = (target - 1 - s) as u16;
                            runs.insert(mid + 1, (right_s, right_lm1));
                        }
                        *card -= 1;
                        return (true, *card == 0);
                    }
                }
                (false, false)
            }
        }
    }

    /// Removes and returns the maximum element. Caller must ensure container is non-empty.
    /// Returns `(max_lo, is_now_empty)`.
    pub fn pop_max(&mut self) -> (u16, bool) {
        match self {
            OwnedContainer::Array(v) => {
                let val = v.pop().unwrap();
                (val, v.is_empty())
            }
            OwnedContainer::Bitset(bs, card) => {
                let mut found_lo = 0u16;
                for wi in (0..BITSET_WORDS).rev() {
                    let w = bs[wi];
                    if w != 0 {
                        let bit = 63 - w.leading_zeros() as u16;
                        bs[wi] = w & !(1u64 << bit);
                        found_lo = ((wi << 6) as u16) + bit;
                        break;
                    }
                }
                *card -= 1;
                if *card <= MAX_ARRAY_CARD {
                    let c = *card as usize;
                    let mut v = Vec::with_capacity(c);
                    unsafe {
                        v.set_len(c);
                        bitset_to_array(bs.as_ptr() as *const u8, v.as_mut_ptr() as *mut u8);
                    }
                    *self = OwnedContainer::Array(v);
                }
                (found_lo, false)
            }
            OwnedContainer::Run(runs, card) => {
                let last = runs.last_mut().unwrap();
                let val = last.0 + last.1;
                if last.1 == 0 {
                    runs.pop();
                } else {
                    last.1 -= 1;
                }
                *card -= 1;
                (val, *card == 0)
            }
        }
    }

    /// Removes and returns the minimum element. Caller must ensure container is non-empty.
    /// Returns `(min_lo, is_now_empty)`.
    pub fn shift_min(&mut self) -> (u16, bool) {
        match self {
            OwnedContainer::Array(v) => {
                let val = v.remove(0);
                (val, v.is_empty())
            }
            OwnedContainer::Bitset(bs, card) => {
                let mut found_lo = 0u16;
                for wi in 0..BITSET_WORDS {
                    let w = bs[wi];
                    if w != 0 {
                        let bit = w.trailing_zeros() as u16;
                        bs[wi] = w & (w - 1);
                        found_lo = ((wi << 6) as u16) + bit;
                        break;
                    }
                }
                *card -= 1;
                if *card <= MAX_ARRAY_CARD {
                    let c = *card as usize;
                    let mut v = Vec::with_capacity(c);
                    unsafe {
                        v.set_len(c);
                        bitset_to_array(bs.as_ptr() as *const u8, v.as_mut_ptr() as *mut u8);
                    }
                    *self = OwnedContainer::Array(v);
                }
                (found_lo, false)
            }
            OwnedContainer::Run(runs, card) => {
                let val = runs[0].0;
                if runs[0].1 == 0 {
                    runs.remove(0);
                } else {
                    runs[0].0 += 1;
                    runs[0].1 -= 1;
                }
                *card -= 1;
                (val, *card == 0)
            }
        }
    }

    pub fn to_non_run(&mut self) -> bool {
        if let OwnedContainer::Run(runs, card) = self {
            let card_val = *card;
            if card_val <= MAX_ARRAY_CARD {
                let mut v = Vec::with_capacity(card_val as usize);
                for &(s, lm1) in runs.iter() {
                    let end = s as u32 + lm1 as u32;
                    let mut x = s as u32;
                    while x <= end {
                        v.push(x as u16);
                        x += 1;
                    }
                }
                *self = OwnedContainer::Array(v);
            } else {
                let mut bs = alloc_zeroed_bitset();
                let dst = bs.as_mut_ptr() as *mut u8;
                for &(s, lm1) in runs.iter() {
                    bitset_set_range(dst, s as u32, s as u32 + lm1 as u32);
                }
                *self = OwnedContainer::Bitset(bs, card_val);
            }
            true
        } else {
            false
        }
    }

    #[inline(never)]
    fn finish_bitset_inplace(&mut self, new_card: u32) -> u32 {
        if new_card == 0 {
            return 0;
        }
        if new_card <= MAX_ARRAY_CARD {
            if let OwnedContainer::Bitset(bs, _) = self {
                *self = bitset_box_to_array(bs, new_card);
            }
        } else if let OwnedContainer::Bitset(_, card) = self {
            *card = new_card;
        }
        new_card
    }

    #[inline(never)]
    fn assign_runs_efficient(&mut self, runs: &[(u16, u16)], card: u32) {
        debug_assert!(card > 0);
        let run_bytes = 2 + 4 * (runs.len() as u32);
        if (card <= MAX_ARRAY_CARD && 2 * card < run_bytes)
            || (card > MAX_ARRAY_CARD && BITSET_BYTES as u32 <= run_bytes)
        {
            self.assign_runs_as_array_or_bitset(runs, card);
            return;
        }
        if let OwnedContainer::Run(existing, c) = self {
            existing.clear();
            existing.extend_from_slice(runs);
            *c = card;
        } else {
            let mut v = Vec::with_capacity(runs.len());
            v.extend_from_slice(runs);
            *self = OwnedContainer::Run(v, card);
        }
    }

    #[inline(never)]
    fn assign_runs_as_array_or_bitset(&mut self, runs: &[(u16, u16)], card: u32) {
        debug_assert!(card > 0);
        if card <= MAX_ARRAY_CARD {
            let mut v = Vec::with_capacity(card as usize);
            for &(start, len_m1) in runs {
                let end = start as u32 + len_m1 as u32;
                let mut x = start as u32;
                while x <= end {
                    v.push(x as u16);
                    x += 1;
                }
            }
            *self = OwnedContainer::Array(v);
        } else {
            let mut bs = alloc_zeroed_bitset();
            let dst = bs.as_mut_ptr() as *mut u8;
            for &(start, len_m1) in runs {
                bitset_set_range(dst, start as u32, start as u32 + len_m1 as u32);
            }
            *self = OwnedContainer::Bitset(bs, card);
        }
    }

    #[inline(never)]
    fn assign_from_scratch_bitset(&mut self, scratch_bs: *const u8, card: u32) {
        debug_assert!(card > 0);
        if card <= MAX_ARRAY_CARD {
            let len = card as usize;
            if let OwnedContainer::Array(v) = self {
                v.clear();
                v.reserve(len);
                unsafe {
                    bitset_to_array(scratch_bs, v.as_mut_ptr() as *mut u8);
                    v.set_len(len);
                }
            } else {
                let mut v = Vec::with_capacity(len);
                unsafe {
                    v.set_len(len);
                    bitset_to_array(scratch_bs, v.as_mut_ptr() as *mut u8);
                }
                *self = OwnedContainer::Array(v);
            }
        } else {
            *self = OwnedContainer::Bitset(alloc_bitset_from_bytes(scratch_bs), card);
        }
    }

    /// In-place difference `self \ b`, preserving exact CRoaring 4.5.0 container-type parity.
    /// Returns the new cardinality (`0` means caller must remove this container).
    #[inline(never)]
    pub fn andnot_in_place(&mut self, b: ContainerRef<'_>, scratch: &mut KernelScratch) -> u32 {
        match (self, b) {
            (me @ OwnedContainer::Bitset(_, _), ContainerRef::Bitset(bb, _)) => {
                let new_card = {
                    let OwnedContainer::Bitset(bs, _) = me else { unreachable!() };
                    let dst = bs.as_mut_ptr() as *mut u8;
                    bitset_andnot_simd(dst as *const u8, bb.as_ptr(), dst)
                };
                me.finish_bitset_inplace(new_card)
            }
            (me @ OwnedContainer::Bitset(_, _), ContainerRef::Array(ab)) => {
                let new_card = {
                    let OwnedContainer::Bitset(bs, card) = me else { unreachable!() };
                    let la = ab.len() >> 1;
                    let pa = ab.as_ptr();
                    let mut c = *card;
                    for i in 0..la {
                        let v = read_u16_le(pa, i) as usize;
                        let wi = v >> 6;
                        let mask = 1u64 << (v & 63);
                        let old = bs[wi];
                        c -= ((old & mask) != 0) as u32;
                        bs[wi] = old & !mask;
                    }
                    c
                };
                me.finish_bitset_inplace(new_card)
            }
            (me @ OwnedContainer::Bitset(_, _), ContainerRef::Run(rb, _)) => {
                let new_card = {
                    let OwnedContainer::Bitset(bs, card) = me else { unreachable!() };
                    let nr = rb.len() >> 2;
                    let pr = rb.as_ptr();
                    let dst = bs.as_mut_ptr() as *mut u8;
                    let mut c = *card;
                    for ir in 0..nr {
                        let (sr, er) = read_run_pair(pr, ir);
                        c -= bitset_clear_range_count_removed(dst, sr, er);
                    }
                    c
                };
                me.finish_bitset_inplace(new_card)
            }
            (OwnedContainer::Array(va), ContainerRef::Array(ab)) => {
                let aa = unsafe {
                    core::slice::from_raw_parts(va.as_ptr() as *const u8, va.len() * 2)
                };
                let new_card = array_andnot(aa, ab, scratch.arr.as_mut_ptr());
                if new_card > 0 && new_card as usize != va.len() {
                    array_vec_set_from_bytes(va, scratch.arr.as_ptr(), new_card);
                }
                new_card
            }
            (OwnedContainer::Array(va), ContainerRef::Bitset(bb, _)) => {
                let pb = bb.as_ptr();
                let mut w = 0usize;
                for r in 0..va.len() {
                    let v = va[r];
                    if (read_u64_le(pb, (v >> 6) as usize) & (1u64 << (v & 63))) == 0 {
                        va[w] = v;
                        w += 1;
                    }
                }
                va.truncate(w);
                w as u32
            }
            (OwnedContainer::Array(va), ContainerRef::Run(rb, _)) => {
                let aa = unsafe {
                    core::slice::from_raw_parts(va.as_ptr() as *const u8, va.len() * 2)
                };
                let new_card = array_andnot_run(aa, rb, scratch.arr.as_mut_ptr());
                if new_card > 0 && new_card as usize != va.len() {
                    array_vec_set_from_bytes(va, scratch.arr.as_ptr(), new_card);
                }
                new_card
            }
            (me @ OwnedContainer::Run(_, _), ContainerRef::Run(rb, _)) => {
                let new_card = {
                    let OwnedContainer::Run(ra_vec, _) = me else { unreachable!() };
                    let ra = unsafe {
                        core::slice::from_raw_parts(ra_vec.as_ptr() as *const u8, ra_vec.len() * 4)
                    };
                    run_andnot_run(ra, rb, &mut scratch.runs)
                };
                if new_card > 0 {
                    me.assign_runs_efficient(&scratch.runs, new_card);
                }
                new_card
            }
            (me @ OwnedContainer::Run(_, _), ContainerRef::Array(ab)) => {
                let (orig_ca, new_card) = {
                    let OwnedContainer::Run(ra_vec, ca) = me else { unreachable!() };
                    let ra = unsafe {
                        core::slice::from_raw_parts(ra_vec.as_ptr() as *const u8, ra_vec.len() * 4)
                    };
                    (*ca, run_andnot_array(ra, ab, &mut scratch.runs))
                };
                if new_card > 0 {
                    if orig_ca <= 32 {
                        me.assign_runs_efficient(&scratch.runs, new_card);
                    } else {
                        me.assign_runs_as_array_or_bitset(&scratch.runs, new_card);
                    }
                }
                new_card
            }
            (me @ OwnedContainer::Run(_, _), ContainerRef::Bitset(bb, _)) => {
                let new_card = {
                    let OwnedContainer::Run(ra_vec, _) = me else { unreachable!() };
                    let ra = unsafe {
                        core::slice::from_raw_parts(ra_vec.as_ptr() as *const u8, ra_vec.len() * 4)
                    };
                    run_andnot_bitset(ra, bb, scratch.arr.as_mut_ptr())
                };
                if new_card > 0 {
                    me.assign_from_scratch_bitset(scratch.arr.as_ptr(), new_card);
                }
                new_card
            }
        }
    }

    /// In-place intersection `self & b`, preserving exact CRoaring 4.5.0 container-type parity.
    /// Returns the new cardinality (`0` means caller must remove this container).
    #[inline(never)]
    pub fn and_in_place(&mut self, b: ContainerRef<'_>, scratch: &mut KernelScratch) -> u32 {
        match (self, b) {
            (me @ OwnedContainer::Bitset(_, _), ContainerRef::Bitset(bb, _)) => {
                let new_card = {
                    let OwnedContainer::Bitset(bs, _) = me else { unreachable!() };
                    let dst = bs.as_mut_ptr() as *mut u8;
                    bitset_and_simd(dst as *const u8, bb.as_ptr(), dst)
                };
                me.finish_bitset_inplace(new_card)
            }
            (me @ OwnedContainer::Bitset(_, _), ContainerRef::Array(ab)) => {
                let new_card = {
                    let OwnedContainer::Bitset(bs, _) = me else { unreachable!() };
                    let ba = unsafe {
                        core::slice::from_raw_parts(bs.as_ptr() as *const u8, BITSET_BYTES)
                    };
                    array_and_bitset(ab, ba, scratch.arr.as_mut_ptr())
                };
                if new_card > 0 {
                    *me = array_from_bytes(&scratch.arr[..(new_card as usize) * 2], new_card);
                }
                new_card
            }
            (me @ OwnedContainer::Bitset(_, _), ContainerRef::Run(rb, _)) => {
                let new_card = {
                    let OwnedContainer::Bitset(bs, card) = me else { unreachable!() };
                    let nr = rb.len() >> 2;
                    let pr = rb.as_ptr();
                    let dst = bs.as_mut_ptr() as *mut u8;
                    let mut c = *card;
                    let mut prev_end = 0u32;
                    for ir in 0..nr {
                        let (sr, er) = read_run_pair(pr, ir);
                        if sr > prev_end {
                            c -= bitset_clear_range_count_removed(dst, prev_end, sr - 1);
                        }
                        prev_end = er + 1;
                    }
                    if prev_end <= 65535 {
                        c -= bitset_clear_range_count_removed(dst, prev_end, 65535);
                    }
                    c
                };
                me.finish_bitset_inplace(new_card)
            }
            (OwnedContainer::Array(va), ContainerRef::Array(ab)) => {
                let aa = unsafe {
                    core::slice::from_raw_parts(va.as_ptr() as *const u8, va.len() * 2)
                };
                let new_card = array_and(aa, ab, scratch.arr.as_mut_ptr());
                if new_card > 0 && new_card as usize != va.len() {
                    array_vec_set_from_bytes(va, scratch.arr.as_ptr(), new_card);
                }
                new_card
            }
            (OwnedContainer::Array(va), ContainerRef::Bitset(bb, _)) => {
                let pb = bb.as_ptr();
                let mut w = 0usize;
                for r in 0..va.len() {
                    let v = va[r];
                    if (read_u64_le(pb, (v >> 6) as usize) & (1u64 << (v & 63))) != 0 {
                        va[w] = v;
                        w += 1;
                    }
                }
                va.truncate(w);
                w as u32
            }
            (OwnedContainer::Array(va), ContainerRef::Run(rb, _)) => {
                let aa = unsafe {
                    core::slice::from_raw_parts(va.as_ptr() as *const u8, va.len() * 2)
                };
                let new_card = array_and_run(aa, rb, scratch.arr.as_mut_ptr());
                if new_card > 0 && new_card as usize != va.len() {
                    array_vec_set_from_bytes(va, scratch.arr.as_ptr(), new_card);
                }
                new_card
            }
            (me @ OwnedContainer::Run(_, _), ContainerRef::Run(rb, _)) => {
                let new_card = {
                    let OwnedContainer::Run(ra_vec, _) = me else { unreachable!() };
                    let ra = unsafe {
                        core::slice::from_raw_parts(ra_vec.as_ptr() as *const u8, ra_vec.len() * 4)
                    };
                    run_and_run(ra, rb, &mut scratch.runs)
                };
                if new_card > 0 {
                    me.assign_runs_efficient(&scratch.runs, new_card);
                }
                new_card
            }
            (me @ OwnedContainer::Run(_, _), ContainerRef::Array(ab)) => {
                let new_card = {
                    let OwnedContainer::Run(ra_vec, _) = me else { unreachable!() };
                    let ra = unsafe {
                        core::slice::from_raw_parts(ra_vec.as_ptr() as *const u8, ra_vec.len() * 4)
                    };
                    array_and_run(ab, ra, scratch.arr.as_mut_ptr())
                };
                if new_card > 0 {
                    *me = array_from_bytes(&scratch.arr[..(new_card as usize) * 2], new_card);
                }
                new_card
            }
            (me @ OwnedContainer::Run(_, _), ContainerRef::Bitset(bb, _)) => {
                let new_card = {
                    let OwnedContainer::Run(ra_vec, _) = me else { unreachable!() };
                    let ra = unsafe {
                        core::slice::from_raw_parts(ra_vec.as_ptr() as *const u8, ra_vec.len() * 4)
                    };
                    bitset_and_run(bb, ra, scratch.arr.as_mut_ptr())
                };
                if new_card > 0 {
                    me.assign_from_scratch_bitset(scratch.arr.as_ptr(), new_card);
                }
                new_card
            }
        }
    }

    /// In-place union `self | b`, preserving exact CRoaring 4.5.0 container-type parity.
    /// Returns the new cardinality (always > 0).
    #[inline(never)]
    pub fn or_in_place(&mut self, b: ContainerRef<'_>, scratch: &mut KernelScratch) -> u32 {
        match (self, b) {
            (OwnedContainer::Bitset(bs, card), ContainerRef::Bitset(bb, _)) => {
                if *card == 65536 {
                    return 65536;
                }
                let dst = bs.as_mut_ptr() as *mut u8;
                let new_card = bitset_or_simd(dst as *const u8, bb.as_ptr(), dst);
                *card = new_card;
                new_card
            }
            (OwnedContainer::Bitset(bs, card), ContainerRef::Array(ab)) => {
                if *card == 65536 {
                    return 65536;
                }
                let la = ab.len() >> 1;
                let pa = ab.as_ptr();
                let mut c = *card;
                for i in 0..la {
                    let v = read_u16_le(pa, i) as usize;
                    let wi = v >> 6;
                    let mask = 1u64 << (v & 63);
                    let old = bs[wi];
                    c += ((old & mask) == 0) as u32;
                    bs[wi] = old | mask;
                }
                *card = c;
                c
            }
            (me @ OwnedContainer::Bitset(_, _), ContainerRef::Run(rb, _)) => {
                let new_card = {
                    let OwnedContainer::Bitset(bs, card) = me else { unreachable!() };
                    if *card == 65536 {
                        65536
                    } else {
                        let nr = rb.len() >> 2;
                        let pr = rb.as_ptr();
                        let dst = bs.as_mut_ptr() as *mut u8;
                        let mut c = *card;
                        for ir in 0..nr {
                            let (sr, er) = read_run_pair(pr, ir);
                            c += bitset_set_range_count_added(dst, sr, er);
                        }
                        c
                    }
                };
                if new_card == 65536 {
                    *me = OwnedContainer::Run(vec![(0, 65535)], 65536);
                } else {
                    let OwnedContainer::Bitset(_, card) = me else { unreachable!() };
                    *card = new_card;
                }
                new_card
            }
            (me @ OwnedContainer::Array(_), ContainerRef::Array(ab)) => {
                let la = {
                    let OwnedContainer::Array(va) = me else { unreachable!() };
                    va.len()
                };
                let lb = ab.len() >> 1;
                if la + lb > MAX_ARRAY_CARD as usize {
                    let card = {
                        let OwnedContainer::Array(va) = me else { unreachable!() };
                        let aa = unsafe {
                            core::slice::from_raw_parts(va.as_ptr() as *const u8, va.len() * 2)
                        };
                        arrays_or_into_bitset(aa, ab, scratch.arr.as_mut_ptr())
                    };
                    me.assign_from_scratch_bitset(scratch.arr.as_ptr(), card);
                    card
                } else {
                    let OwnedContainer::Array(va) = me else { unreachable!() };
                    let aa = unsafe {
                        core::slice::from_raw_parts(va.as_ptr() as *const u8, va.len() * 2)
                    };
                    let card = array_or_raw(aa, ab, scratch.arr2.as_mut_ptr());
                    if card as usize != va.len() {
                        array_vec_set_from_bytes(va, scratch.arr2.as_ptr(), card);
                    }
                    card
                }
            }
            (me @ OwnedContainer::Array(_), ContainerRef::Bitset(bb, cb)) => {
                let mut bs = alloc_bitset_from_bytes(bb.as_ptr());
                let mut c = cb;
                {
                    let OwnedContainer::Array(va) = me else { unreachable!() };
                    for &v in va.iter() {
                        let wi = (v >> 6) as usize;
                        let mask = 1u64 << (v & 63);
                        let old = bs[wi];
                        c += ((old & mask) == 0) as u32;
                        bs[wi] = old | mask;
                    }
                }
                *me = OwnedContainer::Bitset(bs, c);
                c
            }
            (me @ OwnedContainer::Array(_), ContainerRef::Run(rb, _)) => {
                let card = {
                    let OwnedContainer::Array(va) = me else { unreachable!() };
                    let aa = unsafe {
                        core::slice::from_raw_parts(va.as_ptr() as *const u8, va.len() * 2)
                    };
                    run_or_array(rb, aa, &mut scratch.runs)
                };
                if card == 65536 {
                    *me = OwnedContainer::Run(vec![(0, 65535)], 65536);
                } else {
                    me.assign_runs_efficient(&scratch.runs, card);
                }
                card
            }
            (me @ OwnedContainer::Run(_, _), ContainerRef::Run(rb, _)) => {
                let card = {
                    let OwnedContainer::Run(ra_vec, ca) = me else { unreachable!() };
                    if *ca == 65536 {
                        return 65536;
                    }
                    let ra = unsafe {
                        core::slice::from_raw_parts(ra_vec.as_ptr() as *const u8, ra_vec.len() * 4)
                    };
                    run_or_run(ra, rb, &mut scratch.runs)
                };
                if card == 65536 {
                    let OwnedContainer::Run(ra_vec, ca) = me else { unreachable!() };
                    ra_vec.clear();
                    ra_vec.push((0, 65535));
                    *ca = 65536;
                } else {
                    me.assign_runs_efficient(&scratch.runs, card);
                }
                card
            }
            (me @ OwnedContainer::Run(_, _), ContainerRef::Array(ab)) => {
                let card = {
                    let OwnedContainer::Run(ra_vec, ca) = me else { unreachable!() };
                    if *ca == 65536 {
                        return 65536;
                    }
                    let ra = unsafe {
                        core::slice::from_raw_parts(ra_vec.as_ptr() as *const u8, ra_vec.len() * 4)
                    };
                    run_or_array(ra, ab, &mut scratch.runs)
                };
                if card == 65536 {
                    let OwnedContainer::Run(ra_vec, ca) = me else { unreachable!() };
                    ra_vec.clear();
                    ra_vec.push((0, 65535));
                    *ca = 65536;
                } else {
                    me.assign_runs_efficient(&scratch.runs, card);
                }
                card
            }
            (me @ OwnedContainer::Run(_, _), ContainerRef::Bitset(bb, cb)) => {
                {
                    let OwnedContainer::Run(ra_vec, ca) = me else { unreachable!() };
                    if *ca == 65536 {
                        return 65536;
                    }
                    if cb == 65536 {
                        ra_vec.clear();
                        ra_vec.push((0, 65535));
                        *ca = 65536;
                        return 65536;
                    }
                }
                let mut bs = alloc_bitset_from_bytes(bb.as_ptr());
                let dst = bs.as_mut_ptr() as *mut u8;
                let mut c = cb;
                {
                    let OwnedContainer::Run(ra_vec, _) = me else { unreachable!() };
                    for &(s, lm1) in ra_vec.iter() {
                        c += bitset_set_range_count_added(dst, s as u32, s as u32 + lm1 as u32);
                    }
                }
                if c == 65536 {
                    let OwnedContainer::Run(ra_vec, ca) = me else { unreachable!() };
                    ra_vec.clear();
                    ra_vec.push((0, 65535));
                    *ca = 65536;
                } else {
                    *me = OwnedContainer::Bitset(bs, c);
                }
                c
            }
        }
    }

    /// In-place symmetric difference `self ^ b`, preserving exact CRoaring 4.5.0 container-type parity.
    /// Returns the new cardinality (`0` means caller must remove this container).
    #[inline(never)]
    pub fn xor_in_place(&mut self, b: ContainerRef<'_>, scratch: &mut KernelScratch) -> u32 {
        match (self, b) {
            (me @ OwnedContainer::Bitset(_, _), ContainerRef::Bitset(bb, _)) => {
                let new_card = {
                    let OwnedContainer::Bitset(bs, _) = me else { unreachable!() };
                    let dst = bs.as_mut_ptr() as *mut u8;
                    bitset_xor_simd(dst as *const u8, bb.as_ptr(), dst)
                };
                me.finish_bitset_inplace(new_card)
            }
            (me @ OwnedContainer::Bitset(_, _), ContainerRef::Array(ab)) => {
                let new_card = {
                    let OwnedContainer::Bitset(bs, card) = me else { unreachable!() };
                    let la = ab.len() >> 1;
                    let pa = ab.as_ptr();
                    let mut c = *card as i32;
                    for i in 0..la {
                        let v = read_u16_le(pa, i) as usize;
                        let wi = v >> 6;
                        let mask = 1u64 << (v & 63);
                        let old = bs[wi];
                        c += if (old & mask) == 0 { 1 } else { -1 };
                        bs[wi] = old ^ mask;
                    }
                    c as u32
                };
                me.finish_bitset_inplace(new_card)
            }
            (me @ OwnedContainer::Bitset(_, _), ContainerRef::Run(rb, _)) => {
                let new_card = {
                    let OwnedContainer::Bitset(bs, card) = me else { unreachable!() };
                    let nr = rb.len() >> 2;
                    let pr = rb.as_ptr();
                    let dst = bs.as_mut_ptr() as *mut u8;
                    let mut c = *card as i32;
                    for ir in 0..nr {
                        let (sr, er) = read_run_pair(pr, ir);
                        c += bitset_flip_range_delta(dst, sr, er);
                    }
                    c as u32
                };
                me.finish_bitset_inplace(new_card)
            }
            (me @ OwnedContainer::Array(_), ContainerRef::Array(ab)) => {
                let new_card = {
                    let OwnedContainer::Array(va) = me else { unreachable!() };
                    let aa = unsafe {
                        core::slice::from_raw_parts(va.as_ptr() as *const u8, va.len() * 2)
                    };
                    array_xor_raw(aa, ab, scratch.arr2.as_mut_ptr())
                };
                if new_card == 0 {
                    return 0;
                }
                if new_card <= MAX_ARRAY_CARD {
                    let OwnedContainer::Array(va) = me else { unreachable!() };
                    array_vec_set_from_bytes(va, scratch.arr2.as_ptr(), new_card);
                } else {
                    let mut bs = alloc_zeroed_bitset();
                    array_to_bitset(
                        scratch.arr2.as_ptr(),
                        new_card as usize,
                        bs.as_mut_ptr() as *mut u8,
                    );
                    *me = OwnedContainer::Bitset(bs, new_card);
                }
                new_card
            }
            (me @ OwnedContainer::Array(_), ContainerRef::Bitset(bb, cb)) => {
                let new_card = {
                    let OwnedContainer::Array(va) = me else { unreachable!() };
                    let aa = unsafe {
                        core::slice::from_raw_parts(va.as_ptr() as *const u8, va.len() * 2)
                    };
                    bitset_xor_array(bb, cb, aa, scratch.arr.as_mut_ptr())
                };
                if new_card > 0 {
                    me.assign_from_scratch_bitset(scratch.arr.as_ptr(), new_card);
                }
                new_card
            }
            (me @ OwnedContainer::Array(_), ContainerRef::Run(rb, _)) => {
                let (la, new_card) = {
                    let OwnedContainer::Array(va) = me else { unreachable!() };
                    let aa = unsafe {
                        core::slice::from_raw_parts(va.as_ptr() as *const u8, va.len() * 2)
                    };
                    (va.len(), run_xor_array(rb, aa, &mut scratch.runs))
                };
                if new_card > 0 {
                    if la < 32 {
                        me.assign_runs_efficient(&scratch.runs, new_card);
                    } else {
                        me.assign_runs_as_array_or_bitset(&scratch.runs, new_card);
                    }
                }
                new_card
            }
            (me @ OwnedContainer::Run(_, _), ContainerRef::Run(rb, _)) => {
                let new_card = {
                    let OwnedContainer::Run(ra_vec, _) = me else { unreachable!() };
                    let ra = unsafe {
                        core::slice::from_raw_parts(ra_vec.as_ptr() as *const u8, ra_vec.len() * 4)
                    };
                    run_xor_run(ra, rb, &mut scratch.runs)
                };
                if new_card > 0 {
                    me.assign_runs_efficient(&scratch.runs, new_card);
                }
                new_card
            }
            (me @ OwnedContainer::Run(_, _), ContainerRef::Array(ab)) => {
                let lb = ab.len() >> 1;
                let new_card = {
                    let OwnedContainer::Run(ra_vec, _) = me else { unreachable!() };
                    let ra = unsafe {
                        core::slice::from_raw_parts(ra_vec.as_ptr() as *const u8, ra_vec.len() * 4)
                    };
                    run_xor_array(ra, ab, &mut scratch.runs)
                };
                if new_card > 0 {
                    if lb < 32 {
                        me.assign_runs_efficient(&scratch.runs, new_card);
                    } else {
                        me.assign_runs_as_array_or_bitset(&scratch.runs, new_card);
                    }
                }
                new_card
            }
            (me @ OwnedContainer::Run(_, _), ContainerRef::Bitset(bb, cb)) => {
                let new_card = {
                    let OwnedContainer::Run(ra_vec, _) = me else { unreachable!() };
                    let ra = unsafe {
                        core::slice::from_raw_parts(ra_vec.as_ptr() as *const u8, ra_vec.len() * 4)
                    };
                    bitset_xor_run(bb, cb, ra, scratch.arr.as_mut_ptr())
                };
                if new_card > 0 {
                    me.assign_from_scratch_bitset(scratch.arr.as_ptr(), new_card);
                }
                new_card
            }
        }
    }
}

pub struct OwnedBitmap {
    pub keys: Vec<u16>,
    pub containers: Vec<OwnedContainer>,
    pub total_card: u64,
    /// Incrementally maintained heap byte count (O(1) reads/updates!).
    pub tracked_bytes: usize,
}

impl OwnedBitmap {
    pub fn new() -> Self {
        Self {
            keys: Vec::new(),
            containers: Vec::new(),
            total_card: 0,
            tracked_bytes: 0,
        }
    }

    pub fn with_capacity(cap: usize) -> Self {
        let keys = Vec::with_capacity(cap);
        let containers = Vec::with_capacity(cap);
        let tracked_bytes = keys.capacity() * 2
            + containers.capacity() * core::mem::size_of::<OwnedContainer>();
        Self {
            keys,
            containers,
            total_card: 0,
            tracked_bytes,
        }
    }

    #[inline(always)]
    fn vec_overhead_bytes(&self) -> usize {
        self.keys.capacity() * 2
            + self.containers.capacity() * core::mem::size_of::<OwnedContainer>()
    }

    pub fn compute_heap_bytes(&self) -> usize {
        let mut total = self.vec_overhead_bytes();
        for c in &self.containers {
            total += c.heap_bytes();
        }
        total
    }

    #[inline]
    pub fn recompute_tracked_bytes(&mut self) {
        self.tracked_bytes = self.compute_heap_bytes();
    }

    pub fn clone_bitmap(&self) -> Self {
        let mut keys = Vec::with_capacity(self.keys.len());
        keys.extend_from_slice(&self.keys);
        let mut containers = Vec::with_capacity(self.containers.len());
        let mut tracked = keys.capacity() * 2
            + containers.capacity() * core::mem::size_of::<OwnedContainer>();
        for c in &self.containers {
            let cloned = OwnedContainer::clone_from_ref(c.as_ref());
            tracked += cloned.heap_bytes();
            containers.push(cloned);
        }
        Self {
            keys,
            containers,
            total_card: self.total_card,
            tracked_bytes: tracked,
        }
    }

    pub fn from_portable(bytes: &[u8]) -> Option<Self> {
        let (total_card, _) = PortableView::validate(bytes)?;
        let view = PortableView::parse_unchecked(bytes)?;
        let nc = view.num_containers();
        let mut bm = Self::with_capacity(nc);
        let mut tracked = bm.tracked_bytes;
        for i in 0..nc {
            bm.keys.push(view.key_at(i));
            let owned = OwnedContainer::clone_from_ref(view.container_at(i));
            tracked += owned.heap_bytes();
            bm.containers.push(owned);
        }
        bm.total_card = total_card;
        bm.tracked_bytes = tracked;
        Some(bm)
    }

    pub fn from_portable_unchecked(bytes: &[u8]) -> Option<Self> {
        let view = PortableView::parse_unchecked(bytes)?;
        let nc = view.num_containers();
        let mut bm = Self::with_capacity(nc);
        let mut total = 0u64;
        let mut tracked = bm.tracked_bytes;
        for i in 0..nc {
            bm.keys.push(view.key_at(i));
            let c = view.container_at(i);
            total += c.cardinality() as u64;
            let owned = OwnedContainer::clone_from_ref(c);
            tracked += owned.heap_bytes();
            bm.containers.push(owned);
        }
        bm.total_card = total;
        bm.tracked_bytes = tracked;
        Some(bm)
    }

    pub fn to_portable(&self, out: &mut Vec<u8>, headers: &mut Vec<HeaderEntry>) -> (usize, usize) {
        let mut writer = PortableWriter::new(out, headers, self.keys.len());
        for i in 0..self.keys.len() {
            writer.emit_copy(self.keys[i], self.containers[i].as_ref());
        }
        writer.finish()
    }

    /// O(1) incremental `tracked_bytes` update.
    pub fn add(&mut self, val: u32) -> bool {
        let hi = (val >> 16) as u16;
        let lo = (val & 0xFFFF) as u16;
        match self.keys.binary_search(&hi) {
            Ok(idx) => {
                let old_c = self.containers[idx].heap_bytes();
                let added = self.containers[idx].add_lo(lo);
                if added {
                    let new_c = self.containers[idx].heap_bytes();
                    self.tracked_bytes = self.tracked_bytes - old_c + new_c;
                    self.total_card += 1;
                }
                added
            }
            Err(idx) => {
                let old_ov = self.vec_overhead_bytes();
                let mut v = Vec::with_capacity(4);
                v.push(lo);
                let c = OwnedContainer::Array(v);
                let c_bytes = c.heap_bytes();
                self.keys.insert(idx, hi);
                self.containers.insert(idx, c);
                let new_ov = self.vec_overhead_bytes();
                self.tracked_bytes = self.tracked_bytes - old_ov + new_ov + c_bytes;
                self.total_card += 1;
                true
            }
        }
    }

    /// O(1) incremental `tracked_bytes` update.
    pub fn remove(&mut self, val: u32) -> bool {
        let hi = (val >> 16) as u16;
        let lo = (val & 0xFFFF) as u16;
        match self.keys.binary_search(&hi) {
            Ok(idx) => {
                let old_c = self.containers[idx].heap_bytes();
                let (removed, is_empty) = self.containers[idx].remove_lo(lo);
                if !removed {
                    return false;
                }
                self.total_card -= 1;
                if is_empty {
                    let old_ov = self.vec_overhead_bytes();
                    self.keys.remove(idx);
                    self.containers.remove(idx);
                    let new_ov = self.vec_overhead_bytes();
                    self.tracked_bytes = self.tracked_bytes - old_ov - old_c + new_ov;
                } else {
                    let new_c = self.containers[idx].heap_bytes();
                    self.tracked_bytes = self.tracked_bytes - old_c + new_c;
                }
                true
            }
            Err(_) => false,
        }
    }

    pub fn clear(&mut self) -> bool {
        let was_non_empty = !self.keys.is_empty();
        self.keys.clear();
        self.keys.shrink_to_fit();
        self.containers.clear();
        self.containers.shrink_to_fit();
        self.total_card = 0;
        self.tracked_bytes = self.vec_overhead_bytes();
        was_non_empty
    }

    pub fn pop(&mut self) -> f64 {
        if self.keys.is_empty() {
            return -1.0;
        }
        let last_idx = self.keys.len() - 1;
        let hi = (self.keys[last_idx] as u32) << 16;
        let old_c = self.containers[last_idx].heap_bytes();
        let (lo, is_empty) = self.containers[last_idx].pop_max();
        self.total_card -= 1;
        if is_empty {
            let old_ov = self.vec_overhead_bytes();
            self.keys.pop();
            self.containers.pop();
            let new_ov = self.vec_overhead_bytes();
            self.tracked_bytes = self.tracked_bytes - old_ov - old_c + new_ov;
        } else {
            let new_c = self.containers[last_idx].heap_bytes();
            self.tracked_bytes = self.tracked_bytes - old_c + new_c;
        }
        (hi | (lo as u32)) as f64
    }

    pub fn shift(&mut self) -> f64 {
        if self.keys.is_empty() {
            return -1.0;
        }
        let hi = (self.keys[0] as u32) << 16;
        let old_c = self.containers[0].heap_bytes();
        let (lo, is_empty) = self.containers[0].shift_min();
        self.total_card -= 1;
        if is_empty {
            let old_ov = self.vec_overhead_bytes();
            self.keys.remove(0);
            self.containers.remove(0);
            let new_ov = self.vec_overhead_bytes();
            self.tracked_bytes = self.tracked_bytes - old_ov - old_c + new_ov;
        } else {
            let new_c = self.containers[0].heap_bytes();
            self.tracked_bytes = self.tracked_bytes - old_c + new_c;
        }
        (hi | (lo as u32)) as f64
    }

    fn add_range_to_existing(
        hi: u16,
        existing: ContainerRef<'_>,
        lo_s: u16,
        lo_e: u16,
        sink: &mut OwnedBitmapSink,
        scratch: &mut KernelScratch,
    ) {
        if lo_s == 0 && lo_e == 65535 {
            sink.emit_run_pairs(hi, &[(0, 65535)], 65536);
            return;
        }
        let pair = [(lo_s, lo_e - lo_s)];
        let pair_bytes = unsafe { core::slice::from_raw_parts(pair.as_ptr() as *const u8, 4) };
        match existing {
            ContainerRef::Array(aa) => {
                let card = run_or_array(pair_bytes, aa, &mut scratch.runs);
                if card == 65536 {
                    sink.emit_run_pairs(hi, &[(0, 65535)], 65536);
                } else {
                    sink.emit_run_as_array_or_bitset(hi, &scratch.runs, card, &mut scratch.arr);
                }
            }
            ContainerRef::Bitset(ba, ca) => {
                let dst = sink.reserve_bitset_mut();
                let card = bitset_or_run(ba, ca, pair_bytes, dst);
                if card == 65536 {
                    sink.commit_bitset(hi, 0, &mut scratch.arr);
                    sink.emit_run_pairs(hi, &[(0, 65535)], 65536);
                } else {
                    sink.commit_bitset(hi, card, &mut scratch.arr);
                }
            }
            ContainerRef::Run(ra, _) => {
                let card = run_or_run(ra, pair_bytes, &mut scratch.runs);
                if card == 65536 {
                    sink.emit_run_pairs(hi, &[(0, 65535)], 65536);
                } else {
                    sink.emit_run_pairs(hi, &scratch.runs, card);
                }
            }
        }
    }

    fn flip_range_on_existing(
        hi: u16,
        existing: ContainerRef<'_>,
        lo_s: u16,
        lo_e: u16,
        sink: &mut OwnedBitmapSink,
        scratch: &mut KernelScratch,
    ) {
        let pair = [(lo_s, lo_e - lo_s)];
        let pair_bytes = unsafe { core::slice::from_raw_parts(pair.as_ptr() as *const u8, 4) };
        match existing {
            ContainerRef::Array(aa) => {
                let card = run_xor_array(pair_bytes, aa, &mut scratch.runs);
                if card > 0 {
                    sink.emit_run_as_array_or_bitset(hi, &scratch.runs, card, &mut scratch.arr);
                }
            }
            ContainerRef::Bitset(ba, ca) => {
                let dst = sink.reserve_bitset_mut();
                let card = bitset_xor_run(ba, ca, pair_bytes, dst);
                sink.commit_bitset(hi, card, &mut scratch.arr);
            }
            ContainerRef::Run(ra, _) => {
                let card = run_xor_run(ra, pair_bytes, &mut scratch.runs);
                if card > 0 {
                    sink.emit_run_pairs(hi, &scratch.runs, card);
                }
            }
        }
    }

    pub fn add_range(&mut self, start: u64, end: u64, scratch: &mut KernelScratch) {
        if start >= end || start >= (1u64 << 32) {
            return;
        }
        let end = end.min(1u64 << 32);
        let last = end - 1;
        let first_hi = (start >> 16) as u32;
        let last_hi = (last >> 16) as u32;

        // Fast path: single container already present or easy? Use general O(N) merge for multi-container,
        // and fast in-place path when range falls in a single existing container!
        if first_hi == last_hi {
            let hi = first_hi as u16;
            let lo_s = (start & 0xFFFF) as u16;
            let lo_e = (last & 0xFFFF) as u16;
            let range_card = (lo_e as u32) - (lo_s as u32) + 1;
            match self.keys.binary_search(&hi) {
                Ok(idx) => {
                    let old_c = self.containers[idx].heap_bytes();
                    let old_card = self.containers[idx].cardinality() as u64;
                    if lo_s == 0 && lo_e == 65535 {
                        self.containers[idx] = OwnedContainer::Run(vec![(0, 65535)], 65536);
                    } else {
                        let mut sink = OwnedBitmapSink::with_capacity(1);
                        Self::add_range_to_existing(hi, self.containers[idx].as_ref(), lo_s, lo_e, &mut sink, scratch);
                        let res = sink.finish();
                        self.containers[idx] = res.containers.into_iter().next().unwrap();
                    }
                    let new_c = self.containers[idx].heap_bytes();
                    let new_card = self.containers[idx].cardinality() as u64;
                    self.tracked_bytes = self.tracked_bytes - old_c + new_c;
                    self.total_card = self.total_card - old_card + new_card;
                }
                Err(idx) => {
                    let old_ov = self.vec_overhead_bytes();
                    let new_cont = if lo_s == lo_e {
                        OwnedContainer::Array(vec![lo_s])
                    } else {
                        OwnedContainer::Run(vec![(lo_s, lo_e - lo_s)], range_card)
                    };
                    let c_bytes = new_cont.heap_bytes();
                    self.keys.insert(idx, hi);
                    self.containers.insert(idx, new_cont);
                    let new_ov = self.vec_overhead_bytes();
                    self.tracked_bytes = self.tracked_bytes - old_ov + new_ov + c_bytes;
                    self.total_card += range_card as u64;
                }
            }
            return;
        }

        // Multi-container O(N) merge
        let range_containers = (last_hi - first_hi + 1) as usize;
        let mut sink = OwnedBitmapSink::with_capacity(self.keys.len() + range_containers);
        let mut i = 0usize;
        let nc = self.keys.len();
        let mut hi = first_hi;

        while i < nc && (self.keys[i] as u32) < first_hi {
            sink.emit_copy(self.keys[i], self.containers[i].as_ref());
            i += 1;
        }

        while hi <= last_hi {
            let lo_s = if hi == first_hi { (start & 0xFFFF) as u16 } else { 0 };
            let lo_e = if hi == last_hi { (last & 0xFFFF) as u16 } else { 65535 };
            let range_card = (lo_e as u32) - (lo_s as u32) + 1;
            let hi_u16 = hi as u16;

            if i < nc && self.keys[i] == hi_u16 {
                Self::add_range_to_existing(hi_u16, self.containers[i].as_ref(), lo_s, lo_e, &mut sink, scratch);
                i += 1;
            } else if lo_s == lo_e {
                write_u16_le(scratch.arr.as_mut_ptr(), 0, lo_s);
                sink.emit_array_bytes(hi_u16, &scratch.arr[..2], 1);
            } else {
                sink.emit_run_pairs(hi_u16, &[(lo_s, lo_e - lo_s)], range_card);
            }
            hi += 1;
        }

        while i < nc {
            sink.emit_copy(self.keys[i], self.containers[i].as_ref());
            i += 1;
        }

        let mut res = sink.finish();
        res.recompute_tracked_bytes();
        *self = res;
    }

    pub fn remove_range(&mut self, start: u64, end: u64, scratch: &mut KernelScratch) {
        if self.keys.is_empty() || start >= end || start >= (1u64 << 32) {
            return;
        }
        let end = end.min(1u64 << 32);
        let last = end - 1;
        let first_hi = (start >> 16) as u32;
        let last_hi = (last >> 16) as u32;

        let start_idx = self.lower_bound_key(first_hi as u16);
        if start_idx >= self.keys.len() || (self.keys[start_idx] as u32) > last_hi {
            return;
        }

        let mut sink = OwnedBitmapSink::with_capacity(self.keys.len());
        let nc = self.keys.len();
        for i in 0..nc {
            let k = self.keys[i] as u32;
            if k < first_hi || k > last_hi {
                sink.emit_copy(self.keys[i], self.containers[i].as_ref());
                continue;
            }
            let lo_s = if k == first_hi { (start & 0xFFFF) as u16 } else { 0 };
            let lo_e = if k == last_hi { (last & 0xFFFF) as u16 } else { 65535 };
            if lo_s == 0 && lo_e == 65535 {
                // Entire container removed
                continue;
            }
            let pair = [(lo_s, lo_e - lo_s)];
            let run_ref = ContainerRef::Run(
                unsafe { core::slice::from_raw_parts(pair.as_ptr() as *const u8, 4) },
                (lo_e as u32) - (lo_s as u32) + 1,
            );
            op_container_andnot(self.keys[i], self.containers[i].as_ref(), run_ref, &mut sink, scratch);
        }

        let mut res = sink.finish();
        res.recompute_tracked_bytes();
        *self = res;
    }

    pub fn flip_range(&mut self, start: u64, end: u64, scratch: &mut KernelScratch) {
        if start >= end || start >= (1u64 << 32) {
            return;
        }
        let end = end.min(1u64 << 32);
        let last = end - 1;
        let first_hi = (start >> 16) as u32;
        let last_hi = (last >> 16) as u32;

        let range_containers = (last_hi - first_hi + 1) as usize;
        let mut sink = OwnedBitmapSink::with_capacity(self.keys.len() + range_containers);
        let mut i = 0usize;
        let nc = self.keys.len();
        let mut hi = first_hi;

        while i < nc && (self.keys[i] as u32) < first_hi {
            sink.emit_copy(self.keys[i], self.containers[i].as_ref());
            i += 1;
        }

        while hi <= last_hi {
            let lo_s = if hi == first_hi { (start & 0xFFFF) as u16 } else { 0 };
            let lo_e = if hi == last_hi { (last & 0xFFFF) as u16 } else { 65535 };
            let range_card = (lo_e as u32) - (lo_s as u32) + 1;
            let hi_u16 = hi as u16;

            if i < nc && self.keys[i] == hi_u16 {
                Self::flip_range_on_existing(hi_u16, self.containers[i].as_ref(), lo_s, lo_e, &mut sink, scratch);
                i += 1;
            } else if lo_s == lo_e {
                write_u16_le(scratch.arr.as_mut_ptr(), 0, lo_s);
                sink.emit_array_bytes(hi_u16, &scratch.arr[..2], 1);
            } else {
                sink.emit_run_pairs(hi_u16, &[(lo_s, lo_e - lo_s)], range_card);
            }
            hi += 1;
        }

        while i < nc {
            sink.emit_copy(self.keys[i], self.containers[i].as_ref());
            i += 1;
        }

        let mut res = sink.finish();
        res.recompute_tracked_bytes();
        *self = res;
    }

    pub fn run_optimize(&mut self, scratch: &mut KernelScratch) -> bool {
        let mut has_run = false;
        for c in &mut self.containers {
            match c {
                OwnedContainer::Array(v) => {
                    let card = v.len() as u32;
                    let bytes = unsafe {
                        core::slice::from_raw_parts(v.as_ptr() as *const u8, v.len() * 2)
                    };
                    let n_runs = count_runs_array(bytes);
                    if 2 + 4 * n_runs < 2 * card {
                        array_to_runs(bytes, &mut scratch.runs);
                        *c = OwnedContainer::Run(scratch.runs.clone(), card);
                        has_run = true;
                    }
                }
                OwnedContainer::Bitset(bs, card) => {
                    let card_val = *card;
                    let bytes = unsafe {
                        core::slice::from_raw_parts(bs.as_ptr() as *const u8, BITSET_BYTES)
                    };
                    let n_runs = count_runs_bitset(bytes);
                    if 2 + 4 * n_runs < BITSET_BYTES as u32 {
                        bitset_to_runs(bytes, &mut scratch.runs);
                        *c = OwnedContainer::Run(scratch.runs.clone(), card_val);
                        has_run = true;
                    }
                }
                OwnedContainer::Run(runs, card) => {
                    let card_val = *card;
                    let n_runs = runs.len() as u32;
                    let run_bytes = 2 + 4 * n_runs;
                    let best_non_run = if card_val <= MAX_ARRAY_CARD {
                        2 * card_val
                    } else {
                        BITSET_BYTES as u32
                    };
                    if run_bytes > best_non_run {
                        c.to_non_run();
                    } else {
                        has_run = true;
                    }
                }
            }
        }
        self.recompute_tracked_bytes();
        has_run
    }

    pub fn remove_run_compression(&mut self) -> bool {
        let mut converted = false;
        for c in &mut self.containers {
            if c.to_non_run() {
                converted = true;
            }
        }
        if converted {
            self.recompute_tracked_bytes();
        }
        converted
    }

    pub fn shrink_to_fit(&mut self) -> u32 {
        let old = self.tracked_bytes;
        self.keys.shrink_to_fit();
        self.containers.shrink_to_fit();
        for c in &mut self.containers {
            c.shrink_to_fit();
        }
        self.recompute_tracked_bytes();
        old.saturating_sub(self.tracked_bytes) as u32
    }

    #[inline]
    fn compact_empty_containers(&mut self) {
        let mut w = 0usize;
        let len = self.keys.len();
        for r in 0..len {
            if self.containers[r].cardinality() != 0 {
                if w != r {
                    self.keys[w] = self.keys[r];
                    self.containers.swap(w, r);
                }
                w += 1;
            }
        }
        self.keys.truncate(w);
        self.containers.truncate(w);
    }

    fn clone_from_view(&mut self, b: &dyn BitmapView) {
        let nb = b.num_containers();
        self.keys.clear();
        self.containers.clear();
        self.keys.reserve(nb);
        self.containers.reserve(nb);
        let mut total = 0u64;
        for i in 0..nb {
            self.keys.push(b.key_at(i));
            let c = b.container_at(i);
            total += c.cardinality() as u64;
            self.containers.push(OwnedContainer::clone_from_ref(c));
        }
        self.total_card = total;
        self.recompute_tracked_bytes();
    }

    /// Strict in-place difference `self \ b` with zero cloning of untouched containers.
    /// Uses binary search (`O(nb log na)`) when `nb * 8 < na`, otherwise linear two-pointer scan.
    #[inline(never)]
    pub fn andnot_in_place(&mut self, b: &dyn BitmapView, scratch: &mut KernelScratch) {
        let na = self.keys.len();
        let nb = b.num_containers();
        if na == 0 || nb == 0 {
            return;
        }
        let mut any_empty = false;
        if nb * 8 < na {
            let mut lo = 0usize;
            for ib in 0..nb {
                if lo >= na {
                    break;
                }
                let kb = b.key_at(ib);
                match self.keys[lo..].binary_search(&kb) {
                    Ok(rel) => {
                        let ia = lo + rel;
                        let old_card = self.containers[ia].cardinality() as u64;
                        let old_bytes = self.containers[ia].heap_bytes();
                        let new_card =
                            self.containers[ia].andnot_in_place(b.container_at(ib), scratch);
                        if new_card == 0 {
                            self.total_card -= old_card;
                            self.containers[ia] = OwnedContainer::Array(Vec::new());
                            self.tracked_bytes -= old_bytes;
                            any_empty = true;
                        } else {
                            let new_bytes = self.containers[ia].heap_bytes();
                            self.total_card = self.total_card - old_card + (new_card as u64);
                            self.tracked_bytes = self.tracked_bytes - old_bytes + new_bytes;
                        }
                        lo = ia + 1;
                    }
                    Err(rel) => {
                        lo += rel;
                    }
                }
            }
        } else {
            let mut ia = 0usize;
            let mut ib = 0usize;
            while ia < na && ib < nb {
                let ka = self.keys[ia];
                let kb = b.key_at(ib);
                if ka < kb {
                    ia += 1;
                } else if kb < ka {
                    ib += 1;
                } else {
                    let old_card = self.containers[ia].cardinality() as u64;
                    let old_bytes = self.containers[ia].heap_bytes();
                    let new_card =
                        self.containers[ia].andnot_in_place(b.container_at(ib), scratch);
                    if new_card == 0 {
                        self.total_card -= old_card;
                        self.containers[ia] = OwnedContainer::Array(Vec::new());
                        self.tracked_bytes -= old_bytes;
                        any_empty = true;
                    } else {
                        let new_bytes = self.containers[ia].heap_bytes();
                        self.total_card = self.total_card - old_card + (new_card as u64);
                        self.tracked_bytes = self.tracked_bytes - old_bytes + new_bytes;
                    }
                    ia += 1;
                    ib += 1;
                }
            }
        }
        if any_empty {
            self.compact_empty_containers();
        }
        debug_assert_eq!(self.tracked_bytes, self.compute_heap_bytes());
    }

    /// Strict in-place intersection `self & b` with zero cloning of surviving containers.
    #[inline(never)]
    pub fn and_in_place(&mut self, b: &dyn BitmapView, scratch: &mut KernelScratch) {
        let na = self.keys.len();
        let nb = b.num_containers();
        if na == 0 {
            return;
        }
        if nb == 0 {
            self.clear();
            return;
        }
        let mut w = 0usize;
        let mut new_total = 0u64;
        if nb * 8 < na {
            let mut lo = 0usize;
            for ib in 0..nb {
                if lo >= na {
                    break;
                }
                let kb = b.key_at(ib);
                match self.keys[lo..].binary_search(&kb) {
                    Ok(rel) => {
                        let ia = lo + rel;
                        let new_card =
                            self.containers[ia].and_in_place(b.container_at(ib), scratch);
                        if new_card > 0 {
                            if w != ia {
                                self.keys[w] = kb;
                                self.containers.swap(w, ia);
                            }
                            w += 1;
                            new_total += new_card as u64;
                        }
                        lo = ia + 1;
                    }
                    Err(rel) => {
                        lo += rel;
                    }
                }
            }
        } else {
            let mut ia = 0usize;
            let mut ib = 0usize;
            while ia < na && ib < nb {
                let ka = self.keys[ia];
                let kb = b.key_at(ib);
                if ka < kb {
                    ia += 1;
                } else if kb < ka {
                    ib += 1;
                } else {
                    let new_card = self.containers[ia].and_in_place(b.container_at(ib), scratch);
                    if new_card > 0 {
                        if w != ia {
                            self.keys[w] = ka;
                            self.containers.swap(w, ia);
                        }
                        w += 1;
                        new_total += new_card as u64;
                    }
                    ia += 1;
                    ib += 1;
                }
            }
        }
        self.keys.truncate(w);
        self.containers.truncate(w);
        self.total_card = new_total;
        self.recompute_tracked_bytes();
        debug_assert_eq!(self.tracked_bytes, self.compute_heap_bytes());
    }

    /// Shared in-place union (`is_xor = false`) / symmetric difference (`is_xor = true`)
    /// with zero cloning of untouched containers.
    #[inline(never)]
    fn or_or_xor_in_place(&mut self, b: &dyn BitmapView, is_xor: bool, scratch: &mut KernelScratch) {
        let na = self.keys.len();
        let nb = b.num_containers();
        if nb == 0 {
            return;
        }
        if na == 0 {
            self.clone_from_view(b);
            return;
        }
        if nb * 8 < na {
            let mut lo = 0usize;
            let mut any_empty = false;
            for ib in 0..nb {
                let kb = b.key_at(ib);
                match self.keys[lo..].binary_search(&kb) {
                    Ok(rel) => {
                        let ia = lo + rel;
                        let old_card = self.containers[ia].cardinality() as u64;
                        let old_bytes = self.containers[ia].heap_bytes();
                        let cb = b.container_at(ib);
                        let new_card = if is_xor {
                            self.containers[ia].xor_in_place(cb, scratch)
                        } else {
                            self.containers[ia].or_in_place(cb, scratch)
                        };
                        if new_card == 0 {
                            self.total_card -= old_card;
                            self.containers[ia] = OwnedContainer::Array(Vec::new());
                            self.tracked_bytes -= old_bytes;
                            any_empty = true;
                        } else {
                            let new_bytes = self.containers[ia].heap_bytes();
                            self.total_card = self.total_card - old_card + (new_card as u64);
                            self.tracked_bytes = self.tracked_bytes - old_bytes + new_bytes;
                        }
                        lo = ia + 1;
                    }
                    Err(rel) => {
                        let idx = lo + rel;
                        let old_ov = self.vec_overhead_bytes();
                        let cb = b.container_at(ib);
                        let c = OwnedContainer::clone_from_ref(cb);
                        let c_card = c.cardinality() as u64;
                        let c_bytes = c.heap_bytes();
                        self.keys.insert(idx, kb);
                        self.containers.insert(idx, c);
                        let new_ov = self.vec_overhead_bytes();
                        self.tracked_bytes = self.tracked_bytes - old_ov + new_ov + c_bytes;
                        self.total_card += c_card;
                        lo = idx + 1;
                    }
                }
            }
            if any_empty {
                self.compact_empty_containers();
            }
        } else {
            let old_keys = core::mem::take(&mut self.keys);
            let old_containers = core::mem::take(&mut self.containers);
            let mut a_keys = old_keys.into_iter();
            let mut a_conts = old_containers.into_iter();
            let mut cur_a = a_keys.next().zip(a_conts.next());

            let mut new_keys = Vec::with_capacity(na + nb);
            let mut new_containers = Vec::with_capacity(na + nb);
            let mut new_total = 0u64;
            let mut ib = 0usize;

            while let Some((ka, mut ca)) = cur_a.take() {
                while ib < nb && b.key_at(ib) < ka {
                    let kb = b.key_at(ib);
                    let cb = b.container_at(ib);
                    new_total += cb.cardinality() as u64;
                    new_keys.push(kb);
                    new_containers.push(OwnedContainer::clone_from_ref(cb));
                    ib += 1;
                }
                if ib < nb && b.key_at(ib) == ka {
                    let cb = b.container_at(ib);
                    let new_card = if is_xor {
                        ca.xor_in_place(cb, scratch)
                    } else {
                        ca.or_in_place(cb, scratch)
                    };
                    if new_card > 0 {
                        new_total += new_card as u64;
                        new_keys.push(ka);
                        new_containers.push(ca);
                    }
                    ib += 1;
                } else {
                    new_total += ca.cardinality() as u64;
                    new_keys.push(ka);
                    new_containers.push(ca);
                }
                cur_a = a_keys.next().zip(a_conts.next());
            }
            while ib < nb {
                let kb = b.key_at(ib);
                let cb = b.container_at(ib);
                new_total += cb.cardinality() as u64;
                new_keys.push(kb);
                new_containers.push(OwnedContainer::clone_from_ref(cb));
                ib += 1;
            }

            self.keys = new_keys;
            self.containers = new_containers;
            self.total_card = new_total;
            self.recompute_tracked_bytes();
        }
        debug_assert_eq!(self.tracked_bytes, self.compute_heap_bytes());
    }

    /// Strict in-place union `self | b` with zero cloning of untouched containers.
    #[inline]
    pub fn or_in_place(&mut self, b: &dyn BitmapView, scratch: &mut KernelScratch) {
        self.or_or_xor_in_place(b, false, scratch);
    }

    /// Strict in-place symmetric difference `self ^ b` with zero cloning of untouched containers.
    #[inline]
    pub fn xor_in_place(&mut self, b: &dyn BitmapView, scratch: &mut KernelScratch) {
        self.or_or_xor_in_place(b, true, scratch);
    }

    #[inline(never)]
    pub fn apply_in_place(&mut self, op: u32, b: &dyn BitmapView, scratch: &mut KernelScratch) {
        match op {
            0 => self.and_in_place(b, scratch),
            1 => self.or_in_place(b, scratch),
            2 => self.andnot_in_place(b, scratch),
            _ => self.xor_in_place(b, scratch),
        }
    }
}

impl BitmapView for OwnedBitmap {
    #[inline(always)]
    fn num_containers(&self) -> usize {
        self.keys.len()
    }

    #[inline(always)]
    fn key_at(&self, idx: usize) -> u16 {
        self.keys[idx]
    }

    #[inline(always)]
    fn card_at(&self, idx: usize) -> u32 {
        self.containers[idx].cardinality()
    }

    #[inline(always)]
    fn container_at(&self, idx: usize) -> ContainerRef<'_> {
        self.containers[idx].as_ref()
    }

    #[inline(always)]
    fn total_cardinality(&self) -> u64 {
        self.total_card
    }
}

/// ContainerSink writing directly into an `OwnedBitmap` with pending bitset reuse.
pub struct OwnedBitmapSink {
    pub bm: OwnedBitmap,
    pending_bitset: Option<Box<[u64; BITSET_WORDS]>>,
}

impl OwnedBitmapSink {
    pub fn with_capacity(cap: usize) -> Self {
        Self {
            bm: OwnedBitmap::with_capacity(cap),
            pending_bitset: None,
        }
    }

    pub fn finish(mut self) -> OwnedBitmap {
        self.bm.recompute_tracked_bytes();
        self.bm
    }
}

impl ContainerSink for OwnedBitmapSink {
    #[inline]
    fn emit_copy(&mut self, key: u16, c: ContainerRef<'_>) {
        let card = c.cardinality() as u64;
        self.bm.keys.push(key);
        self.bm.containers.push(OwnedContainer::clone_from_ref(c));
        self.bm.total_card += card;
    }

    #[inline]
    fn emit_array_bytes(&mut self, key: u16, bytes: &[u8], card: u32) {
        let len = bytes.len() >> 1;
        let mut v = Vec::with_capacity(len);
        unsafe {
            v.set_len(len);
            core::ptr::copy_nonoverlapping(
                bytes.as_ptr(),
                v.as_mut_ptr() as *mut u8,
                bytes.len(),
            );
        }
        self.bm.keys.push(key);
        self.bm.containers.push(OwnedContainer::Array(v));
        self.bm.total_card += card as u64;
    }

    #[inline]
    fn emit_run_pairs(&mut self, key: u16, runs: &[(u16, u16)], card: u32) {
        let mut v = Vec::with_capacity(runs.len());
        v.extend_from_slice(runs);
        self.bm.keys.push(key);
        self.bm.containers.push(OwnedContainer::Run(v, card));
        self.bm.total_card += card as u64;
    }

    #[inline]
    fn reserve_bitset_mut(&mut self) -> *mut u8 {
        let bs = self
            .pending_bitset
            .get_or_insert_with(alloc_zeroed_bitset);
        bs.as_mut_ptr() as *mut u8
    }

    #[inline]
    fn commit_bitset(
        &mut self,
        key: u16,
        card: u32,
        _scratch_arr: &mut [u8; BITSET_BYTES + 16],
    ) {
        if card == 0 {
            return;
        }
        if card <= MAX_ARRAY_CARD {
            let bs = self.pending_bitset.as_ref().unwrap();
            let mut v = Vec::with_capacity(card as usize);
            unsafe {
                v.set_len(card as usize);
                bitset_to_array(bs.as_ptr() as *const u8, v.as_mut_ptr() as *mut u8);
            }
            self.bm.keys.push(key);
            self.bm.containers.push(OwnedContainer::Array(v));
            self.bm.total_card += card as u64;
        } else {
            let bs = self.pending_bitset.take().unwrap();
            self.bm.keys.push(key);
            self.bm.containers.push(OwnedContainer::Bitset(bs, card));
            self.bm.total_card += card as u64;
        }
    }
}

// ============================================================================
// Handle Slab with O(1) incremental live byte & instance tracking
// ============================================================================

pub struct HandleSlab {
    slots: Vec<Option<OwnedBitmap>>,
    free_list: Vec<u32>,
    pub live_bytes: usize,
    pub live_count: usize,
}

impl HandleSlab {
    pub fn new() -> Self {
        Self {
            slots: vec![None], // handle 0 is reserved as null/invalid
            free_list: Vec::new(),
            live_bytes: 0,
            live_count: 0,
        }
    }

    pub fn insert(&mut self, bm: OwnedBitmap) -> u32 {
        let bytes = bm.tracked_bytes;
        self.live_bytes += bytes;
        self.live_count += 1;
        if let Some(h) = self.free_list.pop() {
            self.slots[h as usize] = Some(bm);
            h
        } else {
            let h = self.slots.len() as u32;
            self.slots.push(Some(bm));
            h
        }
    }

    #[inline(always)]
    pub fn get(&self, h: u32) -> Option<&OwnedBitmap> {
        self.slots.get(h as usize).and_then(|s| s.as_ref())
    }

    /// O(1) byte-tracked mutation (uses `OwnedBitmap::tracked_bytes` instead of rescanning containers!).
    #[inline]
    pub fn mutate<R>(&mut self, h: u32, f: impl FnOnce(&mut OwnedBitmap) -> R) -> Option<R> {
        let slot = self.slots.get_mut(h as usize)?.as_mut()?;
        let old_bytes = slot.tracked_bytes;
        let res = f(slot);
        let new_bytes = slot.tracked_bytes;
        self.live_bytes = self.live_bytes - old_bytes + new_bytes;
        Some(res)
    }

    /// Safely borrows slot `ha` mutably and slot `hb` immutably (`ha != hb`),
    /// updating `live_bytes` incrementally from `a.tracked_bytes`.
    #[inline]
    pub fn mutate_with_other<R>(
        &mut self,
        ha: u32,
        hb: u32,
        f: impl FnOnce(&mut OwnedBitmap, &OwnedBitmap) -> R,
    ) -> Option<R> {
        if ha == hb {
            return None;
        }
        let ia = ha as usize;
        let ib = hb as usize;
        if ia >= self.slots.len() || ib >= self.slots.len() {
            return None;
        }
        let (a, b) = if ia < ib {
            let (left, right) = self.slots.split_at_mut(ib);
            (left[ia].as_mut()?, right[0].as_ref()?)
        } else {
            let (left, right) = self.slots.split_at_mut(ia);
            (right[0].as_mut()?, left[ib].as_ref()?)
        };
        let old_bytes = a.tracked_bytes;
        let res = f(a, b);
        let new_bytes = a.tracked_bytes;
        self.live_bytes = self.live_bytes - old_bytes + new_bytes;
        Some(res)
    }

    pub fn replace(&mut self, h: u32, new_bm: OwnedBitmap) {
        if let Some(slot) = self.slots.get_mut(h as usize) {
            if let Some(old) = slot.take() {
                self.live_bytes -= old.tracked_bytes;
            } else {
                self.live_count += 1;
            }
            self.live_bytes += new_bm.tracked_bytes;
            *slot = Some(new_bm);
        }
    }

    pub fn swap(&mut self, h1: u32, h2: u32) {
        if h1 == h2 || h1 == 0 || h2 == 0 {
            return;
        }
        let i1 = h1 as usize;
        let i2 = h2 as usize;
        if i1 < self.slots.len() && i2 < self.slots.len() {
            if self.slots[i1].is_some() && self.slots[i2].is_some() {
                self.slots.swap(i1, i2);
            }
        }
    }

    pub fn free(&mut self, h: u32) {
        if h == 0 {
            return;
        }
        if let Some(slot) = self.slots.get_mut(h as usize) {
            if let Some(old) = slot.take() {
                self.live_bytes -= old.tracked_bytes;
                self.live_count -= 1;
                self.free_list.push(h);
            }
        }
    }
}
