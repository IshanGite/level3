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
CREATE TABLE IF NOT EXISTS t_lender (cik INTEGER, accession VARCHAR, as_of DATE, name VARCHAR, known_since DATE, form VARCHAR, named DOUBLE, borrowers INTEGER, assets DOUBLE,
    liabs DOUBLE, debt DOUBLE, debt_from VARCHAR, published DOUBLE, share DOUBLE, kept BOOLEAN);
CREATE TABLE IF NOT EXISTS t_position (cik INTEGER, as_of DATE, known_since DATE, borrower VARCHAR, value DOUBLE);
CREATE TABLE IF NOT EXISTS t_book (manager INTEGER, as_of DATE, known_since DATE, cik INTEGER, shares BIGINT);
CREATE TABLE IF NOT EXISTS t_quarter (cik INTEGER, known_since DATE, px FLOAT);
CREATE TABLE IF NOT EXISTS t_volume (cik INTEGER, as_of DATE, known_since DATE, shares FLOAT, factor FLOAT);
CREATE TABLE IF NOT EXISTS t_factor (known_since DATE, pace FLOAT, jumps FLOAT, fresh FLOAT[], settled FLOAT[], vol FLOAT[], corr SMALLINT[]);
CREATE TABLE IF NOT EXISTS t_trait (cik INTEGER, known_since DATE, sector TINYINT, cap FLOAT, own FLOAT, s0 TINYINT, s1 TINYINT, s2 TINYINT, s3 TINYINT, s4 TINYINT, s5 TINYINT, s6 TINYINT,
    s7 TINYINT, s8 TINYINT, s9 TINYINT, s10 TINYINT, s11 TINYINT);
CREATE TABLE IF NOT EXISTS t_manager (manager INTEGER, holder VARCHAR, as_of DATE, known_since DATE, accession VARCHAR, value DOUBLE, stated DOUBLE, names INTEGER, largest INTEGER, largest_share FLOAT,
    top10 FLOAT, equal_names FLOAT, covered FLOAT, vol FLOAT, beta FLOAT, own FLOAT, sector TINYINT, sector_share FLOAT, day1 FLOAT, day20 FLOAT, turnover FLOAT, b0 FLOAT, b1 FLOAT, b2 FLOAT, b3 FLOAT,
    b4 FLOAT, b5 FLOAT, b6 FLOAT, b7 FLOAT, b8 FLOAT, b9 FLOAT, b10 FLOAT, b11 FLOAT);
CREATE TABLE IF NOT EXISTS t_alike (manager INTEGER, other INTEGER, as_of DATE, known_since DATE, overlap FLOAT);
CREATE TABLE IF NOT EXISTS t_rule (known_since DATE, name VARCHAR, place SMALLINT, value DOUBLE);
CREATE TABLE IF NOT EXISTS t_loan (known_since DATE, as_of DATE, spread FLOAT, floor FLOAT, paid FLOAT, months SMALLINT);
CREATE TABLE IF NOT EXISTS t_deal (cik INTEGER, ticker VARCHAR, name VARCHAR, eve DATE, known_since DATE, was FLOAT, offer FLOAT, buyer VARCHAR, equity DOUBLE, debt DOUBLE, form VARCHAR, accession VARCHAR,
    bill DOUBLE, ebitda FLOAT, revenue FLOAT);
CREATE TABLE IF NOT EXISTS t_star (id INTEGER, asset VARCHAR, as_of DATE, known_since DATE, x SMALLINT, y SMALLINT, z SMALLINT, value FLOAT, holders SMALLINT, near INTEGER[]);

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
CREATE OR REPLACE MACRO lenders(day) AS TABLE SELECT * FROM t_lender WHERE known_since <= day;
CREATE OR REPLACE MACRO positions(day) AS TABLE SELECT * FROM t_position WHERE known_since <= day;
CREATE OR REPLACE MACRO books(day) AS TABLE SELECT * FROM t_book WHERE known_since <= day;
CREATE OR REPLACE MACRO quarters(day) AS TABLE SELECT * FROM t_quarter WHERE known_since <= day;
CREATE OR REPLACE MACRO volumes(day) AS TABLE SELECT * FROM t_volume WHERE known_since <= day;
CREATE OR REPLACE MACRO factors(day) AS TABLE SELECT * FROM t_factor WHERE known_since <= day;
CREATE OR REPLACE MACRO traits(day) AS TABLE SELECT * FROM t_trait WHERE known_since <= day;
CREATE OR REPLACE MACRO managers(day) AS TABLE SELECT * FROM t_manager WHERE known_since <= day;
CREATE OR REPLACE MACRO alikes(day) AS TABLE SELECT * FROM t_alike WHERE known_since <= day;
CREATE OR REPLACE MACRO rules(day) AS TABLE SELECT * FROM t_rule WHERE known_since <= day;
CREATE OR REPLACE MACRO loans(day) AS TABLE SELECT * FROM t_loan WHERE known_since <= day;
CREATE OR REPLACE MACRO deals(day) AS TABLE SELECT * FROM t_deal WHERE known_since <= day;
CREATE OR REPLACE MACRO stars(day) AS TABLE SELECT * FROM t_star WHERE known_since <= day;
