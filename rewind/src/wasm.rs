//! The browser's door. One engine per instance; JavaScript reads results straight out of this memory.
#![allow(static_mut_refs)] // a WebAssembly instance has one thread
use crate::engine::Engine;
use crate::tape::Tape;

static mut ENGINE: Option<Engine> = None;
static mut TEXT: Vec<u8> = Vec::new();
static mut HISTORY: Vec<f32> = Vec::new();

fn engine() -> &'static mut Engine {
    unsafe { ENGINE.as_mut().expect("load a tape first") }
}
fn say(s: String) -> *const u8 {
    unsafe {
        TEXT = s.into_bytes();
        TEXT.as_ptr()
    }
}
fn quote(s: &str) -> String {
    let mut o = String::from("\"");
    for c in s.chars() {
        match c {
            '"' | '\\' => o.extend(['\\', c]),
            c if c < ' ' => o += &format!("\\u{:04x}", c as u32),
            c => o.push(c),
        }
    }
    o + "\""
}

#[no_mangle]
pub extern "C" fn alloc(n: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; n].into_boxed_slice()) as *mut u8
}

/// Takes ownership of `n` bytes from `alloc`. Returns 1 on success; otherwise `text` says what was wrong.
/// # Safety
/// `p` must come from `alloc(n)` and must not be used again.
#[no_mangle]
pub unsafe extern "C" fn load(p: *mut u8, n: usize) -> u32 {
    let bytes = Box::from_raw(std::ptr::slice_from_raw_parts_mut(p, n));
    match Tape::read(&bytes).and_then(Engine::new) {
        Ok(e) => {
            ENGINE = Some(e);
            1
        }
        Err(e) => {
            say(e.to_string());
            0
        }
    }
}
#[no_mangle]
pub extern "C" fn text() -> *const u8 {
    unsafe { TEXT.as_ptr() }
}
#[no_mangle]
pub extern "C" fn text_len() -> usize {
    unsafe { TEXT.len() }
}
#[no_mangle]
pub extern "C" fn seek(day: i32) -> usize {
    engine().seek(day);
    engine().moved
}
#[no_mangle]
pub extern "C" fn points() -> *const u8 {
    engine().points.as_ptr().cast()
}
#[no_mangle]
pub extern "C" fn points_len() -> usize {
    engine().points.len()
}
#[no_mangle]
pub extern "C" fn first_share() -> usize {
    engine().first_share_slot
}
#[no_mangle]
pub extern "C" fn stats() -> *const u8 {
    engine().stats.as_ptr().cast()
}

/// Everything fixed about the tape, once, as JSON.
#[no_mangle]
pub extern "C" fn about() -> *const u8 {
    let e = engine();
    let (first, last) = e.span();
    let ins: Vec<String> = e.tape.instruments.iter().map(|i| format!("[{},{},{}]", quote(&i.key), quote(&i.name), quote(&i.class))).collect();
    say(format!(
        "{{\"first\":{first},\"last\":{last},\"events\":{},\"stretches\":{},\"filings\":{},\"holders\":{},\"memory\":{},\"instruments\":[{}]}}",
        e.tape.events.len(), e.quotes.len(), e.tape.filings.len(), e.tape.holders.len(), e.memory(), ins.join(",")
    ))
}

/// Totals for the current day.
#[no_mangle]
pub extern "C" fn totals() -> *const u8 {
    let e = engine();
    let one = |t: &crate::engine::Total| {
        let gap = t.disagreement();
        format!(
            "{{\"quotes\":{},\"instruments\":{},\"cents\":{},\"lowCents\":{},\"contested\":{},\"contestedCents\":\"{}\",\"gap\":\"{}\",\"disagreement\":{}}}",
            t.quotes, t.instruments, t.cents, t.low_cents, t.contested, t.contested_cents, t.gap, if gap.is_nan() { "null".into() } else { gap.to_string() }
        )
    };
    say(format!("{{\"hash\":\"{:016x}\",\"loan\":{},\"share\":{}}}", e.hash, one(&e.totals[0]), one(&e.totals[1])))
}

/// The quote in one slot: who said it, and the filing that proves it.
#[no_mangle]
pub extern "C" fn describe(slot: usize) -> *const u8 {
    let e = engine();
    let q = match e.points.get(slot) {
        Some(p) if p.size >= 0.0 => &e.quotes[e.slots[slot] as usize],
        _ => return say("null".into()),
    };
    let ev = &e.tape.events[q.event as usize];
    let f = &e.tape.filings[ev.filing as usize];
    let h = &e.tape.holders[q.holder as usize];
    say(format!(
        "{{\"instrument\":{},\"holder\":{},\"holderName\":{},\"value\":{},\"cents\":{},\"asOf\":{},\"filed\":{},\"accession\":\"{}\",\"cik\":{}}}",
        q.instrument, quote(&h.0), quote(&h.1), q.value, q.cents, ev.as_of, q.from, f.text(), f.cik
    ))
}

/// Play every day once and record both disagreement series: [loan, share] per day, NaN where nothing is contested.
#[no_mangle]
pub extern "C" fn history(from: i32, to: i32) -> *const f32 {
    let e = engine();
    let back = e.day;
    unsafe {
        HISTORY = Vec::with_capacity((to - from + 1).max(0) as usize * 2);
        for d in from..=to {
            e.seek(d);
            HISTORY.extend(e.totals.iter().map(|t| if t.contested < 5 { f32::NAN } else { t.disagreement() as f32 }));
        }
        e.seek(back);
        HISTORY.as_ptr()
    }
}

/// `n` jumps to random days, for timing from outside. Ends where it started.
#[no_mangle]
pub extern "C" fn jump_around(n: u32, seed: u32) {
    let e = engine();
    let (back, (first, last)) = (e.day, e.span());
    for k in 0..n {
        e.seek(first + (crate::mix(u64::from(seed) << 32 | u64::from(k)) % (last - first + 1) as u64) as i32);
    }
    e.seek(back);
}
