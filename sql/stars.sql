-- The newest map public on the day: where each company and private asset sits, how much of it the holders reported, how many they were
-- now and a year earlier, its share price over the past year, and the six whose holders are most like its own.
WITH q AS (
    SELECT max(as_of) AS as_of FROM stars(:day)
), now AS (
    SELECT s.* FROM stars(:day) s JOIN q USING (as_of)
), before AS (
    SELECT s.id, s.holders FROM stars(:day) s, q WHERE s.as_of = last_day(q.as_of - INTERVAL 1 YEAR)
), px AS (
    SELECT cik, any_value(priced) AS priced, arg_max(paid * factor, known_since) AS last,
           arg_max(paid * factor, known_since) FILTER (WHERE known_since <= priced - 350 AND known_since > priced - 425) AS year_ago
    FROM (SELECT *, max(known_since) OVER (PARTITION BY cik) AS priced FROM months(:day) WHERE known_since > CAST(:day AS DATE) - 525) GROUP BY cik
)
SELECT now.id, now.asset, now.as_of, now.known_since, now.x, now.y, now.z, now.value, now.holders, before.holders AS was,
       CASE WHEN px.priced > CAST(:day AS DATE) - 100 THEN px.last / px.year_ago - 1 END AS ret,
       near[1] AS n0, near[2] AS n1, near[3] AS n2, near[4] AS n3, near[5] AS n4, near[6] AS n5
FROM now LEFT JOIN before USING (id) LEFT JOIN px ON px.cik = TRY_CAST(now.asset AS INTEGER)
ORDER BY now.id
