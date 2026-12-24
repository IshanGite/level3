//! The question backwards: the fewest borrowers whose failure puts at least K funds under the floor, with a proof.
//!
//! No selling is assumed here, only the losses themselves, so the answer rests on filed numbers alone.
//!
//! Choosing names x and funds y (both 0 or 1): minimise the names, so that every chosen fund loses more than its room
//! and at least K funds are chosen. That is NP-hard: with 5,000 names, sets of ten alone number about 10^30.
//!
//! **Lower bound.** Give each fund a weight u >= 0 and move its rule into the objective. For ANY weights,
//!
//! ```text
//!     names  >=  sum over names of min(0, 1 - sum_i u_i w_ij)  +  the K smallest u_i b_i
//! ```
//!
//! where b is the fund's room and w the loss, cut off at b. Good weights are found by subgradient ascent in floating
//! point; the bound they give is then worked out in whole numbers, so no rounding can creep in.
//!
//! **Branch and bound.** Where the bound falls short, split on a fund (chosen or not) or a name (in or not) and repeat.
//!
//! **Proof.** Every unsplit case keeps its weights. Together the cases cover every possibility, and each one's bound can be
//! recomputed with nothing but adding and multiplying. `proof.rs` does so without using any of the search,
//! as does a separate TypeScript checker in the browser.
use crate::book::Book;
use std::cmp::Ordering;
use std::collections::BinaryHeap;
use std::rc::Rc;

/// Weights are whole numbers over this.
/// Small enough that a checker using ordinary JavaScript numbers never rounds.
pub const Q: i128 = 1 << 40;

/// The question in whole thousands of dollars.
pub struct Question {
    /// A fund breaks when its loss reaches this. 0 means it is under the floor already.
    pub need: Vec<i64>,
    /// Losses if a name fails, by name: (fund, thousands).
    pub by_name: Vec<Vec<(u32, i64)>>,
    pub by_fund: Vec<Vec<(u32, i64)>>,
    pub k: usize,
}

impl Question {
    /// Losses are rounded down and room is rounded up, so a set that works here works on the filed dollars too.
    pub fn new(book: &Book, recovery: f64, k: usize) -> Question {
        let n = book.funds.len();
        let need = (0..n).map(|i| (book.room(i) / 1e3).floor().max(-1.0) as i64 + 1).collect();
        let mut by_name = vec![Vec::new(); book.names];
        let mut by_fund = vec![Vec::new(); n];
        for i in 0..n {
            for &(j, v) in &book.by_fund[i] {
                let w = (v * (1.0 - recovery) / 1e3).floor() as i64;
                if w > 0 {
                    by_fund[i].push((j, w));
                    by_name[j as usize].push((i as u32, w));
                }
            }
        }
        Question { need, by_name, by_fund, k }
    }

    /// Funds broken by a set of names.
    pub fn broken(&self, set: &[u32]) -> usize {
        let mut loss = vec![0i64; self.need.len()];
        for &j in set {
            for &(i, w) in &self.by_name[j as usize] {
                loss[i as usize] += w;
            }
        }
        loss.iter().zip(&self.need).filter(|(l, b)| l >= b).count()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Choice {
    /// A borrower rather than a fund.
    pub name: bool,
    pub id: u32,
    /// Chosen, or ruled out.
    pub yes: bool,
}

/// One case of the split: what has been decided, in order, and the weights that bound everything still open.
#[derive(Clone, Debug)]
pub struct Case {
    pub path: Vec<Choice>,
    pub weight: Rc<[i64]>,
    pub bound: i64,
}

struct Open {
    case: Case,
    tight: f64,
    u: Vec<f64>,
    split: Split,
}
#[derive(Clone, Copy)]
enum Split {
    Fund(u32),
    Name(u32),
    Closed,
}
impl PartialEq for Open {
    fn eq(&self, o: &Self) -> bool {
        self.cmp(o) == Ordering::Equal
    }
}
impl Eq for Open {}
impl PartialOrd for Open {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}
impl Ord for Open {
    fn cmp(&self, o: &Self) -> Ordering {
        o.tight.total_cmp(&self.tight).then_with(|| self.depth().cmp(&o.depth()))
    }
}
impl Open {
    fn depth(&self) -> usize {
        self.case.path.len()
    }
}

/// The rows and columns left once a case's decisions are applied.
struct Rest {
    live: Vec<u32>,
    need: Vec<i64>,          // by position in `live`
    must: Vec<bool>,
    cols: Vec<u32>,          // names that can still matter
    start: Vec<u32>,
    row: Vec<u32>,
    loss: Vec<i64>,          // cut off at need
    part: Vec<f64>,          // loss / need
    pick: usize,             // funds still to choose, besides the musts
    taken: i64,
}

pub struct Search {
    pub q: Question,
    pub best: Vec<u32>,
    pub cases: u64,
    open: BinaryHeap<Open>,
    closed: Vec<Case>,
    pub impossible: bool,
    in_name: Vec<bool>,
}

impl Search {
    pub fn new(q: Question) -> Search {
        let (n, names) = (q.need.len(), q.by_name.len());
        let every: Vec<u32> = (0..names as u32).collect();
        let impossible = q.broken(&every) < q.k;
        let mut s = Search { q, best: Vec::new(), cases: 0, open: BinaryHeap::new(), closed: Vec::new(), impossible, in_name: vec![false; names] };
        if impossible {
            return s;
        }
        s.best = s.trim(every);
        let root = Case { path: vec![], weight: vec![0; n].into(), bound: 0 };
        let u = vec![1.0; n];
        s.visit(root, u, 3000);
        s
    }

    pub fn lower(&self) -> i64 {
        let open = self.open.iter().map(|o| o.case.bound).min().unwrap_or(i64::MAX);
        open.min(self.best.len() as i64)
    }
    pub fn done(&self) -> bool {
        self.impossible || self.open.is_empty()
    }
    /// Cases that cover every possibility, each bounded below by at least `lower()`.
    pub fn proof(&self) -> Vec<&Case> {
        self.closed.iter().chain(self.open.iter().map(|o| &o.case)).collect()
    }

    /// Look at `count` more cases.
    pub fn step(&mut self, count: usize) {
        for _ in 0..count {
            let Some(top) = self.open.pop() else { return };
            if top.case.bound >= self.best.len() as i64 {
                self.closed.push(top.case);
                continue;
            }
            for side in [true, false] {
                let mut c = top.case.clone();
                match top.split {
                    Split::Fund(id) => c.path.push(Choice { name: false, id, yes: side }),
                    Split::Name(id) => c.path.push(Choice { name: true, id, yes: side }),
                    Split::Closed => unreachable!("a closed case has a bound no lower than the best"),
                }
                self.visit(c, top.u.clone(), 60);
            }
        }
    }

    fn rest(&self, c: &Case) -> Option<Rest> {
        let n = self.q.need.len();
        let mut need = self.q.need.clone();
        let mut skip = vec![false; self.q.by_name.len()];
        let mut taken = 0;
        for &Choice { id: j, yes: side, .. } in c.path.iter().filter(|c| c.name) {
            skip[j as usize] = true;
            if side {
                taken += 1;
                for &(i, w) in &self.q.by_name[j as usize] {
                    need[i as usize] -= w;
                }
            }
        }
        let mut state = vec![0i8; n];
        for &Choice { id: i, yes: side, .. } in c.path.iter().filter(|c| !c.name) {
            state[i as usize] = if side { 1 } else { -1 };
        }
        let mut pick = self.q.k as i64;
        let mut at = vec![u32::MAX; n];
        let mut r = Rest { live: vec![], need: vec![], must: vec![], cols: vec![], start: vec![0], row: vec![], loss: vec![], part: vec![], pick: 0, taken };
        for i in 0..n {
            if state[i] < 0 {
                continue;
            }
            if need[i] <= 0 {
                pick -= 1;
                continue;
            }
            let reach: i64 = self.q.by_fund[i].iter().filter(|p| !skip[p.0 as usize]).map(|p| p.1).sum();
            if reach < need[i] {
                if state[i] > 0 {
                    return None;
                }
                continue;
            }
            pick -= (state[i] > 0) as i64;
            at[i] = r.live.len() as u32;
            r.live.push(i as u32);
            r.need.push(need[i]);
            r.must.push(state[i] > 0);
        }
        r.pick = pick.max(0) as usize;
        if r.must.iter().filter(|m| !**m).count() < r.pick {
            return None;
        }
        for (j, col) in self.q.by_name.iter().enumerate() {
            if skip[j] {
                continue;
            }
            let from = r.row.len();
            for &(i, w) in col {
                let a = at[i as usize];
                if a != u32::MAX {
                    let b = r.need[a as usize];
                    r.row.push(a);
                    r.loss.push(w.min(b));
                    r.part.push(w.min(b) as f64 / b as f64);
                }
            }
            if r.row.len() > from {
                r.cols.push(j as u32);
                r.start.push(r.row.len() as u32);
            }
        }
        Some(r)
    }

    fn visit(&mut self, mut c: Case, mut u: Vec<f64>, mut turns: usize) {
        self.cases += 1;
        let mut fixes = 0;
        loop {
        let n = self.q.need.len();
        let Some(r) = self.rest(&c) else {
            // Nothing in this case can break K funds. The checker sees the same from the decisions alone.
            c.weight = vec![0; n].into();
            c.bound = i64::MAX;
            self.closed.push(c);
            return;
        };
        let m = r.live.len();
        let mut v: Vec<f64> = r.live.iter().map(|&i| u[i as usize]).collect();
        let (mut top, mut top_v) = (f64::MIN, v.clone());
        let (mut xm, mut ym) = (vec![0.0f64; r.cols.len()], vec![0.0f64; m]);
        let mut order: Vec<u32> = (0..m as u32).filter(|&a| !r.must[a as usize]).collect();
        let mut g = vec![0.0f64; m];
        let (mut scale, mut stale) = (1.0f64, 0);
        for t in 0..turns {
            let mut val = r.taken as f64;
            g.fill(0.0);
            let mix = if t < 20 { 0.2 } else { 0.03 };
            for x in 0..r.cols.len() {
                let (a, b) = (r.start[x] as usize, r.start[x + 1] as usize);
                let mut cost = 1.0;
                for e in a..b {
                    cost -= v[r.row[e] as usize] * r.part[e];
                }
                let on = cost < 0.0;
                if on {
                    val += cost;
                    for e in a..b {
                        g[r.row[e] as usize] -= r.part[e];
                    }
                }
                xm[x] += mix * (on as u8 as f64 - xm[x]);
            }
            if r.pick > 0 && r.pick < order.len() {
                order.select_nth_unstable_by(r.pick - 1, |&a, &b| v[a as usize].total_cmp(&v[b as usize]));
            }
            for (at, &a) in order.iter().enumerate() {
                let on = at < r.pick;
                if on {
                    val += v[a as usize];
                    g[a as usize] += 1.0;
                }
                ym[a as usize] += mix * (on as u8 as f64 - ym[a as usize]);
            }
            for a in 0..m {
                if r.must[a] {
                    val += v[a];
                    g[a] += 1.0;
                    ym[a] = 1.0;
                }
            }
            if val > top + 1e-4 {
                top = val;
                top_v.copy_from_slice(&v);
                stale = 0;
            } else {
                stale += 1;
                if stale > 20 {
                    scale *= 0.6;
                    stale = 0;
                    v.copy_from_slice(&top_v);
                    if scale < 0.004 {
                        break;
                    }
                }
            }
            if top > self.best.len() as f64 - 1.0 + 0.02 {
                break;
            }
            // Weights already at zero cannot fall, so those directions do not count towards the step.
            let len: f64 = g.iter().zip(&v).filter(|(g, v)| **g > 0.0 || **v > 0.0).map(|(g, _)| g * g).sum();
            if len < 1e-12 {
                break;
            }
            let gap = (self.best.len() as f64 - val).max(0.5);
            let step = scale * gap / len;
            for a in 0..m {
                v[a] = (v[a] + step * g[a]).max(0.0);
            }
        }
        for (a, &i) in r.live.iter().enumerate() {
            u[i as usize] = top_v[a];
        }
        let mut weight = vec![0i64; n];
        for (a, &i) in r.live.iter().enumerate() {
            weight[i as usize] = (top_v[a] * Q as f64 / r.need[a] as f64).floor() as i64;
        }
        c.bound = whole_bound(&r, &weight, None).max(c.bound);
        c.weight = weight.into();
        // A fund whose other choice already costs as much as the best answer is settled. The other choice becomes a
        // closed case under the same weights, so the proof shows why.
        let best = self.best.len() as i64;
        if c.bound < best && fixes < 6 {
            let before = c.path.len();
            let mut free: Vec<f64> = (0..m).filter(|&a| !r.must[a]).map(|a| top_v[a]).collect();
            free.sort_by(f64::total_cmp);
            if r.pick > 0 && r.pick < free.len() {
                let (last, next) = (free[r.pick - 1], free[r.pick]);
                for a in (0..m).filter(|&a| !r.must[a]) {
                    let side = top_v[a] > last;
                    let rise = if side { top_v[a] - last } else { next - top_v[a] };
                    if top + rise > best as f64 - 1.0 + 1e-6 {
                        let mut other = c.clone();
                        other.path.push(Choice { name: false, id: r.live[a], yes: side });
                        other.bound = whole_bound(&r, &c.weight, Some((a, side)));
                        // Each closed case may use only decisions made before it, so the cases still cover everything.
                        if other.bound >= best {
                            self.closed.push(other);
                            c.path.push(Choice { name: false, id: r.live[a], yes: !side });
                        }
                    }
                }
            }
            if c.path.len() > before {
                fixes += 1;
                turns = 80;
                continue;
            }
        }
        self.round(&c, &r, &xm, &ym);
        if c.bound >= self.best.len() as i64 {
            self.closed.push(c);
            return;
        }
        // Split on the least settled fund; once the funds are settled, on the least settled name.
        let mut split = Split::Closed;
        let mut far = 0.0;
        for a in 0..m {
            let d = 0.5 - (ym[a] - 0.5).abs();
            if !r.must[a] && d > far {
                far = d;
                split = Split::Fund(r.live[a]);
            }
        }
        if far < 0.08 {
            let mut near = 0.0;
            for x in 0..r.cols.len() {
                let d = 0.5 - (xm[x] - 0.5).abs();
                if d > near {
                    near = d;
                    split = Split::Name(r.cols[x]);
                }
            }
            if near <= 0.0 {
                split = match (0..m).find(|&a| !r.must[a]) {
                    Some(a) => Split::Fund(r.live[a]),
                    None => Split::Name(r.cols[0]),
                };
            }
        }
        self.open.push(Open { tight: top, case: c, u, split });
        return;
        }
    }

    /// Turn a case's fractional answer into real sets of names and keep the smallest.
    fn round(&mut self, c: &Case, r: &Rest, xm: &[f64], ym: &[f64]) {
        let mut by: Vec<usize> = (0..r.live.len()).filter(|&a| !r.must[a]).collect();
        by.sort_by(|&a, &b| ym[b].total_cmp(&ym[a]));
        let mut left: Vec<f64> = vec![0.0; r.live.len()];
        for a in (0..r.live.len()).filter(|&a| r.must[a]).chain(by.into_iter().take(r.pick)) {
            left[a] = 1.0;
        }
        let mut set: Vec<u32> = c.path.iter().filter(|x| x.name && x.yes).map(|x| x.id).collect();
        let mut used = vec![false; r.cols.len()];
        while left.iter().any(|l| *l > 1e-9) {
            let (mut top, mut pick) = (0.0, usize::MAX);
            for x in 0..r.cols.len() {
                if used[x] {
                    continue;
                }
                let mut s = 0.0;
                for e in r.start[x] as usize..r.start[x + 1] as usize {
                    s += r.part[e].min(left[r.row[e] as usize].max(0.0));
                }
                s *= 0.35 + xm[x];
                if s > top {
                    top = s;
                    pick = x;
                }
            }
            if pick == usize::MAX || set.len() > self.best.len() + 8 {
                return;
            }
            used[pick] = true;
            set.push(r.cols[pick]);
            for e in r.start[pick] as usize..r.start[pick + 1] as usize {
                left[r.row[e] as usize] -= r.part[e];
            }
        }
        let set = self.trim(set);
        if set.len() < self.best.len() {
            self.best = self.swap(set);
        }
    }

    /// Drop every name that is not needed, least useful first.
    fn trim(&self, mut set: Vec<u32>) -> Vec<u32> {
        let q = &self.q;
        let mut loss = vec![0i64; q.need.len()];
        for &j in &set {
            for &(i, w) in &q.by_name[j as usize] {
                loss[i as usize] += w;
            }
        }
        let mut broken = loss.iter().zip(&q.need).filter(|(l, b)| l >= b).count();
        let size = |j: u32| -> f64 { q.by_name[j as usize].iter().map(|&(i, w)| w as f64 / q.need[i as usize].max(1) as f64).sum() };
        set.sort_by(|&a, &b| size(a).total_cmp(&size(b)));
        set.retain(|&j| {
            let lost = q.by_name[j as usize].iter().filter(|&&(i, w)| { let (l, b) = (loss[i as usize], q.need[i as usize]); l >= b && l - w < b }).count();
            if broken - lost >= q.k {
                broken -= lost;
                for &(i, w) in &q.by_name[j as usize] {
                    loss[i as usize] -= w;
                }
                return false;
            }
            true
        });
        set
    }

    /// Take two names out and put one in, for as long as that still breaks K funds.
    fn swap(&mut self, mut set: Vec<u32>) -> Vec<u32> {
        'again: loop {
            let q = &self.q;
            let mut loss = vec![0i64; q.need.len()];
            self.in_name.fill(false);
            for &j in &set {
                self.in_name[j as usize] = true;
                for &(i, w) in &q.by_name[j as usize] {
                    loss[i as usize] += w;
                }
            }
            for a in 0..set.len() {
                for b in a + 1..set.len() {
                    let mut l = loss.clone();
                    for j in [set[a], set[b]] {
                        for &(i, w) in &q.by_name[j as usize] {
                            l[i as usize] -= w;
                        }
                    }
                    let have = l.iter().zip(&q.need).filter(|(l, b)| l >= b).count();
                    if have + 24 < q.k {
                        continue;
                    }
                    for (j, col) in q.by_name.iter().enumerate() {
                        if self.in_name[j] || have + col.len() < q.k {
                            continue;
                        }
                        let gain = col.iter().filter(|&&(i, w)| { let (x, b) = (l[i as usize], q.need[i as usize]); x < b && x + w >= b }).count();
                        if have + gain >= q.k {
                            set.remove(b);
                            set[a] = j as u32;
                            set = self.trim(set);
                            continue 'again;
                        }
                    }
                }
            }
            return set;
        }
    }
}

/// The bound in whole numbers, rounded up to a whole name.
/// `with` adds one more decision about a fund.
fn whole_bound(r: &Rest, weight: &[i64], with: Option<(usize, bool)>) -> i64 {
    let mut sum: i128 = r.taken as i128 * Q;
    for x in 0..r.cols.len() {
        let mut cost = Q;
        for e in r.start[x] as usize..r.start[x + 1] as usize {
            cost -= weight[r.live[r.row[e] as usize] as usize] as i128 * r.loss[e] as i128;
        }
        sum += cost.min(0);
    }
    let mut free: Vec<i128> = Vec::new();
    for (a, &i) in r.live.iter().enumerate() {
        let c = weight[i as usize] as i128 * r.need[a] as i128;
        let set = with.filter(|w| w.0 == a).map(|w| w.1);
        if r.must[a] || set == Some(true) {
            sum += c;
        } else if set.is_none() {
            free.push(c);
        }
    }
    free.sort_unstable();
    let pick = r.pick - matches!(with, Some((_, true))) as usize;
    if free.len() < pick {
        return i64::MAX;
    }
    sum += free[..pick].iter().sum::<i128>();
    sum.div_euclid(Q) as i64 + (sum.rem_euclid(Q) != 0) as i64
}
