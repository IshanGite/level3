-- MARK: who holds this asset, and what does each say it is worth?
-- Newest public claim per holder (and per share class, for private shares).
SELECT holder, holder_name, grp, detail, value, weight, as_of, known_since, accession, cik, form,
       (:day::DATE - as_of) AS age_days
FROM visible(:day)
WHERE asset = :asset AND measure = 'price'
QUALIFY row_number() OVER (
    PARTITION BY holder, CASE WHEN kind = 'share' THEN detail END
    ORDER BY as_of DESC, known_since DESC, accession DESC) = 1
ORDER BY value DESC, holder, detail;
