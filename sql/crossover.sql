-- What each fund said its private stake was worth per public share, at every filing before the company listed,
-- beside the first market close and the latest month-end one (in the shares of the listing day).
-- A row is known only once the fund has filed again after the listing: that filing shows how many shares the stake became.
WITH p AS (
    SELECT cik, max(known_since) AS last_day, arg_max(paid * factor, known_since) AS last FROM months(:day) GROUP BY cik
)
SELECT x.asset, x.cik, x.listed, x.holder, x.holder_name, x.as_of, x.filed, x.entry, x.value, x.shares, x.after, x.known_since,
       x.accession, x.accession_after, x.open, p.last / x.open_factor AS last, p.last_day
FROM crossed(:day) x LEFT JOIN p USING (cik)
WHERE :asset = '' OR x.asset = :asset
ORDER BY x.listed, x.asset, x.holder, x.as_of
