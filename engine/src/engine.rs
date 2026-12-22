//! One solver for every way the story ends.
//!
//! Everything a class receives is a rising function of one number, the value of a common share.
//! Adding those up gives total claims, also rising, so for any company value exactly one share
//! price makes the claims add up to the money. Conversion decisions fall out of that price: each
//! holder takes whichever of its rights is worth more, and nobody wants to change their mind.
use crate::contract::{Accrual, Clause, Company, Every, Kind};
use crate::date::{add_months, civil, day, Day};
use crate::tape::{Num, Tape, Var};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Exit { Sale, Ipo }

/// Growth of $1 from `a.from` to `on`, counting both days. Periods compound; days accrue on
/// a 365-day year, except calendar quarters, which pay a quarter of the rate each.
pub fn growth<N: Num>(a: &Accrual, rate: N, on: Day) -> N {
    let end = on + 1;
    let mut f = rate.lift(1.0);
    if end <= a.from { return f; }
    let one = rate.lift(1.0);
    let mut start = a.from;
    let mut k = 1;
    while start < end {
        let (next, year_fraction) = match a.every {
            Every::Year | Every::Quarter => {
                let next = add_months(a.from, k * if a.every == Every::Year { 12 } else { 3 });
                (next, (end.min(next) - start) as f64 / 365.0)
            }
            Every::CalendarQuarter => {
                let (y, m, _) = civil(start);
                let first = day(y, (m - 1) / 3 * 3 + 1, 1);
                let next = add_months(first, 3);
                (next, 0.25 * (end.min(next) - start) as f64 / (next - first) as f64)
            }
        };
        f = f * (one + rate * rate.lift(year_fraction));
        start = next;
        k += 1;
    }
    f
}

/// The numbers written into one class's contract; the things we want sensitivities to.
#[derive(Clone, Copy)]
pub struct Terms<N> { pub pays: N, pub accrues: N, pub convert: N, pub ratchet: N, pub strike: N }
pub const TERMS: [&str; 5] = ["pays", "accrues", "converts", "ratchet", "strike"];

pub fn terms<N: Num>(co: &Company, mut mk: impl FnMut(f64) -> N) -> Vec<Terms<N>> {
    co.classes.iter().map(|c| Terms {
        pays: mk(c.pays), accrues: mk(c.accrues.map_or(0.0, |a| a.rate)), convert: mk(c.convert.unwrap_or(1.0)),
        ratchet: mk(c.ratchet.map_or(0.0, |a| a.rate)), strike: mk(c.strike),
    }).collect()
}

/// Shares the protection formula counts as outstanding: everything, as if converted and exercised.
pub fn counted<N: Num>(co: &Company, t: &[Terms<N>]) -> N {
    let mut a = t[0].pays.lift(0.0);
    for (c, k) in co.classes.iter().zip(t) {
        a = a + match (c.kind, c.convert) {
            (Kind::Debt, _) | (Kind::Preferred, None) => continue,
            (Kind::Preferred, Some(_)) => a.lift(c.count * c.issue) / k.convert,
            _ => a.lift(c.count),
        };
    }
    a
}

/// What each class is owed per share before anything is left for the classes behind it.
fn fixed<N: Num>(co: &Company, t: &[Terms<N>], on: Day) -> Vec<N> {
    co.classes.iter().zip(t).map(|(c, k)| {
        if !matches!(c.kind, Kind::Debt | Kind::Preferred) { return k.pays.lift(0.0); }
        let mut x = k.pays;
        if let Some(a) = &c.accrues { x = x * growth(a, k.accrues, on); }
        if c.at_least > 0.0 { x = x.max(k.pays * x.lift(c.at_least)); }
        x
    }).collect()
}

/// Conversion price after an IPO at public price `p`.
fn ipo_convert<N: Num>(co: &Company, i: usize, t: &[Terms<N>], a: N, p: N) -> N {
    let (c, cp) = (&co.classes[i], t[i].convert);
    let net = p * p.lift(1.0 - co.fee);
    if c.average && co.new_shares > 0.0 && net.val() < cp.val() {
        let n = p.lift(co.new_shares);
        return cp * (a + n * net / cp) / (a + n);
    }
    cp
}

/// Per-share claim of every class when a common share is worth `p`.
fn claims<N: Num>(co: &Company, t: &[Terms<N>], owed: &[N], a: N, exit: Exit, on: Day, p: N) -> Vec<N> {
    co.classes.iter().enumerate().map(|(i, c)| match c.kind {
        Kind::Debt => owed[i],
        Kind::Common => p,
        Kind::Awards => if c.counted_only { p.lift(0.0) } else { p },
        Kind::Options => (p - t[i].strike).max(p.lift(0.0)),
        Kind::Preferred if c.convert.is_none() => owed[i],
        Kind::Preferred => {
            let issue = p.lift(c.issue);
            match exit {
                Exit::Sale => {
                    let converted = p * issue / t[i].convert;
                    match c.participates {
                        None => owed[i].max(converted),
                        Some(cap) if cap.is_infinite() => owed[i] + converted,
                        Some(cap) => (owed[i] + converted).min(owed[i].max(t[i].pays * p.lift(cap))).max(converted),
                    }
                }
                // Everyone becomes common stock. A ratchet promises a dollar amount instead.
                Exit::Ipo => match &c.ratchet {
                    Some(r) => (p * issue / t[i].convert).max(issue * growth(r, t[i].ratchet, on)),
                    None => p * issue / ipo_convert(co, i, t, a, p),
                },
            }
        }
    }).collect()
}

fn total<N: Num>(co: &Company, per: &[N]) -> N {
    let mut s = per[0].lift(0.0);
    for (c, x) in co.classes.iter().zip(per) { s = s + *x * s.lift(c.count); }
    s
}

pub struct Split {
    /// Value of one common share.
    pub price: f64,
    pub per_share: Vec<f64>,
    /// False if the money ran out before the fixed claims were paid.
    pub solvent: bool,
}

/// A company prepared for one exit on one day, so many values can be split cheaply.
pub struct Exits<'a> { co: &'a Company, exit: Exit, on: Day, t: Vec<Terms<f64>>, owed: Vec<f64>, a: f64, floor: Vec<f64>, floor_total: f64, shares: f64 }

impl<'a> Exits<'a> {
    pub fn new(co: &'a Company, exit: Exit, on: Day) -> Self {
        let t = terms(co, |x| x);
        let owed = fixed(co, &t, on);
        let a = counted(co, &t);
        let floor = claims(co, &t, &owed, a, exit, on, 0.0);
        let shares = co.classes.iter().filter(|c| c.kind == Kind::Common).map(|c| c.count).sum();
        Exits { floor_total: total(co, &floor), co, exit, on, t, owed, a, floor, shares }
    }

    fn demand(&self, p: f64) -> f64 { total(self.co, &claims(self.co, &self.t, &self.owed, self.a, self.exit, self.on, p)) }

    fn solve(&self, v: f64) -> f64 {
        // Bracketed false position (Illinois): demand is continuous and strictly rising in p.
        let (mut lo, mut hi) = (0.0, (v - self.floor_total) / self.shares);
        let (mut flo, mut fhi) = (self.floor_total - v, self.demand(hi) - v);
        let mut side = 0;
        for _ in 0..200 {
            if fhi.abs() <= v * 1e-15 { return hi; }
            let p = (lo * fhi - hi * flo) / (fhi - flo);
            if !(p > lo && p < hi) { break; }
            let f = self.demand(p) - v;
            if f.abs() <= v * 1e-15 { return p; }
            if f > 0.0 { hi = p; fhi = f; if side == 1 { flo *= 0.5; } side = 1; }
            else { lo = p; flo = f; if side == -1 { fhi *= 0.5; } side = -1; }
        }
        if fhi.abs() < flo.abs() { hi } else { lo }
    }

    pub fn split(&self, v: f64) -> Split {
        if v <= self.floor_total {
            return Split { price: 0.0, per_share: self.short(v).iter().zip(&self.floor).map(|(r, f)| r * f).collect(), solvent: v >= self.floor_total };
        }
        let p = self.solve(v);
        Split { price: p, per_share: claims(self.co, &self.t, &self.owed, self.a, self.exit, self.on, p), solvent: true }
    }

    /// Not enough money: the share of its claim each class gets, paying rank by rank.
    fn short(&self, v: f64) -> Vec<f64> {
        let mut paid = vec![0.0; self.floor.len()];
        let mut left = v.max(0.0);
        let mut ranks: Vec<u32> = self.co.classes.iter().map(|c| c.rank).filter(|r| *r > 0).collect();
        ranks.sort();
        ranks.dedup();
        for r in ranks {
            let tier: f64 = self.co.classes.iter().zip(&self.floor).filter(|(c, _)| c.rank == r).map(|(c, f)| c.count * f).sum();
            let ratio = if tier > 0.0 { (left / tier).min(1.0) } else { 1.0 };
            for (i, c) in self.co.classes.iter().enumerate() { if c.rank == r { paid[i] = ratio; } }
            left = (left - tier * ratio).max(0.0);
        }
        paid
    }

    /// Company values at which some class changes its decision (sale only).
    pub fn turning_points(&self) -> Vec<(usize, f64)> {
        let mut out = vec![];
        for (i, c) in self.co.classes.iter().enumerate() {
            let p = match c.kind {
                Kind::Preferred if c.convert.is_some() && c.pays > 0.0 && c.participates.is_none() => self.owed[i] * self.t[i].convert / c.issue,
                Kind::Options => c.strike,
                _ => continue,
            };
            out.push((i, self.demand(p)));
        }
        out.sort_by(|a, b| a.1.total_cmp(&b.1));
        out
    }

    /// Company value at which a common share is worth `p`.
    pub fn worth_at(&self, p: f64) -> f64 { self.demand(p) }

    pub fn owed(&self) -> &[f64] { &self.owed }
}

/// Shares each class receives in an IPO at a given public price, rounding the adjusted
/// conversion price to a hundredth of a cent where the charter says to (section 4.4.4).
pub struct Listing { pub price: f64, pub convert: f64, pub shares: f64 }

pub fn ipo_shares(co: &Company, price: f64, on: Day) -> Vec<Option<Listing>> {
    let t = terms(co, |x| x);
    let a = counted(co, &t);
    co.classes.iter().enumerate().map(|(i, c)| {
        c.convert?;
        let cp = match &c.ratchet {
            Some(r) => { let target = t[i].convert * growth(r, r.rate, on); if price < target { price * t[i].convert / target } else { t[i].convert } }
            None => { let x = ipo_convert(co, i, &t, a, price); if x == t[i].convert { x } else { (x * 1e4).round() / 1e4 } }
        };
        Some(Listing { price, convert: cp, shares: c.count * c.issue / cp })
    }).collect()
}

// ------------------------------------------------------------------ value today

/// The company's value drifts at the interest rate with constant volatility; on one future day
/// it is either sold or listed. The model auditors call the option-pricing method, plus an IPO.
#[derive(Clone, Copy, Debug)]
pub struct Model { pub value: f64, pub sigma: f64, pub rate: f64, pub years: f64, pub ipo: f64, pub from: Day, pub futures: usize }

impl Model {
    pub fn exit_day(&self) -> Day { self.from + (self.years * 365.25).round() as Day }

    /// Equally likely company values on the exit day, scaled so their average is exactly right.
    pub fn values(&self) -> Vec<f64> {
        let n = self.futures;
        let s = self.sigma * self.years.sqrt();
        let mut v: Vec<f64> = (0..n).map(|i| (s * inverse_normal((i as f64 + 0.5) / n as f64)).exp()).collect();
        let mean = v.iter().sum::<f64>() / n as f64;
        let k = self.value * (self.rate * self.years).exp() / mean;
        for x in &mut v { *x *= k; }
        v
    }
}

/// Today's value of one share of every class.
pub fn value(co: &Company, m: &Model) -> Vec<f64> {
    let on = m.exit_day();
    let mut out = vec![0.0; co.classes.len()];
    let vs = m.values();
    for (exit, w) in [(Exit::Sale, 1.0 - m.ipo), (Exit::Ipo, m.ipo)] {
        if w == 0.0 { continue; }
        let e = Exits::new(co, exit, on);
        let k = w * (-m.rate * m.years).exp() / vs.len() as f64;
        for v in &vs { for (o, x) in out.iter_mut().zip(e.split(*v).per_share) { *o += k * x; } }
    }
    out
}

/// d(value of one share of class `j`) / d(every number in every contract), at a fixed company value.
///
/// The share price is not a formula but the root of "claims = money", so the implicit function
/// theorem supplies its derivative: two backward sweeps per future cover every term at once.
pub fn sensitivities(co: &Company, m: &Model, j: usize) -> Vec<[f64; 5]> {
    let on = m.exit_day();
    let n = co.classes.len();
    let mut out = vec![[0.0; 5]; n];
    let vs = m.values();
    for (exit, w) in [(Exit::Sale, 1.0 - m.ipo), (Exit::Ipo, m.ipo)] {
        if w == 0.0 { continue; }
        let e = Exits::new(co, exit, on);
        let k = w * (-m.rate * m.years).exp() / vs.len() as f64;
        for v in &vs {
            let tape = Tape::default();
            let t: Vec<Terms<Var>> = terms(co, |x| tape.var(x));
            let owed = fixed(co, &t, on);
            let a = counted(co, &t);
            let mut add = |g: &[f64], by: f64| for (o, x) in out.iter_mut().zip(&t) {
                for (d, id) in o.iter_mut().zip([x.pays.id(), x.accrues.id(), x.convert.id(), x.ratchet.id(), x.strike.id()]) { *d += k * by * g[id]; }
            };
            if *v <= e.floor_total {
                // Paid in part: my claim times (money left for my rank / everything owed to my rank).
                let per = claims(co, &t, &owed, a, exit, on, tape.var(0.0));
                let rank = co.classes[j].rank;
                if rank == 0 { continue; }
                let sum = |f: &dyn Fn(u32) -> bool| co.classes.iter().zip(&per).filter(|(c, _)| c.rank > 0 && f(c.rank)).fold(tape.var(0.0), |s, (c, x)| s + *x * s.lift(c.count));
                let left = (tape.var(*v) - sum(&|r| r < rank)).max(tape.var(0.0));
                let tier = sum(&|r| r == rank);
                let x = if left.val() >= tier.val() { per[j] } else { per[j] * left / tier };
                add(&tape.sweep(x), 1.0);
                continue;
            }
            let p = tape.var(e.solve(*v));
            let per = claims(co, &t, &owed, a, exit, on, p);
            let gt = tape.sweep(total(co, &per));
            let gj = tape.sweep(per[j]);
            add(&gj, 1.0);
            add(&gt, -gj[p.id()] / gt[p.id()]);
        }
    }
    out
}

/// The company value at which one share of class `j` is worth `mark`: read a price backwards.
pub fn backsolve(co: &Company, m: &Model, j: usize, mark: f64) -> Option<f64> {
    let f = |v: f64| value(co, &Model { value: v, ..*m })[j] - mark;
    let (mut lo, mut hi) = (1e3f64, 1e13f64);
    if f(lo) > 0.0 || f(hi) < 0.0 { return None; }
    for _ in 0..90 {
        let mid = (lo * hi).sqrt();
        if hi / lo < 1.0 + 1e-12 { break; }
        if f(mid) > 0.0 { hi = mid } else { lo = mid }
    }
    Some((lo * hi).sqrt())
}

/// The company with one sentence struck out.
pub fn without(co: &Company, class: usize, clause: Clause) -> Company {
    let mut c = co.clone();
    clause.strike(&mut c.classes[class]);
    c
}

pub fn clauses(co: &Company) -> Vec<(usize, Clause)> {
    co.classes.iter().enumerate().flat_map(|(i, c)| Clause::ALL.into_iter().filter(move |k| k.present(c)).map(move |k| (i, k))).collect()
}

/// Acklam's inverse normal, polished with one Halley step.
pub fn inverse_normal(p: f64) -> f64 {
    const A: [f64; 6] = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
    const B: [f64; 5] = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
    const C: [f64; 6] = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    const D: [f64; 4] = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
    let tail = |q: f64| (((((C[0] * q + C[1]) * q + C[2]) * q + C[3]) * q + C[4]) * q + C[5]) / ((((D[0] * q + D[1]) * q + D[2]) * q + D[3]) * q + 1.0);
    let x = if p < 0.02425 { tail((-2.0 * p.ln()).sqrt()) } else if p > 1.0 - 0.02425 { -tail((-2.0 * (1.0 - p).ln()).sqrt()) } else {
        let q = p - 0.5;
        let r = q * q;
        (((((A[0] * r + A[1]) * r + A[2]) * r + A[3]) * r + A[4]) * r + A[5]) * q / (((((B[0] * r + B[1]) * r + B[2]) * r + B[3]) * r + B[4]) * r + 1.0)
    };
    let e = normal_cdf(x) - p;
    let u = e * (2.0 * std::f64::consts::PI).sqrt() * (x * x / 2.0).exp();
    x - u / (1.0 + x * u / 2.0)
}

/// Normal distribution function: series near zero, continued fraction in the tails.
pub fn normal_cdf(x: f64) -> f64 {
    let z = x.abs();
    let pdf = (-z * z / 2.0).exp() / (2.0 * std::f64::consts::PI).sqrt();
    let upper = if z < 3.0 {
        let (mut term, mut sum, mut k) = (z, z, 1.0);
        while term > 1e-17 * sum && k < 200.0 { term *= z * z / (2.0 * k + 1.0); sum += term; k += 1.0; }
        0.5 - pdf * sum
    } else {
        let mut f = z;
        for k in (1..=60).rev() { f = z + k as f64 / f; }
        pdf / f
    };
    if x > 0.0 { 1.0 - upper } else { upper }
}
