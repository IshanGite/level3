-- GAP: where do holders disagree most? A place to ask questions, not a trading signal:
-- Trapdoor found that lender disagreement added nothing reliable once the loan's own price was known.
WITH pooled AS (              -- every class in each holder's newest claim per asset and share class (a Series E and a Series A are different things)
    SELECT kind, asset, class, asset_name, holder, holder_name, as_of, known_since, accession,
           sum(value * weight) / sum(weight) AS value
    FROM visible(:day)
    WHERE measure = 'price' AND kind = :kind AND weight > 0
      AND (kind <> 'share' OR class <> '')   -- no class named, no fair comparison
    GROUP BY ALL
), last AS (
    SELECT * FROM pooled
    QUALIFY dense_rank() OVER (PARTITION BY asset, holder ORDER BY as_of DESC, known_since DESC, accession DESC) = 1
), fresh AS (               -- compare only claims from the asset's newest quarter
    SELECT * FROM last
    QUALIFY as_of >= max(as_of) OVER (PARTITION BY asset, class) - INTERVAL 45 DAY
)
SELECT kind, asset, class, any_value(asset_name) AS asset_name, count(*) AS holders,
       min(value) AS low, median(value) AS mid, max(value) AS high,
       (max(value) - min(value)) / median(value) AS spread,
       arg_min(holder_name, (value, holder_name)) AS low_holder, arg_max(holder_name, (value, holder_name)) AS high_holder,
       max(as_of) AS as_of, max(known_since) AS known_since
FROM fresh
WHERE (:day::DATE - as_of) <= 200
GROUP BY kind, asset, class
HAVING count(*) >= :min_holders AND max(value) / min(value) < 5   -- above 5x is almost always units or share-class noise
ORDER BY spread DESC, asset, class
LIMIT :limit;
