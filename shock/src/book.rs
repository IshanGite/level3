//! Who holds what: every lending fund's balance sheet and every loan position, as one sparse matrix read both ways.

#[derive(Clone, Copy, Debug)]
pub struct Fund {
    pub assets: f64,
    pub equity: f64,
    pub debt: f64,
}

/// The legal floor for a business development company: assets of at least 1.5 times debt, so equity of half of debt.
pub const FLOOR: f64 = 1.5;

pub struct Book {
    pub funds: Vec<Fund>,
    pub names: usize,
    /// Positions in dollars, by fund: (name, value).
    pub by_fund: Vec<Vec<(u32, f64)>>,
    /// The same positions by name: (fund, value).
    pub by_name: Vec<Vec<(u32, f64)>>,
    /// Everything these funds hold of each name.
    pub supply: Vec<f64>,
}

impl Book {
    /// `positions` are (fund, name, dollars). Repeats are added together.
    pub fn new(funds: Vec<Fund>, names: usize, positions: &[(u32, u32, f64)]) -> Result<Book, &'static str> {
        if funds.iter().any(|f| !(f.assets.is_finite() && f.equity.is_finite() && f.debt.is_finite() && f.debt >= 0.0)) {
            return Err("a fund's balance sheet is not a number");
        }
        let mut sorted = positions.to_vec();
        sorted.sort_by_key(|p| (p.0, p.1));
        let mut by_fund = vec![Vec::new(); funds.len()];
        let mut by_name = vec![Vec::new(); names];
        let mut supply = vec![0.0; names];
        for &(i, j, v) in &sorted {
            if i as usize >= funds.len() || j as usize >= names || !v.is_finite() || v < 0.0 {
                return Err("a position is out of range");
            }
            let row: &mut Vec<(u32, f64)> = &mut by_fund[i as usize];
            match row.last_mut() {
                Some(last) if last.0 == j => last.1 += v,
                _ => row.push((j, v)),
            }
            supply[j as usize] += v;
        }
        for (i, row) in by_fund.iter().enumerate() {
            for &(j, v) in row {
                by_name[j as usize].push((i as u32, v));
            }
        }
        Ok(Book { funds, names, by_fund, by_name, supply })
    }

    /// Dollars a fund can lose before its coverage falls under the floor.
    pub fn room(&self, i: usize) -> f64 {
        self.funds[i].equity - (FLOOR - 1.0) * self.funds[i].debt
    }
}
