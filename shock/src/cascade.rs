//! What a set of failures does next, if funds under the floor sell loans until they are back at it.
//!
//! Every fund marks its loans at one set of prices. A fund under the floor sells the same share of everything it
//! holds and repays debt with the money. Selling pushes prices down, which costs every other holder of those loans.
//!
//! ```text
//!     price of j   =  what is left after the failure  x  exp(-impact x share of j's supply sold)
//!     share sold   =  0                                  if the fund is at the floor or above
//!                     (debt - 2 x equity) / its loans    otherwise, up to all of them
//! ```
//!
//! Lower prices never make a fund sell less, and more selling never raises a price. So starting from "nobody has sold"
//! and repeating, the shares only rise and settle on the smallest outcome that satisfies both lines at once (Tarski).
//! The order in which funds act cannot change where it ends; tests/network.rs checks that.
use crate::book::{Book, FLOOR};

#[derive(Clone, Debug, Default)]
pub struct Round {
    /// Funds under the floor when the round began.
    pub breached: u32,
    /// Funds selling at the end of it.
    pub selling: u32,
    /// Dollars lost across all funds so far.
    pub lost: f64,
    /// Loans sold so far, at the round's prices.
    pub sold: f64,
}

pub struct Outcome {
    /// Rounds until nothing moved, or the limit. Round 0 is the failures alone: arithmetic, with no assumption about selling.
    pub rounds: Vec<Round>,
    pub settled: bool,
    pub price: Vec<f64>,
    /// Share of its loans each fund has sold.
    pub share: Vec<f64>,
    pub equity: Vec<f64>,
    /// First round in which each fund was under the floor; -1 if never.
    pub when: Vec<i32>,
}

pub const LIMIT: usize = 20_000;
const STILL: f64 = 1e-12;

fn needed(equity: f64, debt: f64, loans: f64) -> f64 {
    let short = debt - equity / (FLOOR - 1.0);
    if short <= debt * 1e-12 {
        0.0
    } else if loans <= 0.0 || equity <= 0.0 {
        1.0
    } else {
        (short / loans).min(1.0)
    }
}

/// `keep[j]` is what is left of name j after the first blow: 1 is untouched, 0 is worthless.
pub fn run(book: &Book, keep: &[f64], impact: f64) -> Outcome {
    let n = book.funds.len();
    let mut price = keep.to_vec();
    let mut share = vec![0.0f64; n];
    let mut equity = vec![0.0; n];
    let mut loans = vec![0.0; n];
    let mut when = vec![-1i32; n];
    let mut rounds: Vec<Round> = Vec::new();
    let mut settled = false;
    let mut on_sale = vec![0.0f64; book.names];
    while rounds.len() < LIMIT {
        for i in 0..n {
            let (mut lost, mut left) = (0.0, 0.0);
            for &(j, v) in &book.by_fund[i] {
                let p = price[j as usize];
                lost += v * (1.0 - p);
                left += v * p;
            }
            equity[i] = book.funds[i].equity - lost;
            loans[i] = left;
        }
        let mut moved = 0.0f64;
        let mut r = Round::default();
        for i in 0..n {
            let s = needed(equity[i], book.funds[i].debt, loans[i]);
            if s > 0.0 {
                r.breached += 1;
                if when[i] < 0 {
                    when[i] = rounds.len() as i32;
                }
            }
            if s > share[i] {
                moved = moved.max(s - share[i]);
                share[i] = s;
            }
            r.selling += (share[i] > 0.0) as u32;
            r.sold += share[i] * loans[i];
            r.lost += book.funds[i].equity - equity[i];
        }
        rounds.push(r);
        if moved <= STILL {
            settled = true;
            break;
        }
        if impact == 0.0 {
            continue;
        }
        on_sale.fill(0.0);
        for i in 0..n {
            if share[i] > 0.0 {
                for &(j, v) in &book.by_fund[i] {
                    on_sale[j as usize] += share[i] * v;
                }
            }
        }
        for j in 0..book.names {
            if on_sale[j] > 0.0 {
                price[j] = keep[j] * (-impact * on_sale[j] / book.supply[j]).exp();
            }
        }
    }
    Outcome { rounds, settled, price, share, equity, when }
}
