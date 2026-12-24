// One buyout, lived through tens of thousands of times.
//
// Futures holds what could happen to the company; run() holds what the buyer's debt does to it. Money is in units of the
// company's listed value before the bid, so single precision is plenty.
#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <type_traits>
#include <vector>
#include "ad.hpp"
#include "rules.hpp"

namespace buyout {

using ad::F8;
using Slope = ad::Var<F8>;

//          what the buyer decides or assumes: every one of these gets a slope
enum In { PRICE, OLD_DEBT, CASH, SENIOR, JUNIOR, SPREAD, JUNIOR_RATE, DISCOUNT, FEES, MORE_GROWTH, MORE_MARGIN, BASE, EXIT, CAPEX, TAX, INS };

struct Terms {
    std::array<double, INS> in{};
    std::array<double, YEARS> base{};                                      // the forward base rate for each year
    std::array<double, YEARS> cap_on_ebit{};                               // 1 where interest is capped at 30% of EBIT, 0 of EBITDA
    double floor = 0.0075, kept = 0.02, repay = 0.01, revolver = 0.15, sell_cost = 0.01, rate_move = 0.01;
    int years = 5;
};

constexpr double FURTHEST = 4;                                             // no future multiplies sales, or their price, by more than e^4 (55 times)

struct Futures {
    int n;
    Row row;
    std::array<double, 3> beta;                                            // price of margin above zero, below zero, of growth
    std::vector<float> sales, economy, margin, price;                      // [year][path]: logs, except margin
    const Shocks* z;
    const float* at(const std::vector<float>& v, int h) const { return v.data() + static_cast<size_t>(h - 1) * static_cast<size_t>(n); }

    Futures(const Row& a, const Params& p, Shocks& s) : n(s.n), row(a), beta{p.beta[0], p.beta[1], p.beta[2]}, z(&s) {
        const auto size = static_cast<size_t>(YEARS * n);
        for (auto* v : {&sales, &economy, &margin, &price}) v->resize(size);
        const std::array<std::array<double, YEARS>, YEARS> l[5] = {memory(p.sales[1]), memory(p.margin[1]), memory(p.premium[1]), memory(MARKET_KAPPA), memory(ECONOMY_KAPPA)};
        s.tails(0, tail_of(p.sales)); s.tails(1, tail_of(p.margin)); s.tails(2, tail_of(p.premium));
        const double ks = p.margin[10], us = p.premium[9], um = p.premium[10];
        for (int h = 1; h <= YEARS; h++) {
            const auto r = plain<SALES>(a, p, h), m = plain<MARGIN>(a, p, h), u = plain<PREMIUM>(a, p, h);
            const size_t o = static_cast<size_t>(h - 1) * static_cast<size_t>(n);
            for (int i = 0; i < n; i++) {
                double e[5] = {};
                for (int k = 0; k < 5; k++) for (int j = 0; j < h; j++) e[k] += l[k][h - 1][j] * static_cast<double>(s.at(k, j)[i]);
                const double ds = r.spread * e[0] * s.fat[0][i], dm = m.spread * e[1] * s.fat[1][i], du = u.mean + us * ds + um * dm + u.spread * e[2] * s.fat[2][i];
                sales[o + i] = static_cast<float>(std::clamp(r.mean + ds, -FURTHEST, FURTHEST));
                economy[o + i] = static_cast<float>(p.economy * e[4]);
                margin[o + i] = static_cast<float>(a.m + m.mean + ks * ds + dm);
                price[o + i] = static_cast<float>(std::clamp(du + p.market * e[3], -FURTHEST, FURTHEST) + p.fair * h);
            }
        }
    }
};

// Net debt after a year when interest is charged on the average balance, so debt, interest and tax each depend on the others.
// Spreadsheets iterate this circle. It is a line with two bends, always falling, so it crosses once: work out all three
// straight pieces and take the one that agrees with itself.
//   n0 debt, r rate, c cash before interest and tax, t tax rate, e taxable profit before interest, m most interest that
//   counts against tax, j interest added to the junior debt
template <class T> T year_end(T n0, T r, T c, T t, T e, T m, T j) {
    using ad::above;
    using ad::pick;
    const T half = r * T(0.5), bill = n0 - c + t * e;
    const T a = (bill + (T(1.0) - t) * half * n0 - t * j) / (T(1.0) - (T(1.0) - t) * half);          // all interest counts
    const T b = (bill + half * n0 - t * m) / (T(1.0) - half);                                         // more than counts
    const T owed = pick(above(half * (n0 + a) + j, m), b, a);
    const T idle = bill - t * ad::smaller(j, m);                                                      // cash in hand on average: no interest
    return pick(above(T(0.0), n0 + owed), idle, owed);
}

template <class T> T sponsor(const std::array<T, INS>& x) {
    return x[PRICE] + x[OLD_DEBT] - x[CASH] + x[FEES] * (x[PRICE] + x[OLD_DEBT]) + x[DISCOUNT] * x[SENIOR] - x[SENIOR] - x[JUNIOR];
}

// One year of the accounts, for whoever wants to watch. Every flow is there, so debt_was - cash in + costs = debt.
enum Line { SALES_, EBITDA_, DA_, CAPEX_, WORKING_, INTEREST_, TAX_, SENIOR_, JUNIOR_, BASE_RATE_, WORTH_, LINES };
struct Nobody { template <class... A> void operator()(A&&...) const {} };

template <class T> struct Lived { std::array<T, YEARS> equity; T broke, senior_loss, value, debt; };

// Eight futures at once. `load` reads eight numbers; T is F8, or Slope when slopes are wanted.
template <class T, class Watch = Nobody> Lived<T> live(const Futures& f, const Terms& d, const std::array<T, INS>& x, int i, Watch&& watch = {}) {
    using ad::above; using ad::exp; using ad::larger; using ad::pick; using ad::smaller;
    auto load = [&](const float* p) { F8 v; for (int k = 0; k < 8; k++) v.v[k] = p[i + k]; return T(v); };
    const Row& a = f.row;
    const double sales0 = std::exp(-a.s);                                                             // as a share of listed value
    Lived<T> out;
    T debt = x[SENIOR] - T(d.kept * sales0), junior = x[JUNIOR], was = T(sales0), before = T(0.0), rate_shock = T(0.0);
    out.broke = T(0.0);
    for (int h = 1; h <= d.years; h++) {
        const T hh = T(double(h)), grown = load(f.at(f.sales, h)) + x[MORE_GROWTH] * hh;
        const T m = smaller(T(0.9), larger(T(-1.0), load(f.at(f.margin, h)) + x[MORE_MARGIN] * T(std::min(h, 2) / 2.0)));
        const T s = T(sales0) * exp(grown + load(f.at(f.economy, h)));
        rate_shock = rate_shock + load(f.z->at(Z_RATE, h - 1)) * T(d.rate_move);
        const T rate = larger(T(d.floor), T(d.base[h - 1]) + x[BASE] + rate_shock) + x[SPREAD];
        const T cash = s * (m - x[CAPEX]) - T(a.w) * (s - was);
        const T profit = larger(T(0.0), s * (m - T(a.da))), most = smaller(profit, larger(T(0.0), T(0.3) * s * (m - T(d.cap_on_ebit[h - 1] * a.da))));
        const T added = junior * x[JUNIOR_RATE], owed = debt, turned = T(a.w) * (s - was);
        debt = year_end(debt, rate, cash, x[TAX], profit, most, added);
        junior = junior + added;
        was = s;
        const T limit = x[SENIOR] * T(1 - d.repay * h + d.revolver) + T(0.01);
        out.broke = pick(above(out.broke, T(0.0)), out.broke, pick(above(debt, limit), hh, T(0.0)));
        const T last = smaller(T(1.0), larger(T(-1.0), grown - before));
        const T worth = exp(grown + load(f.at(f.price, h)) + x[EXIT] + T(f.beta[0]) * (larger(m, T(0.0)) - T(std::max(a.m, 0.0))) + T(f.beta[1]) * (smaller(m, T(0.0)) - T(std::min(a.m, 0.0)))
                            + T(f.beta[2]) * (last - T(a.g))) * T(1 - d.sell_cost);
        before = grown;
        if constexpr (!std::is_same_v<std::decay_t<Watch>, Nobody>) {
            const T interest = rate * T(0.5) * larger(T(0.0), owed + debt);
            watch(h, std::array<T, LINES>{s, s * m, s * T(a.da), s * x[CAPEX], turned, interest, x[TAX] * (profit - smaller(interest + added, most)), debt, junior, rate - x[SPREAD], worth});
        }
        out.equity[h - 1] = larger(T(0.0), worth - debt - junior);
        out.senior_loss = larger(T(0.0), debt - worth);
        out.value = worth;
        out.debt = debt + junior;
    }
    return out;
}

struct Result {
    double put_in = 0;                                                     // the buyer's own money
    std::array<std::vector<float>, YEARS> equity;                          // [year][path], as a multiple of the money put in
    std::vector<float> broke, value, debt, loss;
    int years = 0;
};

inline Result run(const Futures& f, const Terms& d, int paths) {
    Result r;
    paths = std::min(paths, f.n) & ~7;
    r.put_in = sponsor(d.in);
    r.years = d.years;
    if (r.put_in <= 1e-4) return r;
    const auto n = static_cast<size_t>(paths);
    for (int h = 0; h < d.years; h++) r.equity[h].resize(n);
    for (auto* v : {&r.broke, &r.value, &r.debt, &r.loss}) v->resize(n);
    std::array<F8, INS> x;
    for (int k = 0; k < INS; k++) x[k] = F8(d.in[k]);
    const float each = static_cast<float>(1 / r.put_in);
    for (int i = 0; i < paths; i += 8) {
        const Lived<F8> l = live<F8>(f, d, x, i);
        for (int k = 0; k < 8; k++) {
            for (int h = 0; h < d.years; h++) r.equity[h][i + k] = l.equity[h][k] * each;
            r.broke[i + k] = l.broke[k]; r.value[i + k] = l.value[k]; r.debt[i + k] = l.debt[k]; r.loss[i + k] = l.senior_loss[k];
        }
    }
    return r;
}

inline double yearly(double multiple, int years) { return std::pow(std::max(multiple, 0.0), 1.0 / years) - 1; }
inline double quantile(std::vector<float> v, double q) {
    const auto at = v.begin() + static_cast<long>(q * static_cast<double>(v.size() - 1));
    std::nth_element(v.begin(), at, v.end());
    return static_cast<double>(*at);
}
inline double middle(const Futures& f, const Terms& d, int paths) {
    const Result r = run(f, d, paths);
    return r.put_in <= 1e-4 ? 1e3 : quantile(r.equity[d.years - 1], 0.5);
}
inline double share_broke(const Futures& f, const Terms& d, int paths) {
    const Result r = run(f, d, paths);
    if (r.broke.empty()) return 1;
    double n = 0;
    for (float b : r.broke) n += b > 0;
    return n / static_cast<double>(r.broke.size());
}

// Each year's accounts, averaged over the futures that end between two multiples. Averages, because they still add up.
using Books = std::array<std::array<double, LINES>, YEARS>;
inline Books books(const Futures& f, const Terms& d, const Result& r, double lo, double hi, int& count) {
    Books b{};
    std::array<F8, INS> x;
    for (int k = 0; k < INS; k++) x[k] = F8(d.in[k]);
    const auto& end = r.equity[static_cast<size_t>(d.years - 1)];
    count = 0;
    for (int i = 0; i < static_cast<int>(end.size()); i += 8) {
        bool here[8], any = false;
        for (int k = 0; k < 8; k++) { const double e = static_cast<double>(end[static_cast<size_t>(i + k)]); any |= here[k] = e >= lo && e <= hi; count += here[k]; }
        if (any) live<F8>(f, d, x, i, [&](int h, const std::array<F8, LINES>& line) {
            for (int j = 0; j < LINES; j++) for (int k = 0; k < 8; k++) if (here[k]) b[h - 1][j] += static_cast<double>(line[static_cast<size_t>(j)][k]);
        });
    }
    for (auto& y : b) for (double& v : y) v /= std::max(count, 1);
    return b;
}

// Slopes of the final multiple against all inputs. One backward walk gives them for each future on its own, which settles
// two questions at once: the average over all futures, and the middle outcome, whose slope is the average slope of the
// futures that end there. (Moving a number that sits in the middle of a ranking moves with whoever holds that rank.)
struct Slopes { std::array<double, INS> average{}, middle{}; };
inline Slopes slopes(const Futures& f, const Terms& d, int paths) {
    paths = std::min(paths, f.n) & ~7;
    auto& tape = ad::Tape<F8>::now();
    std::vector<float> end(static_cast<size_t>(paths));
    std::vector<std::array<float, INS>> g(static_cast<size_t>(paths));
    for (int i = 0; i < paths; i += 8) {
        tape.clear();
        std::array<Slope, INS> x;
        for (int k = 0; k < INS; k++) x[k] = Slope::input(F8(d.in[k]));
        const Lived<Slope> l = live<Slope>(f, d, x, i);
        const Slope m = l.equity[d.years - 1] / sponsor(x);
        tape.back(m.i, F8(1.0));
        for (int k = 0; k < 8; k++) { end[i + k] = m.v[k]; for (int j = 0; j < INS; j++) g[i + k][j] = x[j].slope()[k]; }
    }
    Slopes s;
    const double lo = quantile(end, 0.47), hi = quantile(end, 0.53);
    double n = 0;
    for (size_t i = 0; i < end.size(); i++) {
        const bool mid = end[i] >= lo && end[i] <= hi;
        n += mid;
        for (int j = 0; j < INS; j++) { s.average[j] += static_cast<double>(g[i][j]) / paths; if (mid) s.middle[j] += static_cast<double>(g[i][j]); }
    }
    for (double& v : s.middle) v /= std::max(n, 1.0);
    return s;
}

// The value of one input at which `rises(value)` first reaches zero, for something that only rises. NaN if it never does in range.
template <class F> double solve(double lo, double hi, F rises) {
    if (rises(hi) < 0 || rises(lo) > 0) return std::nan("");
    for (int i = 0; i < 22; i++) { const double at = (lo + hi) / 2; (rises(at) < 0 ? lo : hi) = at; }
    return (lo + hi) / 2;
}

inline double top_price(const Futures& f, Terms d, double target, int paths) {
    const double want = std::pow(1 + target, d.years);
    return solve(0.2, 6, [&](double v) { d.in[PRICE] = v; return want - middle(f, d, paths); });
}
inline double must_believe(const Futures& f, Terms d, In what, double target, int paths) {
    const double want = std::pow(1 + target, d.years), now = d.in[what];
    return solve(now - (what == MORE_MARGIN ? 0.6 : 0.4), now + (what == MORE_MARGIN ? 0.6 : 0.4), [&](double v) { d.in[what] = v; return middle(f, d, paths) - want; }) - now;
}
inline double most_debt(const Futures& f, Terms d, double risk, int paths) {
    const double most = d.in[PRICE] + d.in[OLD_DEBT] - d.in[CASH];
    return solve(0, most * 0.95, [&](double v) { d.in[SENIOR] = v; d.in[JUNIOR] = 0; return share_broke(f, d, paths) - risk; });
}

}  // namespace buyout
