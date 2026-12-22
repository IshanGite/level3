-- The tape along the bottom: how far the typical holder has just moved its value of each widely held
-- asset, against that same holder's previous period. Widely held: five or more holders.
WITH moves AS (
    SELECT kind, asset, asset_name, holder, value, as_of, known_since,
           value / lag(value) OVER (PARTITION BY asset, holder, CASE WHEN kind = 'share' THEN detail END
                                    ORDER BY as_of, known_since, accession, value) - 1 AS change
    FROM visible(:day) WHERE measure = 'price' AND weight > 0 AND value > 0
), recent AS (
    SELECT * FROM moves
    WHERE change BETWEEN -0.75 AND 3                       -- beyond that it is nearly always a share split
    QUALIFY as_of >= max(as_of) OVER (PARTITION BY asset) - INTERVAL 45 DAY
)
SELECT kind, asset, min(asset_name) AS asset_name, median(value) AS value, median(change) AS change,
       count(DISTINCT holder) AS holders, max(known_since) AS known_since
FROM recent
WHERE known_since >= :day::DATE - 200
GROUP BY kind, asset
HAVING count(DISTINCT holder) >= 5
ORDER BY abs(median(change)) DESC, asset LIMIT :limit;
