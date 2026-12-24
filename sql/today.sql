-- TODAY: every value a holder has filed for a private share or loan, one row per holding, date and filing.
-- `next` is the date the holder's next public filing should describe, three months on. A price under one cent counts
-- as one cent, so a worthless share marked at $0.0001 and one marked at $0.01 agree.
-- `gone` means the holder has filed again since, without this line. An empty :asset asks for everything.
WITH r AS (
    SELECT kind, asset, class, holder, CASE WHEN kind = 'share' THEN detail ELSE '' END AS title, as_of, known_since,
           CASE WHEN grp ILIKE 'fidelity%' THEN 'fidelity' ELSE lower(array_to_string(string_split(grp, ' ')[1:2], ' ')) END AS firm,
           sum(value * weight) / sum(weight) AS value, sum(weight) AS weight, any_value(asset_name ORDER BY asset_name) AS asset_name,
           any_value(holder_name ORDER BY holder_name) AS holder_name, any_value(cik ORDER BY cik) AS cik, max(accession) AS accession
    FROM visible(:day)
    WHERE measure = 'price' AND weight > 0
    GROUP BY kind, asset, class, holder, title, as_of, known_since, firm
)
SELECT kind, asset, class, title, firm, holder, holder_name, asset_name, as_of, known_since, last_day(as_of + INTERVAL 3 MONTH)::DATE AS next,
       greatest(value, 0.01) AS value, weight, cik, accession,
       max(as_of) OVER (PARTITION BY holder) > as_of AND as_of = max(as_of) OVER (PARTITION BY kind, asset, holder, class, title) AS gone,
       dense_rank() OVER (ORDER BY kind, asset) - 1 AS asset_id,
       dense_rank() OVER (PARTITION BY kind, asset ORDER BY holder, class, title) AS line_id,
       dense_rank() OVER (PARTITION BY kind, asset ORDER BY class) AS class_id,
       dense_rank() OVER (PARTITION BY kind, asset ORDER BY firm) AS firm_id
FROM r QUALIFY :asset = '' OR asset = :asset ORDER BY asset_id, known_since, line_id, as_of;
