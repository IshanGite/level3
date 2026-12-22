-- One bank, quarter by quarter, as known on :day: held-to-maturity loss against equity.
-- Each figure is the version public by :day; a quarter appears once its filing is out.
WITH latest AS (
    SELECT measure, as_of, value, known_since, accession
    FROM visible(:day) WHERE asset = :asset
    QUALIFY row_number() OVER (PARTITION BY measure, as_of ORDER BY known_since DESC, accession DESC, value) = 1
)
SELECT as_of,
       max(value) FILTER (measure = 'htm_loss') AS loss,
       coalesce(max(value) FILTER (measure = 'equity'), max(value) FILTER (measure = 'equity_nci')) AS equity,
       max(value) FILTER (measure = 'assets')   AS assets,
       max(value) FILTER (measure = 'deposits') AS deposits,
       max(value) FILTER (measure = 'htm_cost') AS cost,
       max(known_since) FILTER (measure IN ('htm_loss', 'equity', 'equity_nci')) AS known_since,
       max(accession) FILTER (measure = 'htm_loss') AS accession,
       loss / equity AS loss_to_equity
FROM latest
GROUP BY as_of
HAVING loss IS NOT NULL
ORDER BY as_of;
