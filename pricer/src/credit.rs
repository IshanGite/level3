//! Merton's model (1974): a share is a call option on the company's assets, struck at its debt.
use crate::math::{cdf, root};

#[derive(Clone, Copy, Debug)]
pub struct Merton { pub assets: f64, pub vol: f64, pub distance: f64, pub default: f64, pub spread: f64 }

fn terms(v: f64, sv: f64, debt: f64, r: f64, t: f64) -> (f64, f64) {
    let sd = sv * t.sqrt();
    let d1 = ((v / debt).ln() + (r + 0.5 * sv * sv) * t) / sd;
    (d1, d1 - sd)
}

/// Solve asset value and volatility from what the share market shows: equity value and its volatility.
/// Two nested one-dimensional solves, so it cannot wander the way a two-variable Newton step can.
pub fn merton(equity: f64, vol: f64, debt: f64, r: f64, t: f64) -> Option<Merton> {
    if !(equity > 0.0 && vol > 0.0 && debt > 0.0 && t > 0.0) { return None; }
    let pv = debt * (-r * t).exp();
    let assets = |sv: f64| root(equity, equity + pv, 1e-12 * (equity + pv), |v| {
        let (d1, d2) = terms(v, sv, debt, r, t);
        v * cdf(d1) - pv * cdf(d2) - equity
    });
    let gap = |sv: f64| match assets(sv) {
        Some(v) => cdf(terms(v, sv, debt, r, t).0) * v * sv / equity - vol,
        None => f64::NAN,
    };
    let sv = root(vol * equity / (equity + pv) * 0.2, vol * 1.0001, 1e-12, gap)?;
    let v = assets(sv)?;
    let (_, d2) = terms(v, sv, debt, r, t);
    let owed = v - equity;                       // what the debt is worth today
    Some(Merton { assets: v, vol: sv, distance: d2, default: cdf(-d2), spread: -(owed / debt).ln() / t - r })
}
