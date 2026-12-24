//! Fitted on filings made before 2025-07-01, chosen on July to September 2025, frozen on 2026-12-23. Do not refit without a new test period.
use crate::model::Params;

pub const LOAN: [Params; 2] = [
    Params { drift: [1.6000e-3, 4.0000e-4, 8.0000e-4, 5.6000e-4], size: [1.0000e2, 4.0000e-4, 3.1250e-6, 5.0000e-5], shared: 1.1161e-6, noise: 6.2500e-6, dead: 2.8000e-4, gain: 1.0400e0 },
    Params { drift: [2.5600e-3, 3.2000e-4, 1.4286e-5, 2.0000e-5], size: [1.0000e2, 1.2000e-4, 7.3242e-9, 1.4648e-8], shared: 1.5625e-7, noise: 1.5625e-7, dead: 0.0000e0, gain: 1.0000e0 },
];
/// How sure the model is (its own standard deviation), and how far off it was 8 times in 10 at each level.
pub const LOAN_BAND: ([f64; 4], [f64; 5]) = ([7.9402e-03, 2.2000e-02, 2.3793e-02, 2.8247e-02], [1.8054e-03, 9.2175e-03, 1.0424e-02, 1.3511e-02, 1.3511e-02]);

pub const SHARE: [Params; 2] = [
    Params { drift: [1.4062e-3, 1.4062e-3, 1.8432e2, 3.9375e-3], size: [1.0000e2, 1.8000e-1, 3.6000e-1, 4.0179e-3], shared: 8.7891e-5, noise: 1.3733e-6, dead: 0.0000e0, gain: 1.0000e0 },
    Params { drift: [3.6000e-2, 1.4400e-1, 1.1250e-3, 1.0986e-6], size: [1.0000e2, 8.8474e2, 9.2285e-6, 4.1199e-7], shared: 5.4932e-7, noise: 5.6250e-4, dead: 0.0000e0, gain: 1.0000e0 },
];
/// How sure the model is (its own standard deviation), and how far off it was 8 times in 10 at each level.
pub const SHARE_BAND: ([f64; 4], [f64; 5]) = ([1.2677e-01, 2.1200e-01, 2.1195e+00, 5.9309e+00], [7.4648e-02, 1.3469e-01, 1.3469e-01, 1.3469e-01, 1.7113e-01]);

pub fn band(b: &([f64; 4], [f64; 5]), sd: f64) -> f64 { b.1[b.0.iter().filter(|e| sd >= **e).count()] }
