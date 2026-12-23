-- The Treasury curve on each of the last trading days of a month, and on the latest day known.
WITH d AS (
    SELECT max(known_since) AS known_since FROM curves(:day) GROUP BY date_trunc('month', known_since)
)
SELECT known_since AS day, months, yield FROM curves(:day) JOIN d USING (known_since)
ORDER BY day, months
