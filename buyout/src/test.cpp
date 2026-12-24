// Checks the engine against slower, simpler ways of getting the same number.
#include <cstdio>
#include <cstdlib>
#include "deal.hpp"

using namespace buyout;
static int passed = 0, failed = 0;
static void ok(bool good, const char* what) { if (good) passed++; else { failed++; std::printf("FAILED %s\n", what); } }

static Params params() {
    Params p;
    p.beta = {3.4, -0.3, 0.45, 5, 1.4};
    p.level.assign(SECTORS, 0.2);
    p.sales = {1, 1.1, -2.2, -0.1, 0.4, 1, 0.3, 0.2, 0.3, 0.05, -0.5}; p.sales.resize(11 + SECTORS, 0.03);
    p.margin = {0.8, 0.6, -2.8, -0.1, 0.8, 0.5, 0.3, -0.4, -0.5, -1, 0.2, 0.1}; p.margin.resize(12 + SECTORS, 0.03);
    p.premium = {1.2, 0.8, -1.4, -0.1, 0.4, 0.3, 0.2, -0.5, -1, -0.3, -0.5}; p.premium.resize(11 + SECTORS, 0.0);
    return p;
}

int main() {
    Random r(3);
    auto between = [&](double a, double b) { return a + (b - a) * r.unit(); };

    for (int i = 0; i < 4000; i++) {
        F8 x;
        for (int k = 0; k < 8; k++) x.set(k, between(-20, 20));
        const F8 e = ad::exp(x), l = ad::log(e);
        for (int k = 0; k < 8; k++) { ok(std::fabs(e[k] / std::exp(x[k]) - 1) < 3e-7, "exp"); ok(std::fabs(l[k] - std::log(e[k])) < 2.5e-7 * std::max(1.0f, std::fabs(l[k])), "log"); }
    }

    // The circular year, against repeating it until it settles.
    for (int i = 0; i < 200000; i++) {
        const double n0 = between(-0.3, 1.5), rate = between(0.02, 0.18), c = between(-0.4, 0.6), t = between(0, 0.4), e = std::max(0.0, between(-0.1, 0.4)), m = std::min(e, between(0, 0.2)), j = between(0, 0.1);
        double n1 = n0;
        for (int k = 0; k < 200; k++) { const double in = rate * std::max(n0 + n1, 0.0) / 2; n1 = n0 - c + in + t * (e - std::min(in + j, m)); }
        ok(std::fabs(year_end(n0, rate, c, t, e, m, j) - n1) < 1e-10, "the year's circle");
    }

    const Params p = params();
    Shocks z(32768, 11);
    const Row a{0, 1, 5, 0.6, 0.16, 0.06, 0.02, 0.04, 0.05, 0.08, 21};
    const Futures f(a, p, z);

    // The futures have to be the ones the fitter was scored on: same company, same luck, same answer.
    for (int h = 1; h <= 5; h++) {
        const auto w = walk(a, p, z, h);
        double worst = 0;
        for (int i = 0; i < z.n; i++) worst = std::max(worst, std::fabs(double(w[1][i]) - f.at(f.sales, h)[i] - f.at(f.economy, h)[i]));
        ok(worst < 1e-5, "same sales as the fitter");
    }

    Terms d;
    d.in = {1.15, 0.2, 0.05, 0.55, 0.1, 0.055, 0.12, 0.02, 0.02, 0.0, 0.01, 0.0, 0.0, 0.04, 0.24};
    d.base = {0.04, 0.038, 0.036, 0.036, 0.037, 0.038, 0.038};
    d.cap_on_ebit = {1, 1, 0, 0, 0, 0, 0};
    const Result base = run(f, d, z.n);

    // One future at a time in double precision with a plain loop, against eight at a time in single.
    for (int i = 0; i < 2000; i++) {
        const double s0 = std::exp(-a.s);
        double n = d.in[SENIOR] - d.kept * s0, j = d.in[JUNIOR], was = s0, shock = 0, before = 0, worth = 0;
        for (int h = 1; h <= 5; h++) {
            const double g = f.at(f.sales, h)[i], m = std::clamp(double(f.at(f.margin, h)[i]) + d.in[MORE_MARGIN] * std::min(h, 2) / 2, -1.0, 0.9), s = s0 * std::exp(g + f.at(f.economy, h)[i]);
            shock += z.at(Z_RATE, h - 1)[i] * d.rate_move;
            const double rate = std::max(d.floor, d.base[h - 1] + shock) + d.in[SPREAD], c = s * (m - d.in[CAPEX]) - a.w * (s - was), e = std::max(0.0, s * (m - a.da));
            const double cap = std::min(e, std::max(0.0, 0.3 * s * (m - (d.cap_on_ebit[h - 1] != 0.0 ? a.da : 0)))), add = j * d.in[JUNIOR_RATE];
            double n1 = n;
            for (int k = 0; k < 100; k++) { const double in = rate * std::max(n + n1, 0.0) / 2; n1 = n - c + in + d.in[TAX] * (e - std::min(in + add, cap)); }
            n = n1; j += add; was = s;
            worth = 0.99 * std::exp(g + f.at(f.price, h)[i] + p.beta[0] * (std::max(m, 0.0) - a.m) + p.beta[1] * std::min(m, 0.0) + p.beta[2] * (std::clamp(g - before, -1.0, 1.0) - a.g));
            before = g;
        }
        const double want = std::max(0.0, worth - n - j) / sponsor(d.in);
        ok(std::fabs(want - base.equity[4][i]) < 3e-5 * std::max(1.0, want), "one future by hand");
    }

    // The accounts have to add up, year by year, and end where the simulation ends.
    for (const auto& [lo, hi] : {std::pair{0.0, 1e30}, {0.0, 0.5}, {1.0, 1.2}, {3.0, 1e30}}) {
        int count = 0;
        const Books b = books(f, d, base, lo, hi, count);
        double owed = d.in[SENIOR] - d.kept * std::exp(-a.s), equity = 0;
        for (int h = 0; h < d.years; h++) {
            const auto& y = b[static_cast<size_t>(h)];
            owed += -y[EBITDA_] + y[CAPEX_] + y[WORKING_] + y[INTEREST_] + y[TAX_];
            ok(std::fabs(owed - y[SENIOR_]) < 1e-5, "accounts add up");
            ok(y[TAX_] >= 0 && y[INTEREST_] >= 0, "no negative tax or interest");
        }
        int n = 0;
        for (int i = 0; i < z.n; i++) if (const double e = base.equity[4][i]; e >= lo && e <= hi) { equity += std::max(0.0, double(base.value[i]) - base.debt[i]) / base.put_in - e; n++; }
        ok(n == count && std::fabs(equity / n) < 1e-4, "same futures as the cloud");
    }

    // Slopes against nudging each input and running everything again.
    const Slopes g = slopes(f, d, z.n);
    auto average = [&](const Terms& t) { const Result q = run(f, t, z.n); double s = 0; for (float v : q.equity[4]) s += v; return s / z.n; };
    for (int k = 0; k < INS; k++) {
        const double e = 2e-3;
        Terms up = d, down = d;
        up.in[k] += e; down.in[k] -= e;
        const double nudged = (average(up) - average(down)) / (2 * e), wide = 1e-2;
        up.in[k] = d.in[k] + wide; down.in[k] = d.in[k] - wide;                                       // a ranking moves in small steps, so nudge harder
        const double mid = (middle(f, up, z.n) - middle(f, down, z.n)) / (2 * wide);
        ok(std::fabs(nudged - g.average[k]) < 0.01 * std::fabs(nudged) + 0.003, "slope of the average");
        ok(std::fabs(mid - g.middle[k]) < 0.12 * std::fabs(mid) + 0.08, "slope of the middle");
        if (std::getenv("SHOW")) std::printf("%2d  average %8.4f nudged %8.4f   middle %8.4f nudged %8.4f\n", k, g.average[k], nudged, g.middle[k], mid);
    }

    // Each answer put back in has to give what was asked for.
    Terms t = d;
    t.in[PRICE] = top_price(f, d, 0.15, 8192);
    ok(std::fabs(yearly(middle(f, t, 8192), 5) - 0.15) < 1e-3, "highest price");
    for (In k : {MORE_MARGIN, MORE_GROWTH}) { t = d; t.in[k] += must_believe(f, d, k, 0.25, 8192); ok(std::fabs(yearly(middle(f, t, 8192), 5) - 0.25) < 1e-3, "what to believe"); }
    t = d; t.in[JUNIOR] = 0; t.in[SENIOR] = most_debt(f, d, 0.25, 8192);
    ok(std::fabs(share_broke(f, t, 8192) - 0.25) < 2e-3, "most debt");
    std::printf("%d passed, %d failed\n", passed, failed);
    return failed > 0;
}
