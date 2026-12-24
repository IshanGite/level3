-- How much each of the 28 shared forces moves in a day and how they move together, as known on the day's evening.
SELECT known_since, pace, jumps, vol, corr FROM factors(:day) ORDER BY known_since DESC LIMIT 1
