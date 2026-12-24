//! fit ROWS FROM TO KIND [params]: predict every filing in [FROM, TO) from what was public the day before.
use std::collections::HashMap;
use today::desk::{self, news, Row};
use today::frozen::{band, LOAN, LOAN_BAND, SHARE, SHARE_BAND};
use today::model::{is_split, mix, Obs, Params};

struct Target { asset: usize, known: i32, o: Obs, last: f64, other: Option<f64>, news: u8 }
#[derive(Clone, Copy)]
struct Hit { asset: usize, y: f64, last: f64, guess: f64, sd: f64, other: f64, known: i32, day: i32, news: u8, line: u32, band: f64 }

fn read(path: &str, kind: &str) -> Vec<Vec<Row>> {
    let mut at: HashMap<u32, usize> = HashMap::new();
    let mut out: Vec<Vec<Row>> = vec![];
    for l in std::fs::read_to_string(path).unwrap().lines() {
        let f: Vec<&str> = l.split(' ').collect();
        if f[0] != kind { continue; }
        let n = |i: usize| f[i].parse::<f64>().unwrap();
        let id = *at.entry(n(1) as u32).or_insert_with(|| { out.push(vec![]); out.len() - 1 });
        out[id].push(Row { known: n(6) as i32, next: f.get(9).map_or(0, |x| x.parse().unwrap()), o: Obs { line: n(2) as u32, class: n(3) as u32, firm: n(4) as u32, day: n(5) as i32, y: n(7), w: n(8) } });
    }
    out
}

fn public(rows: &[Row], day: i32) -> Vec<Obs> { desk::public(rows, day).iter().map(|i| rows[*i].o).collect() }

fn targets(all: &[Vec<Row>], from: i32, to: i32) -> (Vec<Target>, usize) {
    let (mut out, mut splits) = (vec![], 0);
    for (asset, rows) in all.iter().enumerate() {
        for r in rows.iter().filter(|r| r.known >= from && r.known < to) {
            if rows.iter().any(|q| q.o.line == r.o.line && q.o.day == r.o.day && q.known < r.known) { continue; } // a correction
            let seen = public(rows, r.known);
            let Some(last) = seen.iter().filter(|o| o.line == r.o.line && o.day < r.o.day).max_by_key(|o| o.day) else { continue };
            if seen.iter().any(|o| o.line == r.o.line && o.day > r.o.day) { continue; }
            if (r.o.y - last.y).abs() > 0.35 && is_split(last.y, last.w, r.o.y, r.o.w) { splits += 1; continue; }
            let other = seen.iter().filter(|o| o.line != r.o.line && o.class == r.o.class && o.day > last.day).max_by_key(|o| o.day).map(|o| o.y);
            let news = news(rows, &desk::public(rows, r.known), r.o.line, r.o.firm, last.day);
            out.push(Target { news, asset, known: r.known, o: r.o, last: last.y, other });
        }
    }
    out.sort_by_key(|t| (t.asset, t.known));
    (out, splits)
}

fn run(all: &[Vec<Row>], ts: &[Target], p: &[Params], wide: &([f64; 4], [f64; 5])) -> Vec<Hit> {
    let cores = std::thread::available_parallelism().map_or(4, |x| x.get());
    let groups: Vec<&[Target]> = ts.chunk_by(|a, b| a.asset == b.asset && a.known == b.known).collect();
    let next = std::sync::atomic::AtomicUsize::new(0);
    let mut out: Vec<(usize, Vec<Hit>)> = std::thread::scope(|s| {
        let hs: Vec<_> = (0..cores).map(|_| s.spawn(|| {
            let mut v = vec![];
            loop {
                let g = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                if g >= groups.len() { return v; }
                let t0 = &groups[g][0];
                let solved = mix(p, &public(&all[t0.asset], t0.known));
                v.push((g, groups[g].iter().map(|t| {
                    let (guess, var, _) = solved.as_ref().and_then(|z| z.next(&t.o)).unwrap_or((t.last, 1.0, t.last));
                    Hit { asset: t.asset, y: t.o.y, last: t.last, guess, sd: var.sqrt(), other: t.other.unwrap_or(t.last), known: t.known, day: t.o.day, news: t.news, line: t.o.line, band: band(wide, var.sqrt()) }
                }).collect::<Vec<_>>()));
            }
        })).collect();
        hs.into_iter().flat_map(|h| h.join().unwrap()).collect()
    });
    out.sort_by_key(|x| x.0);
    out.into_iter().flat_map(|x| x.1).collect()
}

fn err(a: f64, b: f64) -> f64 { (a - b).abs().min(0.5) }
fn mean(h: &[Hit], f: impl Fn(&Hit) -> f64) -> f64 { h.iter().map(f).sum::<f64>() / h.len().max(1) as f64 }
fn score(h: &[Hit]) -> f64 { mean(h, |x| err(x.y, x.guess)) }

fn list(ps: &[Params]) -> Vec<f64> { ps.iter().flat_map(|p| [&p.drift[..], &p.size[..], &[p.shared, p.noise, p.dead, p.gain]].concat()).collect() }
fn from(v: &[f64]) -> Vec<Params> { v.chunks(12).map(|v| Params { drift: v[..4].try_into().unwrap(), size: v[4..8].try_into().unwrap(), shared: v[8], noise: v[9], dead: v[10], gain: v[11] }).collect() }

fn report(name: &str, h: &[Hit]) {
    println!("{name}: {} filings, error no change {:.5}, other holder {:.5}, model {:.5}, better by {:.1}%", h.len(), mean(h, |x| err(x.y, x.last)), mean(h, |x| err(x.y, x.other)), score(h), 100.0 * (1.0 - score(h) / mean(h, |x| err(x.y, x.last))));
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let (lo, hi) = (a[2].parse().unwrap(), a[3].parse().unwrap());
    let all = read(&a[1], &a[4]);
    if a.get(5).is_some_and(|x| x == "now") {
        let (t, n) = (std::time::Instant::now(), all.iter().map(|r| desk::now(a[4] == "S", r, hi).len()).sum::<usize>());
        let t1 = std::time::Instant::now();
        let h: Vec<Hit> = all.iter().enumerate().flat_map(|(asset, r)| desk::past(a[4] == "S", r).into_iter().map(move |c| Hit { asset, y: r[c.at].o.y, last: c.last, guess: c.guess, sd: 0.0, other: c.last, known: r[c.at].known, day: r[c.at].o.day, news: c.news, line: r[c.at].o.line, band: c.band })).collect();
        println!("{n} lines now in {:.0?}, {} past calls in {:.0?}, one thread", t1 - t, h.len(), t1.elapsed());
        report("the screen's own calls", &h.into_iter().filter(|x| x.known >= lo && x.known < hi).collect::<Vec<_>>());
        return;
    }
    let wide = if a[4] == "L" { &LOAN_BAND } else { &SHARE_BAND };
    let t = std::time::Instant::now();
    let (ts, splits) = targets(&all, lo, hi);
    println!("{} assets, {} filings to predict, {splits} splits left out", all.len(), ts.len());
    let s = if a[4] == "L" { 0.02f64 } else { 0.3 };
    let v = s * s;
    let one = Params { drift: [v, v / 4.0, v / 8.0, v / 8.0], size: [100.0, v, v / 4.0, v / 4.0], shared: v / 16.0, noise: v / 16.0, dead: 0.0, gain: 1.0 };
    let mut p: Vec<Params> = (0..std::env::var("PARTS").map_or(1, |x| x.parse().unwrap())).map(|i| { let mut q = one; let k = [1.0, 0.1, 6.0][i]; for d in 0..4 { q.drift[d] *= k; } for d in 1..4 { q.size[d] *= [1.0, 0.3, 2.0][i]; } q.shared *= k; q.noise *= k; q }).collect();
    if a.len() > 5 { p = if a[5] == "frozen" { if a[4] == "L" { LOAN.to_vec() } else { SHARE.to_vec() } } else { from(&a[5].split(',').map(|x| x.parse().unwrap()).collect::<Vec<_>>()) }; let h = run(&all, &ts, &p, wide); report("given", &h); dump(&a, &h); return; }
    let mut best = score(&run(&all, &ts, &p, wide));
    report("start", &run(&all, &ts, &p, wide));
    for step in [4.0f64, 2.0, 1.4] {
        for _ in 0..3 {
            let before = best;
            for i in 0..12 * p.len() {
                if i % 12 == 4 || i >= 22 && i % 12 >= 10 { continue; }
                let step = if i % 12 == 11 { 1.0 + (step - 1.0) / 10.0 } else { step };
                for dir in [step, 1.0 / step] {
                    loop {
                        let mut w = list(&p);
                        if i % 12 == 10 && w[i] == 0.0 { if dir < 1.0 { break; } w[i] = s / 50.0; } else { w[i] *= dir; }
                        if w[i] < 1e-9 || w[i] > 1e3 { break; }
                        let q = from(&w);
                        let e = score(&run(&all, &ts, &q, wide));
                        if e < best * (1.0 - 1e-5) { best = e; p = q; } else { break; }
                    }
                }
            }
            if best > before * 0.9995 { break; }
        }
        println!("step {step}: {best:.6} after {:.0?}", t.elapsed());
    }
    report("fitted", &run(&all, &ts, &p, wide));
    println!("{}", list(&p).iter().map(|x| format!("{x:.4e}")).collect::<Vec<_>>().join(","));
}

fn dump(a: &[String], h: &[Hit]) {
    if a.len() < 7 { return; }
    std::fs::write(&a[6], h.iter().map(|x| format!("{} {} {} {} {} {} {} {} {} {} {}\n", x.asset, x.known, x.y, x.last, x.guess, x.sd, x.other, x.day, x.news, x.line, x.band)).collect::<String>()).unwrap();
}
