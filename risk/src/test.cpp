// The risk engine's tests: against dense algebra, against planted truth, and against trying everything.
#include <cstdio>
#include <random>

#include "book.hpp"

using namespace risk;
static int failed = 0, passed = 0;
static void check(bool ok, const char* what, double a = 0, double b = 0) { ok ? passed++ : failed++; if (!ok) std::printf("FAILED %s: %.12g against %.12g\n", what, a, b); }
static bool near(double a, double b, double rel, double abs = 0) { return std::abs(a - b) <= rel * std::max(std::abs(a), std::abs(b)) + abs; }

struct World {                                                       // companies with known traits, on days with known factor returns
    std::mt19937_64 g{7};
    std::normal_distribution<double> z;
    std::uniform_real_distribution<double> u;
    int n; std::vector<Trait> traits; std::vector<double> y; std::array<double, K> sd{};
    explicit World(int n_) : n(n_), y(size_t(n_), 3.0) {
        for (int i = 0; i < n; i++) { Trait t{i, i % SECTORS, std::exp(22 + z(g)), {}}; for (double& v : t.v) v = z(g); traits.push_back(t); }
        for (int k = 0; k < K; k++) sd[size_t(k)] = k == 0 ? 0.012 : k <= SECTORS ? 0.006 : k == BETA || k == VOL ? 0 : 0.003;
    }
    /// Move every price by the model's own rule and show a random third of them. Returns the factor returns used.
    std::array<double, K> day(const Model& m, std::vector<Close>& shown, double own = 0.015) {
        std::array<double, K> f{};
        for (int k = 0; k < K; k++) f[size_t(k)] = sd[size_t(k)] * z(g);
        double mid = 0;                                              // sector returns are measured against the market
        for (int s = 0; s < SECTORS; s++) mid += f[size_t(1 + s)] * m.months.back().share[size_t(s)];
        for (int s = 0; s < SECTORS; s++) f[size_t(1 + s)] -= mid;
        shown.clear();
        for (int i = 0; i < n; i++) { y[size_t(i)] += dot(m.row(i)->x.data(), f.data(), K) + own * z(g); if (u(g) < 0.35) shown.push_back({i, y[size_t(i)]}); }
        return f;
    }
};

/// The rolling ten-day filter must equal one regression over every day at once.
static void filter_equals_dense() {
    const int T = 24, N = 240;
    World w(N);
    Knobs k; k.huber = 1e9;                                          // no down-weighting, so that both sides are one linear problem
    Model m(N, k);
    m.traits(-1, w.traits);
    const Month mo = m.months.back();
    Mat P(T * K, T * K); std::vector<double> e(size_t(T * K), 0.0);
    std::vector<int> last(size_t(N), -1); std::vector<double> ly(size_t(N), 0.0);
    std::vector<Close> shown;
    for (int d = 0; d < T; d++) {
        Mat f = m.F; cholesky(f); const Mat p = inverse(f);
        for (int i = 0; i < K; i++) for (int j = 0; j < K; j++) P[d * K + i][d * K + j] += p[i][j];
        for (int i = 0; i < SECTORS; i++) for (int j = 0; j < SECTORS; j++) P[d * K + 1 + i][d * K + 1 + j] += mo.share[size_t(i)] * mo.share[size_t(j)] * 1e9;
        w.day(m, shown);
        for (const Close& c : shown) {
            const size_t i = size_t(c.stock); const Stock& s = m.stock(c.stock);
            if (last[i] >= 0 && d - last[i] <= LAG) {
                const double fade = std::exp2(-(d - s.seen) / k.own_life), var = (s.own * fade + k.own_prior * s.prior) / (s.own_n * fade + k.own_prior) * m.pace, in = 1 / (var * (d - last[i]));
                const auto& x = mo.rows[size_t(mo.at[i])].x;
                for (int a = last[i] + 1; a <= d; a++) { axpy(in * (c.y - ly[i]), x.data(), &e[size_t(a * K)], K); for (int b = last[i] + 1; b <= d; b++) for (int r = 0; r < K; r++) axpy(in * x[size_t(r)], x.data(), P[a * K + r] + b * K, K); }
            }
            last[i] = d; ly[i] = c.y;
        }
        m.step(d, shown);
    }
    check(cholesky(P), "the dense problem is well posed");
    solve(P, e.data());
    double worst = 0;
    for (int i = 0; i < K; i++) worst = std::max(worst, std::abs(e[size_t((T - 1) * K + i)] - m.fresh[size_t(i)]));
    check(worst < 1e-9, "the filter's newest day equals the regression over every day", worst);
}

/// With two thirds of the closes missing, the planted market must still be found.
static void finds_planted_factors() {
    const int T = 500, N = 1500;
    World w(N);
    Model m(N);
    m.traits(-1, w.traits);
    std::vector<Close> shown; std::vector<std::array<double, K>> truth;
    std::array<double, K> xy{}, xx{}, yy{};
    for (int d = 0; d < T; d++) {
        truth.push_back(w.day(m, shown));
        m.step(d, shown);
        if (d >= 60) for (size_t k = 0; k < K; k++) { const double a = truth[size_t(d - LAG + 1)][k], b = m.settled[k]; xy[k] += a * b; xx[k] += a * a; yy[k] += b * b; }
    }
    auto corr = [&](int k) { return xy[size_t(k)] / std::sqrt(xx[size_t(k)] * yy[size_t(k)]); };
    check(corr(0) > 0.99, "market returns recovered", corr(0), 0.99);
    for (int k = 1; k < BETA; k++) check(corr(k) > (k <= SECTORS ? 0.85 : 0.9), "sector and style returns recovered", corr(k));
    check(near(std::sqrt(m.F[0][0]), 0.012, 0.25), "market volatility", std::sqrt(m.F[0][0]), 0.012);
    double own = 0; for (int i = 0; i < N; i++) own += m.own_var(i) / N;
    check(near(std::sqrt(own), 0.015, 0.1), "companies' own volatility", std::sqrt(own), 0.015);
}

static Book random_book(std::mt19937_64& g, int n, bool shorts) {
    std::normal_distribution<double> z; std::uniform_real_distribution<double> u;
    Mat a(K, K), f(K, K);
    for (double& x : a.a) x = z(g) * 0.003;
    for (int i = 0; i < K; i++) for (int j = 0; j < K; j++) f[i][j] = dot(a[i], a[j], K) + (i == j) * 1e-6 + (i == 0 && j == 0) * 1e-4;
    std::vector<Holding> h;
    for (int i = 0; i < n; i++) { Holding q{(0.2 + u(g)) / n * (shorts && u(g) < 0.4 ? -1 : 1), std::pow(0.01 + 0.03 * u(g), 2), {}}; q.x[0] = 1; q.x[size_t(1 + i % SECTORS)] = 1; for (int k = 1 + SECTORS; k < K; k++) q.x[size_t(k)] = z(g); h.push_back(q); }
    return Book(std::move(h), std::move(f));
}

/// The least variance any trade in `set` allows, by slow projected gradient: nothing shared with the engine.
static double slow_best(const Book& b, unsigned set) {
    const size_t n = b.hold.size();
    Mat v{int(n), int(n)};
    for (size_t i = 0; i < n; i++) for (size_t j = 0; j < n; j++) { double s = i == j ? b.hold[i].own : 0; for (int k = 0; k < K; k++) s += b.hold[i].x[size_t(k)] * dot(b.F[k], b.hold[j].x.data(), K); v[int(i)][int(j)] = s; }
    double trace = 0; for (size_t i = 0; i < n; i++) trace += v[int(i)][int(i)];
    std::vector<double> z, p; for (auto& h : b.hold) z.push_back(h.w);
    p = z; double t = 1;
    for (int it = 0; it < 6000; it++) {
        std::vector<double> to = p;
        for (size_t i = 0; i < n; i++) if (set >> i & 1) to[i] = std::clamp(p[i] - dot(v[int(i)], p.data(), int(n)) / trace, std::min(b.hold[i].w, 0.0), std::max(b.hold[i].w, 0.0));
        const double s = (1 + std::sqrt(1 + 4 * t * t)) / 2;
        for (size_t i = 0; i < n; i++) p[i] = to[i] + (t - 1) / s * (to[i] - z[i]);
        z = to; t = s;
    }
    return quad(v, z.data());
}

/// Walk a proof with plain loops: at every end of it, no choice of the remaining trades may reach the target.
static bool holds(const Book& b, double target, int k, const std::vector<double>& proof, size_t& at, std::vector<int>& state, int left, int& ends) {
    if (at >= proof.size()) return false;
    const int n = int(b.hold.size()), pick = int(proof[at++]);
    if (pick >= 0) {
        if (pick >= n || state[size_t(pick)]) return false;
        state[size_t(pick)] = 1; const bool a = left > 0 && holds(b, target, k, proof, at, state, left - 1, ends);
        state[size_t(pick)] = -1; const bool c = a && holds(b, target, k, proof, at, state, left, ends);
        state[size_t(pick)] = 0; return c;
    }
    ends++;
    const double* u = proof.data() + at; at += size_t(K);
    double v = 0; std::vector<double> gains;
    for (int i = 0; i < K; i++) for (int j = 0; j < K; j++) v -= u[i] * b.F[i][j] * u[j];
    for (int i = 0; i < n; i++) {
        const Holding& h = b.hold[size_t(i)];
        double p = 0; for (int r = 0; r < K; r++) for (int c = 0; c < K; c++) p += h.x[size_t(r)] * b.F[r][c] * u[c];
        auto cost = [&](double z) { return h.own * z * z + 2 * p * z; };
        double low = std::min(cost(0), cost(h.w)); const double turn = -p / h.own;
        if (turn * h.w > 0 && std::abs(turn) < std::abs(h.w)) low = std::min(low, cost(turn));
        v += state[size_t(i)] == 1 ? low : cost(h.w);
        if (!state[size_t(i)]) gains.push_back(cost(h.w) - low);
    }
    std::sort(gains.rbegin(), gains.rend());
    for (int j = 0; j < left && j < int(gains.size()); j++) v -= gains[size_t(j)];
    return v > target;
}

static void trim_equals_trying_everything() {
    std::mt19937_64 g{11};
    int ends = 0, proofs = 0, sizes[12] = {};
    for (int trial = 0; trial < 150; trial++) {
        const int n = 6 + trial % 5;
        const Book b = random_book(g, n, trial % 2);
        std::vector<double> least(size_t(n + 1), 1e9);
        for (unsigned s = 0; s < 1u << n; s++) { const size_t k = size_t(__builtin_popcount(s)); least[k] = std::min(least[k], slow_best(b, s)); }
        for (int k = 1; k < n; k++) {
            // The hardest question there is for k trades: a target only the very best k can reach.
            const double target = least[size_t(k)] * (1 + 1e-6);
            if (least[size_t(k - 1)] <= target * (1 + 1e-6)) continue;
            const Trim t = b.trim(target, 20000);
            check(t.proven && t.found && int(t.trades.size()) == k && t.least == k, "fewest trades equals trying every set", double(t.trades.size()), k);
            sizes[k]++;
            Book after = b; for (auto [i, w] : t.trades) { check(std::abs(w) <= std::abs(b.hold[size_t(i)].w) + 1e-12 && w * b.hold[size_t(i)].w >= 0, "a trade only shrinks a holding"); after.hold[size_t(i)].w = w; }
            check(after.split().variance <= target * (1 + 1e-9), "the trades reach the target", after.split().variance, target);
            if (k == 1) { check(t.proof.empty(), "one trade needs no proof"); continue; }
            size_t at = 0; std::vector<int> state(size_t(n), 0);
            check(holds(b, target, k - 1, t.proof, at, state, k - 1, ends) && at == t.proof.size(), "the proof holds");
            proofs++;
        }
    }
    std::printf("fewest trades: %d proofs with %d ends, each against every subset; by size", proofs, ends);
    for (int k = 1; k < 10; k++) std::printf(" %d", sizes[k]);
    std::puts("");
}

static void split_adds_up() {
    std::mt19937_64 g{3};
    const Book b = random_book(g, 40, true);
    const Split s = b.split();
    double f = 0, p = 0; for (double x : s.factor) f += x; for (double x : s.part) p += x;
    check(near(f + s.own, s.variance, 1e-12) && near(p, s.variance, 1e-12), "parts add up to the whole", p, s.variance);
    // A holding's part is how fast variance grows as the holding does.
    for (size_t i = 0; i < 5; i++) { Book q = b; const double e = 1e-6 * b.hold[i].w; q.hold[i].w += e; check(near((q.split().variance - s.variance) / e * b.hold[i].w / 2, s.part[i], 1e-4, 1e-12), "a holding's part is its slope", 0, s.part[i]); }
}

int main() {
    split_adds_up();
    trim_equals_trying_everything();
    filter_equals_dense();
    finds_planted_factors();
    std::printf("%d checks passed, %d failed\n", passed, failed);
    return failed != 0;
}
