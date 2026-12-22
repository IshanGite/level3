//! After loading, moving the clock must not touch the memory allocator.
use rewind::{engine::Engine, mix, tape::{Event, Filing, Instrument, Kind, Tape}};
use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};

struct Counting;
static CALLS: AtomicUsize = AtomicUsize::new(0);
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        CALLS.fetch_add(1, Relaxed);
        System.alloc(l)
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        System.dealloc(p, l)
    }
}
#[global_allocator]
static A: Counting = Counting;

#[test]
fn seeking_never_allocates() {
    let mut t = Tape::default();
    t.instruments = (0..50).map(|i| Instrument { kind: Kind::Share, asset: i, key: String::new(), name: String::new(), class: String::new() }).collect();
    t.holders = vec![Default::default(); 20];
    for f in 0..2_000u32 {
        t.filings.push(Filing::parse(&format!("0000000001-24-{f:06}"), 1, 19_000 + f as i32 / 2).unwrap());
        for k in 0..5 {
            let r = mix(u64::from(f * 5 + k));
            t.events.push(Event { filing: f, instrument: (r % 50) as u32, holder: f % 20, as_of: 18_990 + f as i32 / 2, value: (r >> 32) as f64 / 1e6, weight: 10.0 });
        }
    }
    let mut e = Engine::new(t).unwrap();
    let before = CALLS.load(Relaxed);
    let mut moved = 0;
    for k in 0..5_000 {
        e.seek(18_900 + (mix(k) % 1_500) as i32);
        moved += e.moved;
    }
    let calls = CALLS.load(Relaxed) - before;
    assert!(moved > 100_000);
    assert_eq!(calls, 0);
}
