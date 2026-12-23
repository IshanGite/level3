-- One listed company through time: each close with the accounts that were public that day beside it.
-- The newest price stands for today, so it meets the newest accounts, including any filed since that price.
-- Market value uses the price and share count as they stood, so a later split or filing cannot move it.
SELECT c.known_since AS day, c.close, c.paid, c.factor,
       c.paid * m.shares * c.factor / m.shares_factor AS cap,
       m.as_of, m.known_since AS filed, m.revenue, m.net, m.ebitda, m.cfo - coalesce(m.capex, 0) AS fcf,
       m.debt - m.cash AS net_debt, m.debt, m.dividends
FROM (
    SELECT *, CASE WHEN known_since = max(known_since) OVER () AND known_since > CAST(:day AS DATE) - 100
                   THEN CAST(:day AS DATE) ELSE known_since END AS upto
    FROM closes(:day) WHERE cik = :cik
) c
ASOF LEFT JOIN metrics(:day) m ON c.cik = m.cik AND c.upto >= m.known_since
ORDER BY day
