//! What a buyout fund can afford: borrow against earnings, sweep cash into the debt, sell, and
//! work back to the highest price that still earns the target return.

#[derive(Clone, Copy, Debug)]
pub struct Plan {
    pub revenue: f64, pub growth: f64, pub margin_now: f64, pub margin_exit: f64, pub years: usize,
    /// Debt as a multiple of first-year EBITDA, and its yearly interest.
    pub leverage: f64, pub interest: f64,
    pub tax: f64, pub capex: f64, pub exit_multiple: f64, pub target: f64, pub fees: f64,
}

#[derive(Clone, Copy, Debug)]
pub struct Year { pub revenue: f64, pub ebitda: f64, pub interest: f64, pub tax: f64, pub cash: f64, pub debt: f64 }

pub struct Bid { pub price: f64, pub debt: f64, pub equity: f64, pub exit_equity: f64, pub years: Vec<Year>, pub earned: f64 }

pub fn bid(p: &Plan) -> Bid {
    let n = p.years.max(1);
    let margin = |k: usize| p.margin_now + (p.margin_exit - p.margin_now) * k as f64 / n as f64;
    let borrowed = p.leverage * (p.revenue * margin(0)).max(0.0);
    let (mut debt, mut revenue, mut years) = (borrowed, p.revenue, vec![]);
    for k in 1..=n {
        revenue *= 1.0 + p.growth;
        let ebitda = revenue * margin(k);
        let interest = debt * p.interest;
        let capex = revenue * p.capex;
        // Capex stands in for depreciation when working out tax.
        let tax = ((ebitda - capex - interest) * p.tax).max(0.0);
        let cash = ebitda - interest - tax - capex;
        debt -= cash; // below zero means cash piles up; above, the shortfall is borrowed
        years.push(Year { revenue, ebitda, interest, tax, cash, debt });
    }
    let last = years[n - 1];
    let exit_equity = (last.ebitda * p.exit_multiple - last.debt).max(0.0);
    let equity = exit_equity / (1.0 + p.target).powi(n as i32);
    let price = (equity + borrowed) / (1.0 + p.fees);
    Bid { price, debt: borrowed, equity, exit_equity, years, earned: if equity > 0.0 { (exit_equity / equity).powf(1.0 / n as f64) - 1.0 } else { 0.0 } }
}
