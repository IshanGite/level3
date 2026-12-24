// The rules of motion: how one company's sales, margin and price premium change over h years. Shared by the fitter, which
// learns the numbers, and the simulator, which uses them.
#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <vector>
#include "ad.hpp"

namespace buyout {

constexpr int SECTORS = 15, LOOKS = 5, TRAITS = 9, YEARS = 7;
enum Part { SALES, MARGIN, PREMIUM };

struct Row { int t, cik, sector; double s, m, g, b, x, da, w, r; };      // see pipeline/buyout_inputs.py

struct Params {
    std::array<double, LOOKS> beta{};
    std::vector<double> level, sales, margin, premium;
    double market = 0.2, economy = 0.1, fair = 0;                                                      // shocks a whole sector shares
};

inline std::array<double, LOOKS> looks(const Row& r) { return {std::max(r.m, 0.0), std::min(r.m, 0.0), r.g, r.b, r.x}; }

// What a company's price has above or below what its sector pays for the same margin, growth, stock pay and capex.
inline double premium(const Row& r, const Params& p) {
    const auto l = looks(r);
    double s = r.s - p.level[std::min(p.level.size() / SECTORS - 1, static_cast<size_t>(r.t)) * SECTORS + static_cast<size_t>(r.sector)];
    for (int k = 0; k < LOOKS; k++) s -= p.beta[k] * l[k];
    return s;
}

//                                                      0 size       1 growth 2 |growth|      3 margin up        4 margin down     5 distance    6 stock pay 7 premium 8 loss
inline std::array<double, TRAITS> traits(const Row& r, double u) {
    return {(r.r - 21) / 2, r.g, std::fabs(r.g), std::max(r.m, 0.0), std::min(r.m, 0.0), std::fabs(r.m - 0.12), r.b, u, r.m < 0 ? 1.0 : 0.0};
}

template <class T> struct Motion { T mean, spread; };

// q[0] tails, q[1] kappa, q[2..6] spread, q[7..] mean. `sec` is the sector's own drift.
template <int PART, class X, class T> Motion<T> motion(const X* x, T h, T sec, const T* q) {
    using ad::exp;
    using ad::log;
    auto one_minus = [&](T rate) { return T(1.0) - exp(T(0.0) - rate * h); };                     // share of a fade done after h years
    if constexpr (PART == SALES) {
        const T spread = exp(q[2] + q[3] * T(x[0]) + q[4] * T(x[2]) + q[5] * T(x[6]) + q[6] * T(x[8]));
        const T fade = exp(q[10]);
        return {h * (sec + q[8] * T(x[6]) + q[9] * T(x[3])) + q[7] * T(x[1]) * one_minus(fade) / fade, spread};
    } else if constexpr (PART == MARGIN) {
        const T spread = exp(q[2] + q[3] * T(x[0]) + q[4] * T(x[5]) + q[5] * T(x[6]) + q[6] * T(x[8]));
        return {one_minus(exp(q[9])) * (sec + q[7] * T(x[3]) + q[8] * T(x[4]) + q[11] * T(x[6])) + q[10] * T(x[TRAITS]), spread};
    } else {
        const T spread = exp(q[2] + q[3] * T(x[0]) + q[4] * T(x[2]) + q[5] * T(x[6]) + q[6] * T(x[8]));
        return {one_minus(exp(q[8])) * (sec + q[7] * T(x[7])) + q[9] * T(x[TRAITS]) + q[10] * T(x[TRAITS + 1]), spread};
    }
}

template <int PART> Motion<double> plain(const Row& a, const Params& p, double h, double miss = 0, double miss2 = 0) {
    const std::vector<double>& v = PART == SALES ? p.sales : PART == MARGIN ? p.margin : p.premium;
    const auto t = traits(a, premium(a, p));
    double x[TRAITS + 2];
    std::copy(t.begin(), t.end(), x);
    x[TRAITS] = miss;
    x[TRAITS + 1] = miss2;
    return motion<PART, double, double>(x, h, v[v.size() - SECTORS + static_cast<size_t>(a.sector)], v.data());
}
template <int PART> double expect(const Row& a, const Params& p, double h, double miss = 0) { return plain<PART>(a, p, h, miss).mean; }

// Shocks for every path, drawn once and reused, so moving a slider changes the deal and never the luck.
struct Random {
    uint64_t s[2];
    explicit Random(uint64_t seed) : s{seed * 0x9e3779b97f4a7c15ULL + 1, seed ^ 0xbf58476d1ce4e5b9ULL} { for (int i = 0; i < 20; i++) next(); }
    uint64_t next() { uint64_t a = s[0]; const uint64_t b = s[1]; s[0] = b; a ^= a << 23; s[1] = a ^ b ^ (a >> 17) ^ (b >> 26); return s[1] + b; }
    double unit() { return (static_cast<double>(next() >> 11) + 0.5) * 0x1p-53; }
    double normal() { return std::sqrt(-2 * std::log(unit())) * std::cos(2 * M_PI * unit()); }
    double gamma(double k) {                                                                     // Marsaglia and Tsang, for k above 1
        const double d = k - 1.0 / 3, c = 1 / std::sqrt(9 * d);
        for (;;) { const double x = normal(), v = std::pow(1 + c * x, 3); if (v > 0 && std::log(unit()) < 0.5 * x * x + d - d * v + d * std::log(v)) return d * v; }
    }
};

enum { Z_SALES, Z_MARGIN, Z_PREMIUM, Z_MARKET, Z_ECONOMY, Z_RATE, KINDS };
// Seven years of data hold barely two separate stretches of three, too few to learn how market swings add up. This is a
// choice, not a fit: a little less than a random walk, because prices that rise fast tend to give some back.
constexpr double MARKET_KAPPA = 0.7, ECONOMY_KAPPA = 1;
constexpr double FATTEST = 3;                                                                  // a path's tail multiplier stops here, so averages exist

struct Shocks {
    int n;
    uint64_t seed;
    std::vector<float> z;                                                                       // [kind][year][path]
    std::array<std::vector<float>, 3> fat;                                                      // sqrt(nu / chi-square), one a path
    std::array<double, 3> nu{0, 0, 0};
    Shocks(int paths, uint64_t s) : n(paths), seed(s), z(static_cast<size_t>(KINDS * YEARS * paths)) {
        Random r(seed);
        for (int k = 0; k < KINDS * YEARS; k++) for (int i = 0; i < n; i += 2) { const float v = static_cast<float>(r.normal()); at(k)[i] = v; at(k)[i + 1] = -v; }
        for (auto& f : fat) f.assign(static_cast<size_t>(n), 1);
    }
    float* at(int k) { return z.data() + static_cast<size_t>(k) * static_cast<size_t>(n); }
    const float* at(int kind, int year) const { return z.data() + static_cast<size_t>(kind * YEARS + year) * static_cast<size_t>(n); }
    void tails(int part, double v) {
        if (nu[part] == v) return;
        nu[part] = v;
        Random r(seed + 100 + static_cast<uint64_t>(part));
        for (int i = 0; i < n; i += 2) fat[part][i] = fat[part][i + 1] = static_cast<float>(std::min(FATTEST, std::sqrt(v / (2 * r.gamma(v / 2)))));
    }
};

// Correlates a year's shocks so that their spread grows as h^(kappa/2): the covariance of fractional Brownian motion.
inline std::array<std::array<double, YEARS>, YEARS> memory(double kappa) {
    std::array<std::array<double, YEARS>, YEARS> l{};
    auto c = [&](int i, int j) { return 0.5 * (std::pow(i + 1, kappa) + std::pow(j + 1, kappa) - (i == j ? 0 : std::pow(std::abs(i - j), kappa))); };
    for (int i = 0; i < YEARS; i++) for (int j = 0; j <= i; j++) {
        double s = c(i, j);
        for (int k = 0; k < j; k++) s -= l[i][k] * l[j][k];
        l[i][j] = i == j ? std::sqrt(std::max(s, 1e-9)) : s / l[j][j];
    }
    return l;
}
inline double tail_of(const std::vector<double>& v) { return 2.5 + std::exp(v[0]); }

// Where a listed company could be after h years, with nobody buying it: changes in log value, log sales and margin.
inline std::array<std::vector<float>, 3> walk(const Row& a, const Params& p, Shocks& z, int h) {
    const std::vector<double>* v[3] = {&p.sales, &p.margin, &p.premium};
    double weight[5][YEARS];
    for (int k = 0; k < 5; k++) { const auto l = memory(k < 3 ? (*v[k])[1] : k == Z_MARKET ? MARKET_KAPPA : ECONOMY_KAPPA); for (int j = 0; j < YEARS; j++) weight[k][j] = l[h - 1][j]; }
    for (int k = 0; k < 3; k++) z.tails(k, tail_of(*v[k]));
    const auto s = plain<SALES>(a, p, h), s0 = plain<SALES>(a, p, h - 1), m = plain<MARGIN>(a, p, h), u = plain<PREMIUM>(a, p, h);
    const double ks = p.margin[10], us = p.premium[9], um = p.premium[10], drag = s0.mean;
    const auto before = memory(p.sales[1]);
    std::array<std::vector<float>, 3> out;
    for (auto& o : out) o.resize(static_cast<size_t>(z.n));
    for (int i = 0; i < z.n; i++) {
        double e[5] = {}, prior = 0;
        for (int k = 0; k < 5; k++) for (int j = 0; j < h; j++) e[k] += weight[k][j] * static_cast<double>(z.at(k, j)[i]);
        for (int j = 0; j + 1 < h; j++) prior += before[h - 2][j] * static_cast<double>(z.at(Z_SALES, j)[i]);
        const double ds = s.spread * e[0] * z.fat[0][i], dr = s.mean + ds;
        const double last = dr - (h > 1 ? drag + s.spread * prior * z.fat[0][i] : 0);                // growth in the final year
        const double dm = m.spread * e[1] * z.fat[1][i], m1 = std::clamp(a.m + m.mean + ks * ds + dm, -1.0, 0.9);
        const double du = u.mean + us * ds + um * dm + u.spread * e[2] * z.fat[2][i];
        const double price = p.beta[0] * (std::max(m1, 0.0) - std::max(a.m, 0.0)) + p.beta[1] * (std::min(m1, 0.0) - std::min(a.m, 0.0)) + p.beta[2] * (std::clamp(last, -1.0, 1.0) - a.g);
        out[0][i] = static_cast<float>(dr + price + du + p.market * e[3] + p.fair * h);
        out[1][i] = static_cast<float>(dr + p.economy * e[4]);
        out[2][i] = static_cast<float>(m1 - a.m);
    }
    return out;
}

}  // namespace buyout
