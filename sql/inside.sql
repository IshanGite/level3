-- Shares directors and executives bought or sold on the open market (Form 4 codes P and S).
SELECT as_of AS traded, known_since AS filed, holder, role, side, shares, value, value / nullif(shares, 0) AS price, accession, filer
FROM owners(:day)
WHERE cik = :cik AND side IN ('P', 'S')
ORDER BY filed DESC, traded DESC, holder, shares DESC
