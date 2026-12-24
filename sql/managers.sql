-- Every manager's newest filing. Filings more than 200 days old are left out: the manager has stopped, or shrunk below the size kept here.
SELECT * FROM managers(:day) WHERE as_of >= CAST(:day AS DATE) - 200
QUALIFY row_number() OVER (PARTITION BY manager ORDER BY as_of DESC, known_since DESC) = 1
ORDER BY value DESC, manager
