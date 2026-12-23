//! A discount curve built from published par yields, and bonds priced on it.
use crate::math::root;

/// Discount factors every half year out to 30 years, from Treasury par yields.
#[derive(Clone, Debug)]
pub struct Curve { df: Vec<f64> }          // df[i] is for i/2 years; df[0] = 1

/// Monotone cubic (Fritsch-Carlson): passes through every published yield and never overshoots between them.
pub fn monotone(xs: &[f64], ys: &[f64], x: f64) -> f64 {
    let n = xs.len();
    if n == 0 { return f64::NAN; }
    if x <= xs[0] || n == 1 { return ys[0]; }
    if x >= xs[n - 1] { return ys[n - 1]; }
    let d: Vec<f64> = (0..n - 1).map(|i| (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i])).collect();
    let slope = |i: usize| -> f64 {
        if i == 0 { return d[0]; }
        if i == n - 1 { return d[n - 2]; }
        if d[i - 1] * d[i] <= 0.0 { return 0.0; }
        let (a, b) = (xs[i] - xs[i - 1], xs[i + 1] - xs[i]);
        let (w1, w2) = (2.0 * b + a, b + 2.0 * a);
        (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])          // weighted harmonic mean
    };
    let i = (1..n).find(|&i| x <= xs[i]).unwrap() - 1;
    let h = xs[i + 1] - xs[i];
    let t = (x - xs[i]) / h;
    // The end slopes are capped so the first and last pieces stay monotone too.
    let cap = |m: f64| if m * d[i] <= 0.0 { 0.0 } else if m.abs() > 3.0 * d[i].abs() { 3.0 * d[i] } else { m };
    let (m0, m1) = (cap(slope(i)), cap(slope(i + 1)));
    let (t2, t3) = (t * t, t * t * t);
    (2.0 * t3 - 3.0 * t2 + 1.0) * ys[i] + (t3 - 2.0 * t2 + t) * h * m0 + (3.0 * t2 - 2.0 * t3) * ys[i + 1] + (t3 - t2) * h * m1
}

impl Curve {
    /// A par yield is the coupon that makes a bond worth exactly 100, so each new half year gives one unknown.
    pub fn from_par(years: &[f64], yields: &[f64]) -> Curve {
        let mut df = vec![1.0];
        let mut annuity = 0.0;
        for i in 1..=60 {
            let y = monotone(years, yields, i as f64 / 2.0);
            let d = (1.0 - y / 2.0 * annuity) / (1.0 + y / 2.0);
            annuity += d;
            df.push(d);
        }
        Curve { df }
    }
    /// Straight-line in log discount factor between half years, which holds the forward rate constant there.
    pub fn df(&self, t: f64) -> f64 {
        if t <= 0.0 { return 1.0; }
        let x = t * 2.0;
        let i = (x.floor() as usize).min(self.df.len() - 2);
        let (a, b) = (self.df[i].ln(), self.df[i + 1].ln());
        (a + (b - a) * (x - i as f64)).exp()
    }
    /// Zero rate, compounded twice a year like the yields it came from.
    pub fn zero(&self, t: f64) -> f64 { 2.0 * (self.df(t).powf(-1.0 / (2.0 * t)) - 1.0) }
    pub fn forward(&self, a: f64, b: f64) -> f64 { 2.0 * ((self.df(a) / self.df(b)).powf(1.0 / (2.0 * (b - a))) - 1.0) }
}

/// Cash flows per 100 of face: coupons counted back from maturity, so an odd first period is allowed.
pub fn flows(coupon: f64, years: f64, freq: f64) -> Vec<(f64, f64)> {
    let n = (years * freq - 1e-9).ceil().max(1.0) as usize;
    (0..n).rev().map(|i| (years - i as f64 / freq, 100.0 * coupon / freq + if i == 0 { 100.0 } else { 0.0 })).collect()
}
/// Interest built up since the last coupon. Quoted ("clean") prices leave it out.
pub fn accrued(coupon: f64, years: f64, freq: f64) -> f64 {
    let first = flows(coupon, years, freq)[0].0;
    100.0 * coupon / freq * (1.0 - first * freq)
}

pub fn from_yield(fl: &[(f64, f64)], y: f64, freq: f64) -> f64 { fl.iter().map(|&(t, c)| c * (1.0 + y / freq).powf(-t * freq)).sum() }
/// Price off the curve with a constant spread added to every zero rate.
pub fn from_curve(fl: &[(f64, f64)], cv: &Curve, spread: f64) -> f64 { fl.iter().map(|&(t, c)| c * (1.0 + (cv.zero(t) + spread) / 2.0).powf(-2.0 * t)).sum() }

#[derive(Clone, Copy, Debug)]
pub struct Quote { pub clean: f64, pub accrued: f64, pub yld: f64, pub spread: f64, pub duration: f64, pub convexity: f64, pub dv01: f64 }

/// Exactly one of `clean` or `spread` is given; the other is solved.
pub fn quote(cv: &Curve, coupon: f64, years: f64, freq: f64, clean: Option<f64>, spread: f64) -> Option<Quote> {
    let fl = flows(coupon, years, freq);
    let acc = accrued(coupon, years, freq);
    let (dirty, spread) = match clean {
        Some(c) => (c + acc, root(-0.2, 5.0, 1e-12, |z| from_curve(&fl, cv, z) - c - acc)?),
        None => (from_curve(&fl, cv, spread), spread),
    };
    let y = root(-0.5, 20.0, 1e-13, |y| from_yield(&fl, y, freq) - dirty)?;
    let g = 1.0 + y / freq;
    let (mut d, mut c) = (0.0, 0.0);
    for &(t, cf) in &fl {
        let pv = cf * g.powf(-t * freq);
        d += t * pv / g;
        c += t * (t + 1.0 / freq) * pv / (g * g);
    }
    Some(Quote { clean: dirty - acc, accrued: acc, yld: y, spread, duration: d / dirty, convexity: c / dirty, dv01: d / 1e4 })
}
