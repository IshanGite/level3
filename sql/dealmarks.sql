-- DEAL: each fund's newest public price for every class of this company's shares. Filers name
-- classes differently, so asset names that extend the company's key are included.
SELECT asset, holder, holder_name, detail, value, weight, as_of, known_since, accession, cik, form
FROM visible(:day)
WHERE kind = 'share' AND measure = 'price' AND (asset = :asset OR starts_with(asset, :asset || ' '))
QUALIFY row_number() OVER (
    PARTITION BY holder, asset, detail
    ORDER BY as_of DESC, known_since DESC, accession DESC) = 1
ORDER BY as_of DESC, holder_name, asset, detail;
