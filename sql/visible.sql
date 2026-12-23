-- The clock. Every screen reads through the functions below, which hide anything not yet public
-- on the day asked for. tests/test_clock.py proves this for every screen.
CREATE OR REPLACE MACRO visible(day) AS TABLE
    SELECT * FROM claims WHERE known_since <= day;

-- Listed companies. The tables start empty; the browser fills them a slice at a time.
CREATE TABLE IF NOT EXISTS t_close (cik INTEGER, known_since DATE, close FLOAT, factor FLOAT, symbol VARCHAR);
CREATE TABLE IF NOT EXISTS t_fact (cik INTEGER, line VARCHAR, span VARCHAR, as_of DATE, known_since DATE, value DOUBLE, accession VARCHAR, form VARCHAR);
CREATE TABLE IF NOT EXISTS t_owner (cik INTEGER, role VARCHAR, side VARCHAR, holder VARCHAR, as_of DATE, known_since DATE, shares DOUBLE, value DOUBLE, accession VARCHAR, filer INTEGER);
CREATE TABLE IF NOT EXISTS t_metric (cik INTEGER, known_since DATE, as_of DATE, revenue FLOAT, revenue_prior FLOAT, gross FLOAT, rd FLOAT, ebit FLOAT, interest FLOAT, pretax FLOAT,
    tax FLOAT, net FLOAT, cfo FLOAT, capex FLOAT, da FLOAT, sbc FLOAT, buyback FLOAT, dividends FLOAT, ebitda FLOAT, cash FLOAT, debt FLOAT, assets FLOAT, liabs FLOAT, equity FLOAT,
    current_assets FLOAT, current_liabs FLOAT, shares FLOAT, shares_day DATE, shares_factor FLOAT);
CREATE TABLE IF NOT EXISTS t_month (cik INTEGER, known_since DATE, close FLOAT, factor FLOAT);
CREATE TABLE IF NOT EXISTS t_curve (known_since DATE, months DOUBLE, yield DOUBLE);
CREATE TABLE IF NOT EXISTS t_cross (asset VARCHAR, cik INTEGER, listed DATE, holder VARCHAR, holder_name VARCHAR, as_of DATE, filed DATE, value DOUBLE, shares DOUBLE,
    entry DOUBLE, after DATE, known_since DATE, accession VARCHAR, accession_after VARCHAR, open FLOAT, open_factor FLOAT);

-- `factor` is every share split so far multiplied together. Dividing by the latest one known on
-- the day puts old prices in that day's shares, and a split still to come changes nothing.
CREATE OR REPLACE MACRO closes(day) AS TABLE
    SELECT cik, known_since, close AS paid, factor, symbol,
           close * factor / last_value(factor) OVER (PARTITION BY cik ORDER BY known_since ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) AS close
    FROM t_close WHERE known_since <= day;
CREATE OR REPLACE MACRO months(day) AS TABLE
    SELECT cik, known_since, close AS paid, factor FROM t_month WHERE known_since <= day;
CREATE OR REPLACE MACRO facts(day) AS TABLE SELECT * FROM t_fact WHERE known_since <= day;
CREATE OR REPLACE MACRO owners(day) AS TABLE SELECT * FROM t_owner WHERE known_since <= day;
CREATE OR REPLACE MACRO metrics(day) AS TABLE SELECT * FROM t_metric WHERE known_since <= day;
CREATE OR REPLACE MACRO curves(day) AS TABLE SELECT * FROM t_curve WHERE known_since <= day;
CREATE OR REPLACE MACRO crossed(day) AS TABLE SELECT * FROM t_cross WHERE known_since <= day;
