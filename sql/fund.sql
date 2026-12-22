-- FUND: what does this holder say each of its assets is worth, against everyone else's newest
-- claim on the same thing (for shares, the same class) for the same quarter? Positive = this holder values higher than the others.
WITH pooled AS (
    SELECT kind, asset, class, asset_name, holder, holder_name, as_of, known_since, accession, cik,
           sum(value * weight) / sum(weight) AS value, sum(weight) AS weight
    FROM visible(:day)
    WHERE measure = 'price' AND weight > 0
    GROUP BY ALL
), last AS (
    SELECT * FROM pooled
    QUALIFY dense_rank() OVER (PARTITION BY asset, holder ORDER BY as_of DESC, known_since DESC, accession DESC) = 1
), mine AS (SELECT * FROM last WHERE holder = :holder)
SELECT m.kind, m.asset, m.class, m.asset_name, m.value, m.weight, m.as_of, m.known_since, m.accession, m.cik,
       median(o.value) AS others_mid, count(o.value) AS others,
       m.value / median(o.value) - 1 AS vs_others
FROM mine m LEFT JOIN last o
  ON o.asset = m.asset AND o.class = m.class AND (m.kind <> 'share' OR m.class <> '') AND o.holder <> m.holder AND abs(o.as_of - m.as_of) <= 45
GROUP BY m.kind, m.asset, m.class, m.asset_name, m.value, m.weight, m.as_of, m.known_since, m.accession, m.cik
ORDER BY others DESC, abs(vs_others) DESC NULLS LAST, m.asset, m.class;
