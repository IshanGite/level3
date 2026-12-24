// The browser's door, like risk/src/wasm.cpp: doubles in, doubles out. The page writes n numbers at input(n), calls a
// function, and reads as many numbers back from output() as the call returned. The futures themselves are read in place.
#include <memory>

#include "deal.hpp"

#define DOOR(name) __attribute__((export_name(name), visibility("default")))

using namespace buyout;

static std::vector<double> in, out;
static std::unique_ptr<Shocks> luck, still;
static std::unique_ptr<Futures> firm, calm;                               // calm: the same company with no surprises
static Result now;
static Terms deal;

// in[INS], base[YEARS], cap on EBIT[YEARS], floor, cash kept, repaid a year, revolver, cost of selling, rate move, years
static Terms read() {
    Terms d;
    const double* p = in.data();
    for (double& v : d.in) v = *p++;
    for (double& v : d.base) v = *p++;
    for (double& v : d.cap_on_ebit) v = *p++;
    for (double* v : {&d.floor, &d.kept, &d.repay, &d.revolver, &d.sell_cost, &d.rate_move}) *v = *p++;
    d.years = std::clamp(static_cast<int>(*p), 1, YEARS);
    return d;
}
static int give() { return static_cast<int>(out.size()); }

// Where the end value of one future came from, in units of listed value: sales, margin, price level.
static std::array<double, 3> sources(int i) {
    const int h = deal.years;
    const Row& a = firm->row;
    const double sales = static_cast<double>(firm->at(firm->sales, h)[i]) + deal.in[MORE_GROWTH] * h + static_cast<double>(firm->at(firm->economy, h)[i]);
    const double m = std::clamp(static_cast<double>(firm->at(firm->margin, h)[i]) + deal.in[MORE_MARGIN] * std::min(h, 2) / 2.0, -1.0, 0.9);
    const double margin = firm->beta[0] * (std::max(m, 0.0) - std::max(a.m, 0.0)) + firm->beta[1] * (std::min(m, 0.0) - std::min(a.m, 0.0));
    const double end = std::max(static_cast<double>(now.value[i]), 1e-9), all = std::log(end), each = std::fabs(all) < 1e-9 ? 1 : (end - 1) / all;
    return {each * sales, each * margin, each * (all - sales - margin)};
}

extern "C" {
DOOR("input") double* input(int n) { in.assign(static_cast<size_t>(n), 0.0); return in.data(); }
DOOR("output") const double* output() { return out.data(); }
DOOR("begin") void begin(int paths) { firm.reset(); calm.reset(); still = std::make_unique<Shocks>(8, 1); std::fill(still->z.begin(), still->z.end(), 0.0f); luck = std::make_unique<Shocks>(paths & ~7, 20261223); }

/// in: sector, price, margin, growth, stock pay, capex, da, working capital, log sales, beta[LOOKS], market, economy, fair,
///     three lengths, then level[SECTORS] and the sales, margin and premium numbers
DOOR("company") void company() {
    const double* p = in.data();
    Row a{};
    a.sector = static_cast<int>(*p++);
    for (double* v : {&a.s, &a.m, &a.g, &a.b, &a.x, &a.da, &a.w, &a.r}) *v = *p++;
    Params q;
    for (double& v : q.beta) v = *p++;
    q.market = *p++; q.economy = *p++; q.fair = *p++;
    q.sales.resize(static_cast<size_t>(*p++)); q.margin.resize(static_cast<size_t>(*p++)); q.premium.resize(static_cast<size_t>(*p++));
    q.level.assign(p, p + SECTORS); p += SECTORS;
    for (auto* v : {&q.sales, &q.margin, &q.premium}) for (double& x : *v) x = *p++;
    firm = std::make_unique<Futures>(a, q, *luck);
    calm = std::make_unique<Futures>(a, q, *still);
}

/// put in, share of futures where the lender loses, loss there as a share of what is owed, then for every year: seven
/// quantiles of the multiple (5 10 25 50 75 90 95%), share below 1, share short of cash by then; then the middle
/// outcome taken apart: sales, margin, price level, debt at the end, part no owner has to bear
DOOR("play") int play(int paths) {
    deal = read();
    now = run(*firm, deal, paths);
    out = {now.put_in};
    if (now.broke.empty()) return give();
    const auto n = now.broke.size();
    const double each = 1 / static_cast<double>(n);
    double lost = 0, loss = 0, owed = 0;                                   // against what is owed by then: a loan that was not repaid has grown
    for (size_t i = 0; i < n; i++) if (const double v = static_cast<double>(now.loss[i]); v > 0) { lost++; loss += v; owed += v + static_cast<double>(now.value[i]); }
    out.push_back(lost * each);
    out.push_back(lost > 0 ? loss / owed : 0);
    std::vector<float> v;
    for (int h = 0; h < deal.years; h++) {
        v = now.equity[h];
        std::sort(v.begin(), v.end());
        for (double q : {.05, .10, .25, .50, .75, .90, .95}) out.push_back(static_cast<double>(v[static_cast<size_t>(q * static_cast<double>(n - 1))]));
        out.push_back(static_cast<double>(std::lower_bound(v.begin(), v.end(), 1.0f) - v.begin()) * each);
        double broke = 0;
        for (float b : now.broke) broke += b > 0 && b <= static_cast<float>(h + 1);
        out.push_back(broke * each);
    }
    const float lo = v[static_cast<size_t>(0.47 * static_cast<double>(n))], hi = v[static_cast<size_t>(0.53 * static_cast<double>(n))];
    double part[5] = {}, count = 0;
    for (size_t i = 0; i < n; i++) {
        const float e = now.equity[deal.years - 1][i];
        if (e < lo || e > hi) continue;
        const auto s = sources(static_cast<int>(i));
        const double gap = static_cast<double>(now.debt[i]) - static_cast<double>(now.value[i]);
        for (int k = 0; k < 3; k++) part[k] += s[static_cast<size_t>(k)];
        part[3] += static_cast<double>(now.debt[i]); part[4] += std::max(gap, 0.0); count++;
    }
    for (double p : part) out.push_back(p / std::max(count, 1.0));
    return give();
}
/// where year `h` (from 1) of every future starts, as multiples of the money put in
DOOR("future") const float* future(int h) { return now.equity[static_cast<size_t>(h - 1)].data(); }
DOOR("short_of_cash") const float* short_of_cash() { return now.broke.data(); }

/// What sets apart the futures ending between two multiples: how many, then for sales, margin at the end, price level and
/// base rate: their average there, over all futures, and the spread over all futures. Then the share short of cash there.
DOOR("why") int why(double lo, double hi) {
    double sum[4] = {}, all[4] = {}, square[4] = {}, count = 0, broke = 0;
    const int h = deal.years, n = static_cast<int>(now.broke.size());
    for (int i = 0; i < n; i++) {
        double x[4] = {static_cast<double>(firm->at(firm->sales, h)[i]) + deal.in[MORE_GROWTH] * h + static_cast<double>(firm->at(firm->economy, h)[i]),
                       std::clamp(static_cast<double>(firm->at(firm->margin, h)[i]) + deal.in[MORE_MARGIN] * std::min(h, 2) / 2.0, -1.0, 0.9), 0, 0};
        x[2] = std::log(std::max(static_cast<double>(now.value[i]), 1e-9)) - x[0];
        for (int j = 0; j < h; j++) x[3] += static_cast<double>(luck->at(Z_RATE, j)[i]) * deal.rate_move * (h - j) / h;      // averaged over the years held
        const double e = static_cast<double>(now.equity[static_cast<size_t>(h - 1)][static_cast<size_t>(i)]);
        const bool here = e >= lo && e <= hi;
        count += here; broke += here && now.broke[static_cast<size_t>(i)] > 0;
        for (int k = 0; k < 4; k++) { all[k] += x[k]; square[k] += x[k] * x[k]; if (here) sum[k] += x[k]; }
    }
    out = {count};
    for (int k = 0; k < 4; k++) { const double m = all[k] / n; out.push_back(sum[k] / std::max(count, 1.0)); out.push_back(m); out.push_back(std::sqrt(std::max(square[k] / n - m * m, 0.0))); }
    out.push_back(broke / std::max(count, 1.0));
    return give();
}

/// slopes of the middle multiple against all INS inputs
DOOR("lean") int lean(int paths) { const auto s = slopes(*firm, read(), paths); out.assign(s.middle.begin(), s.middle.end()); return give(); }

/// the highest price for `target` a year, the extra margin and the extra growth it needs, the most senior debt at `risk`
DOOR("solve") int answers(double target, double risk, int paths) {
    const Terms d = read();
    out = {top_price(*firm, d, target, paths), must_believe(*firm, d, MORE_MARGIN, target, paths), must_believe(*firm, d, MORE_GROWTH, target, paths), most_debt(*firm, d, risk, paths)};
    return give();
}

/// Any two terms against each other: `high` values of one up, `wide` of the other across. A term is its place in In, or INS
/// for the year of sale; EXIT runs over multiples of the market price, not their logs. Gives the middle multiple for every pair, then the share short of cash. The other terms stay.
DOOR("map") int map(int up, double up0, double up1, int high, int over, double over0, double over1, int wide, int paths) {
    Terms d = read();
    out.assign(static_cast<size_t>(2 * high * wide), 0);
    auto turn = [&](int term, double v) { if (term == INS) d.years = std::clamp(static_cast<int>(std::lround(v)), 1, YEARS); else d.in[static_cast<size_t>(term)] = term == EXIT ? std::log(v) : v; };
    for (int r = 0; r < high; r++) for (int c = 0; c < wide; c++) {
        turn(up, up0 + (up1 - up0) * r / (high - 1));
        turn(over, over0 + (over1 - over0) * c / (wide - 1));
        const Result q = run(*firm, d, paths);
        const auto at = static_cast<size_t>(r * wide + c);
        if (q.broke.empty()) { out[at] = out[at + static_cast<size_t>(high * wide)] = std::nan(""); continue; }
        double broke = 0;
        for (float b : q.broke) broke += b > 0;
        out[at] = quantile(q.equity[static_cast<size_t>(d.years - 1)], 0.5);
        out[at + static_cast<size_t>(high * wide)] = broke / static_cast<double>(q.broke.size());
    }
    return give();
}

/// The accounts of the deal played last, LINES numbers a year. With `hi` at least `lo`: averaged over the futures ending
/// between those multiples, after how many there are. Otherwise the case with no surprises, where every draw is zero.
DOOR("books") int books_of(double lo, double hi) {
    Books b;
    int count = 0;
    if (hi >= lo) b = books(*firm, deal, now, lo, hi, count);
    else b = books(*calm, deal, run(*calm, deal, calm->n), 0, 1e30, count);
    out = {static_cast<double>(count)};
    for (int h = 0; h < deal.years; h++) out.insert(out.end(), b[static_cast<size_t>(h)].begin(), b[static_cast<size_t>(h)].end());
    return give();
}
}
