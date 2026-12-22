-- BANK: whose held-to-maturity bond losses are large against their equity?
-- One row per bank: its newest quarter with both figures public by :day.
WITH latest AS (            -- newest public version of each figure
    SELECT asset, asset_name, cik, measure, as_of, value, known_since, accession
    FROM visible(:day) WHERE kind = 'bank'
    QUALIFY row_number() OVER (PARTITION BY asset, measure, as_of
                               ORDER BY known_since DESC, accession DESC, value) = 1
), wide AS (
    SELECT asset, any_value(asset_name) AS asset_name, any_value(cik) AS cik, as_of,
           max(value) FILTER (measure = 'htm_loss') AS loss,
           coalesce(max(value) FILTER (measure = 'equity'), max(value) FILTER (measure = 'equity_nci')) AS equity,
           max(value) FILTER (measure = 'assets')   AS assets,
           max(value) FILTER (measure = 'deposits') AS deposits,
           max(value) FILTER (measure = 'htm_cost') AS cost,
           max(value) FILTER (measure = 'htm_fair') AS fair,
           max(known_since) FILTER (measure IN ('htm_loss', 'equity', 'equity_nci')) AS known_since,
           arg_max(accession, known_since) FILTER (measure = 'htm_loss') AS accession
    FROM latest GROUP BY asset, as_of
), newest AS (
    SELECT * FROM wide WHERE loss IS NOT NULL AND equity > 0 AND deposits > 0  -- deposit-takers only
    QUALIFY row_number() OVER (PARTITION BY asset ORDER BY as_of DESC) = 1
)
SELECT asset, asset_name, cik, as_of, known_since, accession,
       loss, equity, assets, deposits, cost, fair,
       loss / equity              AS loss_to_equity,
       (:day::DATE - as_of)       AS age_days
FROM newest
WHERE (:day::DATE - as_of) <= :max_age_days
  AND coalesce(assets, 0) >= :min_assets
ORDER BY loss_to_equity DESC, asset;
