-- What each of the 28 shared forces returned, every day. The engine revises a day for nine more trading days as late prices arrive:
-- the settled figure where the day has one by now, the first estimate where it has not.
SELECT known_since, coalesce(lead(settled, 9) OVER (ORDER BY known_since), fresh) AS f FROM factors(:day) ORDER BY known_since
