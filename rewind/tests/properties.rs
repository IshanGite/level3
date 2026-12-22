//! The engine is checked against a slow, obvious version written straight from the rule:
//! for every holder and asset, take the newest filing public by the day; drop it after 200 days.
use rewind::codec::{get_floats, get_ints, put_floats, put_ints, Reader};
use rewind::engine::Engine;
use rewind::mix;
use rewind::tape::{Event, Filing, Instrument, Kind, Tape};
use std::collections::BTreeMap;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 += 1;
        mix(self.0)
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
}

/// A small, nasty market: late filings, corrections, ties, zero values, periods filed out of order.
fn market(seed: u64) -> Tape {
    let mut r = Rng(seed << 32);
    let (ni, nh) = (1 + r.below(8) as u32, 1 + r.below(6) as u32);
    let mut t = Tape::default();
    for i in 0..ni {
        let share = i >= ni / 2;
        let asset = if share { ni / 2 + (i - ni / 2) / 2 } else { i }; // two classes to a company
        t.instruments.push(Instrument { kind: if share { Kind::Share } else { Kind::Loan }, asset, key: format!("k{asset}"), name: "é \"x\"".into(), class: if share { format!("Class {i}") } else { String::new() } });
    }
    t.holders = (0..nh).map(|h| (format!("h{h}"), format!("Holder {h}"))).collect();
    let mut known = 19_000;
    for f in 0..r.below(120) as u32 {
        known += r.below(40) as i32 * (r.below(2) as i32);
        t.filings.push(Filing::parse(&format!("{:010}-24-{f:06}", 9_999_999_000 + r.below(9)), 7, known).unwrap());
        let (holder, as_of) = (r.below(u64::from(nh)) as u32, known - (r.below(9) * 30) as i32);
        for _ in 0..r.below(5) {
            let value = [0.0, 1.0 / 3.0, 97.25, 100.0, 89.999, 12.5][r.below(6) as usize] * (1.0 + r.below(3) as f64);
            t.events.push(Event { filing: f, instrument: r.below(u64::from(ni)) as u32, holder, as_of, value, weight: 1.0 + r.below(1 << 30) as f64 / 8.0 });
        }
    }
    t
}

/// The rule, spelled out: instrument -> live event numbers.
fn truth(t: &Tape, day: i32) -> BTreeMap<u32, Vec<u32>> {
    let mut newest: BTreeMap<(u32, bool, u32), (i32, u32)> = BTreeMap::new();
    let group = |e: &Event| (t.instruments[e.instrument as usize].asset, t.instruments[e.instrument as usize].kind == Kind::Share, e.holder);
    let public = || t.events.iter().enumerate().filter(|(_, e)| t.filings[e.filing as usize].known <= day);
    for (_, e) in public() {
        let best = newest.entry(group(e)).or_insert((i32::MIN, 0));
        *best = (*best).max((e.as_of, e.filing));
    }
    let mut out: BTreeMap<u32, Vec<u32>> = BTreeMap::new();
    for (i, e) in public() {
        if newest[&group(e)] == (e.as_of, e.filing) && day - e.as_of <= 200 {
            out.entry(e.instrument).or_default().push(i as u32);
        }
    }
    out
}

fn check(e: &Engine, t: &Tape) {
    let want = truth(t, e.day);
    let mut hash_input = Vec::new();
    let mut gap = [0i128; 2];
    for i in 0..t.instruments.len() {
        let mut got: Vec<u32> = e.live(i).map(|q| q.event).collect();
        let values: Vec<f64> = e.live(i).map(|q| q.value).collect();
        assert!(values.is_sorted(), "strip out of order");
        got.sort_unstable();
        let w = want.get(&(i as u32)).cloned().unwrap_or_default();
        assert_eq!(got, w, "instrument {i} on day {}", e.day);
        let s = e.stats[i];
        assert_eq!(s.quotes as usize, w.len());
        if let (Some(&lo), Some(&hi)) = (values.first(), values.last()) {
            assert_eq!((s.low, s.high), (lo, hi));
            let (a, b) = (values[(values.len() - 1) / 2], values[values.len() / 2]);
            assert_eq!(s.median, a + (b - a) * 0.5);
        }
        let who: std::collections::BTreeSet<u32> = w.iter().map(|&k| t.events[k as usize].holder).collect();
        assert_eq!(s.holders as usize, who.len());
        if who.len() > 1 && s.median > 0.0 {
            gap[usize::from(t.instruments[i].kind == Kind::Share)] +=
                e.live(i).map(|q| i128::from(q.cents) * ((q.value - s.median).abs() / s.median * 1e6).round().min(1e6) as i128).sum::<i128>();
        }
        hash_input.extend(got);
    }
    assert_eq!([e.totals[0].gap, e.totals[1].gap], gap, "one holder alone is not a disagreement");
    let lit = e.points.iter().filter(|p| p.size >= 0.0).count();
    assert_eq!(lit, hash_input.len(), "the picture must show exactly the live quotes");
    assert_eq!(e.totals[0].quotes + e.totals[1].quotes, lit as i64);
}

#[test]
fn every_day_matches_the_rule_in_both_directions() {
    for seed in 0..150 {
        let t = market(seed);
        let mut e = Engine::new(t.clone()).unwrap();
        let (a, z) = (18_990, e.span().1 + 420);
        let step = 1 + (seed as i32 % 7);
        for d in (a..z).step_by(step as usize) {
            e.seek(d);
            check(&e, &t);
        }
        assert_eq!(e.totals[0].quotes + e.totals[1].quotes, 0, "everything goes stale in the end");
        for d in (a..z).rev().step_by(step as usize) {
            e.seek(d);
            check(&e, &t);
        }
    }
}

#[test]
fn the_route_does_not_matter() {
    for seed in 0..150 {
        let t = market(seed);
        let mut r = Rng(seed);
        let mut walker = Engine::new(t.clone()).unwrap();
        for _ in 0..60 {
            let d = 18_990 + r.below(3_000) as i32;
            walker.seek(d);
            let mut direct = Engine::new(t.clone()).unwrap();
            direct.seek(d);
            assert_eq!((walker.hash, walker.totals), (direct.hash, direct.totals), "exact, not approximate");
            assert_eq!(walker.stats, direct.stats);
            assert_eq!(walker.points, direct.points);
            check(&walker, &t);
        }
    }
}

#[test]
fn columns_survive_the_round_trip_bit_for_bit() {
    let mut r = Rng(1);
    for n in [0, 1, 127, 128, 129, 1000] {
        for bits in [0, 1, 7, 33, 63, 64] {
            let v: Vec<u64> = (0..n).map(|_| if bits == 0 { 5 } else { r.next() >> (64 - bits) }).collect();
            let mut b = Vec::new();
            put_ints(&mut b, &v);
            assert_eq!(get_ints(&mut Reader::new(&b), n).unwrap(), v);
        }
        let odd = [0.1 + 0.2, -0.0, 1e300, f64::MIN_POSITIVE, f64::NAN, f64::INFINITY, 1.0 / 3.0, 9_007_199_254_740_993.0];
        let v: Vec<f64> = (0..n).map(|i| if i % 9 == 0 { odd[i / 9 % 8] } else { r.below(100_000) as f64 / 100.0 }).collect();
        let mut b = Vec::new();
        put_floats(&mut b, &v);
        let back = get_floats(&mut Reader::new(&b), n).unwrap();
        assert!(back.iter().zip(&v).all(|(a, b)| a.to_bits() == b.to_bits()));
    }
}

#[test]
fn a_tape_reads_back_as_written() {
    for seed in 0..100 {
        let t = market(seed);
        assert_eq!(Tape::read(&t.write()).unwrap(), t);
    }
}

#[test]
fn damaged_files_are_refused_and_never_crash() {
    let good = (0..).map(market).find(|t| t.events.len() > 60).unwrap().write();
    for n in 0..good.len() {
        assert!(Tape::read(&good[..n]).is_err(), "cut at {n}");
    }
    let mut r = Rng(9);
    let mut accepted = 0;
    for _ in 0..60_000 {
        let mut b = good.clone();
        for _ in 0..1 + r.below(4) {
            let i = 16 + r.below(b.len() as u64 - 16) as usize;
            b[i] = r.next() as u8;
        }
        if b != good {
            assert!(Tape::read(&b).is_err(), "the checksum must catch this");
        }
        // Now skip the checksum, as an attacker who fixed it up would. Bad bytes may still form a
        // valid tape; then the engine must run on it.
        if let Ok(mut e) = Tape::read_body(&mut Reader::new(&b[16..])).and_then(Engine::new) {
            accepted += 1;
            let (a, z) = e.span();
            [a, z, a - 1, (a + z) / 2, i32::MAX, i32::MIN].iter().for_each(|&d| e.seek(d));
        }
    }
    assert!(accepted > 100, "the test should reach the engine, got {accepted}");
}
