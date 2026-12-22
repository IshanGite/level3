-- TAPE: every claim public by :day, newest filing first. :kind is 'all', 'bank', 'loan' or 'share'.
SELECT known_since, kind, asset_name, holder_name, measure, detail, value, weight, as_of,
       form, accession, cik, asset, holder
FROM visible(:day)
WHERE :kind = 'all' OR kind = :kind
ORDER BY known_since DESC, kind, asset, holder, measure, as_of DESC, accession, detail, value;
