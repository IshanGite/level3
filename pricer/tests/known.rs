use pricer::{answer, bond::*, credit::merton, math::*, option::Opt, value::Plan};

fn near(a: f64, b: f64, tol: f64) { assert!((a - b).abs() <= tol, "{a} is not {b} (within {tol})"); }
const O: Opt = Opt { s: 42.0, k: 40.0, t: 0.5, r: 0.1, q: 0.0, vol: 0.2, call: true, american: false };

#[test]
fn normal_matches_tables() {
    near(cdf(1.96), 0.975_002_104_851_779_5, 1e-14);
    near(cdf(-8.0), 6.220_960_574_271_785e-16, 1e-23);
    for i in -80..80 { let x = i as f64 / 10.0; near(cdf(x) + cdf(-x), 1.0, 1e-14); }
}
#[test]
fn option_matches_hulls_textbook_example() {
    near(O.price(), 4.759_422, 1e-6);
    near(Opt { call: false, ..O }.price(), 0.808_600, 1e-6);
}
#[test]
fn put_call_parity_and_greeks_agree_with_bumps() {
    for &(k, q, vol, t) in &[(30.0, 0.0, 0.1, 0.1), (42.0, 0.03, 0.4, 2.0), (80.0, 0.05, 0.9, 5.0)] {
        let c = Opt { k, q, vol, t, ..O };
        let p = Opt { call: false, ..c };
        near(c.price() - p.price(), c.s * (-q * t).exp() - k * (-c.r * t).exp(), 1e-10);
        for o in [c, p] {
            let g = o.greeks();
            let d = |f: &dyn Fn(f64) -> Opt, h: f64| (f(h).price() - f(-h).price()) / (2.0 * h);
            near(g.delta, d(&|h| Opt { s: o.s + h, ..o }, 1e-4), 1e-6);
            near(g.vega * 100.0, d(&|h| Opt { vol: o.vol + h, ..o }, 1e-5), 1e-5);
            near(g.rho * 100.0, d(&|h| Opt { r: o.r + h, ..o }, 1e-5), 1e-5);
            near(g.theta * 365.0, -d(&|h| Opt { t: o.t + h, ..o }, 1e-5), 1e-5);
            if g.vega > 1e-6 { near(o.implied(o.price()), vol, 1e-5); } else { assert!(o.implied(o.price()).is_nan()); }
        }
    }
}
/// A plain 6,000-step tree written separately, as the reference for American exercise.
fn slow(o: Opt, n: usize) -> f64 {
    let dt = o.t / n as f64;
    let (u, df) = ((o.vol * dt.sqrt()).exp(), (-o.r * dt).exp());
    let p = (((o.r - o.q) * dt).exp() - 1.0 / u) / (u - 1.0 / u);
    let pay = |s: f64| if o.call { (s - o.k).max(0.0) } else { (o.k - s).max(0.0) };
    let mut v: Vec<f64> = (0..=n).map(|j| pay(o.s * u.powi(2 * j as i32 - n as i32))).collect();
    for i in (0..n).rev() { for j in 0..=i { v[j] = (df * (p * v[j + 1] + (1.0 - p) * v[j])).max(pay(o.s * u.powi(2 * j as i32 - i as i32))); } }
    v[0]
}
#[test]
fn american_matches_a_much_larger_tree() {
    for &(s, call, q, vol, t) in &[(36.0, false, 0.0, 0.2, 1.0), (44.0, false, 0.0, 0.4, 2.0), (40.0, true, 0.08, 0.3, 1.5), (40.0, false, 0.02, 0.6, 0.25)] {
        let o = Opt { s, call, q, vol, t, r: 0.06, american: true, ..O };
        near(o.price(), slow(o, 6000), 2e-3);
        assert!(o.price() >= Opt { american: false, ..o }.price());
    }
}
#[test]
fn curve_reprices_every_par_bond_at_100() {
    let (x, y) = ([0.5, 1.0, 2.0, 5.0, 10.0, 30.0], [0.052, 0.05, 0.046, 0.042, 0.043, 0.045]);
    let cv = Curve::from_par(&x, &y);
    for i in 1..=60 { let t = i as f64 / 2.0; near(from_curve(&flows(monotone(&x, &y, t), t, 2.0), &cv, 0.0), 100.0, 1e-10); }
    let flat = Curve::from_par(&[1.0, 30.0], &[0.05, 0.05]);
    near(flat.zero(7.3), 0.05, 1e-12);
    near(flat.forward(3.0, 9.0), 0.05, 1e-12);
}
#[test]
fn interpolation_never_overshoots() {
    let (x, y) = ([1.0, 2.0, 3.0, 5.0, 10.0], [5.0, 5.0, 3.0, 3.0, 4.0]);
    for i in 0..900 { let v = monotone(&x, &y, 1.0 + i as f64 / 100.0); assert!((3.0 - 1e-12..=5.0 + 1e-12).contains(&v), "{v}"); }
}
#[test]
fn bond_numbers_agree_with_bumps_and_round_trip() {
    let cv = Curve::from_par(&[0.5, 2.0, 10.0, 30.0], &[0.05, 0.045, 0.043, 0.046]);
    for &(c, t, f) in &[(0.05, 10.0, 2.0), (0.0, 7.0, 2.0), (0.08, 4.3, 2.0), (0.03, 29.9, 1.0)] {
        let q = quote(&cv, c, t, f, None, 0.02).unwrap();
        let back = quote(&cv, c, t, f, Some(q.clean), 0.0).unwrap();
        near(back.spread, 0.02, 1e-9);
        let (fl, h) = (flows(c, t, f), 1e-5);
        let p = |y: f64| from_yield(&fl, y, f);
        let dirty = q.clean + q.accrued;
        near(q.duration, (p(q.yld - h) - p(q.yld + h)) / (2.0 * h * dirty), 1e-6);
        near(q.convexity, (p(q.yld - 1e-4) - 2.0 * dirty + p(q.yld + 1e-4)) / (1e-8 * dirty), 1e-2);
    }
    near(accrued(0.08, 4.25, 2.0), 2.0, 1e-12);
    assert_eq!(flows(0.08, 4.0, 2.0).len(), 8);
}
#[test]
fn merton_matches_hulls_textbook_example() {
    // Hull: equity 3, equity volatility 80%, debt 10 due in a year, 5% rate: assets 12.40, volatility 21.23%, default 12.7%.
    let m = merton(3.0, 0.8, 10.0, 0.05, 1.0).unwrap();
    near(m.assets, 12.40, 0.005);
    near(m.vol, 0.2123, 0.0001);
    near(m.default, 0.127, 0.0005);
    near(m.spread, -((m.assets - 3.0f64) / 10.0).ln() - 0.05, 1e-12);
    for &(e, v, d) in &[(1000.0, 0.3, 1.0), (1.0, 1.5, 1000.0), (50.0, 0.25, 50.0)] {
        let m = merton(e, v, d, 0.04, 1.0).unwrap();
        near(Opt { s: m.assets, k: d, t: 1.0, r: 0.04, q: 0.0, vol: m.vol, call: true, american: false }.price() / e, 1.0, 1e-7);
    }
}
const P: Plan = Plan { revenue: 100.0, margin: 0.2, growth: 0.04, target: 0.2, tax: 0.25, turns: 2.0, wacc: 0.09, forever: 0.04, net_debt: 50.0, shares: 10.0 };
#[test]
fn steady_growth_equals_the_one_line_formula() {
    // Growing at the final rate from the start must equal cash / (rate - growth).
    let cash = 104.0 * 0.2 * 0.75 - 4.0 / 2.0;
    near(P.value().share, (cash / 0.05 - 50.0) / 10.0, 1e-10);
}
#[test]
fn implied_growth_round_trips_and_both_paths_agree() {
    for g in [-0.1, 0.02, 0.15, 0.6] {
        let p = Plan { growth: g, target: 0.35, turns: 3.0, ..P };
        near(p.implied_growth(p.share()).unwrap(), g, 1e-7);
        near(p.share(), p.value().share, 1e-10);
    }
}
#[test]
fn simulation_centres_on_the_plan_and_repeats() {
    let v = P.simulate(100_000, 0.02, 0.02, 0.0, 7);
    near(v[50_000], P.share(), 0.1);
    assert_eq!(v, P.simulate(100_000, 0.02, 0.02, 0.0, 7));
    assert_eq!(P.simulate(101, 0.0, 0.0, 0.0, 1), vec![P.share(); 101]);
}
#[test]
fn bad_input_gives_no_answer_instead_of_a_crash() {
    for job in 0..12 { for n in 0..20 { let _ = answer(job, &vec![0.0; n]); let _ = answer(job, &vec![-1.0; n]); let _ = answer(job, &vec![1e300; n]); } }
    assert!(answer(1, &[1.0, f64::NAN, 1.0, 0.0, 0.0, 0.2, 1.0, 0.0]).is_empty());
}

/// The surface is solved a different way from the tree, so the two agreeing is evidence for both.
#[test]
fn surface_agrees_with_the_tree() {
    for (r, q) in [(0.045, 0.0), (0.03, 0.06), (0.0, 0.02), (0.05, 0.01)] {
        for vol in [0.12, 0.45, 1.1] {
            for t in [0.05, 0.6, 2.0] {
                for call in [true, false] {
                    let o = Opt { s: 100.0, k: 95.0, t, r, q, vol, call, american: true };
                    let (lo, hi) = (40.0, 190.0);
                    let g = o.surface(lo, hi, 16, 9);
                    for i in 0..9 {
                        for j in 0..16 {
                            let p = Opt { s: lo + (hi - lo) * j as f64 / 15.0, t: t * (1.0 - i as f64 / 8.0), ..o };
                            near(g[i * 16 + j], p.price(), 0.06);
                        }
                    }
                }
            }
        }
    }
}
