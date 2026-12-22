//! Text in, JSON out, over a plain C interface: no generated glue on either side.
//! A request is `key value` lines, a blank line, then the contract text.
use crate::buyout::{self, Plan};
use crate::contract::{parse, Company};
use crate::date::{self, show, Day};
use crate::engine::*;
use crate::marks;
use std::collections::HashMap;
use std::fmt::Write;

fn text(s: &str) -> String {
    let mut o = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => o.push_str("\\\""),
            '\\' => o.push_str("\\\\"),
            c if (c as u32) < 32 => { let _ = write!(o, "\\u{:04x}", c as u32); }
            c => o.push(c),
        }
    }
    o.push('"');
    o
}
fn n(x: f64) -> String { if x.is_finite() { format!("{x}") } else { "null".into() } }
fn arr<T>(xs: impl IntoIterator<Item = T>, f: impl Fn(T) -> String) -> String { format!("[{}]", xs.into_iter().map(f).collect::<Vec<_>>().join(",")) }

struct Ask<'a>(HashMap<&'a str, &'a str>);
impl Ask<'_> {
    fn num(&self, k: &str, or: f64) -> Result<f64, String> {
        match self.0.get(k) { None => Ok(or), Some(v) => v.parse::<f64>().ok().filter(|x| x.is_finite()).ok_or(format!("{k}: {v} is not a number")) }
    }
    fn day(&self, k: &str, or: Day) -> Result<Day, String> {
        match self.0.get(k) { None => Ok(or), Some(v) => date::parse(v).ok_or(format!("{k}: {v} is not a date")) }
    }
    fn model(&self, co: &Company) -> Result<Model, String> {
        Ok(Model {
            value: self.num("value", 1e9)?.clamp(1e3, 1e13), sigma: self.num("sigma", 0.6)?.clamp(0.01, 3.0), rate: self.num("rate", 0.04)?.clamp(-0.5, 0.5),
            years: self.num("years", 1.0)?.clamp(0.05, 10.0), ipo: self.num("ipo", 0.5)?.clamp(0.0, 1.0), from: self.day("day", co.known)?,
            futures: self.num("futures", 512.0)?.clamp(16.0, 8192.0) as usize,
        })
    }
}

pub fn answer(request: &str) -> String {
    let (head, body) = request.split_once("\n\n").unwrap_or((request, ""));
    let ask = Ask(head.lines().filter_map(|l| l.split_once(' ')).collect());
    let r = match ask.0.get("op").copied() {
        Some("bid") => bid(&ask),
        Some(op) => parse(body).and_then(|co| match op {
            "deal" => deal(&co, &ask),
            "clauses" => clause_prices(&co, &ask),
            "moves" => moves(&co, &ask),
            "listing" => listing(&co, &ask),
            "marks" => consistent(&co, &ask),
            _ => Err(format!("unknown op {op}")),
        }),
        None => Err("no op".into()),
    };
    r.unwrap_or_else(|e| format!("{{\"error\":{}}}", text(&e)))
}

/// Who gets what if the company is sold or listed today, and what each class is worth now.
fn deal(co: &Company, ask: &Ask) -> Result<String, String> {
    let m = ask.model(co)?;
    let (sale, ipo) = (Exits::new(co, Exit::Sale, m.from), Exits::new(co, Exit::Ipo, m.from));
    let (s, i) = (sale.split(m.value), ipo.split(m.value));
    let now = value(co, &m);
    let classes = arr(co.classes.iter().enumerate(), |(k, c)| format!(
        "{{\"name\":{},\"kind\":\"{:?}\",\"source\":{},\"line\":{},\"count\":{},\"rank\":{},\"owed\":{},\"converts\":{},\"sale\":{},\"ipo\":{},\"now\":{}}}",
        text(&c.name), c.kind, text(&c.source), c.line, n(c.count), c.rank, n(sale.owed()[k]),
        c.convert.map_or("null".into(), |x| n(c.issue / x)), n(s.per_share[k]), n(i.per_share[k]), n(now[k])));
    let hi = ask.num("to", 1.5e10)?.clamp(1e3, 1e13);
    let xs: Vec<f64> = (0..=200).map(|k| hi * k as f64 / 200.0).collect();
    let curve = |e: &Exits| arr(&xs, |v| arr(e.split(*v).per_share, n));
    Ok(format!(
        "{{\"company\":{},\"position\":\"{}\",\"known\":\"{}\",\"accession\":{},\"newShares\":{},\"salePrice\":{},\"ipoPrice\":{},\"solvent\":{},\"classes\":{},\"xs\":{},\"saleCurve\":{},\"ipoCurve\":{},\"turns\":{}}}",
        text(&co.name), show(co.position), show(co.known), text(&co.accession), n(co.new_shares), n(s.price), n(i.price), s.solvent, classes,
        arr(&xs, |v| n(*v)), curve(&sale), curve(&ipo), arr(sale.turning_points(), |(k, v)| format!("[{k},{}]", n(v)))))
}

/// Strike each sentence in turn, hold the company's value still, and see who is richer.
fn clause_prices(co: &Company, ask: &Ask) -> Result<String, String> {
    let m = ask.model(co)?;
    let base = value(co, &m);
    Ok(format!("{{\"clauses\":{}}}", arr(clauses(co), |(k, c)| {
        let cut = value(&without(co, k, c), &m);
        let gain = arr(co.classes.iter().enumerate(), |(j, x)| n(x.count * (base[j] - cut[j])));
        format!("{{\"class\":{k},\"clause\":{},\"gain\":{gain}}}", text(c.word()))
    })))
}

/// What a 1% change in every written number does to one class, in dollars per share.
fn moves(co: &Company, ask: &Ask) -> Result<String, String> {
    let m = ask.model(co)?;
    let j = ask.num("class", 0.0)? as usize;
    if j >= co.classes.len() { return Err("no such class".into()); }
    let g = sensitivities(co, &m, j);
    let mut out = vec![];
    for (i, c) in co.classes.iter().enumerate() {
        let at = [c.pays, c.accrues.map_or(0.0, |a| a.rate), c.convert.unwrap_or(0.0), c.ratchet.map_or(0.0, |a| a.rate), c.strike];
        for k in 0..5 { if at[k] != 0.0 && g[i][k] != 0.0 { out.push((i, TERMS[k], at[k], g[i][k] * at[k] * 0.01)); } }
    }
    out.sort_by(|a, b| b.3.abs().total_cmp(&a.3.abs()));
    Ok(format!("{{\"moves\":{}}}", arr(out, |(i, t, at, d)| format!("{{\"class\":{i},\"term\":\"{t}\",\"at\":{},\"per1pct\":{}}}", n(at), n(d)))))
}

fn listing(co: &Company, ask: &Ask) -> Result<String, String> {
    let (p, on) = (ask.num("price", 0.0)?, ask.day("on", co.known)?);
    if p <= 0.0 { return Err("price must be above zero".into()); }
    Ok(format!("{{\"value\":{},\"shares\":{}}}", n(Exits::new(co, Exit::Ipo, on).worth_at(p)), arr(ipo_shares(co, p, on), |x| x.map_or("null".into(), |l| n(l.shares)))))
}

fn consistent(co: &Company, ask: &Ask) -> Result<String, String> {
    let m = ask.model(co)?;
    let mut list = vec![];
    for pair in ask.0.get("marks").copied().unwrap_or("").split(',').filter(|s| !s.is_empty()) {
        let (i, v) = pair.split_once('=').and_then(|(a, b)| Some((a.parse::<usize>().ok()?, b.parse::<f64>().ok()?))).ok_or(format!("bad mark {pair}"))?;
        if i >= co.classes.len() || !(v.is_finite() && v >= 0.0) { return Err(format!("bad mark {pair}")); }
        list.push((i, v));
    }
    if list.is_empty() { return Err("no marks".into()); }
    let v = marks::check(co, m.exit_day(), &list);
    let implied = arr(&list, |(i, x)| backsolve(co, &m, *i, *x).map_or("null".into(), n));
    Ok(format!("{{\"gap\":{},\"cost\":{},\"worst\":{},\"endings\":{},\"proof\":{},\"nearest\":{},\"implied\":{implied}}}", n(v.gap), n(v.cost), n(v.worst), v.endings, arr(v.proof, n), arr(v.nearest, n)))
}

fn bid(ask: &Ask) -> Result<String, String> {
    let p = Plan {
        revenue: ask.num("revenue", 0.0)?, growth: ask.num("growth", 0.0)?, margin_now: ask.num("margin_now", 0.0)?, margin_exit: ask.num("margin_exit", 0.0)?,
        years: ask.num("hold", 5.0)?.clamp(1.0, 15.0) as usize, leverage: ask.num("leverage", 0.0)?, interest: ask.num("interest", 0.0)?, tax: ask.num("tax", 0.0)?,
        capex: ask.num("capex", 0.0)?, exit_multiple: ask.num("multiple", 0.0)?, target: ask.num("target", 0.2)?.max(-0.9), fees: ask.num("fees", 0.0)?.max(0.0),
    };
    let b = buyout::bid(&p);
    Ok(format!("{{\"price\":{},\"debt\":{},\"equity\":{},\"exitEquity\":{},\"years\":{}}}", n(b.price), n(b.debt), n(b.equity), n(b.exit_equity),
        arr(b.years, |y| format!("{{\"revenue\":{},\"ebitda\":{},\"interest\":{},\"tax\":{},\"cash\":{},\"debt\":{}}}", n(y.revenue), n(y.ebitda), n(y.interest), n(y.tax), n(y.cash), n(y.debt)))))
}

#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 { Box::into_raw(vec![0u8; len].into_boxed_slice()) as *mut u8 }

/// # Safety
/// `ptr` must come from `alloc(len)`; it is freed here. Returns a 4-byte length and then the
/// JSON, valid until `release`.
#[no_mangle]
pub unsafe extern "C" fn run(ptr: *mut u8, len: usize) -> *mut u8 {
    let bytes = Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len));
    let out = answer(&String::from_utf8_lossy(&bytes));
    let mut b = (out.len() as u32).to_le_bytes().to_vec();
    b.extend_from_slice(out.as_bytes());
    Box::into_raw(b.into_boxed_slice()) as *mut u8
}

/// # Safety
/// `ptr` and `len` must describe a block returned by `run` (its length is 4 plus the JSON's).
#[no_mangle]
pub unsafe extern "C" fn release(ptr: *mut u8, len: usize) { drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len))); }
