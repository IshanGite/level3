-- Every private lending fund's latest public balance sheet, at most 200 days old. A fund whose loan list could not be
-- matched to its assets is here too, with kept = false, so the screen can say who is missing.
SELECT cik, name, as_of, known_since, accession, form, assets, liabs, debt, debt_from, published, named, borrowers, kept
FROM lenders(:day)
WHERE as_of >= CAST(:day AS DATE) - 200
QUALIFY row_number() OVER (PARTITION BY cik ORDER BY as_of DESC, known_since DESC, accession) = 1
ORDER BY assets DESC NULLS LAST, cik
