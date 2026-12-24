-- Real cash buyouts of listed companies whose merger papers were out by the day.
SELECT cik, ticker, name, eve, known_since, was, offer, offer / was - 1 AS premium, buyer, equity, debt, form, accession, bill, ebitda, revenue
FROM deals(:day) ORDER BY known_since DESC, cik
