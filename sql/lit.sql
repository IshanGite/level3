-- One manager's newest list public on the day, valued at the prices the filings imply: which stars to light up.
WITH newest AS (
    SELECT as_of, known_since FROM books(:day) WHERE manager = :manager GROUP BY ALL ORDER BY as_of DESC, known_since DESC LIMIT 1
)
SELECT b.cik, b.as_of, b.known_since, b.shares * q.px AS value
FROM books(:day) b JOIN newest USING (as_of, known_since) LEFT JOIN quarters(:day) q ON q.cik = b.cik AND q.known_since = b.as_of
WHERE b.manager = :manager ORDER BY value DESC NULLS LAST, b.cik
