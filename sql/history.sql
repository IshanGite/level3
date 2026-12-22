-- The path of every holder's value for one asset, as known on :day.
-- If a figure was later revised, only the version public by :day appears.
SELECT holder, holder_name, CASE WHEN kind = 'share' THEN detail END AS class, as_of,
       value, known_since, accession
FROM visible(:day)
WHERE asset = :asset AND measure = 'price'
QUALIFY row_number() OVER (
    PARTITION BY holder, CASE WHEN kind = 'share' THEN detail END, as_of
    ORDER BY known_since DESC, accession DESC, detail, value) = 1
ORDER BY holder, class, as_of;
