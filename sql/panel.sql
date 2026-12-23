-- Every listed company at every month end up to the clock: the accounts public on that day, the price that day,
-- and the price change over the month that followed. SCREEN replays a rule over this.
WITH mo AS (
    SELECT cik, known_since AS day, CAST(year(known_since) * 12 + month(known_since) - 1 AS INTEGER) AS month, paid, factor, paid * factor AS whole
    FROM months(:day)
), px AS (
    SELECT a.*, b.whole / a.whole - 1 AS next, a.whole / c.whole - 1 AS ret
    FROM mo a LEFT JOIN mo b ON b.cik = a.cik AND b.month = a.month + 1
              LEFT JOIN mo c ON c.cik = a.cik AND c.month = a.month - 12
), m AS (
    SELECT * FROM metrics(:day) QUALIFY row_number() OVER (PARTITION BY cik, known_since ORDER BY as_of DESC) = 1
), j AS (
    SELECT px.cik, px.month, px.next, px.ret, px.paid, m.* EXCLUDE (cik),
           px.paid * m.shares * px.factor / m.shares_factor AS cap, m.cfo - coalesce(m.capex, 0) AS fcf
    FROM px ASOF JOIN m ON px.cik = m.cik AND px.day >= m.known_since
    WHERE m.known_since > px.day - 500 AND m.as_of > px.day - 500
)
SELECT cik, month, CAST(next AS FLOAT) AS next, CAST(cap AS FLOAT) AS cap, CAST(cap + debt - cash AS FLOAT) AS ev, CAST(paid AS FLOAT) AS price, CAST(ret AS FLOAT) AS ret,
       revenue, net, ebit, CAST(ebitda AS FLOAT) AS ebitda, CAST(fcf AS FLOAT) AS fcf, cash, debt, equity, assets,
       CAST(CASE WHEN revenue_prior > 0 THEN revenue / revenue_prior - 1 END AS FLOAT) AS growth,
       CAST(CASE WHEN revenue > 0 THEN gross / revenue END AS FLOAT) AS gross_margin,
       CAST(CASE WHEN revenue > 0 THEN ebit / revenue END AS FLOAT) AS margin,
       CAST(CASE WHEN revenue > 0 THEN net / revenue END AS FLOAT) AS net_margin,
       CAST(CASE WHEN revenue > 0 THEN rd / revenue END AS FLOAT) AS rd,
       CAST(CASE WHEN net > 0 THEN cap / net END AS FLOAT) AS pe,
       CAST(CASE WHEN revenue > 0 THEN cap / revenue END AS FLOAT) AS ps,
       CAST(CASE WHEN equity > 0 THEN cap / equity END AS FLOAT) AS pb,
       CAST(CASE WHEN ebitda > 0 THEN (cap + debt - cash) / ebitda END AS FLOAT) AS ev_ebitda,
       CAST(CASE WHEN ebit > 0 THEN (cap + debt - cash) / ebit END AS FLOAT) AS ev_ebit,
       CAST(CASE WHEN cap > 0 THEN fcf / cap END AS FLOAT) AS fcf_yield,
       CAST(CASE WHEN cap > 0 THEN (coalesce(dividends, 0) + coalesce(buyback, 0)) / cap END AS FLOAT) AS payout,
       CAST(CASE WHEN equity > 0 THEN net / equity END AS FLOAT) AS roe,
       leverage, cover, current
FROM (SELECT *, CAST(CASE WHEN ebitda > 0 THEN (debt - cash) / ebitda END AS FLOAT) AS leverage,
             CAST(CASE WHEN interest > 0 THEN ebit / interest END AS FLOAT) AS cover,
             CAST(CASE WHEN current_liabs > 0 THEN current_assets / current_liabs END AS FLOAT) AS current FROM j)
WHERE cap > 0 ORDER BY month, cik
