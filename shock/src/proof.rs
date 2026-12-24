//! Checks a proof from `search.rs` without trusting it. Whole numbers only, and none of the search's code.
//!
//! Two things must hold. Every case's bound, recomputed from its decisions and weights, must reach the claimed number.
//! And the cases together must leave nothing out: starting from "nothing decided", each split must have both sides.
use crate::search::{Case, Choice, Question, Q};

/// Fewest names possible in one case, or None if no set in it can break K funds.
pub fn bound(q: &Question, l: &Case) -> Result<Option<i128>, String> {
    let n = q.need.len();
    if l.weight.len() != n || l.weight.iter().any(|w| *w < 0) {
        return Err("weights must be zero or more, one per fund".into());
    }
    let mut choice = vec![None; q.by_name.len()];
    let mut fund = vec![None; n];
    for c in &l.path {
        let was = if c.name { &mut choice[c.id as usize] } else { &mut fund[c.id as usize] };
        if was.replace(c.yes).is_some_and(|w| w != c.yes) {
            return Err("a case decides the same thing both ways".into());
        }
    }
    let taken = choice.iter().filter(|c| **c == Some(true)).count() as i128;
    let mut need = q.need.clone();
    let mut reach = vec![0i64; n];
    for (j, col) in q.by_name.iter().enumerate() {
        for &(i, w) in col {
            match choice[j] {
                Some(true) => need[i as usize] -= w,
                None => reach[i as usize] += w,
                Some(false) => {}
            }
        }
    }
    let (mut broken, mut must, mut may) = (0usize, Vec::new(), Vec::new());
    let mut live = vec![false; n];
    for i in 0..n {
        match (fund[i], need[i] <= 0, reach[i] >= need[i]) {
            (Some(false), ..) => {}
            (_, true, _) => broken += 1,
            (Some(true), _, false) => return Ok(None),
            (None, _, false) => {}
            (side, ..) => {
                live[i] = true;
                let cost = l.weight[i] as i128 * need[i] as i128;
                if side == Some(true) { must.push(cost) } else { may.push(cost) }
            }
        }
    }
    let pick = q.k.saturating_sub(broken + must.len());
    if may.len() < pick {
        return Ok(None);
    }
    may.sort();
    let mut sum = taken * Q + must.iter().sum::<i128>() + may[..pick].iter().sum::<i128>();
    for (j, col) in q.by_name.iter().enumerate() {
        if choice[j].is_some() {
            continue;
        }
        let saved: i128 = col.iter().filter(|(i, _)| live[*i as usize]).map(|&(i, w)| l.weight[i as usize] as i128 * w.min(need[i as usize]) as i128).sum();
        sum += (Q - saved).min(0);
    }
    Ok(Some(sum.div_euclid(Q) + (sum.rem_euclid(Q) != 0) as i128))
}

/// Do the cases cover every possibility? Follow the splits down: each must have a yes side and a no side.
pub fn covers(cases: &[&Case]) -> bool {
    fn part(p: &[&[Choice]], depth: usize) -> bool {
        // Sorted, so a case with nothing more to decide comes first, and it covers everything here.
        let Some(first) = p.first() else { return false };
        if first.len() == depth {
            return true;
        }
        let on = first[depth];
        if p.iter().any(|x| (x[depth].name, x[depth].id) != (on.name, on.id)) {
            return false;
        }
        let cut = p.partition_point(|x| !x[depth].yes);
        part(&p[..cut], depth + 1) && part(&p[cut..], depth + 1)
    }
    let mut paths: Vec<&[Choice]> = cases.iter().map(|c| &c.path[..]).collect();
    paths.sort();
    part(&paths, 0)
}

/// Is it proven that fewer than `claim` names cannot break K funds?
pub fn check(q: &Question, cases: &[&Case], claim: i64) -> Result<(), String> {
    if !covers(cases) {
        return Err("the cases leave a possibility out".into());
    }
    for (at, c) in cases.iter().enumerate() {
        if let Some(b) = bound(q, c)? {
            if b < claim as i128 {
                return Err(format!("case {at} only shows {b}"));
            }
        }
    }
    Ok(())
}
