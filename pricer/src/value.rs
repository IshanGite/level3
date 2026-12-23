//! What a company is worth from its cash, what growth a price already assumes, and how unsure that is.
use crate::math::{root, Rng};

pub const YEARS: usize = 10;

#[derive(Clone, Copy, Debug)]
pub struct Plan {
    pub revenue: f64, pub margin: f64,          // last year's revenue and operating margin
    pub growth: f64, pub target: f64,           // growth for five years, then fading; margin reached by year five
    pub tax: f64, pub turns: f64,               // revenue gained per dollar reinvested
    pub wacc: f64, pub forever: f64,            // discount rate; growth after year ten
    pub net_debt: f64, pub shares: f64,
}
#[derive(Clone, Copy, Debug, Default)]
pub struct Year { pub revenue: f64, pub ebit: f64, pub tax: f64, pub reinvest: f64, pub cash: f64, pub pv: f64 }
#[derive(Clone, Debug)]
pub struct Value { pub years: Vec<Year>, pub end: f64, pub firm: f64, pub equity: f64, pub share: f64 }

impl Plan {
    fn step(&self, i: usize, last: f64) -> Year {
        let fade = if i <= 5 { 0.0 } else { (i - 5) as f64 / (YEARS - 5) as f64 };
        let g = self.growth + (self.forever - self.growth) * fade;
        let revenue = last * (1.0 + g);
        let ebit = revenue * (self.margin + (self.target - self.margin) * (i as f64 / 5.0).min(1.0));
        let tax = ebit.max(0.0) * self.tax;
        let reinvest = ((revenue - last) / self.turns).max(0.0);
        let cash = ebit - tax - reinvest;
        Year { revenue, ebit, tax, reinvest, cash, pv: cash * (1.0 + self.wacc).powi(-(i as i32)) }
    }
    /// The value after year ten: one more year at the final growth, valued as growing forever.
    fn end(&self, last: Year) -> f64 {
        let y = self.step(YEARS, last.revenue);
        y.cash / (self.wacc - self.forever) * (1.0 + self.wacc).powi(-(YEARS as i32))
    }
    pub fn value(&self) -> Value {
        let mut years: Vec<Year> = Vec::with_capacity(YEARS);
        let mut last = self.revenue;
        for i in 1..=YEARS { let y = self.step(i, last); last = y.revenue; years.push(y); }
        let end = self.end(years[YEARS - 1]);
        let firm = years.iter().map(|y| y.pv).sum::<f64>() + end;
        let equity = firm - self.net_debt;
        Value { years, end, firm, equity, share: equity / self.shares }
    }
    /// The same number as `value().share`, without keeping the years.
    pub fn share(&self) -> f64 {
        let (mut sum, mut y) = (0.0, Year { revenue: self.revenue, ..Default::default() });
        for i in 1..=YEARS { y = self.step(i, y.revenue); sum += y.pv; }
        (sum + self.end(y) - self.net_debt) / self.shares
    }
    /// The growth that makes this plan worth the price. None if no growth from -50% to +150% a year does.
    pub fn implied_growth(&self, price: f64) -> Option<f64> {
        // Growth can destroy value when returns are poor, so look for the lowest crossing.
        let f = |g: f64| Plan { growth: g, ..*self }.share() - price;
        let (mut a, mut fa) = (-0.5, f(-0.5));
        for i in 1..=80 {
            let b = -0.5 + i as f64 * 0.025;
            let fb = f(b);
            if fa * fb <= 0.0 { return root(a, b, 1e-10, f); }
            a = b; fa = fb;
        }
        None
    }
    /// Shake growth, margin and discount rate at once. Returns the sorted values per share.
    pub fn simulate(&self, n: usize, sg: f64, sm: f64, sw: f64, seed: u64) -> Vec<f64> {
        let mut rng = Rng(seed);
        let mut out = Vec::with_capacity(n);
        while out.len() < n {
            let ((a, b), (c, _)) = (rng.pair(), rng.pair());
            // Antithetic pairs: each draw is used with its mirror image, which steadies the average.
            for s in [1.0, -1.0] {
                let p = Plan { growth: self.growth + s * a * sg, target: self.target + s * b * sm, wacc: (self.wacc + s * c * sw).max(self.forever + 0.02), ..*self };
                out.push(p.share());
            }
        }
        out.truncate(n);
        out.sort_by(f64::total_cmp);
        out
    }
}
