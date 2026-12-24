//! From filings to forecasts. The scorer and the browser both go through here.
use crate::frozen::{band, LOAN, LOAN_BAND, SHARE, SHARE_BAND};
use crate::model::{is_split, mix, restate, Obs};
use std::collections::HashMap;

/// A filing: what it says, the day it became public, and the date the holder's next one should describe.
#[derive(Clone, Copy, Debug)]
pub struct Row { pub known: i32, pub next: i32, pub o: Obs }

/// A forecast for one line. `at` is the row it starts from. `news`: 0 nobody else has filed for a later date,
/// 1 only the same fund family has, 2 another firm has. `blank`, when the screen should show no estimate and the call says
/// "no change" with the widest range:
///   1  every row of the line is older than the ones the model reads, which happens in the most widely held companies.
///      The score counts these. (Reading more rows for them did not help: on filings before October 2025 the range
///      held 38% of the time.)
///   2  others have filed in new shares since a split and this holder has not, so its old price and theirs cannot be
///      compared. Set on `now` and `path` only: `past` stays as it was when the score was published.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Call { pub at: usize, pub last: f64, pub guess: f64, pub band: f64, pub news: u8, pub blank: u8 }

/// The rows public before `day`, newest version of each line and date, as places in `rows`.
pub fn public(rows: &[Row], day: i32) -> Vec<usize> {
    let mut m: HashMap<(u32, i32), usize> = HashMap::new();
    for (i, r) in rows.iter().enumerate().filter(|(_, r)| r.known < day) {
        let e = m.entry((r.o.line, r.o.day)).or_insert(i);
        if r.known >= rows[*e].known { *e = i; }
    }
    let mut v: Vec<usize> = m.into_values().collect();
    v.sort_by_key(|i| (rows[*i].o.line, rows[*i].o.day));
    v
}

pub fn news(rows: &[Row], seen: &[usize], line: u32, firm: u32, after: i32) -> u8 {
    seen.iter().map(|i| &rows[*i].o).filter(|o| o.line != line && o.day > after).map(|o| if o.firm == firm { 1 } else { 2 }).max().unwrap_or(0)
}

/// Whether others in the asset have filed in new shares since a split that `obs[i]`, the newest row of its line, may not
/// reflect. Its own class decides if anyone in it has filed since; otherwise a split anywhere in the asset is enough.
fn split_since(obs: &[Obs], i: usize) -> bool {
    let me = obs[i];
    // Looser than the model's own test, because the price can move in the quarter of a split and a wrong estimate costs more than a missing one.
    let split = |a: &Obs, b: &Obs| { let (dy, dw) = (b.y - a.y, b.w - a.w); is_split(a.y, a.w, b.y, b.w) || dy.abs() > 1.0 && (dy + dw).abs() < 0.25 * dy.abs() };
    let (mut class, mut kept, mut any) = (false, false, false);
    for p in obs.windows(2).filter(|p| p[0].line == p[1].line && p[1].line != me.line && p[1].day > me.day) {
        // Already in this holder's own rows: it split by the same factor at about the same time.
        let mine = || obs.windows(2).any(|q| q[1].line == me.line && split(&q[0], &q[1]) && (q[1].day - p[1].day).abs() < 200 && ((q[1].y - q[0].y) - (p[1].y - p[0].y)).abs() < 0.3);
        if split(&p[0], &p[1]) { if !mine() { any = true; class |= p[1].class == me.class; } } else { kept |= p[1].class == me.class; }
    }
    class || any && !kept
}

/// What every line of one asset should file next, seen from the morning of `day`, or just `only` that line.
fn ahead(share: bool, rows: &[Row], day: i32, only: Option<u32>) -> Vec<Call> {
    let (ps, wide) = if share { (&SHARE, &SHARE_BAND) } else { (&LOAN, &LOAN_BAND) };
    let seen = public(rows, day);
    let obs: Vec<Obs> = seen.iter().map(|i| rows[*i].o).collect();
    let ends: Vec<usize> = (0..seen.len()).filter(|i| (i + 1 == seen.len() || obs[i + 1].line != obs[*i].line) && only.is_none_or(|l| l == obs[*i].line)).collect();
    if ends.is_empty() { return vec![]; }
    let Some(m) = mix(ps, &obs) else { return vec![] };
    ends.into_iter().map(|i| {
        let (at, r) = (seen[i], &rows[seen[i]]);
        let call = m.next(&Obs { day: r.next, ..r.o });
        let blank = if call.is_none() { 1 } else if share && split_since(&obs, i) { 2 } else { 0 };
        let (guess, var, last) = call.filter(|_| blank == 0).unwrap_or((r.o.y, 1.0, r.o.y));
        Call { at, last, guess, band: band(wide, var.sqrt()), news: news(rows, &seen, r.o.line, r.o.firm, r.o.day), blank }
    }).collect()
}
pub fn now(share: bool, rows: &[Row], day: i32) -> Vec<Call> { ahead(share, rows, day, None) }

/// Every filing of one asset with an earlier one before it, and what would have been said the evening before it.
/// `at` is the row that was then filed. Filings that only reflect a share split are left out.
pub fn past(share: bool, rows: &[Row]) -> Vec<Call> {
    let (ps, wide) = if share { (&SHARE, &SHARE_BAND) } else { (&LOAN, &LOAN_BAND) };
    let mut days: Vec<i32> = rows.iter().map(|r| r.known).collect();
    days.sort_unstable();
    days.dedup();
    let mut out = vec![];
    for day in days {
        let seen = public(rows, day);
        let obs: Vec<Obs> = seen.iter().map(|i| rows[*i].o).collect();
        let Some(m) = mix(ps, &obs) else { continue };
        for (at, r) in rows.iter().enumerate().filter(|(_, r)| r.known == day) {
            let Some(old) = obs.iter().filter(|o| o.line == r.o.line).max_by_key(|o| o.day) else { continue };
            if old.day >= r.o.day || is_split(old.y, old.w, r.o.y, r.o.w) && (r.o.y - old.y).abs() > 0.35 { continue; } // a correction, an old period filed late, or a split
            let call = m.next(&r.o);
            let (guess, var, from) = call.unwrap_or((old.y, 1.0, old.y));
            out.push(Call { at, last: from, guess, band: band(wide, var.sqrt()), news: news(rows, &seen, r.o.line, r.o.firm, old.day), blank: call.is_none() as u8 });
        }
    }
    out
}

/// How far later share splits move each row in use today: (row, amount to add to its log value).
pub fn shifts(rows: &[Row]) -> Vec<(usize, f64)> {
    let seen = public(rows, i32::MAX);
    let mut obs: Vec<Obs> = seen.iter().map(|i| rows[*i].o).collect();
    restate(&mut obs); // same order as `public`: by line, then date
    seen.iter().zip(&obs).map(|(i, o)| (*i, o.y - rows[*i].o.y)).collect()
}

/// What one line's next filing was expected to say, on each day any filing arrived, in today's shares.
pub fn path(share: bool, rows: &[Row], line: u32) -> Vec<(i32, Call)> {
    let mut days: Vec<i32> = rows.iter().map(|r| r.known).collect();
    days.sort_unstable();
    days.dedup();
    let shift: HashMap<(u32, i32), f64> = shifts(rows).into_iter().map(|(i, d)| ((rows[i].o.line, rows[i].o.day), d)).collect();
    days.into_iter().filter_map(|day| {
        let mut c = ahead(share, rows, day + 1, Some(line)).pop()?;
        let up = shift[&(line, rows[c.at].o.day)];
        c.last += up;
        c.guess += up;
        Some((day, c))
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn r(line: u32, day: i32, known: i32, y: f64) -> Row { Row { known, next: day + 91, o: Obs { line, class: 1, firm: line, day, y, w: 5.0 } } }

    #[test]
    fn a_past_call_never_sees_its_own_filing_day_or_later() {
        let rows = vec![r(1, 100, 150, 1.0), r(2, 100, 151, 1.0), r(1, 191, 240, 1.4), r(2, 191, 245, 1.4), r(1, 282, 330, 9.0)];
        let calls = past(true, &rows);
        let mut changed = rows.clone();
        for x in &mut changed { if x.known >= 245 { x.o.y = -50.0; } } // everything public on or after day 245 is poisoned
        for (a, b) in calls.iter().zip(past(true, &changed)).filter(|(a, _)| rows[a.at].known <= 245) { assert_eq!((a.at, a.guess), (b.at, b.guess)); }
        assert_eq!(calls.iter().map(|c| c.at).collect::<Vec<_>>(), [2, 3, 4]);
        assert_eq!(calls[1].news, 2);
        assert!(calls[1].guess > 1.1, "line 2 should follow line 1 up: {}", calls[1].guess);
    }
    #[test]
    fn the_path_ends_at_the_answer_now_and_speaks_in_todays_shares() {
        let ten = 10f64.ln();
        let mut rows = vec![r(1, 100, 150, 4.0), r(2, 100, 151, 4.0), r(1, 191, 240, 4.0 - ten), r(2, 191, 245, 4.0 - ten)];
        rows[2].o.w += ten;
        rows[3].o.w += ten;
        let p = path(true, &rows, 1);
        assert_eq!(p.iter().map(|x| x.0).collect::<Vec<_>>(), [150, 151, 240, 245]);
        assert!(p.iter().all(|x| (x.1.last - (4.0 - ten)).abs() < 1e-9), "{p:?}");
        assert_eq!(p[3].1, now(true, &rows, i32::MAX)[0]);
        assert!(past(true, &rows).is_empty(), "a split is not a prediction to score");
    }
    #[test]
    fn a_line_older_than_the_rows_the_model_reads_is_marked() {
        let mut rows = vec![r(0, 10, 50, 1.0)];
        rows.extend((1..=crate::model::MOST as u32).map(|k| r(k, 100, 150, 2.0)));
        let c = now(true, &rows, 200);
        assert!(c[0].blank == 1 && c[0].guess == 1.0 && c[1..].iter().all(|c| c.blank == 0));
        assert!(now(true, &rows[..rows.len() - 1], 200)[0].blank == 0, "one row fewer and it is back in view");
    }
    #[test]
    fn a_holder_still_in_old_shares_gets_no_estimate() {
        let ten = 10f64.ln();
        let mut rows = vec![r(1, 100, 150, 4.0), r(2, 100, 151, 4.0), r(3, 100, 152, 6.0), r(4, 100, 153, 6.0), r(1, 191, 240, 4.0 - ten), r(3, 191, 241, 6.1)];
        (rows[2].o.class, rows[3].o.class, rows[5].o.class, rows[4].o.w) = (2, 2, 2, 5.0 + ten);
        let c = now(true, &rows, 300);
        assert_eq!(c.iter().map(|c| c.blank).collect::<Vec<_>>(), [0, 2, 0, 0], "line 2 shares a class with the split; class 2 has filed since and did not split");
        assert_eq!(c[1].guess, 4.0);
        rows[4].o.y += 0.14; // up 15% in the quarter it split
        assert_eq!(now(true, &rows, 300)[1].blank, 2);
        rows[4].o.y -= 0.14;
        rows.push(Row { o: Obs { w: 5.0 + ten, ..r(2, 191, 0, 4.0 - ten).o }, ..r(2, 191, 310, 0.0) });
        rows.push(r(1, 282, 330, 4.1 - ten));
        assert!(now(true, &rows, 340).iter().all(|c| c.blank == 0), "once it has filed in new shares it is back");
    }
    #[test]
    fn a_corrected_filing_replaces_the_one_it_corrects() {
        let rows = vec![r(1, 100, 150, 1.0), r(1, 100, 160, 2.0)];
        assert_eq!(public(&rows, 155), [0]);
        assert_eq!(public(&rows, 161), [1]);
    }
}
