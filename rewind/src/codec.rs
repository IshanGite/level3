//! Column compression. Values are cut into blocks of 128 and each block picks its own packing.
//!
//! Integers: subtract the block's minimum, then store every value in just enough bits for the largest.
//! Decimals: 98.25 is stored as the integer 9825 and "two places", but only if dividing gives back the
//! exact same 64 bits. Values that fail are kept whole beside the block. (The idea is ALP, from
//! Afroozeh, Kuffó and Boncz, SIGMOD 2023; this is a small scalar version written from scratch.)

pub const BLOCK: usize = 128;
/// Counts above this are refused, so a damaged file cannot ask for absurd amounts of memory.
pub const MOST: usize = 1 << 26;
const P10: [f64; 13] = [1e0, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12];

pub type Res<T> = Result<T, &'static str>;

pub struct Reader<'a> {
    pub buf: &'a [u8],
    pub at: usize,
}

impl<'a> Reader<'a> {
    pub fn new(buf: &'a [u8]) -> Self {
        Reader { buf, at: 0 }
    }
    pub fn take(&mut self, n: usize) -> Res<&'a [u8]> {
        let end = self.at.checked_add(n).ok_or("length overflows")?;
        let s = self.buf.get(self.at..end).ok_or("file ends early")?;
        self.at = end;
        Ok(s)
    }
    pub fn byte(&mut self) -> Res<u8> {
        Ok(self.take(1)?[0])
    }
    pub fn u64(&mut self) -> Res<u64> {
        Ok(u64::from_le_bytes(self.take(8)?.try_into().unwrap()))
    }
    pub fn varint(&mut self) -> Res<u64> {
        let mut v = 0u64;
        for shift in (0..64).step_by(7) {
            let b = self.byte()?;
            v |= u64::from(b & 127) << shift;
            if b < 128 {
                return if shift == 63 && b > 1 { Err("number too long") } else { Ok(v) };
            }
        }
        Err("number too long")
    }
    pub fn count(&mut self) -> Res<usize> {
        let n = self.varint()?;
        if n > MOST as u64 { Err("count too large") } else { Ok(n as usize) }
    }
}

pub fn varint(out: &mut Vec<u8>, mut v: u64) {
    while v >= 128 {
        out.push(v as u8 | 128);
        v >>= 7;
    }
    out.push(v as u8);
}

pub fn zig(v: i64) -> u64 {
    ((v << 1) ^ (v >> 63)) as u64
}
pub fn zag(v: u64) -> i64 {
    (v >> 1) as i64 ^ -((v & 1) as i64)
}

fn width(v: u64) -> u32 {
    64 - v.leading_zeros()
}

fn pack_block(out: &mut Vec<u8>, block: &[u64]) {
    let low = *block.iter().min().unwrap();
    let bits = width(block.iter().max().unwrap() - low);
    varint(out, low);
    out.push(bits as u8);
    let (mut acc, mut have) = (0u128, 0);
    for v in block {
        acc |= u128::from(v - low) << have;
        have += bits;
        while have >= 8 {
            out.push(acc as u8);
            acc >>= 8;
            have -= 8;
        }
    }
    if have > 0 {
        out.push(acc as u8);
    }
}

fn unpack_block(r: &mut Reader, n: usize, out: &mut Vec<u64>) -> Res<()> {
    let low = r.varint()?;
    let bits = u32::from(r.byte()?);
    if bits > 64 {
        return Err("bad bit width");
    }
    let bytes = r.take((n * bits as usize).div_ceil(8))?;
    let mask = if bits == 64 { u64::MAX } else { (1 << bits) - 1 };
    let (mut acc, mut have, mut next) = (0u128, 0, bytes.iter());
    for _ in 0..n {
        while have < bits {
            acc |= u128::from(*next.next().unwrap()) << have;
            have += 8;
        }
        out.push(low.checked_add(acc as u64 & mask).ok_or("value overflows")?);
        acc >>= bits;
        have -= bits;
    }
    Ok(())
}

pub fn put_ints(out: &mut Vec<u8>, vals: &[u64]) {
    vals.chunks(BLOCK).for_each(|b| pack_block(out, b));
}

pub fn get_ints(r: &mut Reader, n: usize) -> Res<Vec<u64>> {
    let mut out = Vec::with_capacity(n.min(r.buf.len() * 64));
    while out.len() < n {
        let k = BLOCK.min(n - out.len());
        unpack_block(r, k, &mut out)?;
    }
    Ok(out)
}

/// Store the change from the previous value: small for sorted or repeating columns.
pub fn put_deltas(out: &mut Vec<u8>, vals: &[u64]) {
    let mut last = 0;
    let d: Vec<u64> = vals.iter().map(|&v| zig(v.wrapping_sub(std::mem::replace(&mut last, v)) as i64)).collect();
    put_ints(out, &d);
}

pub fn get_deltas(r: &mut Reader, n: usize) -> Res<Vec<u64>> {
    let mut v = get_ints(r, n)?;
    let mut last = 0u64;
    for x in &mut v {
        last = last.wrapping_add(zag(*x) as u64);
        *x = last;
    }
    Ok(v)
}

/// The integer that stands for `v` at `places` decimals, if dividing gives back exactly the same bits.
fn as_int(v: f64, places: usize) -> Option<i64> {
    let x = (v * P10[places]).round();
    let i = x as i64; // the check goes through the integer, or -0.0 would lose its sign
    (x.abs() < 9e15 && (i as f64 / P10[places]).to_bits() == v.to_bits()).then_some(i)
}

pub fn put_floats(out: &mut Vec<u8>, vals: &[f64]) {
    for block in vals.chunks(BLOCK) {
        let mut best: Option<(usize, Vec<u8>)> = None;
        for places in 0..P10.len() {
            let mut misses = Vec::new();
            let mut last = 0;
            let ints: Vec<u64> = block
                .iter()
                .enumerate()
                .map(|(i, &v)| {
                    match as_int(v, places) {
                        Some(x) => last = x,
                        None => misses.push((i, v)), // repeats the last good value, which costs no extra bits
                    }
                    zig(last)
                })
                .collect();
            let mut b = vec![places as u8];
            varint(&mut b, misses.len() as u64);
            pack_block(&mut b, &ints);
            for (i, v) in misses {
                b.push(i as u8);
                b.extend(v.to_bits().to_le_bytes());
            }
            if best.as_ref().is_none_or(|(n, _)| b.len() < *n) {
                best = Some((b.len(), b));
            }
        }
        out.extend(best.unwrap().1);
    }
}

pub fn get_floats(r: &mut Reader, n: usize) -> Res<Vec<f64>> {
    let mut out: Vec<f64> = Vec::with_capacity(n.min(r.buf.len() * 64));
    let mut ints = Vec::with_capacity(BLOCK);
    while out.len() < n {
        let (k, start) = (BLOCK.min(n - out.len()), out.len());
        let scale = *P10.get(r.byte()? as usize).ok_or("bad decimal places")?;
        let misses = r.count()?;
        ints.clear();
        unpack_block(r, k, &mut ints)?;
        out.extend(ints.iter().map(|&x| zag(x) as f64 / scale));
        for _ in 0..misses {
            let i = r.byte()? as usize;
            let v = f64::from_bits(r.u64()?);
            *out.get_mut(start + i).ok_or("exception outside its block")? = v;
        }
    }
    Ok(out)
}
