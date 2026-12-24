-- The books that have most in common with one manager's, in the newest quarter with any.
WITH mine AS (SELECT * FROM alikes(:day) WHERE manager = :manager), named AS (
    SELECT manager, holder, value, vol, beta FROM managers(:day) QUALIFY row_number() OVER (PARTITION BY manager ORDER BY as_of DESC, known_since DESC) = 1)
SELECT mine.other, named.holder, named.value, named.vol, named.beta, mine.as_of, mine.overlap FROM mine JOIN named ON named.manager = mine.other
WHERE mine.as_of = (SELECT max(as_of) FROM mine) ORDER BY overlap DESC, other
