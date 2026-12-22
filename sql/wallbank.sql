-- WALL BANK: hidden bond loss against equity, every large bank, every quarter, dated by when both figures were public.
WITH latest AS (
    SELECT asset, asset_name, measure, as_of, value, known_since
    FROM visible(:day) WHERE kind = 'bank' AND measure IN ('htm_loss', 'equity', 'equity_nci', 'assets')
    QUALIFY row_number() OVER (PARTITION BY asset, measure, as_of ORDER BY known_since DESC, accession DESC, value) = 1
), q AS (
    SELECT asset, min(asset_name) AS asset_name, as_of,
           max(value) FILTER (measure = 'htm_loss') AS loss,
           coalesce(max(value) FILTER (measure = 'equity'), max(value) FILTER (measure = 'equity_nci')) AS equity,
           max(value) FILTER (measure = 'assets') AS assets,
           max(known_since) FILTER (measure IN ('htm_loss', 'equity', 'equity_nci')) AS known_since
    FROM latest GROUP BY asset, as_of
)
SELECT asset, asset_name, as_of, known_since, loss, equity, loss / equity AS value
FROM q
WHERE loss IS NOT NULL AND equity > 0
  AND asset IN (SELECT asset FROM q GROUP BY asset HAVING max(assets) >= :min_assets)
ORDER BY asset, as_of;
