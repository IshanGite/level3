-- MARKET: every loan and share with a live value on the day, one row each, in exact arithmetic.
-- REWIND's Rust engine answers the same question in microseconds; this is the slow, plain version it
-- must agree with, instrument by instrument (tests/test_rewind.py, and the CHECK button on screen).
-- gap: dollars times distance from the median, in millionths. One distance counts for 100% at most, because
-- funds mark worthless holdings at $0.00001 and any other price is then a million times the median.
WITH ranked AS (              -- a holder's newest filing on an asset replaces everything it said before
    SELECT kind, asset, class, holder, value, weight, as_of,
           rank() OVER (PARTITION BY kind, asset, holder ORDER BY as_of DESC, known_since DESC, accession DESC) AS age_rank
    FROM visible(:day)
    WHERE measure = 'price' AND kind IN ('loan', 'share') AND weight > 0
), live AS (
    SELECT kind, asset, class, holder, value,
           round(weight * value / CASE WHEN kind = 'loan' THEN 100.0::DOUBLE ELSE 1.0::DOUBLE END * 100.0::DOUBLE)::BIGINT AS cents,
           row_number() OVER (PARTITION BY kind, asset, class ORDER BY value) AS n,
           count(*) OVER (PARTITION BY kind, asset, class) AS of_n
    FROM ranked
    WHERE age_rank = 1 AND (:day::DATE - as_of) <= 200
), middle AS (
    SELECT kind, asset, class,
           max(value) FILTER (n = (of_n + 1) // 2) AS a, max(value) FILTER (n = of_n // 2 + 1) AS b
    FROM live GROUP BY ALL
), priced AS (
    SELECT live.*, a + (b - a) * 0.5::DOUBLE AS mid FROM live JOIN middle USING (kind, asset, class)
), summed AS (
    SELECT kind, asset, class, count(*) AS quotes, count(DISTINCT holder) AS holders, max(mid) AS median,
           min(value) AS low, max(value) AS high, sum(cents)::HUGEINT AS cents,
           coalesce(sum(cents) FILTER (kind = 'loan' AND value < 90), 0)::HUGEINT AS low_cents,
           sum(cents::HUGEINT * CASE WHEN mid > 0 THEN least(round(abs(value - mid) / mid * 1e6::DOUBLE), 1e6::DOUBLE) ELSE 0 END::HUGEINT)::HUGEINT AS gap
    FROM priced GROUP BY ALL
)
SELECT kind, asset, class, quotes, holders, median, low, high, cents::VARCHAR AS cents, low_cents::VARCHAR AS low_cents,
       CASE WHEN holders > 1 THEN gap ELSE 0 END::VARCHAR AS gap
FROM summed ORDER BY kind, asset, class;
