-- What the buyout engine needs to know about each company: the bid before the news, and the accounts then public.
-- The same rows, column for column, that pipeline/buyout_inputs.py gave the engine to learn from. Money lenders and
-- property companies are left out by the screen: for them debt is raw material.
WITH m AS (
    SELECT * FROM metrics(:day) WHERE known_since > CAST(:day AS DATE) - 500 AND as_of > CAST(:day AS DATE) - 500
    QUALIFY row_number() OVER (PARTITION BY cik ORDER BY known_since DESC, as_of DESC) = 1
), p AS (
    SELECT cik, max(known_since) AS priced, arg_max(paid, known_since) AS paid, arg_max(factor, known_since) AS factor
    FROM months(:day) WHERE known_since > CAST(:day AS DATE) - 100 GROUP BY cik
), j AS (
    SELECT m.*, p.priced, p.paid AS price, p.paid * m.shares * p.factor / m.shares_factor AS cap FROM m JOIN p USING (cik)
)
SELECT cik, as_of, known_since AS filed, priced, price, cap, debt, cash, revenue, ebitda, sbc,
       ln((cap + debt - cash) / revenue) AS s,
       least(greatest(ebitda / revenue, -1), 0.9) AS m,
       least(greatest(ln(revenue / revenue_prior), -1), 1) AS g,
       least(coalesce(sbc, 0) / revenue, 0.5) AS b,
       least(greatest(coalesce(capex, 0) / revenue, 0), 0.5) AS x,
       least(greatest(coalesce(da, 0) / revenue, 0), 0.5) AS da,
       least(greatest(coalesce((current_assets - cash - current_liabs) / revenue, 0), -0.3), 0.3) AS w,
       ln(revenue) AS r,
       CASE WHEN pretax > 0 AND tax BETWEEN 0.1 * pretax AND 0.35 * pretax THEN tax / pretax ELSE 0.25 END AS tax
FROM j WHERE revenue > 5e7 AND revenue_prior > 2e7 AND cap + debt - cash > 5e7 AND ebitda IS NOT NULL
ORDER BY cik
