-- The 25 largest managers on their latest full quarter of 13F filings (due 45 days after quarter end), beside the quarter before.
WITH h AS (
    SELECT * FROM owners(:day) WHERE cik = :cik AND side = 'H' AND as_of + 45 <= CAST(:day AS DATE)
), v AS (
    SELECT * FROM h QUALIFY row_number() OVER (PARTITION BY holder, filer, as_of ORDER BY known_since DESC, accession DESC) = 1
), q AS (
    SELECT max(as_of) AS now, max(as_of) FILTER (WHERE as_of < (SELECT max(as_of) FROM v)) AS before FROM v
)
SELECT a.holder, a.filer, a.as_of, a.known_since AS filed, a.shares, a.value, b.shares AS before, b.as_of AS before_as_of, a.accession
FROM v a JOIN q ON a.as_of = q.now LEFT JOIN v b ON b.as_of = q.before AND b.filer = a.filer AND b.holder = a.holder
ORDER BY a.shares DESC, a.holder
