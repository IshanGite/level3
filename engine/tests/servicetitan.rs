//! Checked against numbers the company itself published, not against this code.
use waterfall::{buyout, contract::*, date, engine::*, marks};

const FINAL: &str = include_str!("../../data/public/deals/servicetitan.2024-12-12.txt");
const FIRST: &str = include_str!("../../data/public/deals/servicetitan.2024-11-18.txt");

fn co() -> Company { parse(FINAL).unwrap() }
fn d(s: &str) -> date::Day { date::parse(s).unwrap() }
fn at(co: &Company, name: &str) -> usize { co.classes.iter().position(|c| c.name == name).unwrap_or_else(|| panic!("{name}")) }
fn model(value: f64) -> Model { Model { value, sigma: 0.6, rate: 0.04, years: 1.0, ipo: 0.5, from: d("2024-09-30"), futures: 1024 } }
fn total(co: &Company, per: &[f64]) -> f64 { co.classes.iter().zip(per).map(|(c, x)| c.count * x).sum() }

/// 424B4, "Capital Stock Conversion": shares issued to each protected series at the $71.00 IPO price.
#[test]
fn ipo_share_counts_match_the_prospectus() {
    let c = co();
    let got = ipo_shares(&c, 71.0, d("2024-12-13"));
    for (name, filed) in [("Series F", 2_943_494.0), ("Series G", 2_350_740.0), ("Series H", 7_097_600.0), ("Series H-1", 409_077.0)] {
        let s = got[at(&c, name)].as_ref().unwrap().shares;
        assert!((s - filed).abs() <= 1.0, "{name}: {s} against {filed}");
    }
    // Everyone else converts one for one: 31,456,905 shares in the filing.
    let rest: f64 = ["A-1", "A-2", "A-3", "B", "C", "D", "E"].iter().map(|s| got[at(&c, &format!("Series {s}"))].as_ref().unwrap().shares).sum();
    assert_eq!(rest, 31_456_905.0);
}

/// Balance sheets: liquidation preference of $285,112k at 31 Jan 2024 and $299,517k at 31 Jul 2024.
#[test]
fn senior_preferred_balance_matches_two_balance_sheets() {
    let c = co();
    let i = at(&c, "Non-convertible");
    for (day, filed) in [("2024-01-31", 285_112e3), ("2024-07-31", 299_517e3)] {
        let v = c.classes[i].count * Exits::new(&c, Exit::Sale, d(day)).owed()[i];
        assert!((v / filed - 1.0).abs() < 2e-5, "{day}: {v}");
    }
}

/// Note 11: preferences excluding accretion add up to $1,398,054k.
#[test]
fn preferences_match_the_notes() {
    let c = co();
    let sum: f64 = c.classes.iter().filter(|c| c.rank == 3).map(|c| c.count * c.pays).sum();
    assert!((sum - 1_398_054e3).abs() < 1e3, "{sum}");
}

#[test]
fn no_money_is_created_or_lost() {
    for c in [co(), parse(FIRST).unwrap()] {
        for exit in [Exit::Sale, Exit::Ipo] {
            let e = Exits::new(&c, exit, d("2025-06-30"));
            for i in 0..=4000 {
                let v = 1e5 * 10f64.powf(i as f64 / 700.0);
                let s = e.split(v);
                assert!((total(&c, &s.per_share) / v - 1.0).abs() < 1e-11, "{exit:?} {v}");
                if let Some(x) = s.per_share.iter().find(|x| **x < 0.0) { panic!("{exit:?} value {v}: a class is paid {x:e}, price {}", s.price); }
            }
        }
    }
}

#[test]
fn a_richer_company_never_pays_a_class_less() {
    let c = co();
    for exit in [Exit::Sale, Exit::Ipo] {
        let e = Exits::new(&c, exit, d("2025-06-30"));
        let mut last = vec![0.0; c.classes.len()];
        for i in 0..=3000 {
            let s = e.split(1e6 * 10f64.powf(i as f64 / 500.0)).per_share;
            for (a, b) in s.iter().zip(&last) { assert!(a - b > -1e-9 * b.max(1.0)); }
            last = s;
        }
    }
}

/// No holder can do better by switching between its preference and conversion.
#[test]
fn nobody_wants_to_change_their_mind() {
    let c = co();
    let e = Exits::new(&c, Exit::Sale, d("2025-06-30"));
    for i in 0..500 {
        let s = e.split(2.2e9 + i as f64 * 5e7);
        for (k, x) in c.classes.iter().enumerate().filter(|(_, c)| c.convert.is_some()) {
            let (keep, convert) = (e.owed()[k], s.price * x.issue / x.convert.unwrap());
            assert!((s.per_share[k] - keep.max(convert)).abs() < 1e-9);
        }
    }
}

/// Sale payoffs are straight lines between turning points, so their value is a sum of
/// Black-Scholes calls. Pricing by that formula must agree with pricing by futures.
#[test]
fn futures_agree_with_the_closed_form() {
    let c = co();
    let m = Model { ipo: 0.0, futures: 1 << 15, ..model(6e9) };
    let e = Exits::new(&c, Exit::Sale, m.exit_day());
    let mut knots: Vec<f64> = vec![0.0];
    let owed = e.owed();
    let mut acc = 0.0;
    for r in 1..=3 { acc += c.classes.iter().zip(owed).filter(|(c, _)| c.rank == r).map(|(c, o)| c.count * o).sum::<f64>(); knots.push(acc); }
    knots.extend(e.turning_points().iter().map(|x| x.1).filter(|v| *v > acc));
    knots.sort_by(f64::total_cmp);
    let (s, df) = (m.sigma * m.years.sqrt(), (-m.rate * m.years).exp());
    let call = |k: f64| if k == 0.0 { m.value } else {
        let d1 = ((m.value / k).ln() + m.rate * m.years) / s + s / 2.0;
        m.value * normal_cdf(d1) - k * df * normal_cdf(d1 - s)
    };
    let got = value(&c, &m);
    for j in 0..c.classes.len() {
        let f = |v: f64| e.split(v).per_share[j];
        let mut slopes: Vec<f64> = knots.windows(2).map(|w| if w[1] - w[0] > 1.0 { (f(w[1]) - f(w[0])) / (w[1] - w[0]) } else { 0.0 }).collect();
        slopes.push((f(1e13) - f(5e12)) / 5e12);
        let mut want = 0.0;
        let mut before = 0.0;
        for (k, sl) in knots.iter().zip(&slopes) { want += (sl - before) * call(*k); before = *sl; }
        assert!((got[j] - want).abs() < 2e-4 * want.max(1.0), "{}: {} against {}", c.classes[j].name, got[j], want);
    }
}

#[test]
fn todays_values_add_up_to_the_company() {
    let c = co();
    for v in [3e8, 2e9, 7e9] { let m = model(v); assert!((total(&c, &value(&c, &m)) / v - 1.0).abs() < 1e-10); }
}

/// The backward sweep against brute force: nudge every number in every contract and re-solve.
#[test]
fn sensitivities_match_brute_force() {
    let mut c = co();
    let h = at(&c, "Series H");
    c.classes[at(&co(), "Series G")].participates = Some(2.0);
    let mut checked = 0;
    for (v, j) in [(6e9, h), (6e9, at(&c, "Common")), (1.5e9, h), (4e8, at(&c, "Series F")), (6e9, at(&c, "Options, Class A"))] {
        let m = model(v);
        let g = sensitivities(&c, &m, j);
        for i in 0..c.classes.len() {
            for k in 0..5 {
                let nudge = |by: f64| {
                    let mut n = c.clone();
                    let x = &mut n.classes[i];
                    match k { 0 => x.pays += by, 1 => x.accrues.as_mut()?.rate += by, 2 => *x.convert.as_mut()? += by, 3 => x.ratchet.as_mut()?.rate += by, _ => { if x.kind != Kind::Options { return None; } x.strike += by } }
                    Some(value(&n, &m)[j])
                };
                let base = match k { 0 => c.classes[i].pays, 2 => c.classes[i].convert.unwrap_or(1.0), 4 => c.classes[i].strike, _ => 0.1 };
                let step = 1e-5 * base;
                if step == 0.0 { continue; }
                let (Some(up), Some(down)) = (nudge(step), nudge(-step)) else { continue };
                let want = (up - down) / (2.0 * step);
                assert!((g[i][k] - want).abs() < 1e-3 * want.abs() + 2e-6, "v {v} class {} term {}: {} against {}", c.classes[i].name, TERMS[k], g[i][k], want);
                checked += 1;
            }
        }
    }
    assert_eq!(checked, 145);
}

#[test]
fn a_price_read_backwards_gives_the_price() {
    let c = co();
    let j = at(&c, "Series H");
    let v = backsolve(&c, &model(1.0), j, 78.85).unwrap();
    assert!((value(&c, &model(v))[j] - 78.85).abs() < 1e-6);
}

/// Published marks at 30 September 2024: every class at $78.85. The proof is checked by hand here:
/// Series F converts into 107.3234 / 105.0878 common shares, so it can never be worth the same as Series A-1.
#[test]
fn equal_marks_are_impossible_and_the_proof_holds() {
    let c = parse(FIRST).unwrap();
    let on = d("2025-03-31");
    let ids: Vec<usize> = ["Series A-1", "Series D", "Series E", "Series F"].iter().map(|n| at(&c, n)).collect();
    let marks: Vec<(usize, f64)> = ids.iter().map(|i| (*i, 78.85)).collect();
    let v = marks::check(&c, on, &marks);
    assert!(v.cost < -0.5 && v.worst > -1e-7, "cost {} worst {}", v.cost, v.worst);
    assert!((v.gap + v.cost).abs() < 1e-6, "duality: {} {}", v.gap, v.cost);
    // Without Series F the same values are possible.
    assert_eq!(marks::check(&c, on, &marks[..3]).gap, 0.0);
    // Values produced by the model itself are always possible.
    let own = value(&c, &Model { from: d("2024-09-30"), years: 0.5, ..model(8e9) });
    let own: Vec<_> = (0..own.len()).filter(|i| c.classes[*i].convert.is_some()).map(|i| (i, own[i])).collect();
    assert!(marks::check(&c, d("2025-03-31"), &own).gap < 0.05);
}

#[test]
fn a_bid_earns_exactly_its_target() {
    let p = buyout::Plan { revenue: 685e6, growth: 0.2, margin_now: 0.05, margin_exit: 0.3, years: 5, leverage: 6.0, interest: 0.1, tax: 0.25, capex: 0.03, exit_multiple: 20.0, target: 0.2, fees: 0.02 };
    let b = buyout::bid(&p);
    assert!((b.earned - 0.2).abs() < 1e-12);
    assert!((b.price * 1.02 - b.debt - b.equity).abs() < 1e-3, "sources equal uses");
    let paid: f64 = b.years.iter().map(|y| y.cash).sum();
    assert!((b.debt - paid - b.years[4].debt).abs() < 1e-3, "debt falls by the cash swept");
    assert!(buyout::bid(&buyout::Plan { target: 0.25, ..p }).price < b.price);
}

#[test]
fn bad_contracts_explain_themselves() {
    let head = "company \"X\" position 2024-01-01 known 2024-01-01\n";
    for (line, says) in [
        ("preferred \"A\" count 5 pays 1 converts 1", "needs a rank"),
        ("preferred \"A count 5", "closing quote"),
        ("common \"C\" count 5 strike 3", "does not belong"),
        ("preferred \"A\" count 5 rank 1 pays 1 accrues 8 yearly from 2024-01-01", "% sign"),
        ("preferred \"A\" count 5 rank 1 pays 1 accrues 8% yearly from 2024-02-30", "not a date"),
        ("preferred \"A\" count 5 rank 1 pays 1 converts 0", "above zero"),
        ("bond \"A\"", "a line starts with"),
    ] {
        let e = parse(&format!("{head}{line}")).unwrap_err();
        assert!(e.starts_with("Line 2: ") && e.contains(says), "{line} -> {e}");
    }
    assert!(parse(head).unwrap_err().contains("no common stock"));
}
