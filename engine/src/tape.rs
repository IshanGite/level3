//! Reverse-mode differentiation. The payoff code is generic over `Num`: run it on f64 for a
//! price, or on `Var` to record every operation and read back the sensitivity to every term
//! of every contract in one backward sweep.
use std::cell::RefCell;
use std::ops::{Add, Div, Mul, Sub};

pub trait Num: Copy + Add<Output = Self> + Sub<Output = Self> + Mul<Output = Self> + Div<Output = Self> {
    /// A constant in the same number system as `self`.
    fn lift(self, x: f64) -> Self;
    fn val(self) -> f64;
    fn max(self, o: Self) -> Self { if self.val() >= o.val() { self } else { o } }
    fn min(self, o: Self) -> Self { if self.val() <= o.val() { self } else { o } }
}

impl Num for f64 {
    fn lift(self, x: f64) -> f64 { x }
    fn val(self) -> f64 { self }
}

#[derive(Default)]
pub struct Tape { nodes: RefCell<Vec<[(usize, f64); 2]>> }

#[derive(Clone, Copy)]
pub struct Var<'t> { tape: &'t Tape, id: usize, v: f64 }

impl Tape {
    pub fn var(&self, v: f64) -> Var<'_> { self.push(v, (0, 0.0), (0, 0.0)) }
    fn push(&self, v: f64, a: (usize, f64), b: (usize, f64)) -> Var<'_> {
        let mut n = self.nodes.borrow_mut();
        n.push([a, b]);
        Var { tape: self, id: n.len() - 1, v }
    }
    /// d(out)/d(every recorded number).
    pub fn sweep(&self, out: Var) -> Vec<f64> {
        let n = self.nodes.borrow();
        let mut g = vec![0.0; n.len()];
        g[out.id] = 1.0;
        for i in (0..=out.id).rev() {
            let gi = g[i];
            if gi != 0.0 { for (p, w) in n[i] { if w != 0.0 { g[p] += gi * w; } } }
        }
        g
    }
}

impl Var<'_> { pub fn id(self) -> usize { self.id } }

impl<'t> Num for Var<'t> {
    fn lift(self, x: f64) -> Self { self.tape.var(x) }
    fn val(self) -> f64 { self.v }
}
impl<'t> Add for Var<'t> { type Output = Self; fn add(self, o: Self) -> Self { self.tape.push(self.v + o.v, (self.id, 1.0), (o.id, 1.0)) } }
impl<'t> Sub for Var<'t> { type Output = Self; fn sub(self, o: Self) -> Self { self.tape.push(self.v - o.v, (self.id, 1.0), (o.id, -1.0)) } }
impl<'t> Mul for Var<'t> { type Output = Self; fn mul(self, o: Self) -> Self { self.tape.push(self.v * o.v, (self.id, o.v), (o.id, self.v)) } }
impl<'t> Div for Var<'t> {
    type Output = Self;
    fn div(self, o: Self) -> Self { let q = self.v / o.v; self.tape.push(q, (self.id, 1.0 / o.v), (o.id, -q / o.v)) }
}
