-- What each of those funds holds, by borrower, in the same filing as its balance sheet.
WITH latest AS (
    SELECT cik, as_of, known_since, kept FROM lenders(:day)
    WHERE as_of >= CAST(:day AS DATE) - 200
    QUALIFY row_number() OVER (PARTITION BY cik ORDER BY as_of DESC, known_since DESC, accession) = 1
)
SELECT p.cik, p.borrower, p.value
FROM latest l JOIN positions(:day) p USING (cik, as_of, known_since)
WHERE l.kept
ORDER BY p.cik, p.borrower
