//! rewind build <rows.tsv> <out.l3t>     pack rows from pipeline/tape.py into a tape
//! rewind at <tape> <day>...             print the whole market on each day, for checking against SQL
//! rewind bench <tape> [copies]          time it; copies > 1 repeats the market side by side
use rewind::engine::Engine;
use rewind::mix;
use rewind::tape::{Event, Filing, Instrument, Kind, Tape};
use std::collections::HashMap;
use std::hint::black_box;
use std::io::Write;
use std::time::Instant;

/// Days since 1970-01-01 for a yyyy-mm-dd date (Howard Hinnant's civil calendar formula).
fn day(s: &str) -> Option<i32> {
    let mut p = s.splitn(3, '-').map(|x| x.parse::<i32>().ok());
    let (y, m, d) = (p.next()??, p.next()??, p.next()??);
    let y = if m <= 2 { y - 1 } else { y };
    let (era, yoe) = (y.div_euclid(400), y.rem_euclid(400));
    let doy = (153 * ((m + 9) % 12) + 2) / 5 + d - 1;
    Some(era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468)
}

fn build(rows: &str) -> Result<Tape, String> {
    let mut t = Tape::default();
    let mut assets: HashMap<&str, u32> = HashMap::new();
    let mut ins: HashMap<(&str, &str), u32> = HashMap::new();
    let mut holders: HashMap<&str, u32> = HashMap::new();
    let mut filings: HashMap<&str, u32> = HashMap::new();
    for (n, line) in rows.lines().enumerate() {
        let bad = || format!("row {}: {line}", n + 1);
        let c: Vec<&str> = line.split('\t').collect();
        let [kind, asset, name, class, holder, holder_name, value, weight, as_of, known, cik, accession] = c[..] else { return Err(bad()) };
        let known = day(known).ok_or_else(bad)?;
        let kind = if kind == "loan" { Kind::Loan } else { Kind::Share };
        let instrument = *ins.entry((asset, class)).or_insert_with(|| {
            let next = assets.len() as u32;
            let asset_no = *assets.entry(asset).or_insert(next);
            t.instruments.push(Instrument { kind, asset: asset_no, key: asset.into(), name: name.into(), class: class.into() });
            t.instruments.len() as u32 - 1
        });
        let holder = *holders.entry(holder).or_insert_with(|| {
            t.holders.push((holder.into(), holder_name.into()));
            t.holders.len() as u32 - 1
        });
        let filing = match filings.get(accession) {
            Some(&f) => f,
            None => {
                t.filings.push(Filing::parse(accession, cik.parse().map_err(|_| bad())?, known).ok_or_else(bad)?);
                filings.insert(accession, t.filings.len() as u32 - 1);
                t.filings.len() as u32 - 1
            }
        };
        if t.filings[filing as usize].known != known {
            return Err(format!("{accession} has two filing dates"));
        }
        t.events.push(Event { filing, instrument, holder, as_of: day(as_of).ok_or_else(bad)?, value: value.parse().map_err(|_| bad())?, weight: weight.parse().map_err(|_| bad())? });
    }
    Ok(t)
}

fn at(e: &mut Engine, days: &[String], out: &mut impl Write) -> std::io::Result<()> {
    for d in days {
        e.seek(day(d).expect("days look like 2024-06-28"));
        for (i, s) in e.stats.iter().enumerate().filter(|(_, s)| s.quotes > 0) {
            let x = &e.tape.instruments[i];
            writeln!(out, "{d}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}", x.key, x.class, s.quotes, s.holders, s.median, s.low, s.high, s.cents)?;
        }
        for (t, k) in e.totals.iter().zip(["loan", "share"]) {
            writeln!(out, "{d}\t*{k}\t{}\t{}\t{}\t{}\t{}\t{}\t{}", t.quotes, t.instruments, t.cents, t.low_cents, t.contested, t.contested_cents, t.gap)?;
        }
    }
    Ok(())
}

/// The same market `n` times over, side by side: more instruments and filings, same shape.
fn widen(t: &Tape, n: u32) -> Tape {
    let (ni, nh) = (t.instruments.len() as u32, t.holders.len() as u32);
    let mut o = Tape { filings: t.filings.clone(), ..Tape::default() };
    for c in 0..n {
        o.instruments.extend(t.instruments.iter().map(|i| Instrument { asset: i.asset + c * ni, ..i.clone() }));
        o.holders.extend(t.holders.iter().cloned());
    }
    for e in &t.events {
        o.events.extend((0..n).map(|c| Event { instrument: e.instrument + c * ni, holder: e.holder + c * nh, ..*e }));
    }
    o
}

fn report(name: &str, mut ns: Vec<f64>) {
    ns.sort_by(f64::total_cmp);
    let q = |p: f64| ns[((ns.len() - 1) as f64 * p) as usize] / 1e3;
    println!("  {name:<34}{:>10.2}{:>10.2}{:>10.2}{:>10.2}", q(0.5), q(0.9), q(0.99), q(1.0));
}

fn bench(bytes: &[u8], copies: u32) {
    let t0 = Instant::now();
    let mut tape = Tape::read(bytes).expect("readable tape");
    let read = t0.elapsed();
    if copies > 1 {
        tape = widen(&tape, copies);
    }
    let t0 = Instant::now();
    let mut e = Engine::new(tape).expect("valid tape");
    let index = t0.elapsed();
    let (first, last) = e.span();
    println!("{} values, {} instruments, {:.1} MB in memory", e.tape.events.len(), e.stats.len(), e.memory() as f64 / 1e6);
    println!("  unpack the file {:.2} ms, build the index {:.2} ms\n", read.as_secs_f64() * 1e3, index.as_secs_f64() * 1e3);
    println!("  {:<34}{:>10}{:>10}{:>10}{:>10}", "microseconds", "median", "p90", "p99", "worst");
    let mut time = |days: &mut dyn Iterator<Item = i32>| -> Vec<f64> {
        days.map(|d| {
            let t = Instant::now();
            e.seek(black_box(d));
            t.elapsed().as_nanos() as f64
        })
        .collect()
    };
    let rounds = if copies > 10 { 1 } else { 20 };
    time(&mut std::iter::once(first - 1));
    let mut fwd = Vec::new();
    let mut back = Vec::new();
    for _ in 0..rounds {
        fwd.extend(time(&mut (first..=last)));
        back.extend(time(&mut (first - 1..last).rev()));
    }
    report("one day forward", fwd);
    report("one day back", back);
    let n = if copies > 10 { 400 } else { 20_000 };
    report("jump to a random day", time(&mut (0..n).map(|k| first + (mix(k) % (last - first + 1) as u64) as i32)));
    let t0 = Instant::now();
    time(&mut (first - 1..=last));
    println!("\n  every one of {} days, in order: {:.2} ms", last - first + 1, t0.elapsed().as_secs_f64() * 1e3);
}

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let read = |p: &str| std::fs::read(p).unwrap_or_else(|e| panic!("{p}: {e}"));
    match a.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["build", rows, out] => {
            let tape = build(&String::from_utf8(read(rows)).expect("UTF-8 rows")).unwrap_or_else(|e| panic!("{e}"));
            let bytes = tape.write();
            assert!(Tape::read(&bytes) == Ok(tape), "the tape must read back exactly");
            std::fs::write(out, &bytes).unwrap();
            println!("{} bytes", bytes.len());
        }
        ["at", tape, _, ..] => {
            let mut e = Tape::read(&read(tape)).and_then(Engine::new).unwrap_or_else(|e| panic!("{e}"));
            at(&mut e, &a[2..], &mut std::io::BufWriter::new(std::io::stdout().lock())).unwrap();
        }
        ["bench", tape] => bench(&read(tape), 1),
        ["bench", tape, copies] => bench(&read(tape), copies.parse().expect("copies is a number")),
        _ => eprintln!("rewind build <rows.tsv> <out> | at <tape> <day>... | bench <tape> [copies]"),
    }
}
