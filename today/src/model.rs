//! The model. Each asset has one hidden value that drifts from day to day. A filed value is that hidden value, plus
//! what sets the share class apart, plus the firm's own habit, plus the holder's own habit, plus noise.
//! Every part has a fixed size (how far apart levels sit) and a drift (how fast they move apart), so two filed values
//! are related by
//!
//! ```text
//! cov(i, j) = sum over the parts i and j share of (size + drift x days both have lived through)
//! ```
//!
//! and the best guess for a value nobody has filed yet is a linear solve. A filing carries the day it describes, not
//! the day it arrived, so late news lands in the right place in the past without any special handling.

/// One filed value. `day` is the day it describes; the caller passes only what was public.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Obs { pub line: u32, pub class: u32, pub firm: u32, pub day: i32, pub y: f64, pub w: f64 }

/// Sizes and drifts (per year) for asset, class, firm and line; the noise one firm repeats across its funds on one
/// date, the noise of a single row, the change too small to call, and the share of a change to believe.
#[derive(Clone, Copy, Debug)]
pub struct Params { pub drift: [f64; 4], pub size: [f64; 4], pub shared: f64, pub noise: f64, pub dead: f64, pub gain: f64 }

pub const MOST: usize = 160; // newest rows used per asset

fn cov(p: &Params, a: &Obs, b: &Obs, start: i32) -> f64 {
    let both = f64::from(a.day.min(b.day) - start) / 365.25;
    let mut k = p.size[0] + p.drift[0] * both;
    if a.class == b.class {
        k += p.size[1] + p.drift[1] * both;
        if a.firm == b.firm {
            k += p.size[2] + p.drift[2] * both;
            if a.day == b.day { k += p.shared; }
            if a.line == b.line { k += p.size[3] + p.drift[3] * both; }
        }
    }
    k
}

/// A share split multiplies the share count and divides the price. Earlier rows of the line are restated in new shares.
pub fn is_split(y0: f64, w0: f64, y1: f64, w1: f64) -> bool { (y1 - y0).abs() > 0.3 && (y1 - y0 + w1 - w0).abs() < 0.05 }

pub fn restate(rows: &mut [Obs]) {
    rows.sort_by_key(|r| (r.line, r.day));
    for i in 1..rows.len() {
        if rows[i].line == rows[i - 1].line && is_split(rows[i - 1].y, rows[i - 1].w, rows[i].y, rows[i].w) {
            let (up, line) = (rows[i].y - rows[i - 1].y, rows[i].line);
            for r in rows[..i].iter_mut().rev().take_while(|r| r.line == line) { r.y += up; r.w -= up; }
        }
    }
}

/// The solved asset: ask it for any line on any day.
pub struct Solved { p: Params, rows: Vec<Obs>, start: i32, mid: f64, l: Vec<f64>, alpha: Vec<f64>, fit: f64 }

pub fn solve(p: &Params, rows: &[Obs]) -> Option<Solved> {
    let mut rows = rows.to_vec();
    restate(&mut rows);
    rows.sort_by_key(|r| (-r.day, r.line));
    rows.truncate(MOST);
    let n = rows.len();
    if n == 0 { return None; }
    let start = rows.iter().map(|r| r.day).min()? - 1;
    let mid = rows.iter().map(|r| r.y).sum::<f64>() / n as f64;
    let mut l = vec![0.0; n * n];
    for i in 0..n {
        for j in 0..=i {
            let mut s = cov(p, &rows[i], &rows[j], start) + if i == j { p.noise + 1e-10 } else { 0.0 };
            for k in 0..j { s -= l[i * n + k] * l[j * n + k]; }
            l[i * n + j] = if i == j { if s <= 0.0 { return None; } s.sqrt() } else { s / l[j * n + j] };
        }
    }
    let mut alpha: Vec<f64> = rows.iter().map(|r| r.y - mid).collect();
    for i in 0..n { let mut s = alpha[i]; for k in 0..i { s -= l[i * n + k] * alpha[k]; } alpha[i] = s / l[i * n + i]; }
    for i in (0..n).rev() { let mut s = alpha[i]; for k in i + 1..n { s -= l[k * n + i] * alpha[k]; } alpha[i] = s / l[i * n + i]; }
    let fit = -0.5 * rows.iter().zip(&alpha).map(|(r, a)| (r.y - mid) * a).sum::<f64>() - (0..n).map(|i| l[i * n + i].ln()).sum::<f64>();
    Some(Solved { p: *p, rows, start, mid, l, alpha, fit })
}

impl Solved {
    /// Best guess and variance for what `at` would file; its `y` is ignored.
    pub fn ask(&self, at: &Obs) -> (f64, f64) {
        let n = self.rows.len();
        let mut k: Vec<f64> = self.rows.iter().map(|r| cov(&self.p, r, at, self.start)).collect();
        let mean = self.mid + k.iter().zip(&self.alpha).map(|(a, b)| a * b).sum::<f64>();
        for i in 0..n { let mut s = k[i]; for j in 0..i { s -= self.l[i * n + j] * k[j]; } k[i] = s / self.l[i * n + i]; }
        let var = cov(&self.p, at, at, self.start) + self.p.noise - k.iter().map(|x| x * x).sum::<f64>();
        (mean, var.max(1e-12))
    }
    pub fn last(&self, line: u32) -> Option<f64> { self.rows.iter().find(|r| r.line == line).map(|r| r.y) }
}

/// Several models of how holders behave (in lockstep, on their own, calm, jumpy). Each company's own history decides
/// how much each one counts, by how likely it makes what was filed.
pub struct Mix { pub parts: Vec<(Solved, f64)>, dead: f64, gain: f64 }

pub fn mix(ps: &[Params], rows: &[Obs]) -> Option<Mix> {
    let solved: Vec<Solved> = ps.iter().filter_map(|p| solve(p, rows)).collect();
    let top = solved.iter().map(|s| s.fit).fold(f64::NEG_INFINITY, f64::max);
    let sum: f64 = solved.iter().map(|s| (s.fit - top).exp()).sum();
    if solved.is_empty() { return None; }
    Some(Mix { dead: ps[0].dead, gain: ps[0].gain, parts: solved.into_iter().map(|s| { let w = (s.fit - top).exp() / sum; (s, w) }).collect() })
}

impl Mix {
    /// Guess, variance and the line's own last value. A change too small to call is no change.
    pub fn next(&self, at: &Obs) -> Option<(f64, f64, f64)> {
        let last = self.parts[0].0.last(at.line)?;
        let each: Vec<(f64, f64, f64)> = self.parts.iter().map(|(s, w)| { let (m, v) = s.ask(at); (m, v, *w) }).collect();
        let mean = each.iter().map(|e| e.0 * e.2).sum::<f64>();
        let var = each.iter().map(|e| e.2 * (e.1 + (e.0 - mean).powi(2))).sum::<f64>();
        let d = (mean - last) * self.gain;
        Some((last + d.signum() * (d.abs() - self.dead).max(0.0), var, last))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const P: Params = Params { drift: [0.09, 0.02, 0.01, 0.01], size: [100.0, 0.09, 0.02, 0.02], shared: 0.005, noise: 0.002, dead: 0.0, gain: 1.0 };
    fn o(line: u32, firm: u32, day: i32, y: f64) -> Obs { Obs { line, class: 1, firm, day, y, w: 5.0 } }

    #[test]
    fn with_nobody_else_filing_the_guess_is_the_last_value() {
        let p = Params { noise: 1e-9, shared: 0.0, ..P };
        let (g, _, last) = mix(&[p], &[o(1, 1, 100, 2.0), o(1, 1, 190, 2.3)]).unwrap().next(&o(1, 1, 281, 0.0)).unwrap();
        assert!((g - last).abs() < 1e-6 && last == 2.3, "{g}");
    }
    #[test]
    fn a_holder_follows_the_others_but_keeps_its_own_level() {
        let rows = [o(1, 1, 100, 2.0), o(2, 2, 100, 2.2), o(1, 1, 190, 2.0), o(2, 2, 190, 2.2), o(2, 2, 281, 2.7)];
        let (g, _, _) = mix(&[P], &rows).unwrap().next(&o(1, 1, 281, 0.0)).unwrap();
        assert!(g > 2.2 && g < 2.55, "{g}");
    }
    #[test]
    fn a_split_restates_the_past_and_is_not_a_fall() {
        let mut rows = vec![Obs { w: 5.0, ..o(1, 1, 100, 4.0) }, Obs { w: 5.0 + 10f64.ln(), ..o(1, 1, 190, 4.0 - 10f64.ln()) }];
        restate(&mut rows);
        assert!((rows[0].y - rows[1].y).abs() < 1e-12);
    }
    #[test]
    fn the_solve_matches_plain_elimination() {
        // The same question worked out the long way: solve (K + noise) a = y by Gauss-Jordan, then k . a.
        let mut s = 7u64;
        let mut r = || { s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (s >> 40) as f64 / (1u64 << 24) as f64 };
        for _ in 0..40 {
            let rows: Vec<Obs> = (0..12).map(|i| Obs { line: i % 5, class: i % 2, firm: i % 3, day: 91 * (1 + i as i32 / 5), y: r(), w: 5.0 }).collect();
            let at = Obs { day: 400, ..rows[3] };
            let start = rows.iter().map(|x| x.day).min().unwrap() - 1;
            let mid = rows.iter().map(|x| x.y).sum::<f64>() / 12.0;
            let mut a: Vec<Vec<f64>> = (0..12).map(|i| (0..12).map(|j| cov(&P, &rows[i], &rows[j], start) + if i == j { P.noise + 1e-10 } else { 0.0 }).chain([rows[i].y - mid]).collect()).collect();
            for i in 0..12 {
                let best = (i..12).max_by(|x, y| a[*x][i].abs().total_cmp(&a[*y][i].abs())).unwrap();
                a.swap(i, best);
                let d = a[i][i];
                for v in &mut a[i] { *v /= d; }
                for k in 0..12 { if k != i { let f = a[k][i]; for j in 0..13 { a[k][j] -= f * a[i][j]; } } }
            }
            let want = mid + (0..12).map(|i| cov(&P, &rows[i], &at, start) * a[i][12]).sum::<f64>();
            assert!((solve(&P, &rows).unwrap().ask(&at).0 - want).abs() < 1e-6);
        }
    }
}
