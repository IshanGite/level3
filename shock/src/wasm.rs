//! The browser's door. Numbers go in and out as 64-bit floats, which hold every whole number used here exactly.
#![allow(static_mut_refs)] // a WebAssembly instance has one thread
use crate::{book::*, cascade, search::*};
use std::rc::Rc;

static mut BOOK: Option<Book> = None;
static mut SEARCH: Option<Search> = None;
static mut IN: Vec<f64> = Vec::new();
static mut OUT: Vec<f64> = Vec::new();

/// Room for `n` numbers. Fill it, then call one of the functions below.
#[no_mangle]
pub extern "C" fn input(n: usize) -> *mut f64 {
    unsafe {
        IN = vec![0.0; n];
        IN.as_mut_ptr()
    }
}
#[no_mangle]
pub extern "C" fn output() -> *const f64 {
    unsafe { OUT.as_ptr() }
}
fn give(v: Vec<f64>) -> usize {
    unsafe {
        OUT = v;
        OUT.len()
    }
}

/// In: funds, names, then assets, equity, debt for each fund, then fund, name, dollars for each position. Returns 1 if it makes sense.
#[no_mangle]
pub extern "C" fn load() -> u32 {
    let x = unsafe { &IN };
    if x.len() < 2 || x[0] < 0.0 || x[0] > 1e5 || x[1] < 0.0 || x[1] > 1e7 || x.len() < 2 + 3 * x[0] as usize {
        return 0;
    }
    let (n, names) = (x[0] as usize, x[1] as usize);
    let funds = x[2..2 + 3 * n].chunks_exact(3).map(|f| Fund { assets: f[0], equity: f[1], debt: f[2] }).collect();
    let held: Vec<_> = x[2 + 3 * n..].chunks_exact(3).map(|p| (p[0] as u32, p[1] as u32, p[2])).collect();
    unsafe {
        SEARCH = None;
        BOOK = Book::new(funds, names, &held).ok();
        BOOK.is_some() as u32
    }
}

/// In: what is left of each name, from 0 to 1. Out: settled, rounds, then breached, selling, lost, sold for each round,
/// then a price per name, then share sold, equity and first round under the floor for each fund.
#[no_mangle]
pub extern "C" fn spread(impact: f64) -> usize {
    let (Some(b), keep) = (unsafe { &BOOK }, unsafe { &IN }) else { return 0 };
    if keep.len() != b.names {
        return 0;
    }
    let o = cascade::run(b, keep, impact);
    let mut v = vec![o.settled as u8 as f64, o.rounds.len() as f64];
    v.extend(o.rounds.iter().flat_map(|r| [r.breached as f64, r.selling as f64, r.lost, r.sold]));
    v.extend(o.price);
    v.extend(o.share);
    v.extend(o.equity);
    v.extend(o.when.iter().map(|w| *w as f64));
    give(v)
}

#[no_mangle]
pub extern "C" fn ask(recovery: f64, k: usize) -> usize {
    let Some(b) = (unsafe { &BOOK }) else { return 0 };
    unsafe { SEARCH = Some(Search::new(Question::new(b, recovery, k))) };
    step(0)
}
/// Out: done, impossible, proven lower bound, cases looked at, cases in the proof, then the smallest set found.
#[no_mangle]
pub extern "C" fn step(count: usize) -> usize {
    let Some(s) = (unsafe { &mut SEARCH }) else { return 0 };
    s.step(count);
    let mut v = vec![s.done() as u8 as f64, s.impossible as u8 as f64, s.lower() as f64, s.cases as f64, s.proof().len() as f64];
    v.extend(s.best.iter().map(|j| *j as f64));
    give(v)
}
/// Out: how many sets of weights, those weights, then for each case: which weights, how many decisions, and the
/// decisions as 4 x id + 2 if it is a name + 1 if chosen.
#[no_mangle]
pub extern "C" fn proof() -> usize {
    let Some(s) = (unsafe { &SEARCH }) else { return 0 };
    let (mut sets, mut tail, mut n) = (Vec::new(), Vec::new(), 0usize);
    let mut seen = std::collections::HashMap::new();
    for c in s.proof() {
        let at = *seen.entry(Rc::as_ptr(&c.weight) as *const i64).or_insert_with(|| {
            sets.extend(c.weight.iter().map(|w| *w as f64));
            n += 1;
            n - 1
        });
        tail.extend([at as f64, c.path.len() as f64]);
        tail.extend(c.path.iter().map(|d| (4 * d.id + 2 * d.name as u32 + d.yes as u32) as f64));
    }
    let mut v = vec![n as f64];
    v.append(&mut sets);
    v.append(&mut tail);
    give(v)
}
