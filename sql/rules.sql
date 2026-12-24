-- The numbers the buyout engine had learned by the last quarter end before the day, from nothing later than that.
SELECT known_since, name, place, value FROM rules(:day)
QUALIFY known_since = max(known_since) OVER ()
ORDER BY name, place
