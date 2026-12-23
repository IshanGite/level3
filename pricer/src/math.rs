//! Normal distribution, root finding and random numbers.
use std::f64::consts::PI;

pub fn pdf(x: f64) -> f64 { (-0.5 * x * x).exp() / (2.0 * PI).sqrt() }

/// Cumulative normal, Hart's algorithm as published by West (2005). Checked against published values in tests/known.rs.
pub fn cdf(x: f64) -> f64 {
    let a = x.abs();
    if a > 37.0 { return if x > 0.0 { 1.0 } else { 0.0 }; }
    let e = (-a * a / 2.0).exp();
    let tail = if a < 7.071_067_811_865_47 {
        let n = [3.526_249_659_989_11e-2, 0.700_383_064_443_688, 6.373_962_203_531_65, 33.912_866_078_383, 112.079_291_497_871, 221.213_596_169_931, 220.206_867_912_376];
        let d = [8.838_834_764_831_84e-2, 1.755_667_163_182_64, 16.064_177_579_207, 86.780_732_202_946_1, 296.564_248_779_674, 637.333_633_378_831, 793.826_512_519_948, 440.413_735_824_752];
        let poly = |c: &[f64]| c.iter().fold(0.0, |s, k| s * a + k);
        e * poly(&n) / poly(&d)
    } else {
        e / (a + 1.0 / (a + 2.0 / (a + 3.0 / (a + 4.0 / (a + 0.65))))) / (2.0 * PI).sqrt()
    };
    if x > 0.0 { 1.0 - tail } else { tail }
}

/// The root of a function that changes sign on [lo, hi], or None. Bisection guarded by secant steps (Illinois).
pub fn root(mut lo: f64, mut hi: f64, tol: f64, f: impl Fn(f64) -> f64) -> Option<f64> {
    let (mut a, mut b) = (f(lo), f(hi));
    if !a.is_finite() || !b.is_finite() || a * b > 0.0 { return None; }
    if a == 0.0 { return Some(lo); }
    if b == 0.0 { return Some(hi); }
    let mut side = 0;
    for i in 0..300 {
        let mid = if i % 4 == 3 { 0.5 * (lo + hi) } else { (lo * b - hi * a) / (b - a) };
        let y = f(mid);
        if y == 0.0 || (hi - lo).abs() < tol { return Some(mid); }
        if y * b > 0.0 {
            hi = mid; b = y;
            if side == -1 { a *= 0.5; }
            side = -1;
        } else {
            lo = mid; a = y;
            if side == 1 { b *= 0.5; }
            side = 1;
        }
    }
    Some(0.5 * (lo + hi))
}

/// SplitMix64: small, fast, and the same sequence on every machine.
pub struct Rng(pub u64);
impl Rng {
    pub fn unit(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        ((z ^ (z >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
    /// Two independent standard normals (Box-Muller).
    pub fn pair(&mut self) -> (f64, f64) {
        let r = (-2.0 * (1.0 - self.unit()).ln()).sqrt();
        let (s, c) = (2.0 * PI * self.unit()).sin_cos();
        (r * c, r * s)
    }
}
