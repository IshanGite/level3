//! The file. One header, then columns. It is read as if someone had tampered with it: every length,
//! index and number is checked, and a bad file gives an error, never a crash.
use crate::codec::*;

const MAGIC: &[u8; 8] = b"L3TAPE01";

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Loan,
    Share,
}

/// One thing that can be valued: a borrower's loans, or one class of a company's shares.
#[derive(Clone, PartialEq, Debug)]
pub struct Instrument {
    pub kind: Kind,
    pub asset: u32, // class A and class B of one company share an asset
    pub key: String,
    pub name: String,
    pub class: String,
}

/// One SEC filing. Filings are stored in the order they became public, so a filing's position
/// settles both "which came first" and "which correction wins".
#[derive(Clone, PartialEq, Debug)]
pub struct Filing {
    pub known: i32, // days since 1970-01-01
    pub accession: [u32; 3], // 0001628280-25-025059
    pub filer_hi: u32,       // the accession's first part has ten digits, which can pass 32 bits
    pub cik: u32,
}

/// One holder's value for one instrument, from one filing.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Event {
    pub filing: u32,
    pub instrument: u32,
    pub holder: u32,
    pub as_of: i32,
    pub value: f64,  // loans: % of face. Shares: dollars a share.
    pub weight: f64, // loans: face dollars. Shares: number of shares.
}

#[derive(Clone, PartialEq, Debug, Default)]
pub struct Tape {
    pub instruments: Vec<Instrument>,
    pub holders: Vec<(String, String)>, // key, name
    pub filings: Vec<Filing>,
    pub events: Vec<Event>,
}

impl Filing {
    pub fn parse(accession: &str, cik: u32, known: i32) -> Option<Filing> {
        let b = accession.as_bytes();
        if b.len() != 20 || b[10] != b'-' || b[13] != b'-' {
            return None;
        }
        let num = |a: usize, z: usize| accession.get(a..z)?.parse::<u64>().ok();
        let filer = num(0, 10)?;
        Some(Filing { known, filer_hi: (filer >> 32) as u32, accession: [filer as u32, num(11, 13)? as u32, num(14, 20)? as u32], cik })
    }
    pub fn filer(&self) -> u64 {
        u64::from(self.filer_hi) << 32 | u64::from(self.accession[0])
    }
    pub fn text(&self) -> String {
        format!("{:010}-{:02}-{:06}", self.filer(), self.accession[1], self.accession[2])
    }
}

/// FNV-1a, 64 bits. Catches damage in transit; it is not a signature.
fn checksum(b: &[u8]) -> u64 {
    b.iter().fold(0xcbf2_9ce4_8422_2325, |h, &x| (h ^ u64::from(x)).wrapping_mul(0x0100_0000_01b3))
}

fn put_text<'a>(out: &mut Vec<u8>, items: impl Iterator<Item = &'a str> + Clone) {
    put_ints(out, &items.clone().map(|s| s.len() as u64).collect::<Vec<_>>());
    items.for_each(|s| out.extend(s.as_bytes()));
}

fn get_text(r: &mut Reader, n: usize) -> Res<Vec<String>> {
    let lens = get_ints(r, n)?;
    lens.into_iter()
        .map(|k| {
            let b = r.take(usize::try_from(k).map_err(|_| "text too long")?)?;
            std::str::from_utf8(b).map(str::to_owned).map_err(|_| "text is not UTF-8")
        })
        .collect()
}

fn small(v: u64) -> Res<u32> {
    u32::try_from(v).map_err(|_| "number out of range")
}
fn index(v: u64, n: usize) -> Res<u32> {
    if v < n as u64 { Ok(v as u32) } else { Err("points outside its table") }
}
/// Days are kept between 1900 and 2200, so later date arithmetic cannot overflow.
fn day(v: i64) -> Res<i32> {
    if (-25_567..84_006).contains(&v) { Ok(v as i32) } else { Err("date out of range") }
}

impl Tape {
    pub fn write(&self) -> Vec<u8> {
        let mut b = Vec::new();
        let (i, h, f, e) = (&self.instruments, &self.holders, &self.filings, &self.events);
        [i.len(), h.len(), f.len(), e.len()].iter().for_each(|&n| varint(&mut b, n as u64));

        put_ints(&mut b, &i.iter().map(|x| (x.kind == Kind::Share) as u64).collect::<Vec<_>>());
        put_deltas(&mut b, &i.iter().map(|x| u64::from(x.asset)).collect::<Vec<_>>());
        put_text(&mut b, i.iter().map(|x| x.key.as_str()));
        put_text(&mut b, i.iter().map(|x| x.name.as_str()));
        put_text(&mut b, i.iter().map(|x| x.class.as_str()));
        put_text(&mut b, h.iter().map(|x| x.0.as_str()));
        put_text(&mut b, h.iter().map(|x| x.1.as_str()));

        put_deltas(&mut b, &f.iter().map(|x| x.known as i64 as u64).collect::<Vec<_>>());
        put_ints(&mut b, &f.iter().map(|x| x.filer()).collect::<Vec<_>>());
        put_ints(&mut b, &f.iter().map(|x| u64::from(x.accession[1])).collect::<Vec<_>>());
        put_deltas(&mut b, &f.iter().map(|x| u64::from(x.accession[2])).collect::<Vec<_>>());
        put_ints(&mut b, &f.iter().map(|x| u64::from(x.cik)).collect::<Vec<_>>());

        put_deltas(&mut b, &e.iter().map(|x| u64::from(x.filing)).collect::<Vec<_>>());
        put_deltas(&mut b, &e.iter().map(|x| u64::from(x.instrument)).collect::<Vec<_>>());
        put_deltas(&mut b, &e.iter().map(|x| u64::from(x.holder)).collect::<Vec<_>>());
        put_ints(&mut b, &e.iter().map(|x| zig(i64::from(f[x.filing as usize].known - x.as_of))).collect::<Vec<_>>());
        put_floats(&mut b, &e.iter().map(|x| x.value).collect::<Vec<_>>());
        put_floats(&mut b, &e.iter().map(|x| x.weight).collect::<Vec<_>>());

        let mut out = MAGIC.to_vec();
        out.extend(checksum(&b).to_le_bytes());
        out.extend(b);
        out
    }

    pub fn read(bytes: &[u8]) -> Res<Tape> {
        let mut r = Reader::new(bytes);
        if r.take(8)? != MAGIC {
            return Err("not a Level 3 tape");
        }
        if r.u64()? != checksum(&bytes[r.at..]) {
            return Err("the file is damaged: checksum does not match");
        }
        Tape::read_body(&mut r)
    }

    /// Everything after the checksum. Safe on any bytes at all, which the tests rely on.
    pub fn read_body(r: &mut Reader) -> Res<Tape> {
        let (ni, nh, nf, ne) = (r.count()?, r.count()?, r.count()?, r.count()?);

        let kinds = get_ints(r, ni)?;
        let assets = get_deltas(r, ni)?;
        let (keys, names, classes) = (get_text(r, ni)?, get_text(r, ni)?, get_text(r, ni)?);
        let mut instruments = Vec::with_capacity(ni);
        for (i, ((key, name), class)) in keys.into_iter().zip(names).zip(classes).enumerate() {
            let kind = match kinds[i] { 0 => Kind::Loan, 1 => Kind::Share, _ => return Err("unknown kind") };
            instruments.push(Instrument { kind, asset: index(assets[i], ni)?, key, name, class });
        }
        let holders = get_text(r, nh)?.into_iter().zip(get_text(r, nh)?).collect();

        let known = get_deltas(r, nf)?;
        let (filer, year, serial, cik) = (get_ints(r, nf)?, get_ints(r, nf)?, get_deltas(r, nf)?, get_ints(r, nf)?);
        let mut filings: Vec<Filing> = Vec::with_capacity(nf);
        for i in 0..nf {
            let known = day(known[i] as i64)?;
            if filings.last().is_some_and(|p| p.known > known) {
                return Err("filings are out of order");
            }
            filings.push(Filing { known, filer_hi: (filer[i] >> 32) as u32, accession: [filer[i] as u32, small(year[i])?, small(serial[i])?], cik: small(cik[i])? });
        }

        let (filing, instrument, holder, lag) = (get_deltas(r, ne)?, get_deltas(r, ne)?, get_deltas(r, ne)?, get_ints(r, ne)?);
        let (value, weight) = (get_floats(r, ne)?, get_floats(r, ne)?);
        let mut events: Vec<Event> = Vec::with_capacity(ne);
        for i in 0..ne {
            let filing = index(filing[i], nf)?;
            if events.last().is_some_and(|p| p.filing > filing) {
                return Err("events are out of order");
            }
            if !(0.0..=1e15).contains(&value[i]) || !(weight[i] > 0.0 && weight[i] <= 1e15) {
                return Err("value or weight out of range");
            }
            events.push(Event {
                filing,
                instrument: index(instrument[i], ni)?,
                holder: index(holder[i], nh)?,
                as_of: day(i64::from(filings[filing as usize].known).checked_sub(zag(lag[i])).ok_or("date out of range")?)?,
                value: value[i],
                weight: weight[i],
            });
        }
        if r.at != r.buf.len() {
            return Err("unread bytes at the end");
        }
        Ok(Tape { instruments, holders, filings, events })
    }
}
