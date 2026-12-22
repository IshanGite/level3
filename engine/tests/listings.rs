//! Chime and Circle, checked against numbers the companies published, not against this code.
use waterfall::{contract::*, date, engine::*};

const CHIME: [&str; 2] = [include_str!("../../data/public/deals/chime.2025-05-13.txt"), include_str!("../../data/public/deals/chime.2025-06-12.txt")];
const CIRCLE: [&str; 2] = [include_str!("../../data/public/deals/circle.2025-04-01.txt"), include_str!("../../data/public/deals/circle.2025-06-05.txt")];

fn series(co: &Company) -> impl Iterator<Item = (usize, &Class)> {
    co.classes.iter().enumerate().filter(|(_, c)| c.name.starts_with("Series"))
}
fn converted(co: &Company, price: f64, on: &str) -> f64 {
    let got = ipo_shares(co, price, date::parse(on).unwrap());
    series(co).map(|(i, _)| got[i].as_ref().unwrap().shares).sum()
}

/// Both Chime prospectuses: all preferred converts into 258,667,836 shares, 203,680 more than were
/// outstanding. The Series A conversion price in the charter explains 203,678 of them; the last two are
/// unexplained (probably rounding holder by holder), so the test allows three.
#[test]
fn chime_converts_into_the_published_count() {
    for text in CHIME {
        let co = parse(text).unwrap();
        assert_eq!(series(&co).map(|(_, c)| c.count).sum::<f64>(), 258_464_156.0);
        let s = converted(&co, 27.0, "2025-06-13");
        assert!((s - 258_667_836.0).abs() <= 3.0, "{s}");
    }
}

/// Chime's preferred stock note: $2,894,515k of preferences in total.
#[test]
fn chime_preferences_match_the_notes() {
    let sum: f64 = series(&parse(CHIME[1]).unwrap()).map(|(_, c)| c.count * c.pays).sum();
    assert!((sum - 2_894_515e3).abs() < 1e3, "{sum}");
}

/// Circle's 424B4: 139,806,913 shares on conversion. Its class table is in thousands, six rows, so the
/// sum can be off by 3,000.
#[test]
fn circle_converts_into_the_published_count() {
    let s = converted(&parse(CIRCLE[1]).unwrap(), 31.0, "2025-06-06");
    assert!((s - 139_806_913.0).abs() <= 3000.0, "{s}");
}

/// Circle's S-1 balance sheet: preferences of 9,078 + 17,059 + 40,027 + 64,039 + 606,850 + 400,999 ($k).
#[test]
fn circle_preferences_match_the_balance_sheet() {
    let sum: f64 = series(&parse(CIRCLE[0]).unwrap()).map(|(_, c)| c.count * c.pays).sum();
    assert!((sum / 1_138_052e3 - 1.0).abs() < 1e-3, "{sum}");
}

#[test]
fn every_dollar_is_paid_once() {
    for text in CHIME.into_iter().chain(CIRCLE) {
        let co = parse(text).unwrap();
        for exit in [Exit::Sale, Exit::Ipo] {
            let e = Exits::new(&co, exit, date::parse("2025-06-05").unwrap());
            for i in 0..=2000 {
                let v = 1e6 * 10f64.powf(i as f64 / 400.0);
                let s = e.split(v);
                let paid: f64 = co.classes.iter().zip(&s.per_share).map(|(c, x)| c.count * x).sum();
                assert!((paid / v - 1.0).abs() < 1e-10, "{} {exit:?} {v}: {paid}", co.name);
                assert!(s.per_share.iter().all(|x| *x >= 0.0), "{} {exit:?} {v}", co.name);
            }
        }
    }
}
