//! Calendar days as plain integers (days since 1970-01-01), so accruals count real days.

pub type Day = i64;

/// Howard Hinnant's civil-date algorithm.
pub fn day(y: i64, m: i64, d: i64) -> Day {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468
}

pub fn civil(z: Day) -> (i64, i64, i64) {
    let z = z + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + (m <= 2) as i64, m, doy - (153 * mp + 2) / 5 + 1)
}

fn month_len(y: i64, m: i64) -> i64 {
    match m { 4 | 6 | 9 | 11 => 30, 2 if (y % 4 == 0 && y % 100 != 0) || y % 400 == 0 => 29, 2 => 28, _ => 31 }
}

pub fn add_months(d: Day, n: i64) -> Day {
    let (y, m, dd) = civil(d);
    let t = y * 12 + m - 1 + n;
    let (y, m) = (t.div_euclid(12), t.rem_euclid(12) + 1);
    day(y, m, dd.min(month_len(y, m)))
}

pub fn parse(s: &str) -> Option<Day> {
    let p: Vec<&str> = s.split('-').collect();
    if p.len() != 3 { return None; }
    let (y, m, d) = (p[0].parse().ok()?, p[1].parse().ok()?, p[2].parse().ok()?);
    if !(1900..=2200).contains(&y) || !(1..=12).contains(&m) || d < 1 || d > month_len(y, m) { return None; }
    Some(day(y, m, d))
}

pub fn show(d: Day) -> String {
    let (y, m, dd) = civil(d);
    format!("{y:04}-{m:02}-{dd:02}")
}
