-- REPLAY, the answer: the same figure for the same assets, as known on the later :day.
-- A bank is scored on its deposits, a loan on its mark. An asset whose figure did not move to a
-- newer period by :day has left the books and is not scored.
WITH want AS (SELECT unnest(string_split(:assets, ',')) AS asset),
bank AS (
    SELECT asset, as_of, value, known_since, accession, cik
    FROM visible(:day)
    WHERE kind = 'bank' AND :kind = 'bank' AND measure = 'deposits' AND asset IN (SELECT asset FROM want)
    QUALIFY row_number() OVER (PARTITION BY asset ORDER BY as_of DESC, known_since DESC, accession DESC, value) = 1
), pooled AS (
    SELECT asset, holder, as_of, known_since, accession, cik,
           sum(value * weight) / sum(weight) AS value
    FROM visible(:day)
    WHERE kind = 'loan' AND :kind = 'loan' AND measure = 'price' AND weight > 0 AND asset IN (SELECT asset FROM want)
    GROUP BY ALL
), last AS (
    SELECT * FROM pooled
    QUALIFY row_number() OVER (PARTITION BY asset, holder ORDER BY as_of DESC, known_since DESC, accession DESC) = 1
), fresh AS (
    SELECT * FROM last
    QUALIFY as_of >= max(as_of) OVER (PARTITION BY asset) - INTERVAL 45 DAY
), loan AS (
    SELECT asset, max(as_of) AS as_of, median(value) AS value, max(known_since) AS known_since,
           arg_max(accession, (known_since, accession)) AS accession,
           arg_max(cik, (known_since, accession)) AS cik
    FROM fresh GROUP BY asset
)
SELECT * FROM bank UNION ALL SELECT * FROM loan
ORDER BY asset;
