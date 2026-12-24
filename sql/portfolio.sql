-- One portfolio, company by company, with what the risk engine needs to know about each. Either a manager's newest filing public
-- on the day (:manager), or a list typed by the reader (:custom, as company:share pairs). Shares are put into today's shares and
-- valued at the last month's close; the closing price the filings imply stands in where there is none.
WITH newest AS (
    SELECT as_of, known_since FROM books(:day) WHERE manager = :manager GROUP BY ALL ORDER BY as_of DESC, known_since DESC LIMIT 1
), before AS (
    SELECT b.as_of, b.known_since FROM books(:day) b, newest n WHERE b.manager = :manager AND b.as_of < n.as_of AND b.as_of > n.as_of - 100 GROUP BY ALL ORDER BY ALL DESC LIMIT 1
), months AS (
    SELECT * FROM months(:day)
), last AS (
    SELECT cik, known_since, paid, factor FROM months QUALIFY row_number() OVER (PARTITION BY cik ORDER BY known_since DESC) = 1
), then_ AS (
    SELECT m.cik, arg_max(m.factor, m.known_since) FILTER (m.known_since <= n.as_of) AS now_factor, arg_max(m.factor, m.known_since) FILTER (m.known_since <= (SELECT as_of FROM before)) AS was_factor
    FROM months m, newest n GROUP BY m.cik
), held AS (
    SELECT cik, max(shares) FILTER (now) AS shares, max(shares) FILTER (NOT now) AS was, NULL::DOUBLE AS typed FROM (
        SELECT b.cik, b.shares, true AS now FROM books(:day) b JOIN newest USING (as_of, known_since) WHERE manager = :manager
        UNION ALL SELECT b.cik, b.shares, false FROM books(:day) b JOIN before USING (as_of, known_since) WHERE manager = :manager) GROUP BY cik
    UNION ALL
    SELECT split_part(x, ':', 1)::INTEGER, NULL, NULL, split_part(x, ':', 2)::DOUBLE FROM unnest(string_split(:custom, ',')) t(x) WHERE x <> ''
), px AS (
    SELECT q.cik, q.px FROM quarters(:day) q JOIN newest n ON q.known_since = n.as_of
), sold AS (
    SELECT cik, shares, factor, as_of FROM volumes(:day) QUALIFY row_number() OVER (PARTITION BY cik ORDER BY as_of DESC, known_since DESC) = 1
), who AS (
    SELECT * FROM traits(:day) WHERE known_since >= CAST(:day AS DATE) - 70 QUALIFY row_number() OVER (PARTITION BY cik ORDER BY known_since DESC) = 1
), sized AS (
    SELECT h.cik, h.typed, (SELECT as_of FROM newest) AS as_of, (SELECT known_since FROM newest) AS known_since,
        CASE WHEN l.known_since >= CAST(:day AS DATE) - 70 THEN l.known_since END AS priced, l.paid, l.factor,
        h.shares * coalesce(l.factor / t.now_factor, 1) AS shares, coalesce(h.was, 0) * coalesce(l.factor / t.was_factor, 1) AS was, h.shares AS filed, p.px
    FROM held h LEFT JOIN last l USING (cik) LEFT JOIN then_ t USING (cik) LEFT JOIN px p USING (cik)
)
SELECT s.cik, s.typed, s.as_of, s.known_since, s.priced, s.shares, s.was, CASE WHEN s.priced IS NOT NULL THEN s.shares * s.paid ELSE s.filed * s.px END AS value, s.filed * s.px AS filed_value,
    coalesce(s.shares, s.typed / s.paid) / (0.2 * v.shares * s.factor / v.factor) AS days, v.as_of AS volume_as_of,
    w.known_since AS trait_day, w.sector, w.cap, w.own, w.s0, w.s1, w.s2, w.s3, w.s4, w.s5, w.s6, w.s7, w.s8, w.s9, w.s10, w.s11
FROM sized s LEFT JOIN sold v USING (cik) LEFT JOIN who w USING (cik)
ORDER BY value DESC NULLS LAST, s.cik
