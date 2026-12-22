-- CROSS: each lender group's newest public value for each loan that another group also holds.
WITH last AS (
    SELECT * FROM visible(:day)
    WHERE kind = 'loan' AND measure = 'price' AND weight > 0
    QUALIFY row_number() OVER (PARTITION BY asset, holder ORDER BY as_of DESC, known_since DESC, accession DESC, value) = 1
), fresh AS (                 -- same rule as GAP: compare only claims from the loan's newest quarter
    SELECT * FROM last WHERE (:day::DATE - as_of) <= 200
    QUALIFY as_of >= max(as_of) OVER (PARTITION BY asset) - INTERVAL 45 DAY
)
SELECT asset, asset_name, holder, holder_name, value, weight, as_of, known_since
FROM fresh
QUALIFY count(*) OVER (PARTITION BY asset) >= 2
ORDER BY asset, holder;
