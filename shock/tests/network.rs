use shock::{book::*, cascade, proof, search::*};

/// A small random number source, so failures can be repeated.
struct Dice(u64);
impl Dice {
    fn next(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as f64 / (1u64 << 53) as f64
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() * n as f64) as usize
    }
}

fn random(seed: u64, funds: usize, names: usize) -> Book {
    let mut d = Dice(seed * 7919 + 1);
    (0..20).for_each(|_| { d.next(); });
    let mut held = Vec::new();
    let mut f = Vec::new();
    for i in 0..funds {
        let mut total = 0.0;
        for j in 0..names {
            if d.next() < 0.5 {
                let v = (d.next() * d.next() * 9e7).round() + 1e5;
                total += v;
                held.push((i as u32, j as u32, v));
            }
        }
        let debt = total * (0.3 + 0.35 * d.next());
        f.push(Fund { assets: total, equity: total - debt, debt });
    }
    Book::new(f, names, &held).unwrap()
}

fn solve(b: &Book, recovery: f64, k: usize) -> Search {
    let mut s = Search::new(Question::new(b, recovery, k));
    while !s.done() {
        s.step(50);
    }
    s
}

/// Try every set of names there is.
fn brute(q: &Question, names: usize) -> Option<usize> {
    (0u32..1 << names).filter(|m| q.broken(&(0..names as u32).filter(|j| m >> j & 1 == 1).collect::<Vec<_>>()) >= q.k).map(|m| m.count_ones() as usize).min()
}

#[test]
fn matches_trying_every_set() {
    let (mut solved, mut none) = (0, 0);
    for seed in 0..120 {
        let b = random(seed, 3 + seed as usize % 6, 12);
        for k in 1..=b.funds.len().min(5) {
            let s = solve(&b, [0.0, 0.4, 0.8][seed as usize % 3], k);
            match brute(&s.q, 12) {
                Some(n) => {
                    assert_eq!(s.best.len(), n, "seed {seed} k {k}");
                    assert!(s.q.broken(&s.best) >= k);
                    proof::check(&s.q, &s.proof(), n as i64).unwrap();
                    assert!(proof::check(&s.q, &s.proof(), n as i64 + 1).is_err(), "a proof must not show more than is true");
                    solved += 1;
                }
                None => {
                    assert!(s.impossible);
                    none += 1;
                }
            }
        }
    }
    assert!(solved > 300 && none > 5, "{solved} solved, {none} impossible");
}

#[test]
fn an_unfinished_search_still_proves_its_lower_bound() {
    let b = random(5, 25, 200);
    let mut s = Search::new(Question::new(&b, 0.0, 9));
    for _ in 0..6 {
        s.step(7);
        proof::check(&s.q, &s.proof(), s.lower()).unwrap();
        assert!(s.q.broken(&s.best) >= 9);
    }
    assert!(!s.done() && s.lower() > 1);
}

#[test]
fn a_damaged_proof_is_refused() {
    let b = random(3, 8, 40);
    let s = solve(&b, 0.0, 4);
    let whole = s.proof();
    assert!(whole.len() > 3);
    let claim = s.best.len() as i64;
    proof::check(&s.q, &whole, claim).unwrap();
    for gone in 0..whole.len() {
        let mut p = whole.clone();
        p.remove(gone);
        assert!(proof::check(&s.q, &p, claim).is_err(), "case {gone} can be left out");
    }
    let mut bad = whole[whole.len() - 1].clone();
    bad.weight = bad.weight.iter().map(|w| w * 50).collect();
    let mut p = whole.clone();
    let at = p.len() - 1;
    p[at] = &bad;
    let honest = proof::bound(&s.q, whole[at]).unwrap();
    assert!(honest.is_none() || proof::check(&s.q, &p, claim).is_err(), "inflated weights must not pass");
}

/// Let one fund act at a time, in a random order: it must end where acting together ends.
#[test]
fn order_does_not_matter() {
    let mut spread = 0;
    for seed in 0..40 {
        let (n, names) = (12, 30);
        let b = random(seed + 500, n, names);
        let mut d = Dice(seed + 9);
        let keep: Vec<f64> = (0..names).map(|_| if d.next() < 0.25 { d.next() * 0.5 } else { 1.0 }).collect();
        let impact = d.next() * 0.6;
        let together = cascade::run(&b, &keep, impact);
        assert!(together.settled);
        let mut share = vec![0.0f64; n];
        for _ in 0..40_000 {
            let i = d.below(n);
            let price = |j: usize| keep[j] * (-impact * b.by_name[j].iter().map(|&(f, v)| share[f as usize] * v).sum::<f64>() / b.supply[j].max(1.0)).exp();
            let (mut lost, mut loans) = (0.0, 0.0);
            for &(j, v) in &b.by_fund[i] {
                lost += v * (1.0 - price(j as usize));
                loans += v * price(j as usize);
            }
            let e = b.funds[i].equity - lost;
            let s = if e >= 0.5 * b.funds[i].debt { 0.0 } else if e <= 0.0 { 1.0 } else { ((b.funds[i].debt - 2.0 * e) / loans).min(1.0) };
            share[i] = share[i].max(s);
        }
        for i in 0..n {
            assert!((share[i] - together.share[i]).abs() < 1e-7, "seed {seed} fund {i}: {} against {}", share[i], together.share[i]);
        }
        spread += (together.rounds.last().unwrap().breached > together.rounds[0].breached) as u32;
    }
    assert!(spread > 5, "too few cases where selling spread the damage: {spread}");
}

#[test]
fn worked_by_hand() {
    // Fund A: 100 of loans, 60 of debt, so 40 of equity against a floor of 30. It can lose 10.
    let f = |e: f64, d: f64| Fund { assets: e + d, equity: e, debt: d };
    let b = Book::new(vec![f(40.0, 60.0), f(90.0, 10.0)], 3, &[(0, 0, 20.0), (0, 1, 80.0), (1, 1, 40.0), (1, 2, 60.0)]).unwrap();
    assert_eq!(b.room(0), 10.0);
    let o = cascade::run(&b, &[0.5, 1.0, 1.0], 0.5);
    assert_eq!(o.rounds[0].breached, 0, "losing exactly the room leaves it at the floor");
    // Name 0 worthless: equity 20, debt it can carry 40, so it sells 20 of its remaining 80.
    let o = cascade::run(&b, &[0.0, 1.0, 1.0], 0.0);
    assert!((o.share[0] - 0.25).abs() < 1e-12 && o.share[1] == 0.0);
    // If selling moves prices, B loses on name 1 too, though it held nothing that failed.
    let o = cascade::run(&b, &[0.0, 1.0, 1.0], 0.5);
    assert!(o.equity[1] < 90.0 && o.price[1] < 1.0 && o.price[2] == 1.0);
    // A fund with nothing left to lose sells everything and stops.
    let o = cascade::run(&b, &[0.0, 0.3, 1.0], 0.5);
    assert!(o.settled && o.share[0] == 1.0);
}

#[test]
fn nonsense_is_refused() {
    let f = Fund { assets: 1.0, equity: 1.0, debt: 0.0 };
    assert!(Book::new(vec![f], 1, &[(0, 1, 1.0)]).is_err());
    assert!(Book::new(vec![f], 1, &[(1, 0, 1.0)]).is_err());
    assert!(Book::new(vec![f], 1, &[(0, 0, f64::NAN)]).is_err());
    assert!(Book::new(vec![Fund { equity: f64::INFINITY, ..f }], 1, &[]).is_err());
}
