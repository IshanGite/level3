-- The clock. Every screen reads claims only through visible(day), so no screen can show a
-- figure before the day it was filed. tests/test_clock.py proves this for every screen.
CREATE OR REPLACE MACRO visible(day) AS TABLE
    SELECT * FROM claims WHERE known_since <= day;
