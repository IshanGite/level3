-- Every reported line: the latest version public on the day, the first version, and whether they differ.
SELECT line, span, as_of,
       arg_max(value, known_since) AS value, max(known_since) AS filed, arg_max(accession, known_since) AS accession, arg_max(form, known_since) AS form,
       arg_min(value, known_since) AS first_value, min(known_since) AS first_filed, arg_min(accession, known_since) AS first_accession,
       count(*) AS versions
FROM facts(:day)
WHERE cik = :cik
GROUP BY line, span, as_of
ORDER BY line, span, as_of
