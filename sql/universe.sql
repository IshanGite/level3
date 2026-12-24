-- Every listed company on one day: latest accounts then public, latest price, and the ratios built from both.
-- SCREEN, PEERS and the market map all read this one table.
WITH m AS (
    SELECT * FROM metrics(:day) WHERE known_since > CAST(:day AS DATE) - 500 AND as_of > CAST(:day AS DATE) - 500
    QUALIFY row_number() OVER (PARTITION BY cik ORDER BY known_since DESC, as_of DESC) = 1
), p AS (
    SELECT cik, any_value(priced) AS priced, arg_max(paid, known_since) AS paid, arg_max(factor, known_since) AS factor,
           arg_max(paid * factor, known_since) FILTER (WHERE known_since <= priced - 350 AND known_since > priced - 425) AS year_ago
    FROM (SELECT *, max(known_since) OVER (PARTITION BY cik) AS priced FROM months(:day) WHERE known_since > CAST(:day AS DATE) - 525) GROUP BY cik
), j AS (
    SELECT m.*, p.priced, p.paid AS price, p.paid * p.factor / p.year_ago - 1 AS ret,
           p.paid * m.shares * p.factor / m.shares_factor AS cap,
           m.cfo - coalesce(m.capex, 0) AS fcf
    FROM m JOIN p USING (cik) WHERE p.priced > CAST(:day AS DATE) - 100
)
SELECT cik, as_of, known_since AS filed, priced, price, cap, cap + debt - cash AS ev, ret,
       revenue, revenue_prior, net, ebit, ebitda, fcf, cash, debt, equity, assets, shares, tax, pretax, da, capex,
       CASE WHEN revenue_prior > 0 THEN revenue / revenue_prior - 1 END AS growth,
       CASE WHEN revenue > 0 THEN gross / revenue END AS gross_margin,
       CASE WHEN revenue > 0 THEN ebit / revenue END AS margin,
       CASE WHEN revenue > 0 THEN net / revenue END AS net_margin,
       CASE WHEN revenue > 0 THEN rd / revenue END AS rd,
       CASE WHEN net > 0 THEN cap / net END AS pe,
       CASE WHEN revenue > 0 THEN cap / revenue END AS ps,
       CASE WHEN equity > 0 THEN cap / equity END AS pb,
       CASE WHEN ebitda > 0 THEN (cap + debt - cash) / ebitda END AS ev_ebitda,
       CASE WHEN ebit > 0 THEN (cap + debt - cash) / ebit END AS ev_ebit,
       CASE WHEN cap > 0 THEN fcf / cap END AS fcf_yield,
       CASE WHEN cap > 0 THEN (coalesce(dividends, 0) + coalesce(buyback, 0)) / cap END AS payout,
       CASE WHEN equity > 0 THEN net / equity END AS roe,
       CASE WHEN ebitda > 0 THEN (debt - cash) / ebitda END AS leverage,
       CASE WHEN interest > 0 THEN ebit / interest END AS cover,
       CASE WHEN current_liabs > 0 THEN current_assets / current_liabs END AS current
FROM j
ORDER BY cap DESC NULLS LAST, cik
