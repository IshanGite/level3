//! The maths behind OPTION, BOND, VALUE and DEFAULT. Numbers in, numbers out, through one shared buffer.
pub mod bond;
pub mod credit;
pub mod math;
pub mod option;
pub mod value;

use bond::Curve;
use option::Opt;
use value::Plan;

const SIZE: usize = 8192;
static mut BUF: [f64; SIZE] = [0.0; SIZE];

#[no_mangle]
pub extern "C" fn buffer() -> *mut f64 { &raw mut BUF as *mut f64 }

/// Runs one job. The first `n` numbers in the buffer are its input; returns how many it wrote back, 0 for no answer.
#[no_mangle]
pub extern "C" fn run(job: u32, n: usize) -> usize {
    // One thread, one call at a time: WebAssembly here has no way to enter this twice.
    let buf = unsafe { &mut *(&raw mut BUF) };
    let out = answer(job, &buf[..n.min(SIZE)]);
    if out.len() > SIZE { return 0; }
    buf[..out.len()].copy_from_slice(&out);
    out.len()
}

fn opt(x: &[f64]) -> Opt { Opt { s: x[0], k: x[1], t: x[2], r: x[3], q: x[4], vol: x[5], call: x[6] > 0.5, american: x[7] > 0.5 } }
fn plan(x: &[f64]) -> Plan { Plan { revenue: x[0], margin: x[1], growth: x[2], target: x[3], tax: x[4], turns: x[5], wacc: x[6], forever: x[7], net_debt: x[8], shares: x[9] } }
/// `count, years.., yields..` and then whatever follows.
fn curve(x: &[f64]) -> (Curve, &[f64]) {
    let n = x[0] as usize;
    (Curve::from_par(&x[1..=n], &x[n + 1..=2 * n]), &x[2 * n + 1..])
}

pub fn answer(job: u32, x: &[f64]) -> Vec<f64> {
    let need = |n: usize| x.len() >= n && x.iter().all(|v| v.is_finite());
    // How many curve points the input claims to hold; a count that cannot fit asks for more input than there is.
    let points = if !x.is_empty() && x[0] >= 1.0 && x[0] <= 64.0 { x[0] as usize } else { SIZE };
    match job {
        // An option: price, delta, gamma, vega, theta, rho.
        1 if need(8) => { let g = opt(x).greeks(); vec![g.price, g.delta, g.gamma, g.vega, g.theta, g.rho] }
        2 if need(9) => { let v = opt(x).implied(x[8]); if v.is_finite() { vec![v] } else { vec![] } }
        // Option values on a grid: rows of time left (first row now, last row expiry), columns of share price from lo to hi.
        3 if need(12) => {
            let (o, lo, hi, cols, rows) = (opt(x), x[8], x[9], x[10] as usize, x[11] as usize);
            if cols < 2 || rows < 2 || cols.saturating_mul(rows) > SIZE || !(lo > 0.0 && hi > lo) { return vec![]; }
            o.surface(lo, hi, cols, rows)
        }
        // The curve itself at 60 half years: zero rate, then the forward rate for the half year ending there.
        4 if need(2 * points + 1) => {
            let (cv, _) = curve(x);
            (1..=60).flat_map(|i| { let t = i as f64 / 2.0; [cv.zero(t), cv.forward(t - 0.5, t)] }).collect()
        }
        // A bond: coupon, years, coupons a year, 1 if the next number is a price (else a spread), that number.
        // Returns the quote, then the price change for +1bp at each published point of the curve.
        5 if need(2 * points + 6) => {
            let (cv, a) = curve(x);
            let (c, t, f) = (a[0], a[1], a[2]);
            if !(t > 0.0 && t <= 30.0 && f >= 1.0 && c >= 0.0) { return vec![]; }
            let Some(q) = bond::quote(&cv, c, t, f, (a[3] > 0.5).then_some(a[4]), a[4]) else { return vec![] };
            let mut out = vec![q.clean, q.accrued, q.yld, q.spread, q.duration, q.convexity, q.dv01];
            let n = x[0] as usize;
            let fl = bond::flows(c, t, f);
            let base = bond::from_curve(&fl, &cv, q.spread);
            for i in 0..n {
                let mut y = x[n + 1..=2 * n].to_vec();
                y[i] += 1e-4;
                out.push(bond::from_curve(&fl, &Curve::from_par(&x[1..=n], &y), q.spread) - base);
            }
            out
        }
        6 if need(5) => match credit::merton(x[0], x[1], x[2], x[3], x[4]) {
            Some(m) => vec![m.assets, m.vol, m.distance, m.default, m.spread],
            None => vec![],
        },
        // A valuation: share, firm, equity, end value, growth the price implies (NaN if none), then six numbers for each year.
        7 if need(11) => {
            let p = plan(x);
            if p.wacc <= p.forever || p.shares <= 0.0 || p.turns <= 0.0 { return vec![]; }
            let v = p.value();
            let mut out = vec![v.share, v.firm, v.equity, v.end, p.implied_growth(x[10]).unwrap_or(f64::NAN)];
            for y in v.years { out.extend([y.revenue, y.ebit, y.tax, y.reinvest, y.cash, y.pv]); }
            out
        }
        // Simulation: plan, price, runs, three spreads, seed, bins.
        // Returns the share of runs above the price, five percentiles, then the range and counts of a histogram.
        8 if need(17) => {
            let p = plan(x);
            let (n, bins) = ((x[11] as usize).clamp(100, 1_000_000), (x[16] as usize).clamp(1, 200));
            if p.wacc <= p.forever || p.shares <= 0.0 || p.turns <= 0.0 { return vec![]; }
            let v = p.simulate(n, x[12], x[13], x[14], x[15] as u64);
            let at = |q: f64| v[((n - 1) as f64 * q).round() as usize];
            let above = v.iter().filter(|&&s| s > x[10]).count() as f64 / n as f64;
            let (lo, hi) = (at(0.01), at(0.99));
            let mut out = vec![above, at(0.05), at(0.25), at(0.5), at(0.75), at(0.95), lo, hi];
            let mut h = vec![0.0; bins];
            for s in &v { if *s >= lo && *s <= hi { h[(((s - lo) / (hi - lo).max(1e-12) * bins as f64) as usize).min(bins - 1)] += 1.0; } }
            out.extend(h);
            out
        }
        _ => vec![],
    }
}
