-- REPLAY, the question: five banks or loans exactly as they looked on :day, picked by a fixed
-- shuffle of (:day, :round). Only visible(:day) is read; the answer is scored afterwards by
-- outcome.sql at a later day, which the page asks for only once the ranking is locked.
--   fact  the figure the simple rule ranks by (bank: hidden loss / equity; loan: its mark)
--   base  the figure the outcome is measured against (bank: deposits; loan: its mark)
--   rule  higher = riskier under the simple rule
WITH bank_latest AS (
    SELECT asset, asset_name, cik, measure, as_of, value, known_since, accession
    FROM visible(:day) WHERE kind = 'bank' AND :kind = 'bank'
    QUALIFY row_number() OVER (PARTITION BY asset, measure, as_of
                               ORDER BY known_since DESC, accession DESC, value) = 1
), bank_wide AS (
    SELECT asset, any_value(asset_name) AS asset_name, any_value(cik) AS cik, as_of,
           max(value) FILTER (measure = 'htm_loss') AS loss,
           coalesce(max(value) FILTER (measure = 'equity'), max(value) FILTER (measure = 'equity_nci')) AS equity,
           max(value) FILTER (measure = 'assets')   AS assets,
           max(value) FILTER (measure = 'deposits') AS deposits,
           max(known_since) AS known_since,
           arg_max(accession, (known_since, accession)) FILTER (measure IN ('htm_loss', 'deposits')) AS accession
    FROM bank_latest GROUP BY asset, as_of
), banks AS (
    SELECT 'bank' AS kind, asset, asset_name, as_of, known_since, accession, cik,
           loss / equity AS fact, deposits AS base, assets AS size, NULL::BIGINT AS holders,
           loss / equity AS rule
    FROM bank_wide
    WHERE loss IS NOT NULL AND equity > 0 AND deposits > 0 AND assets >= 10e9
    QUALIFY row_number() OVER (PARTITION BY asset ORDER BY as_of DESC) = 1
), pooled AS (                -- each lender group's newest value per loan
    SELECT asset, asset_name, holder, as_of, known_since, accession, cik,
           sum(value * weight) / sum(weight) AS value, sum(weight) AS weight
    FROM visible(:day)
    WHERE kind = 'loan' AND :kind = 'loan' AND measure = 'price' AND weight > 0
    GROUP BY ALL
), last AS (
    SELECT * FROM pooled
    QUALIFY row_number() OVER (PARTITION BY asset, holder ORDER BY as_of DESC, known_since DESC, accession DESC) = 1
), fresh AS (
    SELECT * FROM last
    QUALIFY as_of >= max(as_of) OVER (PARTITION BY asset) - INTERVAL 45 DAY
), loans AS (
    SELECT 'loan' AS kind, asset, any_value(asset_name) AS asset_name, max(as_of) AS as_of,
           max(known_since) AS known_since,
           arg_max(accession, (known_since, accession)) AS accession,
           arg_max(cik, (known_since, accession)) AS cik,
           median(value) AS fact, median(value) AS base, sum(weight) AS size, count(*) AS holders,
           -median(value) AS rule
    FROM fresh GROUP BY asset
    HAVING median(value) < 97          -- loans already marked below par: the ones with a question
)
SELECT * FROM (
    SELECT * FROM banks UNION ALL SELECT * FROM loans
) AS c
WHERE (:day::DATE - as_of) <= 200
ORDER BY md5(asset || '|' || :day::VARCHAR || '|' || :round::VARCHAR)
LIMIT 5;
