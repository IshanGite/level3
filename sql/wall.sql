-- WALL LOAN: every lender's value for every private loan, so the whole market fits on one screen.
-- Loans need two lenders at some point: one lender alone is not a market view.
SELECT asset, first_value(asset_name) OVER (PARTITION BY asset ORDER BY known_since, asset_name) AS asset_name,
       holder, as_of, known_since, value, weight
FROM visible(:day)
WHERE kind = 'loan' AND measure = 'price' AND weight > 0
  AND asset IN (SELECT asset FROM visible(:day) WHERE kind = 'loan' GROUP BY asset HAVING count(DISTINCT holder) >= 2)
ORDER BY asset, known_since, holder, as_of, value;
