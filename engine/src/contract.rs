//! The contract language: one line per security, in the order a lawyer would explain it.
//!
//!   preferred "Series H" count 5604318 rank 3 pays 84.5712 converts 84.5712
//!       accrues 8% yearly from 2022-11-22 protected average ratchet 11% quarterly from 2024-05-22 | source
//!
//! (on one line). Who is paid, how much, in what order, and who gets to choose.
use crate::date::{self, Day};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind { Debt, Preferred, Common, Options, Awards }

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Every { Year, Quarter, CalendarQuarter }

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Accrual { pub rate: f64, pub every: Every, pub from: Day }

#[derive(Clone, Debug)]
pub struct Class {
    pub kind: Kind,
    pub name: String,
    pub source: String,
    pub line: usize,
    pub count: f64,
    /// 1 is paid first. Equal ranks share pro rata.
    pub rank: u32,
    /// Dollars per share (or in total, for debt) owed before anyone ranked behind is paid.
    pub pays: f64,
    /// Never less than this multiple of `pays`.
    pub at_least: f64,
    pub accrues: Option<Accrual>,
    /// Price originally paid: shares on conversion = issue / convert.
    pub issue: f64,
    /// Conversion price. None: can never become common stock.
    pub convert: Option<f64>,
    /// Takes its preference and then also shares in the rest, up to this multiple of `pays`.
    pub participates: Option<f64>,
    /// Broad-based weighted-average protection against a cheaper later sale of shares.
    pub average: bool,
    /// IPO protection: enough shares to be worth this accreting target.
    pub ratchet: Option<Accrual>,
    pub strike: f64,
    /// Counted by the protection formula but not paid (unearned awards).
    pub counted_only: bool,
}

#[derive(Clone, Debug, Default)]
pub struct Company {
    pub name: String,
    pub position: Day,
    pub known: Day,
    pub accession: String,
    /// New shares sold in the IPO and the underwriters' cut of the price.
    pub new_shares: f64,
    pub fee: f64,
    pub classes: Vec<Class>,
}

fn tokens(line: &str) -> Result<Vec<String>, String> {
    let (mut out, mut cur, mut quoted, mut had) = (vec![], String::new(), false, false);
    for ch in line.chars() {
        match ch {
            '"' => { quoted = !quoted; had = true; }
            c if c.is_whitespace() && !quoted => {
                if had || !cur.is_empty() { out.push(std::mem::take(&mut cur)); had = false; }
            }
            c => cur.push(c),
        }
    }
    if quoted { return Err("a name is missing its closing quote".into()); }
    if had || !cur.is_empty() { out.push(cur); }
    Ok(out)
}

fn number(s: &str) -> Result<f64, String> {
    let t = s.replace([',', '$', '_'], "");
    let (body, mult) = match t.chars().last() {
        Some('%') => (&t[..t.len() - 1], 0.01),
        Some('M') => (&t[..t.len() - 1], 1e6),
        Some('B') => (&t[..t.len() - 1], 1e9),
        _ => (&t[..], 1.0),
    };
    match body.parse::<f64>() {
        Ok(x) if x.is_finite() && x >= 0.0 => Ok(x * mult),
        _ => Err(format!("\"{s}\" is not a number")),
    }
}

struct Words<'a> { w: &'a [String], i: usize }
impl<'a> Words<'a> {
    fn next(&mut self, what: &str) -> Result<&'a str, String> {
        let r = self.w.get(self.i).ok_or_else(|| format!("expected {what} at the end of the line"))?;
        self.i += 1;
        Ok(r)
    }
    fn num(&mut self, what: &str) -> Result<f64, String> { number(self.next(what)?) }
    fn date(&mut self, what: &str) -> Result<Day, String> {
        let s = self.next(what)?;
        date::parse(s).ok_or_else(|| format!("\"{s}\" is not a date like 2024-05-22"))
    }
    fn accrual(&mut self) -> Result<Accrual, String> {
        let rate = self.num("a yearly rate")?;
        if rate > 1.0 { return Err("rates need a % sign, e.g. 8%".into()); }
        let every = match self.next("yearly or quarterly")? {
            "yearly" => Every::Year,
            "quarterly" => Every::Quarter,
            "calendar-quarterly" => Every::CalendarQuarter,
            x => return Err(format!("\"{x}\": use yearly, quarterly or calendar-quarterly")),
        };
        if self.next("from")? != "from" { return Err("an accrual needs \"from <date>\"".into()); }
        Ok(Accrual { rate, every, from: self.date("a date")? })
    }
}

pub fn parse(text: &str) -> Result<Company, String> {
    let mut co = Company::default();
    for (n, raw) in text.lines().enumerate() {
        let line = raw.split('#').next().unwrap_or("").trim();
        if line.is_empty() { continue; }
        let (terms, source) = line.split_once('|').unwrap_or((line, ""));
        parse_line(&mut co, terms, source.trim(), n + 1).map_err(|e| format!("Line {}: {e}", n + 1))?;
    }
    if co.name.is_empty() { return Err("the first line should name the company: company \"Name\" position <date> known <date>".into()); }
    if !co.classes.iter().any(|c| c.kind == Kind::Common && c.count > 0.0) { return Err("there is no common stock: someone has to own what is left".into()); }
    Ok(co)
}

fn parse_line(co: &mut Company, terms: &str, source: &str, line: usize) -> Result<(), String> {
    let toks = tokens(terms)?;
    let mut w = Words { w: &toks, i: 0 };
    let head = w.next("a security")?;
    let kind = match head {
        "company" => {
            co.name = w.next("a name")?.into();
            while w.i < toks.len() {
                match w.next("")? {
                    "position" => co.position = w.date("a date")?,
                    "known" => co.known = w.date("a date")?,
                    "accession" => co.accession = w.next("an accession number")?.into(),
                    x => return Err(format!("unknown word \"{x}\"")),
                }
            }
            return Ok(());
        }
        "offering" => {
            while w.i < toks.len() {
                match w.next("")? {
                    "shares" => co.new_shares = w.num("a share count")?,
                    "fee" => co.fee = w.num("a fee")?,
                    x => return Err(format!("unknown word \"{x}\"")),
                }
            }
            if co.fee >= 1.0 { return Err("the fee needs a % sign, e.g. 5.5%".into()); }
            return Ok(());
        }
        "debt" => Kind::Debt,
        "preferred" => Kind::Preferred,
        "common" => Kind::Common,
        "options" => Kind::Options,
        "awards" => Kind::Awards,
        x => return Err(format!("\"{x}\": a line starts with company, offering, debt, preferred, common, options or awards")),
    };
    let mut c = Class {
        kind, name: w.next("a name in quotes")?.into(), source: source.into(), line,
        count: if kind == Kind::Debt { 1.0 } else { 0.0 }, rank: 0, pays: 0.0, at_least: 0.0, accrues: None, issue: 0.0,
        convert: None, participates: None, average: false, ratchet: None, strike: 0.0, counted_only: false,
    };
    if co.classes.iter().any(|x| x.name == c.name) { return Err(format!("\"{}\" appears twice", c.name)); }
    let senior = matches!(kind, Kind::Debt | Kind::Preferred);
    while w.i < toks.len() {
        let word = w.next("")?;
        match word {
            "count" => c.count = w.num("a share count")?,
            "rank" if senior => c.rank = w.num("a rank")? as u32,
            "owes" if kind == Kind::Debt => c.pays = w.num("an amount")?,
            "pays" if kind == Kind::Preferred => { c.pays = w.num("an amount per share")?; if c.issue == 0.0 { c.issue = c.pays; } }
            "issued-at" if kind == Kind::Preferred => c.issue = w.num("a price")?,
            "at-least" if senior => c.at_least = w.num("a multiple, e.g. 110%")?,
            "accrues" if senior => c.accrues = Some(w.accrual()?),
            "converts" if kind == Kind::Preferred => {
                let p = w.num("a conversion price")?;
                if p <= 0.0 { return Err("a conversion price must be above zero".into()); }
                c.convert = Some(p);
            }
            "participates" if kind == Kind::Preferred => c.participates = Some(match w.next("uncapped or a cap such as 3x")? {
                "uncapped" => f64::INFINITY,
                s => number(s.trim_end_matches('x'))?,
            }),
            "protected" if kind == Kind::Preferred => match w.next("average")? {
                "average" => c.average = true,
                x => return Err(format!("\"{x}\": only \"protected average\" is supported")),
            },
            "ratchet" if kind == Kind::Preferred => c.ratchet = Some(w.accrual()?),
            "strike" if kind == Kind::Options => c.strike = w.num("a price")?,
            "counted-only" if kind == Kind::Awards => c.counted_only = true,
            x => return Err(format!("\"{x}\" does not belong on a {head} line")),
        }
    }
    if c.count <= 0.0 { return Err(format!("\"{}\" needs a count", c.name)); }
    if senior && c.rank == 0 { return Err(format!("\"{}\" needs a rank (1 is paid first)", c.name)); }
    if c.convert.is_none() && (c.average || c.ratchet.is_some() || c.participates.is_some()) {
        return Err(format!("\"{}\" has a conversion right but no conversion price", c.name));
    }
    co.classes.push(c);
    Ok(())
}

/// A sentence that can be struck out of the contract.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Clause { Preference, Accrual, Floor, Average, Ratchet, Participation }

impl Clause {
    pub const ALL: [Clause; 6] = [Clause::Preference, Clause::Accrual, Clause::Floor, Clause::Average, Clause::Ratchet, Clause::Participation];
    pub fn word(self) -> &'static str {
        match self { Clause::Preference => "pays", Clause::Accrual => "accrues", Clause::Floor => "at-least", Clause::Average => "protected", Clause::Ratchet => "ratchet", Clause::Participation => "participates" }
    }
    pub fn present(self, c: &Class) -> bool {
        match self {
            // Striking the preference of something that cannot convert would delete the security itself.
            Clause::Preference => c.pays > 0.0 && c.convert.is_some(),
            Clause::Accrual => c.accrues.is_some(),
            Clause::Floor => c.at_least > 0.0,
            Clause::Average => c.average,
            Clause::Ratchet => c.ratchet.is_some(),
            Clause::Participation => c.participates.is_some(),
        }
    }
    pub fn strike(self, c: &mut Class) {
        match self {
            Clause::Preference => { c.pays = 0.0; c.accrues = None; c.at_least = 0.0; c.participates = None; }
            Clause::Accrual => c.accrues = None,
            Clause::Floor => c.at_least = 0.0,
            Clause::Average => c.average = false,
            Clause::Ratchet => c.ratchet = None,
            Clause::Participation => c.participates = None,
        }
    }
}
