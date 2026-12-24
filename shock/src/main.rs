//! `break <book.txt> <recovery> <k> <seconds>`: search from the command line.
//! The file: "funds names", then "assets equity debt" per fund, then "fund name value" per position.
use shock::{book::*, cascade, search::*};
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let text = std::fs::read_to_string(&a[1]).expect("book file");
    let mut n = text.split_whitespace().map(|x| x.parse::<f64>().expect("a number"));
    let mut next = || n.next();
    let (funds, names) = (next().unwrap() as usize, next().unwrap() as usize);
    let f = (0..funds).map(|_| Fund { assets: next().unwrap(), equity: next().unwrap(), debt: next().unwrap() }).collect();
    let mut p = Vec::new();
    while let (Some(i), Some(j), Some(v)) = (next(), next(), next()) {
        p.push((i as u32, j as u32, v));
    }
    let book = Book::new(f, names, &p).unwrap();
    let (rec, k, secs): (f64, usize, f64) = (a[2].parse().unwrap(), a[3].parse().unwrap(), a[4].parse().unwrap());
    let t = std::time::Instant::now();
    let mut s = Search::new(Question::new(&book, rec, k));
    println!("root: at least {}, found {} ({:.0?})", s.lower(), s.best.len(), t.elapsed());
    while !s.done() && t.elapsed().as_secs_f64() < secs {
        s.step(50);
    }
    println!("K={k}: at least {}, found {}, {} cases, {} in the proof, {:.2?}, done {}", s.lower(), s.best.len(), s.cases, s.proof().len(), t.elapsed(), s.done());
    let t = std::time::Instant::now();
    println!("set: {:?}", s.best);
    println!("proof check: {:?} in {:.2?}", shock::proof::check(&s.q, &s.proof(), s.lower()), t.elapsed());
    let mut keep = vec![1.0; names];
    for &j in &s.best {
        keep[j as usize] = rec;
    }
    for impact in [0.0, 0.1, 0.25, 0.5, 1.0] {
        let t = std::time::Instant::now();
        let o = cascade::run(&book, &keep, impact);
        let z = o.rounds.last().unwrap();
        println!("  impact {impact}: {} -> {} funds in {} rounds, lost {:.1}bn -> {:.1}bn, settled {}, {:.1?}", o.rounds[0].breached, z.breached, o.rounds.len(), o.rounds[0].lost / 1e9, z.lost / 1e9, o.settled, t.elapsed());
    }
}
