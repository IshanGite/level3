//! Can these published values all be right at once?
//!
//! Give every possible ending (a sale or an IPO, at any company value) a price of its choosing.
//! If no choice reproduces the published values, linear programming duality hands back a proof:
//! a portfolio of the classes that never loses in any ending, yet costs less than nothing at
//! the published values. Anyone can check the proof without trusting the solver.
use crate::contract::Company;
use crate::date::Day;
use crate::engine::{Exit, Exits};

pub struct Verdict {
    /// Smallest total change ($ per share, summed over classes) that would make the values possible.
    pub gap: f64,
    /// Shares of each marked class to hold (negative: owed). All zero when the values are possible.
    pub proof: Vec<f64>,
    /// What the portfolio costs at the published values.
    pub cost: f64,
    /// The least it pays in any ending checked.
    pub worst: f64,
    pub endings: usize,
    /// Values nearest to the published ones that are possible together.
    pub nearest: Vec<f64>,
}

/// Payoff of each marked class in every ending considered.
pub fn endings(co: &Company, on: Day, classes: &[usize]) -> Vec<Vec<f64>> {
    let mut out = vec![];
    for exit in [Exit::Sale, Exit::Ipo] {
        let e = Exits::new(co, exit, on);
        let mut vs: Vec<f64> = (0..=600).map(|i| 1e6 * 10f64.powf(i as f64 / 100.0)).collect();
        if exit == Exit::Sale { vs.extend(e.turning_points().iter().map(|x| x.1)); }
        for v in vs { let s = e.split(v); out.push(classes.iter().map(|&i| s.per_share[i]).collect()); }
    }
    out
}

pub fn check(co: &Company, on: Day, marks: &[(usize, f64)]) -> Verdict {
    let classes: Vec<usize> = marks.iter().map(|m| m.0).collect();
    let b: Vec<f64> = marks.iter().map(|m| m.1).collect();
    let states = endings(co, on, &classes);
    let m = b.len();
    // Columns are scaled to unit size; the scale never touches the proof.
    let mut cols: Vec<Vec<f64>> = states.iter().filter_map(|s| {
        let k = s.iter().fold(0.0f64, |a, x| a.max(*x));
        (k > 0.0).then(|| s.iter().map(|x| x / k).collect())
    }).collect();
    let real = cols.len();
    for i in 0..m { for s in [1.0, -1.0] { let mut c = vec![0.0; m]; c[i] = s; cols.push(c); } }
    let cost = |j: usize| if j < real { 0.0 } else { 1.0 };
    // Revised simplex. Start from "every value is entirely error", which is always feasible.
    let mut basis: Vec<usize> = (0..m).map(|i| real + 2 * i).collect();
    let mut inv: Vec<Vec<f64>> = (0..m).map(|i| (0..m).map(|j| (i == j) as u8 as f64).collect()).collect();
    let mut x = b.clone();
    let mut y = vec![0.0; m];
    for step in 0..20_000 {
        for (k, yk) in y.iter_mut().enumerate() { *yk = (0..m).map(|i| cost(basis[i]) * inv[i][k]).sum(); }
        let reduced = |j: usize| cost(j) - cols[j].iter().zip(&y).map(|(a, y)| a * y).sum::<f64>();
        // Steepest first; Bland's rule later on, which cannot cycle.
        let enter = if step < 2_000 {
            (0..cols.len()).map(|j| (j, reduced(j))).filter(|r| r.1 < -1e-10).min_by(|a, b| a.1.total_cmp(&b.1)).map(|r| r.0)
        } else { (0..cols.len()).find(|&j| reduced(j) < -1e-10) };
        let Some(j) = enter else { break };
        let d: Vec<f64> = (0..m).map(|i| (0..m).map(|k| inv[i][k] * cols[j][k]).sum()).collect();
        let Some(r) = (0..m).filter(|&i| d[i] > 1e-11).min_by(|&a, &b| (x[a] / d[a]).total_cmp(&(x[b] / d[b])).then(basis[a].cmp(&basis[b]))) else { break };
        let theta = x[r] / d[r];
        for i in 0..m { if i != r { x[i] = (x[i] - theta * d[i]).max(0.0); } }
        x[r] = theta;
        let pivot: Vec<f64> = inv[r].iter().map(|v| v / d[r]).collect();
        for i in 0..m { if i != r { for k in 0..m { inv[i][k] -= d[i] * pivot[k]; } } }
        inv[r] = pivot;
        basis[r] = j;
    }
    let gap: f64 = (0..m).filter(|&i| basis[i] >= real).map(|i| x[i]).sum();
    let mut nearest = vec![0.0; m];
    for i in 0..m { if basis[i] < real { for k in 0..m { nearest[k] += x[i] * cols[basis[i]][k]; } } }
    let possible = gap < 1e-6;
    let proof: Vec<f64> = if possible { vec![0.0; m] } else { y.iter().map(|v| if v.abs() < 1e-9 { 0.0 } else { -v }).collect() };
    // Checked from scratch against the payoffs, not taken from the solver.
    let dot = |a: &[f64]| a.iter().zip(&proof).map(|(a, p)| a * p).sum::<f64>();
    Verdict { gap: if possible { 0.0 } else { gap }, cost: dot(&b), worst: states.iter().map(|s| dot(s)).fold(f64::INFINITY, f64::min), proof, endings: states.len(), nearest }
}
