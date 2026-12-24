// Checks each step against a slow or known answer.
#include <cstdio>

#include "layout.hpp"
using namespace universe;

static int bad = 0, done = 0;
static void check(bool ok, const char* what) { done++; if (!ok) { bad++; std::printf("FAILED %s\n", what); } }

int main() {
    // Four groups of 60 assets, each with its own 25 holders, plus 40 index holders who own everything at the market's weight.
    std::mt19937 rng(3);
    std::uniform_real_distribution<float> u;
    const size_t n = 240, own = 25, index = 40;
    Table t{n, 4 * own + index, {0}, {}, {}};
    Vec market(n, 1.0f / static_cast<float>(n));
    for (size_t i = 0; i < n; i++) {
        for (size_t h = 0; h < t.holders; h++) {
            const bool everything = h >= 4 * own, mine = h / own == i / 60;
            if (everything || (mine && u(rng) < 0.5f)) { t.holder.push_back(static_cast<uint32_t>(h)); t.weight.push_back(everything ? market[i] : 0.03f); }
        }
        t.start.push_back(static_cast<uint32_t>(t.holder.size()));
    }
    lift(t, market);
    for (size_t k = 0; k < t.weight.size(); k++) if (t.holder[k] >= 4 * own) check(std::abs(t.weight[k]) < 1e-5f, "an index fund says nothing");

    const Vec x = squeeze(t);
    for (size_t i = 0; i < n; i++) { float s = 0; for (size_t c = 0; c < DIM; c++) s += x[i * DIM + c] * x[i * DIM + c]; check(std::abs(s - 1) < 1e-4f, "rows have length one"); }
    const Near near = nearest(x, n);
    for (size_t i = 0; i < n; i++) for (size_t k = 0; k < NEAR; k++) { if (k < NEAR / 3) check(near.id[i * NEAR + k] / 60 == i / 60, "neighbours share holders"); if (k) check(near.far[i * NEAR + k] >= near.far[i * NEAR + k - 1], "closest first"); }

    // The fast squeeze agrees with the exact one, worked out from every holder's overlap with every other.
    {
        const size_t m = t.holders;
        std::vector<double> full(n * m), over(m * m), e;
        for (size_t i = 0; i < n; i++) for (size_t k = t.start[i]; k < t.start[i + 1]; k++) full[i * m + t.holder[k]] = static_cast<double>(t.weight[k]);
        for (size_t i = 0; i < n; i++) for (size_t p = 0; p < m; p++) if (full[i * m + p] > 0) for (size_t q = 0; q < m; q++) over[p * m + q] += full[i * m + p] * full[i * m + q];
        eigen(over, e, m);
        std::vector<size_t> top(m);
        for (size_t p = 0; p < m; p++) top[p] = p;
        std::sort(top.begin(), top.end(), [&](size_t p, size_t q) { return over[p * m + p] > over[q * m + q]; });
        std::vector<double> y(n * DIM);
        for (size_t i = 0; i < n; i++) {
            double size = 0;
            for (size_t c = 0; c < DIM; c++) { double s = 0; for (size_t p = 0; p < m; p++) s += full[i * m + p] * e[p * m + top[c]]; s /= std::pow(over[top[c] * m + top[c]], 0.25); y[i * DIM + c] = s; size += s * s; }
            for (size_t c = 0; c < DIM; c++) y[i * DIM + c] /= std::sqrt(size);
        }
        double gap = 0;
        for (size_t i = 0; i < n; i++) for (size_t j = 0; j < n; j++) { double p = 0, q = 0; for (size_t c = 0; c < DIM; c++) { p += static_cast<double>(x[i * DIM + c]) * static_cast<double>(x[j * DIM + c]); q += y[i * DIM + c] * y[j * DIM + c]; } gap += std::abs(p - q); }
        gap /= static_cast<double>(n * n);
        std::printf("fast against exact squeeze: mean gap in closeness %.4f\n", gap);
        check(gap < 0.03, "the fast squeeze agrees with the exact one");
    }

    // Eigenvectors: a v = lambda v.
    std::vector<double> a(100), v;
    for (size_t i = 0; i < 10; i++) for (size_t j = 0; j <= i; j++) a[i * 10 + j] = a[j * 10 + i] = static_cast<double>(u(rng));
    const auto b = a;
    eigen(a, v, 10);
    for (size_t c = 0; c < 10; c++) for (size_t i = 0; i < 10; i++) { double s = 0; for (size_t j = 0; j < 10; j++) s += b[i * 10 + j] * v[j * 10 + c]; check(std::abs(s - a[c * 11] * v[i * 10 + c]) < 1e-9, "eigenvectors"); }

    const Links l = links(near, n);
    double total = 0;
    for (float p : l.p) total += static_cast<double>(p);
    check(std::abs(total - 1) < 1e-4, "chances add to one");

    // The force is the slope of the divergence it is meant to lower.
    Place at{Vec(n), Vec(n), Vec(n)};
    std::normal_distribution<float> normal;
    for (size_t i = 0; i < n; i++) { at.x[i] = normal(rng); at.y[i] = normal(rng); at.z[i] = normal(rng); }
    auto cost = [&] {
        double z = 0, c = 0;
        auto q = [&](size_t i, size_t j) { const double dx = static_cast<double>(at.x[i]) - static_cast<double>(at.x[j]), dy = static_cast<double>(at.y[i]) - static_cast<double>(at.y[j]), dz = static_cast<double>(at.z[i]) - static_cast<double>(at.z[j]); return 1 / (1 + dx * dx + dy * dy + dz * dz); };
        for (size_t i = 0; i < n; i++) for (size_t j = 0; j < n; j++) if (i != j) z += q(i, j);
        for (size_t i = 0; i < n; i++) for (size_t k = l.start[i]; k < l.start[i + 1]; k++) c += static_cast<double>(l.p[k]) * std::log(static_cast<double>(l.p[k]) / (q(i, l.to[k]) / z));
        return c;
    };
    Vec force(n * 3);
    forces(l, at, 1, force);
    for (size_t i = 0; i < n; i += 17) { const float was = at.y[i], e = 0.004f; at.y[i] = was + e; const double hi = cost(); at.y[i] = was - e; const double lo = cost(); at.y[i] = was; check(std::abs((hi - lo) / (2 * static_cast<double>(e)) - static_cast<double>(force[i * 3 + 1])) < 2e-5, "force is the slope of the cost"); }

    // The four groups end up apart, and a second pass from the finished places barely moves them.
    const double before = cost();
    for (size_t i = 0; i < n; i++) { at.x[i] *= 0.01f; at.y[i] *= 0.01f; at.z[i] *= 0.01f; }
    arrange(l, at, std::vector<uint8_t>(n), 0, 100, 400, 1);
    check(cost() < before / 2, "the layout lowers the cost");
    size_t right = 0;
    for (size_t i = 0; i < n; i++) { size_t best = i; float d0 = 1e9f; for (size_t j = 0; j < n; j++) if (j != i) { const float dx = at.x[i] - at.x[j], dy = at.y[i] - at.y[j], dz = at.z[i] - at.z[j], d = dx * dx + dy * dy + dz * dz; if (d < d0) { d0 = d; best = j; } } right += best / 60 == i / 60; }
    check(right == n, "nearest in space shares holders");
    const Place was = at;
    arrange(l, at, std::vector<uint8_t>(n, 1), 0.02f, 0, 100, 1);
    double moved = 0, size = 0;
    for (size_t i = 0; i < n; i++) { moved += std::hypot(static_cast<double>(at.x[i] - was.x[i]), static_cast<double>(at.y[i] - was.y[i]), static_cast<double>(at.z[i] - was.z[i])); size += std::hypot(static_cast<double>(at.x[i]), static_cast<double>(at.y[i]), static_cast<double>(at.z[i])); }
    check(moved < 0.15 * size, "a settled map stays put");
    std::printf("%d checks, %d failed\n", done, bad);
    return bad > 0;
}
