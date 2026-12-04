pub mod croaring;
pub mod handle;
pub mod kernels;
pub mod portable;

#[cfg(test)]
mod tests;

use core::cell::UnsafeCell;
use croaring::*;
use handle::*;
use kernels::*;
use portable::*;

struct WasmState {
    /// 8-byte aligned reusable input scratch buffer #1.
    scratch_in: Vec<u64>,
    /// 8-byte aligned reusable input scratch buffer #2 (never aliases scratch_in).
    scratch_in2: Vec<u64>,
    /// 8-byte aligned reusable auxiliary output buffer (u32 arrays, f64[13] stats, cursor state).
    scratch_aux: Vec<u64>,
    /// Portable serialized output buffer.
    out_buf: Vec<u8>,
    last_out_start: usize,
    last_out_len: usize,
    last_bool: u32,
    headers: Vec<HeaderEntry>,
    kscratch: KernelScratch,
    radix_tmp: Vec<u32>,
    multi_entries: Vec<(u16, u32, u32)>,
    slab: HandleSlab,
}

impl WasmState {
    fn new() -> Self {
        Self {
            scratch_in: Vec::with_capacity(8 * 1024),  // 64 KiB
            scratch_in2: Vec::with_capacity(8 * 1024), // 64 KiB
            scratch_aux: Vec::with_capacity(2 * 1024), // 16 KiB
            out_buf: Vec::with_capacity(64 * 1024),
            last_out_start: 0,
            last_out_len: 0,
            last_bool: 0,
            headers: Vec::with_capacity(128),
            kscratch: KernelScratch::new(),
            radix_tmp: Vec::new(),
            multi_entries: Vec::with_capacity(256),
            slab: HandleSlab::new(),
        }
    }
}

struct SyncState(UnsafeCell<*mut WasmState>);
unsafe impl Sync for SyncState {}

static STATE: SyncState = SyncState(UnsafeCell::new(core::ptr::null_mut()));

#[cold]
#[inline(never)]
fn init_state() -> &'static mut WasmState {
    let boxed = Box::new(WasmState::new());
    let ptr = Box::into_raw(boxed);
    unsafe {
        *STATE.0.get() = ptr;
        &mut *ptr
    }
}

#[inline(always)]
fn state() -> &'static mut WasmState {
    unsafe {
        let ptr = *STATE.0.get();
        if ptr.is_null() {
            init_state()
        } else {
            &mut *ptr
        }
    }
}

#[inline]
fn ensure_u64_bytes(buf: &mut Vec<u64>, min_bytes: u32) -> u32 {
    let words = ((min_bytes as usize) + 7) >> 3;
    let need = words.max(1);
    if buf.len() < need {
        buf.resize(need, 0);
    }
    buf.as_mut_ptr() as u32
}

#[inline]
fn is_sorted_u32(s: &[u32]) -> bool {
    if s.len() <= 1 {
        return true;
    }
    let mut prev = s[0];
    for &v in &s[1..] {
        if v < prev {
            return false;
        }
        prev = v;
    }
    true
}

#[inline]
fn sort_if_needed(s: &mut [u32], tmp: &mut Vec<u32>) {
    if !is_sorted_u32(s) {
        radix_sort_u32(s, tmp);
    }
}

#[inline]
fn parse_range_clamped(start: f64, end: f64) -> Option<(u64, u64)> {
    if start.is_nan() || end.is_nan() || end <= 0.0 || start >= 4294967296.0 {
        return None;
    }
    let s = if start <= 0.0 { 0u64 } else { start as u64 };
    let e = if end >= 4294967296.0 {
        4294967296u64
    } else {
        end as u64
    };
    if s < e { Some((s, e)) } else { None }
}

#[inline]
fn parse_range_strict(start: f64, end: f64) -> Option<(u64, u64)> {
    if start.is_nan() || end.is_nan() || start < 0.0 || end > 4294967296.0 || start >= end {
        return None;
    }
    Some((start as u64, end as u64))
}

#[inline]
fn parse_offset_i64(offset: f64) -> i64 {
    if offset.is_nan() {
        return 0;
    }
    if offset >= 4294967296.0 {
        return 4294967296;
    }
    if offset <= -4294967296.0 {
        return -4294967296;
    }
    offset as i64
}

#[inline]
fn parse_offset_u64(v: f64) -> u64 {
    if v.is_nan() || v <= 0.0 {
        0
    } else if v >= 4294967296.0 {
        4294967296
    } else {
        v as u64
    }
}

/// Polymorphic view for mixed Flat + Handle + FrozenCroaring operations (Design 3 Hybrid).
pub enum MixedView<'a> {
    Flat(PortableView<'a>),
    Handle(&'a OwnedBitmap),
    FrozenCroaring(FrozenCroaringView<'a>),
}

impl<'a> BitmapView for MixedView<'a> {
    #[inline]
    fn num_containers(&self) -> usize {
        match self {
            MixedView::Flat(v) => v.num_containers(),
            MixedView::Handle(b) => b.num_containers(),
            MixedView::FrozenCroaring(f) => f.num_containers(),
        }
    }

    #[inline]
    fn key_at(&self, idx: usize) -> u16 {
        match self {
            MixedView::Flat(v) => v.key_at(idx),
            MixedView::Handle(b) => b.key_at(idx),
            MixedView::FrozenCroaring(f) => f.key_at(idx),
        }
    }

    #[inline]
    fn card_at(&self, idx: usize) -> u32 {
        match self {
            MixedView::Flat(v) => v.card_at(idx),
            MixedView::Handle(b) => b.card_at(idx),
            MixedView::FrozenCroaring(f) => f.card_at(idx),
        }
    }

    #[inline(never)]
    fn container_at(&self, idx: usize) -> ContainerRef<'_> {
        match self {
            MixedView::Flat(v) => v.container_at(idx),
            MixedView::Handle(b) => b.container_at(idx),
            MixedView::FrozenCroaring(f) => f.container_at(idx),
        }
    }

    #[inline(never)]
    fn total_cardinality(&self) -> u64 {
        match self {
            MixedView::Flat(v) => v.total_cardinality(),
            MixedView::Handle(b) => b.total_card,
            MixedView::FrozenCroaring(f) => f.total_card,
        }
    }
}

/// Resolves a mixed operand `(kind, a1, a2)`:
/// - `kind == 0`: Flat portable bytes `(ptr = a1, len = a2)`
/// - `kind == 1`: Handle in slab `(h = a1)`
/// - `kind == 2`: Frozen CRoaring bytes `(ptr = a1, len = a2)`
#[inline]
fn resolve_mixed<'a>(slab: &'a HandleSlab, kind: u32, a1: u32, a2: u32) -> Option<MixedView<'a>> {
    match kind {
        1 => slab.get(a1).map(MixedView::Handle),
        2 => {
            let bytes = unsafe { core::slice::from_raw_parts(a1 as *const u8, a2 as usize) };
            FrozenCroaringView::parse(bytes).map(MixedView::FrozenCroaring)
        }
        _ => {
            let bytes = unsafe { core::slice::from_raw_parts(a1 as *const u8, a2 as usize) };
            PortableView::parse_unchecked(bytes).map(MixedView::Flat)
        }
    }
}

// ============================================================================
// Scratch & Output Buffer Management
// ============================================================================

#[no_mangle]
pub extern "C" fn scratch_in_ptr(min_bytes: u32) -> u32 {
    ensure_u64_bytes(&mut state().scratch_in, min_bytes)
}

#[no_mangle]
pub extern "C" fn scratch_in2_ptr(min_bytes: u32) -> u32 {
    ensure_u64_bytes(&mut state().scratch_in2, min_bytes)
}

#[no_mangle]
pub extern "C" fn scratch_aux_ptr(min_bytes: u32) -> u32 {
    ensure_u64_bytes(&mut state().scratch_aux, min_bytes)
}

#[no_mangle]
pub extern "C" fn out_ptr() -> u32 {
    let st = state();
    unsafe { st.out_buf.as_ptr().add(st.last_out_start) as u32 }
}

#[no_mangle]
pub extern "C" fn out_len() -> u32 {
    state().last_out_len as u32
}

#[no_mangle]
pub extern "C" fn last_bool() -> u32 {
    state().last_bool
}

// ============================================================================
// Handle Lifecycle
// ============================================================================

#[no_mangle]
pub extern "C" fn handle_new() -> u32 {
    state().slab.insert(OwnedBitmap::new())
}

#[no_mangle]
pub extern "C" fn handle_from_flat(ptr: u32, len: u32) -> u32 {
    let st = state();
    let bytes = unsafe { core::slice::from_raw_parts(ptr as *const u8, len as usize) };
    match OwnedBitmap::from_portable_unchecked(bytes) {
        Some(bm) => st.slab.insert(bm),
        None => 0,
    }
}

#[no_mangle]
pub extern "C" fn handle_from_flat_validated(ptr: u32, len: u32) -> u32 {
    let st = state();
    let bytes = unsafe { core::slice::from_raw_parts(ptr as *const u8, len as usize) };
    match OwnedBitmap::from_portable(bytes) {
        Some(bm) => st.slab.insert(bm),
        None => 0,
    }
}

#[no_mangle]
pub extern "C" fn handle_to_flat(h: u32) -> u32 {
    let st = state();
    let bm = match st.slab.get(h) {
        Some(b) => b,
        None => return 0,
    };
    let (start, len) = bm.to_portable(&mut st.out_buf, &mut st.headers);
    st.last_out_start = start;
    st.last_out_len = len;
    len as u32
}

#[no_mangle]
pub extern "C" fn handle_clone(h: u32) -> u32 {
    let st = state();
    let cloned = match st.slab.get(h) {
        Some(bm) => bm.clone_bitmap(),
        None => OwnedBitmap::new(),
    };
    st.slab.insert(cloned)
}

#[no_mangle]
pub extern "C" fn handle_free(h: u32) {
    state().slab.free(h);
}

#[no_mangle]
pub extern "C" fn handle_copy_from_handle(dst: u32, src: u32) {
    if dst == src {
        return;
    }
    let st = state();
    let cloned = match st.slab.get(src) {
        Some(bm) => bm.clone_bitmap(),
        None => return,
    };
    st.slab.replace(dst, cloned);
}

#[no_mangle]
pub extern "C" fn handle_copy_from_flat(dst: u32, ptr: u32, len: u32) -> u32 {
    let st = state();
    let bytes = unsafe { core::slice::from_raw_parts(ptr as *const u8, len as usize) };
    match OwnedBitmap::from_portable_unchecked(bytes) {
        Some(bm) => {
            st.slab.replace(dst, bm);
            1
        }
        None => 0,
    }
}

#[no_mangle]
pub extern "C" fn handle_copy_from_mixed(dst: u32, src_kind: u32, s1: u32, s2: u32) -> u32 {
    if src_kind == 1 && dst == s1 {
        return 1;
    }
    let st = state();
    let cloned = {
        let view = match resolve_mixed(&st.slab, src_kind, s1, s2) {
            Some(v) => v,
            None => return 0,
        };
        let nc = view.num_containers();
        let mut sink = OwnedBitmapSink::with_capacity(nc);
        for i in 0..nc {
            sink.emit_copy(view.key_at(i), view.container_at(i));
        }
        sink.finish()
    };
    st.slab.replace(dst, cloned);
    1
}

#[no_mangle]
pub extern "C" fn handle_swap(h1: u32, h2: u32) {
    state().slab.swap(h1, h2);
}

#[no_mangle]
pub extern "C" fn handle_live_bytes() -> u32 {
    state().slab.live_bytes as u32
}

#[no_mangle]
pub extern "C" fn handle_live_count() -> u32 {
    state().slab.live_count as u32
}

// ============================================================================
// Handle Mutators
// ============================================================================

#[no_mangle]
pub extern "C" fn handle_add(h: u32, val: u32) -> u32 {
    state().slab.mutate(h, |bm| bm.add(val) as u32).unwrap_or(0)
}

#[no_mangle]
pub extern "C" fn handle_remove(h: u32, val: u32) -> u32 {
    state()
        .slab
        .mutate(h, |bm| bm.remove(val) as u32)
        .unwrap_or(0)
}

#[no_mangle]
pub extern "C" fn handle_add_many_u32(h: u32, ptr: u32, count: u32) {
    let st = state();
    let n = count as usize;
    if n == 0 {
        return;
    }
    let slice = unsafe { core::slice::from_raw_parts_mut(ptr as *mut u32, n) };
    sort_if_needed(slice, &mut st.radix_tmp);

    let is_empty = st.slab.get(h).map(|b| b.keys.is_empty()).unwrap_or(true);
    if is_empty {
        let mut sink = OwnedBitmapSink::with_capacity(n.min(256));
        emit_sorted_u32(slice, &mut sink, &mut st.kscratch);
        st.slab.replace(h, sink.finish());
        return;
    }

    let mut tmp_sink = OwnedBitmapSink::with_capacity(n.min(256));
    emit_sorted_u32(slice, &mut tmp_sink, &mut st.kscratch);
    let tmp_bm = tmp_sink.finish();

    let merged = {
        let a = match st.slab.get(h) {
            Some(a) => a,
            None => return,
        };
        let mut sink = OwnedBitmapSink::with_capacity(a.num_containers() + tmp_bm.num_containers());
        let va = MixedView::Handle(a);
        let vb = MixedView::Handle(&tmp_bm);
        let na = va.num_containers();
        let nb = vb.num_containers();
        let mut ia = 0usize;
        let mut ib = 0usize;
        while ia < na && ib < nb {
            let ka = va.key_at(ia);
            let kb = vb.key_at(ib);
            if ka < kb {
                sink.emit_copy(ka, va.container_at(ia));
                ia += 1;
            } else if ka > kb {
                sink.emit_copy(kb, vb.container_at(ib));
                ib += 1;
            } else {
                let ca = va.container_at(ia);
                let cb = vb.container_at(ib);
                match (ca, cb) {
                    (ContainerRef::Run(ra, _), ContainerRef::Array(ab)) => {
                        let card = run_or_array(ra, ab, &mut st.kscratch.runs);
                        if card == 65536 {
                            sink.emit_run_pairs(ka, &[(0, 65535)], 65536);
                        } else if st.kscratch.runs.len() <= 2048 {
                            sink.emit_run_pairs(ka, &st.kscratch.runs, card);
                        } else {
                            sink.emit_run_as_array_or_bitset(
                                ka,
                                &st.kscratch.runs,
                                card,
                                &mut st.kscratch.arr,
                            );
                        }
                    }
                    _ => {
                        op_container_or(ka, ca, cb, &mut sink, &mut st.kscratch);
                    }
                }
                ia += 1;
                ib += 1;
            }
        }
        while ia < na {
            sink.emit_copy(va.key_at(ia), va.container_at(ia));
            ia += 1;
        }
        while ib < nb {
            sink.emit_copy(vb.key_at(ib), vb.container_at(ib));
            ib += 1;
        }
        sink.finish()
    };
    st.slab.replace(h, merged);
}

#[no_mangle]
pub extern "C" fn handle_remove_many_u32(h: u32, ptr: u32, count: u32) {
    let st = state();
    let n = count as usize;
    if n == 0 {
        return;
    }
    if st.slab.get(h).map(|b| b.keys.is_empty()).unwrap_or(true) {
        return;
    }
    let slice = unsafe { core::slice::from_raw_parts_mut(ptr as *mut u32, n) };
    sort_if_needed(slice, &mut st.radix_tmp);

    let mut tmp_sink = OwnedBitmapSink::with_capacity(n.min(256));
    emit_sorted_u32(slice, &mut tmp_sink, &mut st.kscratch);
    let tmp_bm = tmp_sink.finish();

    let res = {
        let a = match st.slab.get(h) {
            Some(a) => a,
            None => return,
        };
        let mut sink = OwnedBitmapSink::with_capacity(a.num_containers());
        let va = MixedView::Handle(a);
        let vb = MixedView::Handle(&tmp_bm);
        let na = va.num_containers();
        let nb = vb.num_containers();
        let mut ia = 0usize;
        let mut ib = 0usize;
        while ia < na && ib < nb {
            let ka = va.key_at(ia);
            let kb = vb.key_at(ib);
            if ka < kb {
                sink.emit_copy(ka, va.container_at(ia));
                ia += 1;
            } else if ka > kb {
                ib += 1;
            } else {
                let ca = va.container_at(ia);
                let cb = vb.container_at(ib);
                match (ca, cb) {
                    (ContainerRef::Run(ra, _), ContainerRef::Array(ab)) => {
                        let card = run_andnot_array(ra, ab, &mut st.kscratch.runs);
                        if card > 0 {
                            sink.emit_run_pairs(ka, &st.kscratch.runs, card);
                        }
                    }
                    (ContainerRef::Run(ra, _), ContainerRef::Bitset(bb, _)) => {
                        let card = run_andnot_bitset(ra, bb, st.kscratch.arr.as_mut_ptr());
                        if card > 0 {
                            bitset_to_runs(&st.kscratch.arr[..BITSET_BYTES], &mut st.kscratch.runs);
                            sink.emit_run_pairs(ka, &st.kscratch.runs, card);
                        }
                    }
                    _ => {
                        op_container_andnot(ka, ca, cb, &mut sink, &mut st.kscratch);
                    }
                }
                ia += 1;
                ib += 1;
            }
        }
        while ia < na {
            sink.emit_copy(va.key_at(ia), va.container_at(ia));
            ia += 1;
        }
        sink.finish()
    };
    st.slab.replace(h, res);
}

#[no_mangle]
pub extern "C" fn handle_add_range(h: u32, start: f64, end: f64) {
    let (s, e) = match parse_range_clamped(start, end) {
        Some(r) => r,
        None => return,
    };
    let st = state();
    let kscratch = &mut st.kscratch as *mut KernelScratch;
    st.slab
        .mutate(h, |bm| bm.add_range(s, e, unsafe { &mut *kscratch }));
}

#[no_mangle]
pub extern "C" fn handle_remove_range(h: u32, start: f64, end: f64) {
    let (s, e) = match parse_range_clamped(start, end) {
        Some(r) => r,
        None => return,
    };
    let st = state();
    let kscratch = &mut st.kscratch as *mut KernelScratch;
    st.slab
        .mutate(h, |bm| bm.remove_range(s, e, unsafe { &mut *kscratch }));
}

#[no_mangle]
pub extern "C" fn handle_flip_range(h: u32, start: f64, end: f64) {
    let (s, e) = match parse_range_clamped(start, end) {
        Some(r) => r,
        None => return,
    };
    let st = state();
    let kscratch = &mut st.kscratch as *mut KernelScratch;
    st.slab
        .mutate(h, |bm| bm.flip_range(s, e, unsafe { &mut *kscratch }));
}

#[no_mangle]
pub extern "C" fn handle_clear(h: u32) -> u32 {
    state().slab.mutate(h, |bm| bm.clear() as u32).unwrap_or(0)
}

#[no_mangle]
pub extern "C" fn handle_pop(h: u32) -> f64 {
    state().slab.mutate(h, |bm| bm.pop()).unwrap_or(-1.0)
}

#[no_mangle]
pub extern "C" fn handle_shift(h: u32) -> f64 {
    state().slab.mutate(h, |bm| bm.shift()).unwrap_or(-1.0)
}

#[no_mangle]
pub extern "C" fn handle_run_optimize(h: u32) -> u32 {
    let st = state();
    let kscratch = &mut st.kscratch as *mut KernelScratch;
    st.slab
        .mutate(h, |bm| bm.run_optimize(unsafe { &mut *kscratch }) as u32)
        .unwrap_or(0)
}

#[no_mangle]
pub extern "C" fn handle_remove_run_compression(h: u32) -> u32 {
    state()
        .slab
        .mutate(h, |bm| bm.remove_run_compression() as u32)
        .unwrap_or(0)
}

#[no_mangle]
pub extern "C" fn handle_shrink_to_fit(h: u32) -> u32 {
    state().slab.mutate(h, |bm| bm.shrink_to_fit()).unwrap_or(0)
}

fn handle_in_place_mixed(op: u32, ha: u32, b_kind: u32, b1: u32, b2: u32) {
    let st = state();
    let kscratch = &mut st.kscratch;
    match b_kind {
        1 => {
            if ha == b1 {
                if op == 2 || op == 3 {
                    st.slab.mutate(ha, |bm| {
                        bm.clear();
                    });
                }
                return;
            }
            st.slab
                .mutate_with_other(ha, b1, |a, b| a.apply_in_place(op, b, kscratch));
        }
        2 => {
            let bytes = unsafe { core::slice::from_raw_parts(b1 as *const u8, b2 as usize) };
            let vb = match FrozenCroaringView::parse(bytes) {
                Some(v) => v,
                None => return,
            };
            st.slab.mutate(ha, |a| a.apply_in_place(op, &vb, kscratch));
        }
        _ => {
            let bytes = unsafe { core::slice::from_raw_parts(b1 as *const u8, b2 as usize) };
            let vb = match PortableView::parse_unchecked(bytes) {
                Some(v) => v,
                None => return,
            };
            st.slab.mutate(ha, |a| a.apply_in_place(op, &vb, kscratch));
        }
    }
}

/// op: 0 = and, 1 = or, 2 = andnot, 3 = xor; b_kind: 0 = flat, 1 = handle, 2 = frozen_croaring
#[no_mangle]
pub extern "C" fn handle_in_place_mixed_op(op: u32, ha: u32, b_kind: u32, b1: u32, b2: u32) {
    handle_in_place_mixed(op, ha, b_kind, b1, b2);
}

#[no_mangle]
pub extern "C" fn handle_and_in_place_handle(ha: u32, hb: u32) {
    handle_in_place_mixed(0, ha, 1, hb, 0);
}

#[no_mangle]
pub extern "C" fn handle_and_in_place_flat(ha: u32, b_ptr: u32, b_len: u32) {
    handle_in_place_mixed(0, ha, 0, b_ptr, b_len);
}

#[no_mangle]
pub extern "C" fn handle_or_in_place_handle(ha: u32, hb: u32) {
    handle_in_place_mixed(1, ha, 1, hb, 0);
}

#[no_mangle]
pub extern "C" fn handle_or_in_place_flat(ha: u32, b_ptr: u32, b_len: u32) {
    handle_in_place_mixed(1, ha, 0, b_ptr, b_len);
}

#[no_mangle]
pub extern "C" fn handle_xor_in_place_handle(ha: u32, hb: u32) {
    handle_in_place_mixed(3, ha, 1, hb, 0);
}

#[no_mangle]
pub extern "C" fn handle_xor_in_place_flat(ha: u32, b_ptr: u32, b_len: u32) {
    handle_in_place_mixed(3, ha, 0, b_ptr, b_len);
}

#[no_mangle]
pub extern "C" fn handle_andnot_in_place_handle(ha: u32, hb: u32) {
    handle_in_place_mixed(2, ha, 1, hb, 0);
}

#[no_mangle]
pub extern "C" fn handle_andnot_in_place_flat(ha: u32, b_ptr: u32, b_len: u32) {
    handle_in_place_mixed(2, ha, 0, b_ptr, b_len);
}

// ============================================================================
// Flat Construction, Validation, Offset & Optimization
// ============================================================================

/// Returns exact cardinality (0..=2^32) as f64 if valid, or -1.0 if invalid.
/// Also stores exact consumed portable byte length in `out_len()` so callers can trim trailing bytes.
#[no_mangle]
pub extern "C" fn flat_validate_portable(ptr: u32, len: u32) -> f64 {
    let st = state();
    let bytes = unsafe { core::slice::from_raw_parts(ptr as *const u8, len as usize) };
    match PortableView::validate(bytes) {
        Some((card, exact_len)) => {
            st.last_out_len = exact_len;
            card as f64
        }
        None => {
            st.last_out_len = 0;
            -1.0
        }
    }
}

#[no_mangle]
pub extern "C" fn flat_from_unsorted_u32(ptr: u32, count: u32) -> u32 {
    let st = state();
    let n = count as usize;
    let slice = unsafe { core::slice::from_raw_parts_mut(ptr as *mut u32, n) };
    sort_if_needed(slice, &mut st.radix_tmp);
    let mut writer = PortableWriter::new(&mut st.out_buf, &mut st.headers, n.min(2048));
    emit_sorted_u32(slice, &mut writer, &mut st.kscratch);
    let (start, len) = writer.finish();
    st.last_out_start = start;
    st.last_out_len = len;
    len as u32
}

#[no_mangle]
pub extern "C" fn flat_from_range(start: f64, end: f64, step: u32) -> u32 {
    let st = state();
    let (s, e) = match parse_range_clamped(start, end) {
        Some(r) => r,
        None => {
            let writer = PortableWriter::new(&mut st.out_buf, &mut st.headers, 0);
            let (st_off, len) = writer.finish();
            st.last_out_start = st_off;
            st.last_out_len = len;
            return len as u32;
        }
    };
    let est_c = (((e - 1) >> 16) - (s >> 16) + 1) as usize;
    let mut writer = PortableWriter::new(&mut st.out_buf, &mut st.headers, est_c.min(65536));
    bitmap_from_range(s, e, step, &mut writer, &mut st.kscratch);
    let (st_off, len) = writer.finish();
    st.last_out_start = st_off;
    st.last_out_len = len;
    len as u32
}

/// Shifts all elements of a mixed operand `(kind: 0=flat, 1=handle, 2=frozen_croaring)` by `offset`.
#[no_mangle]
pub extern "C" fn add_offset_mixed(kind: u32, a1: u32, a2: u32, offset: f64) -> u32 {
    let st = state();
    let view = match resolve_mixed(&st.slab, kind, a1, a2) {
        Some(v) => v,
        None => return 0,
    };
    let off = parse_offset_i64(offset);
    let mut writer =
        PortableWriter::new(&mut st.out_buf, &mut st.headers, view.num_containers() + 1);
    bitmap_add_offset(&view, off, &mut writer, &mut st.kscratch);
    let (st_off, out_l) = writer.finish();
    st.last_out_start = st_off;
    st.last_out_len = out_l;
    out_l as u32
}

#[no_mangle]
pub extern "C" fn add_offset_flat(ptr: u32, len: u32, offset: f64) -> u32 {
    add_offset_mixed(0, ptr, len, offset)
}

#[no_mangle]
pub extern "C" fn add_offset_handle(h: u32, offset: f64) -> u32 {
    add_offset_mixed(1, h, 0, offset)
}

/// Serializes any mixed operand `(kind: 0=flat, 1=handle, 2=frozen_croaring)` to:
/// - `fmt == 0`: `"portable"`
/// - `fmt == 1`: `"croaring"`
/// - `fmt == 2`: `"unsafe_frozen_croaring"`
/// Writes output to `out_buf` and returns byte length.
#[no_mangle]
pub extern "C" fn mixed_serialize(fmt: u32, kind: u32, a1: u32, a2: u32) -> u32 {
    let st = state();
    let view = match resolve_mixed(&st.slab, kind, a1, a2) {
        Some(v) => v,
        None => return 0,
    };
    let (start, len) = match fmt {
        0 => view_serialize_portable(&view, &mut st.out_buf),
        1 => view_serialize_croaring(&view, &mut st.out_buf),
        2 => view_serialize_frozen(&view, &mut st.out_buf),
        _ => return 0,
    };
    st.last_out_start = start;
    st.last_out_len = len;
    len as u32
}

/// Computes exact serialized byte size of any mixed operand `(kind: 0=flat, 1=handle, 2=frozen_croaring)`
/// without allocating or copying payload bytes:
/// - `fmt == 0`: `"portable"`
/// - `fmt == 1`: `"croaring"`
/// - `fmt == 2`: `"unsafe_frozen_croaring"`
#[no_mangle]
pub extern "C" fn mixed_serialized_size(fmt: u32, kind: u32, a1: u32, a2: u32) -> f64 {
    let st = state();
    let view = match resolve_mixed(&st.slab, kind, a1, a2) {
        Some(v) => v,
        None => return 0.0,
    };
    let sz = match fmt {
        0 => view_portable_size(&view),
        1 => view_croaring_size(&view),
        2 => view_frozen_size(&view),
        _ => 0,
    };
    sz as f64
}

#[no_mangle]
pub extern "C" fn flat_run_optimize(ptr: u32, len: u32) -> u32 {
    let st = state();
    let bytes = unsafe { core::slice::from_raw_parts(ptr as *const u8, len as usize) };
    let view = match PortableView::parse_unchecked(bytes) {
        Some(v) => v,
        None => return 0,
    };
    let mut writer = PortableWriter::new(&mut st.out_buf, &mut st.headers, view.num_containers);
    let has_run = portable_run_optimize(&view, &mut writer, &mut st.kscratch);
    let (st_off, out_l) = writer.finish();
    st.last_out_start = st_off;
    st.last_out_len = out_l;
    st.last_bool = has_run as u32;
    out_l as u32
}

#[no_mangle]
pub extern "C" fn flat_remove_run_compression(ptr: u32, len: u32) -> u32 {
    let st = state();
    let bytes = unsafe { core::slice::from_raw_parts(ptr as *const u8, len as usize) };
    let view = match PortableView::parse_unchecked(bytes) {
        Some(v) => v,
        None => return 0,
    };
    if !view.has_run {
        st.last_bool = 0;
        st.last_out_len = 0;
        return 0;
    }
    let mut writer = PortableWriter::new(&mut st.out_buf, &mut st.headers, view.num_containers);
    let converted = portable_remove_run_compression(&view, &mut writer, &mut st.kscratch);
    let (st_off, out_l) = writer.finish();
    st.last_out_start = st_off;
    st.last_out_len = out_l;
    st.last_bool = converted as u32;
    out_l as u32
}

// ============================================================================
// Mixed Binary Set Ops, Multi-Way Ops, Cardinalities & Relations (FF/FH/HF/HH)
// ============================================================================

/// op: 0 = and, 1 = or, 2 = andnot, 3 = xor
#[no_mangle]
pub extern "C" fn mixed_op_to_flat(
    op: u32,
    a_is_h: u32,
    a1: u32,
    a2: u32,
    b_is_h: u32,
    b1: u32,
    b2: u32,
) -> u32 {
    let st = state();
    let va = match resolve_mixed(&st.slab, a_is_h, a1, a2) {
        Some(v) => v,
        None => return 0,
    };
    let vb = match resolve_mixed(&st.slab, b_is_h, b1, b2) {
        Some(v) => v,
        None => return 0,
    };
    let max_c = match op {
        0 => va.num_containers().min(vb.num_containers()),
        2 => va.num_containers(),
        _ => va.num_containers() + vb.num_containers(),
    };
    let mut writer = PortableWriter::new(&mut st.out_buf, &mut st.headers, max_c);
    match op {
        0 => bitmap_and(&va, &vb, &mut writer, &mut st.kscratch),
        1 => bitmap_or(&va, &vb, &mut writer, &mut st.kscratch),
        2 => bitmap_andnot(&va, &vb, &mut writer, &mut st.kscratch),
        _ => bitmap_xor(&va, &vb, &mut writer, &mut st.kscratch),
    }
    let (start, len) = writer.finish();
    st.last_out_start = start;
    st.last_out_len = len;
    len as u32
}

/// Multi-way union over `count` mixed descriptors `(kind, a1, a2)` at `descs_ptr`
/// where `kind`: `0 = flat`, `1 = handle`, `2 = frozen_croaring`.
/// Writes portable output to `out_buf` and returns byte length.
#[no_mangle]
pub extern "C" fn or_many_descs(descs_ptr: u32, count: u32) -> u32 {
    let st = state();
    let n = count as usize;
    let descs = unsafe { core::slice::from_raw_parts(descs_ptr as *const u32, n * 3) };
    let mut views: Vec<MixedView<'_>> = Vec::with_capacity(n);
    let mut max_c = 0usize;

    for i in 0..n {
        let kind = descs[i * 3];
        let a1 = descs[i * 3 + 1];
        let a2 = descs[i * 3 + 2];
        if let Some(v) = resolve_mixed(&st.slab, kind, a1, a2) {
            max_c += v.num_containers();
            views.push(v);
        }
    }

    let mut writer = PortableWriter::new(&mut st.out_buf, &mut st.headers, max_c.min(65536));
    bitmap_or_many(&views, &mut writer, &mut st.kscratch, &mut st.multi_entries);
    let (start, len) = writer.finish();
    st.last_out_start = start;
    st.last_out_len = len;
    len as u32
}

/// Multi-way union over `flat_count` flat portable buffers and `handle_count` Wasm handles.
/// Writes portable output to `out_buf` and returns byte length.
#[no_mangle]
pub extern "C" fn or_many_mixed(
    flat_ptrs_ptr: u32,
    flat_lens_ptr: u32,
    flat_count: u32,
    handles_ptr: u32,
    handle_count: u32,
) -> u32 {
    let st = state();
    let nf = flat_count as usize;
    let nh = handle_count as usize;
    let mut views: Vec<MixedView<'_>> = Vec::with_capacity(nf + nh);
    let mut max_c = 0usize;

    if nf > 0 {
        let ptrs = unsafe { core::slice::from_raw_parts(flat_ptrs_ptr as *const u32, nf) };
        let lens = unsafe { core::slice::from_raw_parts(flat_lens_ptr as *const u32, nf) };
        for i in 0..nf {
            let bytes = unsafe { core::slice::from_raw_parts(ptrs[i] as *const u8, lens[i] as usize) };
            if let Some(v) = PortableView::parse_unchecked(bytes) {
                max_c += v.num_containers;
                views.push(MixedView::Flat(v));
            }
        }
    }
    if nh > 0 {
        let handles = unsafe { core::slice::from_raw_parts(handles_ptr as *const u32, nh) };
        for &h in handles {
            if let Some(bm) = st.slab.get(h) {
                max_c += bm.num_containers();
                views.push(MixedView::Handle(bm));
            }
        }
    }

    let mut writer = PortableWriter::new(&mut st.out_buf, &mut st.headers, max_c.min(65536));
    bitmap_or_many(&views, &mut writer, &mut st.kscratch, &mut st.multi_entries);
    let (start, len) = writer.finish();
    st.last_out_start = start;
    st.last_out_len = len;
    len as u32
}

/// Multi-way symmetric difference over `count` ordered mixed descriptors `(is_h, a1, a2)` at `descs_ptr`.
/// Preserves exact input order to match CRoaring's `roaring_bitmap_xor_many`.
#[no_mangle]
pub extern "C" fn xor_many_mixed(descs_ptr: u32, count: u32) -> u32 {
    let st = state();
    let n = count as usize;
    let descs = unsafe { core::slice::from_raw_parts(descs_ptr as *const u32, n * 3) };
    let mut views: Vec<MixedView<'_>> = Vec::with_capacity(n);
    let mut max_c = 0usize;

    for i in 0..n {
        let is_h = descs[i * 3];
        let a1 = descs[i * 3 + 1];
        let a2 = descs[i * 3 + 2];
        if let Some(v) = resolve_mixed(&st.slab, is_h, a1, a2) {
            max_c += v.num_containers();
            views.push(v);
        }
    }

    let mut writer = PortableWriter::new(&mut st.out_buf, &mut st.headers, max_c.min(65536));
    bitmap_xor_many(&views, &mut writer, &mut st.kscratch, &mut st.multi_entries);
    let (start, len) = writer.finish();
    st.last_out_start = start;
    st.last_out_len = len;
    len as u32
}

/// op: 0 = and_card, 1 = or_card, 2 = andnot_card, 3 = xor_card
#[no_mangle]
pub extern "C" fn mixed_card_op(
    op: u32,
    a_is_h: u32,
    a1: u32,
    a2: u32,
    b_is_h: u32,
    b1: u32,
    b2: u32,
) -> f64 {
    let st = state();
    let va = match resolve_mixed(&st.slab, a_is_h, a1, a2) {
        Some(v) => v,
        None => return 0.0,
    };
    let vb = match resolve_mixed(&st.slab, b_is_h, b1, b2) {
        Some(v) => v,
        None => return 0.0,
    };
    let inter = bitmap_and_card(&va, &vb);
    match op {
        0 => inter as f64,
        1 => (va.total_cardinality() + vb.total_cardinality() - inter) as f64,
        2 => (va.total_cardinality() - inter) as f64,
        _ => (va.total_cardinality() + vb.total_cardinality() - 2 * inter) as f64,
    }
}

/// op: 0 = intersects, 1 = is_equal, 2 = is_subset
#[no_mangle]
pub extern "C" fn mixed_relation_op(
    op: u32,
    a_is_h: u32,
    a1: u32,
    a2: u32,
    b_is_h: u32,
    b1: u32,
    b2: u32,
) -> u32 {
    let st = state();
    let va = match resolve_mixed(&st.slab, a_is_h, a1, a2) {
        Some(v) => v,
        None => return 0,
    };
    let vb = match resolve_mixed(&st.slab, b_is_h, b1, b2) {
        Some(v) => v,
        None => return 0,
    };
    let res = match op {
        0 => bitmap_intersects(&va, &vb),
        1 => bitmap_is_equal(&va, &vb),
        _ => bitmap_is_subset(&va, &vb),
    };
    res as u32
}

#[no_mangle]
pub extern "C" fn mixed_jaccard(
    a_is_h: u32,
    a1: u32,
    a2: u32,
    b_is_h: u32,
    b1: u32,
    b2: u32,
) -> f64 {
    let st = state();
    let va = match resolve_mixed(&st.slab, a_is_h, a1, a2) {
        Some(v) => v,
        None => return f64::NAN,
    };
    let vb = match resolve_mixed(&st.slab, b_is_h, b1, b2) {
        Some(v) => v,
        None => return f64::NAN,
    };
    let ca = va.total_cardinality();
    let cb = vb.total_cardinality();
    if ca == 0 && cb == 0 {
        return f64::NAN;
    }
    let inter = bitmap_and_card(&va, &vb);
    let union = ca + cb - inter;
    (inter as f64) / (union as f64)
}

// ============================================================================
// Handle Queries & Cursor Iteration
// ============================================================================

#[no_mangle]
pub extern "C" fn handle_size(h: u32) -> f64 {
    match state().slab.get(h) {
        Some(bm) => bm.total_card as f64,
        None => 0.0,
    }
}

#[no_mangle]
pub extern "C" fn handle_minimum(h: u32) -> u32 {
    match state().slab.get(h) {
        Some(bm) => bitmap_minimum(bm),
        None => u32::MAX,
    }
}

#[no_mangle]
pub extern "C" fn handle_maximum(h: u32) -> u32 {
    match state().slab.get(h) {
        Some(bm) => bitmap_maximum(bm),
        None => 0,
    }
}

#[no_mangle]
pub extern "C" fn handle_has(h: u32, val: u32) -> u32 {
    match state().slab.get(h) {
        Some(bm) => bitmap_has(bm, val) as u32,
        None => 0,
    }
}

#[no_mangle]
pub extern "C" fn handle_has_range(h: u32, start: f64, end: f64) -> u32 {
    let (s, e) = match parse_range_strict(start, end) {
        Some(r) => r,
        None => return 0,
    };
    match state().slab.get(h) {
        Some(bm) => bitmap_has_range(bm, s, e) as u32,
        None => 0,
    }
}

#[no_mangle]
pub extern "C" fn handle_intersects_with_range(h: u32, start: f64, end: f64) -> u32 {
    let (s, e) = match parse_range_clamped(start, end) {
        Some(r) => r,
        None => return 0,
    };
    match state().slab.get(h) {
        Some(bm) => bitmap_intersects_with_range(bm, s, e) as u32,
        None => 0,
    }
}

#[no_mangle]
pub extern "C" fn handle_rank(h: u32, val: u32) -> f64 {
    match state().slab.get(h) {
        Some(bm) => bitmap_rank(bm, val) as f64,
        None => 0.0,
    }
}

#[no_mangle]
pub extern "C" fn handle_select(h: u32, rank: u32) -> f64 {
    match state().slab.get(h) {
        Some(bm) => bitmap_select(bm, rank),
        None => -1.0,
    }
}

#[no_mangle]
pub extern "C" fn handle_range_cardinality(h: u32, start: f64, end: f64) -> f64 {
    let (s, e) = match parse_range_clamped(start, end) {
        Some(r) => r,
        None => return 0.0,
    };
    match state().slab.get(h) {
        Some(bm) => bitmap_range_cardinality(bm, s, e) as f64,
        None => 0.0,
    }
}

#[no_mangle]
pub extern "C" fn handle_range_u32(h: u32, offset: f64, limit: u32, out_ptr: u32) -> u32 {
    let off = parse_offset_u64(offset);
    match state().slab.get(h) {
        Some(bm) => bitmap_range_u32(bm, off, limit, out_ptr as *mut u32),
        None => 0,
    }
}

#[no_mangle]
pub extern "C" fn handle_to_u32_reversed(
    h: u32,
    skip_from_end: f64,
    limit: u32,
    out_ptr: u32,
) -> u32 {
    let skip = parse_offset_u64(skip_from_end);
    match state().slab.get(h) {
        Some(bm) => bitmap_to_u32_reversed(bm, skip, limit, out_ptr as *mut u32),
        None => 0,
    }
}

#[no_mangle]
pub extern "C" fn handle_statistics(h: u32, out_f64_ptr: u32) {
    match state().slab.get(h) {
        Some(bm) => bitmap_statistics(bm, out_f64_ptr as *mut f64),
        None => {
            let empty = OwnedBitmap::new();
            bitmap_statistics(&empty, out_f64_ptr as *mut f64);
        }
    }
}

#[no_mangle]
pub extern "C" fn handle_iter_chunk(
    h: u32,
    container_idx: u32,
    inner_idx: u32,
    out_ptr: u32,
    limit: u32,
    reverse: u32,
    state_out_ptr: u32,
) -> u32 {
    match state().slab.get(h) {
        Some(bm) => bitmap_iter_chunk(
            bm,
            container_idx,
            inner_idx,
            out_ptr as *mut u32,
            limit,
            reverse != 0,
            state_out_ptr as *mut u32,
        ),
        None => 0,
    }
}
