//! The live market. `seek` moves it to any day; everything else reads what is there.
//!
//! Rules that keep it exact:
//!   * Money is whole cents and distances are whole millionths, summed in 128-bit integers. Nothing is
//!     ever added to a floating-point total, so a thousand trips back and forth leave no drift.
//!   * Every quote has a fixed random 64-bit number. The state hash is the XOR of the live ones, so two
//!     routes to the same day must end on the same hash.
//!   * After loading, moving the clock allocates no memory: each instrument owns a fixed strip of
//!     slots, sized for its busiest day.
use crate::codec::Res;
use crate::mix;
use crate::tape::{Kind, Tape};
use crate::timeline::{Quote, Timeline};

/// One instrument on the current day. Laid out for JavaScript to read in place (40 bytes).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Stat {
    pub median: f64,
    pub low: f64,
    pub high: f64,
    pub cents: i64,
    pub quotes: u32,
    pub holders: u32,
}

/// One slot as the graphics card reads it (16 bytes). An empty slot has size -1.
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Point {
    pub x: f32,     // 0 to 1: instruments in the order they first appeared, so position never hints at the future
    pub y: f32,     // loans: % of face. Shares: natural log of value over the median.
    pub size: f32,  // log10 of dollars
    pub filed: f32, // the day it became public
}
const EMPTY: Point = Point { x: 0.0, y: 0.0, size: -1.0, filed: 0.0 };

/// Exact totals for one kind of asset.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Total {
    pub quotes: i64,
    pub instruments: i64,
    pub cents: i128,
    pub low_cents: i128,       // loans only: dollars valued under 90
    pub contested: i64,        // instruments valued by two or more holders
    pub contested_cents: i128,
    pub gap: i128,             // over contested instruments: cents times distance from the median, in millionths, counted at most 100%
}

impl Total {
    /// How far the average contested dollar sits from the median value of the same thing, in %.
    pub fn disagreement(&self) -> f64 {
        if self.contested_cents == 0 { f64::NAN } else { self.gap as f64 / self.contested_cents as f64 / 1e4 }
    }
    fn add(&mut self, o: &Total, sign: i64) {
        let s = i128::from(sign);
        self.quotes += sign * o.quotes;
        self.instruments += sign * o.instruments;
        self.cents += s * o.cents;
        self.low_cents += s * o.low_cents;
        self.contested += sign * o.contested;
        self.contested_cents += s * o.contested_cents;
        self.gap += s * o.gap;
    }
}

pub struct Engine {
    pub tape: Tape,
    pub quotes: Vec<Quote>,
    by_end: Vec<u32>,
    share: Vec<bool>,
    x: Vec<f32>,
    base: Vec<u32>,       // where each instrument's strip starts; one extra entry marks the end
    len: Vec<u32>,
    pub slots: Vec<u32>,  // quote numbers, each strip sorted by value
    pub points: Vec<Point>,
    pub stats: Vec<Stat>,
    part: Vec<Total>,     // what each instrument currently adds to the totals
    pub totals: [Total; 2],
    dirty: Vec<u32>,
    is_dirty: Vec<bool>,
    seen: Vec<u32>,       // per holder: the last count that saw it
    stamp: u32,
    pub first_share_slot: usize,
    pub day: i32,
    pub hash: u64,
    pub moved: usize,     // quotes that opened or closed in the last seek
}

impl Engine {
    pub fn new(tape: Tape) -> Res<Engine> {
        let Timeline { quotes, by_end, room } = Timeline::build(&tape)?;
        let n = tape.instruments.len();
        let share: Vec<bool> = tape.instruments.iter().map(|i| i.kind == Kind::Share).collect();

        // Strips in order of first appearance, loans first.
        let mut first = vec![u32::MAX; n];
        for (k, q) in quotes.iter().enumerate().rev() {
            first[q.instrument as usize] = k as u32;
        }
        let mut order: Vec<u32> = (0..n as u32).collect();
        order.sort_unstable_by_key(|&i| (share[i as usize], first[i as usize], i));
        let loans = share.iter().filter(|s| !**s).count();
        let (mut base, mut x, mut at, mut first_share_slot) = (vec![0u32; n], vec![0f32; n], 0u32, 0);
        for (k, &i) in order.iter().enumerate() {
            let i = i as usize;
            if k == loans {
                first_share_slot = at as usize;
            }
            let (pos, of) = if share[i] { (k - loans, n - loans) } else { (k, loans) };
            x[i] = (pos as f32 + 0.5) / of as f32;
            base[i] = at;
            at += room[i];
        }
        if loans == n {
            first_share_slot = at as usize;
        }

        Ok(Engine {
            x, base, share, by_end, first_share_slot,
            len: vec![0; n],
            slots: vec![0; at as usize],
            points: vec![EMPTY; at as usize],
            stats: vec![Stat::default(); n],
            part: vec![Total::default(); n],
            totals: [Total::default(); 2],
            dirty: Vec::with_capacity(n),
            is_dirty: vec![false; n],
            seen: vec![0; tape.holders.len()],
            stamp: 0,
            day: i32::MIN,
            hash: 0,
            moved: 0,
            tape, quotes,
        })
    }

    /// Show the market as it was publicly known at the end of `day`.
    pub fn seek(&mut self, day: i32) {
        let (lo, hi) = (self.day.min(day), self.day.max(day));
        let q = &self.quotes;
        let opens = q.partition_point(|q| q.from <= lo)..q.partition_point(|q| q.from <= hi);
        let until = |&i: &u32| q[i as usize].until;
        let closes = self.by_end.partition_point(|i| until(i) <= lo)..self.by_end.partition_point(|i| until(i) <= hi);
        self.moved = 0;
        // Quotes that both open and close between the two days are skipped. Removing before adding
        // keeps every strip within the room reserved for its busiest day, in both directions.
        if day >= self.day {
            self.closing(closes, lo, false);
            self.opening(opens, hi, true);
        } else {
            self.opening(opens, hi, false);
            self.closing(closes, lo, true);
        }
        self.day = day;
        self.settle();
    }

    fn opening(&mut self, range: std::ops::Range<usize>, hi: i32, add: bool) {
        for k in range {
            if self.quotes[k].until > hi {
                self.flip(k as u32, add);
            }
        }
    }
    fn closing(&mut self, range: std::ops::Range<usize>, lo: i32, add: bool) {
        for k in range {
            let i = self.by_end[k];
            if self.quotes[i as usize].from <= lo {
                self.flip(i, add);
            }
        }
    }

    /// Put one quote into its strip, or take it out, keeping the strip sorted by value.
    fn flip(&mut self, id: u32, add: bool) {
        let q = &self.quotes;
        let i = q[id as usize].instrument as usize;
        let (base, len) = (self.base[i] as usize, self.len[i] as usize);
        let key = |s: u32| (q[s as usize].value, s);
        let me = key(id);
        let at = self.slots[base..base + len].partition_point(|&s| {
            let k = key(s);
            k.0 < me.0 || (k.0 == me.0 && k.1 < me.1)
        }) + base;
        if add {
            self.slots.copy_within(at..base + len, at + 1);
            self.slots[at] = id;
            self.len[i] += 1;
        } else {
            debug_assert_eq!(self.slots[at], id);
            self.slots.copy_within(at + 1..base + len, at);
            self.len[i] -= 1;
        }
        self.hash ^= mix(u64::from(id));
        self.moved += 1;
        if !std::mem::replace(&mut self.is_dirty[i], true) {
            self.dirty.push(i as u32);
        }
    }

    /// Recompute only the instruments that changed.
    fn settle(&mut self) {
        while let Some(i) = self.dirty.pop() {
            let i = i as usize;
            self.is_dirty[i] = false;
            let (base, len) = (self.base[i] as usize, self.len[i] as usize);
            let strip = &self.slots[base..base + len];
            let val = |k: usize| self.quotes[strip[k] as usize].value;
            let mut stat = Stat::default();
            let mut part = Total::default();
            if len > 0 {
                let (a, b) = (val((len - 1) / 2), val(len / 2));
                stat = Stat { median: a + (b - a) * 0.5, low: val(0), high: val(len - 1), cents: 0, quotes: len as u32, holders: 0 };
                part.quotes = len as i64;
                part.instruments = 1;
                if self.stamp == u32::MAX {
                    self.seen.fill(0);
                    self.stamp = 0;
                }
                self.stamp += 1;
                for &s in strip {
                    let q = &self.quotes[s as usize];
                    // Funds write worthless holdings down to $0.00001 instead of zero. One fund still saying $16.80 is then
                    // a million times the median, so no single distance may count for more than 100%.
                    let off = if stat.median > 0.0 { ((q.value - stat.median).abs() / stat.median * 1e6).round().min(1e6) } else { 0.0 };
                    stat.cents += q.cents;
                    part.gap += i128::from(q.cents) * off as i128;
                    if !self.share[i] && q.value < 90.0 {
                        part.low_cents += i128::from(q.cents);
                    }
                    if std::mem::replace(&mut self.seen[q.holder as usize], self.stamp) != self.stamp {
                        stat.holders += 1;
                    }
                }
                part.cents = i128::from(stat.cents);
                if stat.holders > 1 {
                    part.contested = 1;
                    part.contested_cents = part.cents;
                } else {
                    part.gap = 0;
                }
            }
            for (k, p) in self.points[base..self.slots.len().min(base + self.stats[i].quotes.max(len as u32) as usize)].iter_mut().enumerate() {
                *p = if k < len {
                    let q = &self.quotes[strip[k] as usize];
                    let y = if self.share[i] { (q.value.max(1e-9) / stat.median.max(1e-9)).ln() } else { q.value };
                    Point { x: self.x[i], y: y as f32, size: (q.cents as f64 / 100.0).max(1.0).log10() as f32, filed: q.from as f32 }
                } else {
                    EMPTY
                };
            }
            let t = &mut self.totals[usize::from(self.share[i])];
            t.add(&self.part[i], -1);
            t.add(&part, 1);
            self.part[i] = part;
            self.stats[i] = stat;
        }
    }

    /// The live quotes of one instrument, lowest value first.
    pub fn live(&self, instrument: usize) -> impl Iterator<Item = &Quote> {
        let b = self.base[instrument] as usize;
        self.slots[b..b + self.len[instrument] as usize].iter().map(|&s| &self.quotes[s as usize])
    }

    /// First and last day on which anything opens or closes.
    pub fn span(&self) -> (i32, i32) {
        (self.quotes.first().map_or(0, |q| q.from), self.quotes.last().map_or(0, |q| q.from))
    }

    pub fn memory(&self) -> usize {
        use std::mem::size_of_val as s;
        s(&*self.quotes) + s(&*self.by_end) + s(&*self.slots) + s(&*self.points) + s(&*self.stats) + s(&*self.part) + s(&*self.tape.events)
            + s(&*self.tape.filings) + s(&*self.tape.instruments) + s(&*self.len) + s(&*self.base) + s(&*self.x) + s(&*self.seen)
    }
}
