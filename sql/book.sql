-- BOOK: an order book built from opinions. Each filed value is treated like an order: it appears the
-- day it became public and rests until the same holder files a newer period, or passes 200 days old.
WITH lots AS (
    SELECT kind, holder, holder_name, CASE WHEN kind = 'share' THEN detail ELSE '' END AS line, class, as_of,
           known_since, accession, cik, form, sum(value * weight) / sum(weight) AS value, sum(weight) AS weight
    FROM visible(:day)
    WHERE asset = :asset AND measure = 'price' AND weight > 0
    GROUP BY ALL
), filings AS (               -- one row per holder and period, with the day the next period became public
    SELECT holder, as_of, lead(first_known) OVER (PARTITION BY holder ORDER BY as_of) AS next_known
    FROM (SELECT holder, as_of, min(known_since) AS first_known FROM lots GROUP BY ALL)
), newest AS (                -- a corrected filing replaces the one it corrects
    SELECT * FROM lots
    QUALIFY rank() OVER (PARTITION BY holder, as_of ORDER BY known_since DESC, accession DESC) = 1
)
SELECT n.holder, n.holder_name, n.line, n.class, n.value, n.weight,
       n.weight * n.value / CASE WHEN n.kind = 'loan' THEN 100 ELSE 1 END AS dollars,
       n.as_of, n.known_since, least(coalesce(f.next_known, DATE '9999-01-01'), n.as_of + 201)::DATE AS rests_until,
       n.accession, n.cik, n.form
FROM newest n JOIN filings f USING (holder, as_of)
ORDER BY n.known_since, n.holder, n.line, n.class, n.as_of, n.value;
