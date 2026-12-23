//! Options on a share: Black-Scholes-Merton for European exercise, a smoothed tree for American.
use crate::math::{cdf, pdf, root};

#[derive(Clone, Copy, Debug)]
pub struct Opt { pub s: f64, pub k: f64, pub t: f64, pub r: f64, pub q: f64, pub vol: f64, pub call: bool, pub american: bool }

#[derive(Clone, Copy, Debug, Default)]
pub struct Greeks { pub price: f64, pub delta: f64, pub gamma: f64, pub vega: f64, pub theta: f64, pub rho: f64 }

impl Opt {
    fn pays(&self, s: f64) -> f64 { if self.call { (s - self.k).max(0.0) } else { (self.k - s).max(0.0) } }

    pub fn european(&self) -> f64 {
        let Opt { s, k, t, r, q, vol, call, .. } = *self;
        let (df, dq) = ((-r * t).exp(), (-q * t).exp());
        let sd = vol * t.sqrt();
        if sd < 1e-12 { return if call { (s * dq - k * df).max(0.0) } else { (k * df - s * dq).max(0.0) }; }
        let d1 = ((s / k).ln() + (r - q) * t) / sd + 0.5 * sd;
        let d2 = d1 - sd;
        if call { s * dq * cdf(d1) - k * df * cdf(d2) } else { k * df * cdf(-d2) - s * dq * cdf(-d1) }
    }

    /// Binomial tree whose last step uses the closed form (Broadie and Detemple's BBS), which removes most of the
    /// sawtooth a plain tree has. Two sizes are then extrapolated.
    fn tree(&self, n: usize) -> f64 {
        let dt = self.t / n as f64;
        let u = (self.vol * dt.sqrt()).exp();
        let p = (((self.r - self.q) * dt).exp() - 1.0 / u) / (u - 1.0 / u);
        if !(0.0..=1.0).contains(&p) { return f64::NAN; }
        let df = (-self.r * dt).exp();
        let at = |i: usize, j: usize| self.s * u.powi(2 * j as i32 - i as i32);
        let last = n - 1;
        let mut v: Vec<f64> = (0..=last).map(|j| {
            let s = at(last, j);
            Opt { s, t: dt, ..*self }.european().max(self.pays(s))
        }).collect();
        for i in (0..last).rev() {
            for j in 0..=i { v[j] = (df * (p * v[j + 1] + (1.0 - p) * v[j])).max(self.pays(at(i, j))); }
        }
        v[0]
    }

    pub fn price(&self) -> f64 {
        if self.t <= 0.0 { return self.pays(self.s); }
        let e = self.european();
        // With no dividends an American call is never worth exercising early.
        if !self.american || self.vol < 1e-6 || (self.call && self.q <= 0.0 && self.r >= 0.0) { return if self.american { e.max(self.pays(self.s)) } else { e }; }
        let (big, small) = (self.tree(240), self.tree(120));
        (2.0 * big - small).max(e).max(self.pays(self.s))
    }

    /// The whole surface in one pass: rows of time left (the first is now, the last is expiry), columns of share price from
    /// lo to hi. A tree per cell would solve the same problem thousands of times. Here the Black-Scholes equation is stepped
    /// back from expiry on a grid of log prices, and at each step an American holder takes the better of waiting and exercising.
    pub fn surface(&self, lo: f64, hi: f64, cols: usize, rows: usize) -> Vec<f64> {
        let price = |j: usize| lo + (hi - lo) * j as f64 / (cols - 1) as f64;
        let left = |i: usize| self.t * (1.0 - i as f64 / (rows - 1) as f64);
        let Opt { k, t, r, q, vol, call, .. } = *self;
        if !self.american || vol < 0.01 || t <= 0.0 || (call && q <= 0.0 && r >= 0.0) {
            return (0..rows).flat_map(|i| (0..cols).map(move |j| Opt { s: price(j), t: left(i), ..*self }.price())).collect();
        }
        const N: usize = 800;
        let pad = 5.0 * vol * t.sqrt() + (r - q).abs() * t;
        let (a, b) = (lo.min(k).ln() - pad, hi.max(k).ln() + pad);
        let h = (b - a) / N as f64;
        let s: Vec<f64> = (0..=N).map(|j| (a + h * j as f64).exp()).collect();
        let pays: Vec<f64> = s.iter().map(|&s| self.pays(s)).collect();
        let steps = 400usize.div_ceil(rows - 1);
        let dt = t / ((rows - 1) * steps) as f64;
        // dv/dt = down * v[j-1] + mid * v[j] + up * v[j+1]
        let (diff, drift) = (0.5 * vol * vol / (h * h), (r - q - 0.5 * vol * vol) / (2.0 * h));
        let (down, mid, up) = (diff - drift, -2.0 * diff - r, diff + drift);
        let mut v = pays.clone();
        let mut out = vec![0.0; cols * rows];
        let (mut c, mut d) = (vec![0.0; N + 1], vec![0.0; N + 1]);
        for i in (0..rows).rev() {
            if i + 1 < rows {
                for step in 0..steps {
                    // Half implicit, but fully implicit for the first few steps, which settles the kink at the strike.
                    let w = if i + 2 == rows && step < 4 { 1.0 } else { 0.5 };
                    let (lower, diag, upper) = (-w * dt * down, 1.0 - w * dt * mid, -w * dt * up);
                    c[0] = 0.0;
                    d[0] = pays[0];
                    for j in 1..N {
                        let known = v[j] + (1.0 - w) * dt * (down * v[j - 1] + mid * v[j] + up * v[j + 1]);
                        let m = diag - lower * c[j - 1];
                        c[j] = upper / m;
                        d[j] = (known - lower * d[j - 1]) / m;
                    }
                    v[N] = pays[N];
                    for j in (1..N).rev() { v[j] = (d[j] - c[j] * v[j + 1]).max(pays[j]); }
                    v[0] = pays[0];
                }
            }
            for j in 0..cols {
                let at = (price(j).ln() - a) / h;
                let n = (at as usize).min(N - 1);
                let f = at - n as f64;
                out[i * cols + j] = if i + 1 == rows { self.pays(price(j)) } else { (v[n] * (1.0 - f) + v[n + 1] * f).max(self.pays(price(j))) };
            }
        }
        out
    }

    /// Vega per 1 volatility point, theta per calendar day, rho per 1 percentage point.
    pub fn greeks(&self) -> Greeks {
        let price = self.price();
        let Opt { s, k, t, r, q, vol, call, american } = *self;
        let sd = vol * t.max(0.0).sqrt();
        if !american && sd > 1e-9 {
            let d1 = ((s / k).ln() + (r - q) * t) / sd + 0.5 * sd;
            let (d2, df, dq) = (d1 - sd, (-r * t).exp(), (-q * t).exp());
            let w = if call { 1.0 } else { -1.0 };
            return Greeks {
                price,
                delta: w * dq * cdf(w * d1),
                gamma: dq * pdf(d1) / (s * sd),
                vega: s * dq * pdf(d1) * t.sqrt() / 100.0,
                theta: (-s * dq * pdf(d1) * vol / (2.0 * t.sqrt()) - w * r * k * df * cdf(w * d2) + w * q * s * dq * cdf(w * d1)) / 365.0,
                rho: w * k * t * df * cdf(w * d2) / 100.0,
            };
        }
        let h = s * 0.01;
        let (up, dn) = (Opt { s: s + h, ..*self }.price(), Opt { s: s - h, ..*self }.price());
        let day = (1.0 / 365.0f64).min(t);
        Greeks {
            price,
            delta: (up - dn) / (2.0 * h),
            gamma: (up - 2.0 * price + dn) / (h * h),
            vega: (Opt { vol: vol + 0.005, ..*self }.price() - Opt { vol: (vol - 0.005).max(1e-6), ..*self }.price()) / (vol + 0.005 - (vol - 0.005).max(1e-6)) / 100.0,
            theta: if day > 0.0 { (Opt { t: t - day, ..*self }.price() - price) / (day * 365.0) } else { 0.0 },
            rho: (Opt { r: r + 0.0005, ..*self }.price() - Opt { r: r - 0.0005, ..*self }.price()) / 0.1,
        }
    }

    /// The volatility that makes the model equal a traded price. NaN if none does, or if the price is only what the
    /// option pays when exercised, which says nothing about volatility.
    pub fn implied(&self, price: f64) -> f64 {
        if price - (Opt { vol: 1e-4, ..*self }.price()) < 1e-9 * self.k { return f64::NAN; }
        root(1e-4, 5.0, 1e-9, |vol| Opt { vol, ..*self }.price() - price).unwrap_or(f64::NAN)
    }
}
