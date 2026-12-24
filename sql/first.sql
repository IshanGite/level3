-- FIRST: when one lender marks a shared loan below 90 and every other lender still has it at 90 or more,
-- do the others follow? Counts the false alarms as well as the good calls. One row per lender per loan.
-- cut: the first quarter that lender was below 90. known: the day the public could see it.
-- seen_before: that lender had filed a value of 90 or more first, so the cut is a real change of mind,
-- not just the first time the lender appears in the data.
WITH v AS (
    SELECT asset, holder, as_of, min(known_since) AS known,
           arg_min(accession, (known_since, accession)) AS accession, arg_min(cik, (known_since, accession)) AS cik,
           sum(value * weight) / sum(weight) AS price, sum(weight) AS face
    FROM visible(:day)
    WHERE kind = 'loan' AND measure = 'price' AND weight > 0
    GROUP BY asset, holder, as_of
), names AS (
    SELECT asset, min(asset_name) AS asset_name FROM visible(:day) WHERE kind = 'loan' GROUP BY asset
), people AS (
    SELECT holder, min(holder_name) AS holder_name FROM visible(:day) WHERE kind = 'loan' GROUP BY holder
), each AS (
    SELECT asset, holder, min(as_of) AS started, max(as_of) AS last_seen,
           min(as_of) FILTER (price < 90) AS cut,
           arg_min(known, as_of) FILTER (price < 90) AS known,
           arg_min(accession, as_of) FILTER (price < 90) AS accession, arg_min(cik, as_of) FILTER (price < 90) AS cik,
           arg_min(price, as_of) FILTER (price < 90) AS cut_price,
           arg_max(price, as_of) AS last_price, arg_max(face, as_of) AS face,
           string_agg(as_of::VARCHAR || ':' || round(price, 2)::VARCHAR, ' ' ORDER BY as_of) AS path   -- every value it filed, for the drawing
    FROM v GROUP BY asset, holder
), shared AS (
    SELECT asset, min(cut) AS first_cut FROM each GROUP BY asset HAVING count(*) >= 2 AND min(cut) IS NOT NULL
), at_cut AS (   -- who else was quoting it that same quarter, and who had also cut
    SELECT s.asset, s.first_cut, count(*) AS lenders, count(*) FILTER (v.price < 90) AS cutters
    FROM shared s JOIN v ON v.asset = s.asset AND v.as_of = s.first_cut
    GROUP BY s.asset, s.first_cut
)
SELECT e.asset, n.asset_name, e.holder, p.holder_name, e.started, e.last_seen, e.cut, e.known, e.accession, e.cik, e.cut_price,
       e.last_price, e.face, e.path, a.first_cut, a.lenders, a.cutters, coalesce(e.started < e.cut, false) AS seen_before,
       CASE WHEN a.lenders < 2 THEN 'one quote'                -- nobody else valued it that quarter
            WHEN a.cutters > 1 THEN 'together'                 -- two or more cut in the same quarter
            WHEN NOT bool_or(coalesce(e.started < e.cut, false) AND e.cut = a.first_cut) OVER (PARTITION BY e.asset) THEN 'already low'
            WHEN bool_or(coalesce(e.started < e.cut, false) AND e.cut > a.first_cut) OVER (PARTITION BY e.asset) THEN 'followed'
            WHEN bool_or(e.cut IS DISTINCT FROM a.first_cut AND e.last_seen > a.first_cut) OVER (PARTITION BY e.asset) THEN 'alone'
            ELSE 'too early' END AS outcome                    -- the others have not filed since
FROM each e JOIN at_cut a USING (asset) JOIN names n USING (asset) JOIN people p USING (holder)
ORDER BY a.first_cut DESC, e.asset, e.cut NULLS LAST, e.known, e.holder;
