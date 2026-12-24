-- What private lenders charged on new loans, by the quarter the reports came out, and over the half year before the day.
WITH l AS (SELECT * FROM loans(:day))
SELECT date_trunc('quarter', known_since)::DATE AS quarter, false AS latest, count(*) AS loans, median(spread) AS spread,
       quantile_cont(spread, 0.1) AS low, quantile_cont(spread, 0.9) AS high, median(paid) AS paid, median(floor) AS floor
FROM l GROUP BY 1
UNION ALL
SELECT max(known_since), true, count(*), median(spread), quantile_cont(spread, 0.1), quantile_cont(spread, 0.9), median(paid), median(floor)
FROM l WHERE known_since > CAST(:day AS DATE) - 190
ORDER BY latest, quarter
