//! The browser's door. Numbers go in and out as 64-bit floats.
#![allow(static_mut_refs)] // a WebAssembly instance has one thread
use crate::{desk::*, model::Obs};

static mut IN: Vec<f64> = Vec::new();
static mut OUT: Vec<f64> = Vec::new();
/// Each asset: is it a share, its first row, its rows.
static mut DESK: Vec<(bool, usize, Vec<Row>)> = Vec::new();

/// Room for `n` numbers. Fill it, then call `load`.
#[no_mangle]
pub extern "C" fn input(n: usize) -> *mut f64 {
    unsafe { IN = vec![0.0; n]; IN.as_mut_ptr() }
}
#[no_mangle]
pub extern "C" fn output() -> *const f64 { unsafe { OUT.as_ptr() } }

/// In, ten numbers a row, sorted by asset: asset, is a share, line, class, firm, date, public day, next date, log value, log weight.
/// Returns the number of assets.
#[no_mangle]
pub extern "C" fn load() -> usize {
    unsafe {
        DESK = Vec::new();
        for (i, r) in IN.chunks_exact(10).enumerate() {
            if i == 0 || r[0] != IN[10 * (i - 1)] { DESK.push((r[1] == 1.0, i, vec![])); }
            DESK.last_mut().unwrap().2.push(Row { known: r[6] as i32, next: r[7] as i32, o: Obs { line: r[2] as u32, class: r[3] as u32, firm: r[4] as u32, day: r[5] as i32, y: r[8], w: r[9] } });
        }
        IN = Vec::new();
        DESK.len()
    }
}
fn give(first: usize, calls: Vec<Call>) -> usize {
    let v: Vec<f64> = calls.iter().flat_map(|c| [(first + c.at) as f64, c.last, c.guess, c.band, c.news as f64, c.blank as f64]).collect();
    unsafe { OUT = v; OUT.len() }
}
/// Out, six numbers a line: row, log of the last value, log of the guess, half the range, news, and 1 if out of the model's view.
#[no_mangle]
pub extern "C" fn now(asset: usize) -> usize {
    let Some((share, first, rows)) = (unsafe { DESK.get(asset) }) else { return 0 };
    give(*first, crate::desk::now(*share, rows, i32::MAX))
}
/// The same six numbers for every filing that could have been predicted, as seen the evening before it.
#[no_mangle]
pub extern "C" fn past(asset: usize) -> usize {
    let Some((share, first, rows)) = (unsafe { DESK.get(asset) }) else { return 0 };
    give(*first, crate::desk::past(*share, rows))
}
/// The day, then the same six numbers, for one line on every day a filing arrived.
#[no_mangle]
pub extern "C" fn path(asset: usize, line: u32) -> usize {
    let Some((share, first, rows)) = (unsafe { DESK.get(asset) }) else { return 0 };
    let v: Vec<f64> = crate::desk::path(*share, rows, line).iter().flat_map(|(d, c)| [*d as f64, (first + c.at) as f64, c.last, c.guess, c.band, c.news as f64, c.blank as f64]).collect();
    unsafe { OUT = v; OUT.len() }
}
/// Two numbers a row in use: row, and what later splits add to its log value.
#[no_mangle]
pub extern "C" fn shifts(asset: usize) -> usize {
    let Some((_, first, rows)) = (unsafe { DESK.get(asset) }) else { return 0 };
    let v: Vec<f64> = crate::desk::shifts(rows).iter().flat_map(|(i, d)| [(first + i) as f64, *d]).collect();
    unsafe { OUT = v; OUT.len() }
}
