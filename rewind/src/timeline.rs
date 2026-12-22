//! Turns filed values into stretches of days, and lays them out so the engine never searches.
use crate::codec::Res;
use crate::tape::{Kind, Tape};

/// A value may be used for this many days after the date it describes. Same rule as sql/book.sql.
pub const FRESH: i32 = 200;

/// One value and the days it is live: from <= day < until.
#[derive(Clone, Copy, Debug)]
pub struct Quote {
    pub instrument: u32,
    pub holder: u32,
    pub value: f64,
    pub cents: i64,
    pub from: i32,
    pub until: i32,
    pub event: u32, // its place on the tape, for looking up the filing
}

pub struct Timeline {
    pub quotes: Vec<Quote>,  // sorted by `from`
    pub by_end: Vec<u32>,    // the same quotes, sorted by `until`
    pub room: Vec<u32>,      // most quotes ever live at once, per instrument
}

impl Timeline {
    pub fn build(tape: &Tape) -> Res<Timeline> {
        // One holder's filings on one asset, oldest first. A later period beats an earlier one;
        // within a period the later filing is a correction and wins.
        let e = &tape.events;
        let group = |i: u32| {
            let x = &e[i as usize];
            (tape.instruments[x.instrument as usize].asset, tape.instruments[x.instrument as usize].kind == Kind::Share, x.holder)
        };
        let rank = |i: u32| (e[i as usize].as_of, e[i as usize].filing);
        let known = |i: u32| tape.filings[e[i as usize].filing as usize].known;
        let mut order: Vec<u32> = (0..e.len() as u32).collect();
        order.sort_unstable_by_key(|&i| (group(i), rank(i), i));

        // Walk backwards, carrying the first day on which anything that outranks us was public.
        let mut until = vec![0i32; e.len()];
        let (mut beaten, mut same) = (i32::MAX, i32::MAX); // by higher ranks; by this rank, for the next one down
        for k in (0..order.len()).rev() {
            let i = order[k];
            match order.get(k + 1) {
                Some(&j) if group(j) == group(i) => {
                    if rank(j) != rank(i) {
                        beaten = same; // already the earliest of every higher rank
                    }
                }
                _ => (beaten, same) = (i32::MAX, i32::MAX),
            }
            same = same.min(known(i));
            until[i as usize] = beaten.min(e[i as usize].as_of + FRESH + 1);
        }

        // Events are already in filing order, so `quotes` comes out sorted by `from`.
        let mut quotes = Vec::with_capacity(e.len());
        for (i, x) in e.iter().enumerate() {
            let per = if tape.instruments[x.instrument as usize].kind == Kind::Loan { 100.0 } else { 1.0 };
            let dollars = x.weight * x.value / per;
            if dollars > 1e15 {
                return Err("position too large");
            }
            let q = Quote { instrument: x.instrument, holder: x.holder, value: x.value, cents: (dollars * 100.0).round() as i64, from: known(i as u32), until: until[i], event: i as u32 };
            if q.from < q.until {
                quotes.push(q);
            }
        }
        let mut by_end: Vec<u32> = (0..quotes.len() as u32).collect();
        by_end.sort_unstable_by_key(|&i| (quotes[i as usize].until, i));

        // The busiest day of every instrument, so the engine can reserve exactly enough room.
        let n = tape.instruments.len();
        let (mut live, mut room, mut gone) = (vec![0u32; n], vec![0u32; n], 0);
        for q in &quotes {
            while quotes[by_end[gone] as usize].until <= q.from {
                live[quotes[by_end[gone] as usize].instrument as usize] -= 1;
                gone += 1;
            }
            let i = q.instrument as usize;
            live[i] += 1;
            room[i] = room[i].max(live[i]);
        }
        Ok(Timeline { quotes, by_end, room })
    }
}
