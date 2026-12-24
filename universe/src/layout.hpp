// Places every company and private asset in space by who holds it.
//
//   1. lift     how much more of its book a holder gives an asset than all holders together do, on a log scale, never below zero.
//               An index fund holds everything at the market's weight, so it says nothing and drops out by itself.
//   2. squeeze  a randomised singular value decomposition turns thousands of holders into DIM numbers per asset.
//   3. near     each asset's NEAR closest others in those numbers, found exactly.
//   4. layout   t-SNE in three dimensions, every pair computed. Each quarter starts from the last one's places, held by a weak
//               spring, so assets drift as their holders change and the map can be played as a film.
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <functional>
#include <random>
#include <thread>
#include <vector>

namespace universe {

constexpr size_t DIM = 48, EXTRA = 8, WIDE = DIM + EXTRA, NEAR = 45, SHOWN = 6;
using Vec = std::vector<float>;

/// Holdings of one quarter, a row per asset.
struct Table {
    size_t assets = 0, holders = 0;
    std::vector<uint32_t> start, holder;   // asset i's holders sit at [start[i], start[i + 1])
    Vec weight;                            // share of the holder's own book
};

inline void parallel(size_t n, const std::function<void(size_t, size_t)>& run) {
    const size_t k = std::min<size_t>(8, std::max(1u, std::thread::hardware_concurrency()));
    std::vector<std::thread> pool;
    for (size_t t = 0; t < k; t++) pool.emplace_back([&, t] { run(n * t / k, n * (t + 1) / k); });
    for (auto& t : pool) t.join();
}

/// Step 1. `market` is each asset's share of everything held, the sum over holders of size times weight.
inline void lift(Table& t, const Vec& market) {
    for (size_t i = 0; i < t.assets; i++)
        for (size_t k = t.start[i]; k < t.start[i + 1]; k++) t.weight[k] = std::max(0.0f, std::log(t.weight[k] / std::max(market[i], 1e-9f)));
    // A holder with a thousand bets says less with each than one with ten.
    std::vector<double> size(t.holders);
    for (size_t k = 0; k < t.weight.size(); k++) size[t.holder[k]] += static_cast<double>(t.weight[k]) * static_cast<double>(t.weight[k]);
    for (size_t k = 0; k < t.weight.size(); k++) t.weight[k] /= static_cast<float>(std::pow(std::max(size[t.holder[k]], 1e-12), 0.35));
}

/// Makes the columns of a (n x WIDE, row by row) orthonormal: Gram-Schmidt, twice.
inline void orthonormal(Vec& a, size_t n) {
    for (int again = 0; again < 2; again++)
        for (size_t c = 0; c < WIDE; c++) {
            for (size_t p = 0; p < c; p++) {
                double dot = 0;
                for (size_t i = 0; i < n; i++) dot += static_cast<double>(a[i * WIDE + c]) * static_cast<double>(a[i * WIDE + p]);
                for (size_t i = 0; i < n; i++) a[i * WIDE + c] -= static_cast<float>(dot) * a[i * WIDE + p];
            }
            double size = 0;
            for (size_t i = 0; i < n; i++) size += static_cast<double>(a[i * WIDE + c]) * static_cast<double>(a[i * WIDE + c]);
            const float by = size > 1e-20 ? static_cast<float>(1 / std::sqrt(size)) : 0;
            for (size_t i = 0; i < n; i++) a[i * WIDE + c] *= by;
        }
}

/// Eigenvalues and vectors of a small symmetric matrix by Jacobi rotations. Vectors are columns of v.
inline void eigen(std::vector<double>& a, std::vector<double>& v, size_t n) {
    v.assign(n * n, 0);
    for (size_t i = 0; i < n; i++) v[i * n + i] = 1;
    for (int sweep = 0; sweep < 60; sweep++) {
        double off = 0, on = 0;
        for (size_t i = 0; i < n; i++) for (size_t j = 0; j < n; j++) (i == j ? on : off) += a[i * n + j] * a[i * n + j];
        if (off <= 1e-22 * on) return;
        for (size_t p = 0; p < n; p++) for (size_t q = p + 1; q < n; q++) {
            if (std::abs(a[p * n + q]) < 1e-300) continue;
            const double w = (a[q * n + q] - a[p * n + p]) / (2 * a[p * n + q]), t = (w >= 0 ? 1 : -1) / (std::abs(w) + std::sqrt(w * w + 1)), c = 1 / std::sqrt(t * t + 1), s = t * c;
            for (size_t k = 0; k < n; k++) { const double x = a[k * n + p], y = a[k * n + q]; a[k * n + p] = c * x - s * y; a[k * n + q] = s * x + c * y; }
            for (size_t k = 0; k < n; k++) { const double x = a[p * n + k], y = a[q * n + k]; a[p * n + k] = c * x - s * y; a[q * n + k] = s * x + c * y; }
            for (size_t k = 0; k < n; k++) { const double x = v[k * n + p], y = v[k * n + q]; v[k * n + p] = c * x - s * y; v[k * n + q] = s * x + c * y; }
        }
    }
}

/// Step 2. DIM numbers per asset, each asset's row scaled to length one.
inline Vec squeeze(const Table& t, uint32_t seed = 7) {
    const size_t n = t.assets, m = t.holders;
    std::mt19937 rng(seed);
    std::normal_distribution<float> normal;
    Vec h(m * WIDE), q(n * WIDE);
    for (float& x : h) x = normal(rng);
    auto down = [&] { std::fill(q.begin(), q.end(), 0.0f); parallel(n, [&](size_t a, size_t b) { for (size_t i = a; i < b; i++) for (size_t k = t.start[i]; k < t.start[i + 1]; k++) for (size_t c = 0; c < WIDE; c++) q[i * WIDE + c] += t.weight[k] * h[t.holder[k] * WIDE + c]; }); };
    auto back = [&] { std::fill(h.begin(), h.end(), 0.0f); for (size_t i = 0; i < n; i++) for (size_t k = t.start[i]; k < t.start[i + 1]; k++) for (size_t c = 0; c < WIDE; c++) h[t.holder[k] * WIDE + c] += t.weight[k] * q[i * WIDE + c]; };
    down();
    for (int pass = 0; pass < 6; pass++) { orthonormal(q, n); back(); orthonormal(h, m); down(); }
    orthonormal(q, n);
    back();                                                                  // h is now A'Q, so A is about Q h'
    std::vector<double> g(WIDE * WIDE), v;
    for (size_t j = 0; j < m; j++) for (size_t a = 0; a < WIDE; a++) for (size_t b = 0; b < WIDE; b++) g[a * WIDE + b] += static_cast<double>(h[j * WIDE + a]) * static_cast<double>(h[j * WIDE + b]);
    eigen(g, v, WIDE);
    std::vector<size_t> order(WIDE);
    for (size_t i = 0; i < WIDE; i++) order[i] = i;
    std::sort(order.begin(), order.end(), [&](size_t a, size_t b) { return g[a * WIDE + a] > g[b * WIDE + b]; });
    Vec out(n * DIM);
    parallel(n, [&](size_t a, size_t b) {
        for (size_t i = a; i < b; i++) {
            double size = 0;
            for (size_t c = 0; c < DIM; c++) {
                double x = 0;
                for (size_t k = 0; k < WIDE; k++) x += static_cast<double>(q[i * WIDE + k]) * v[k * WIDE + order[c]];
                x *= std::pow(std::max(g[order[c] * WIDE + order[c]], 0.0), 0.25);     // the square root of the singular value
                out[i * DIM + c] = static_cast<float>(x);
                size += x * x;
            }
            for (size_t c = 0; c < DIM; c++) out[i * DIM + c] *= size > 1e-20 ? static_cast<float>(1 / std::sqrt(size)) : 0;
        }
    });
    return out;
}

struct Near { std::vector<uint32_t> id; Vec far; };   // NEAR per asset, closest first; far = 2 - 2 cos

/// Step 3.
inline Near nearest(const Vec& x, size_t n) {
    Near out{std::vector<uint32_t>(n * NEAR), Vec(n * NEAR)};
    parallel(n, [&](size_t from, size_t to) {
        Vec d(n);
        std::vector<uint32_t> id(n);
        for (size_t i = from; i < to; i++) {
            for (size_t j = 0; j < n; j++) { float dot = 0; for (size_t c = 0; c < DIM; c++) dot += x[i * DIM + c] * x[j * DIM + c]; d[j] = 2 - 2 * dot; id[j] = static_cast<uint32_t>(j); }
            d[i] = 1e9f;
            std::partial_sort(id.begin(), id.begin() + NEAR, id.end(), [&](uint32_t a, uint32_t b) { return d[a] < d[b] || (d[a] == d[b] && a < b); });
            for (size_t k = 0; k < NEAR; k++) { out.id[i * NEAR + k] = id[k]; out.far[i * NEAR + k] = std::max(0.0f, d[id[k]]); }
        }
    });
    return out;
}

struct Links { std::vector<uint32_t> start, to; Vec p; };

/// Turns distances into chances: each asset spreads its attention over about NEAR / 3 neighbours, then both sides are averaged.
inline Links links(const Near& near, size_t n) {
    std::vector<std::vector<std::pair<uint32_t, float>>> row(n);
    const double want = std::log(static_cast<double>(NEAR) / 3);
    for (size_t i = 0; i < n; i++) {
        double lo = 0, hi = 1e9, beta = 10, p[NEAR];
        for (int step = 0; step < 60; step++) {
            double sum = 0, dot = 0;
            for (size_t k = 0; k < NEAR; k++) { const double d = static_cast<double>(near.far[i * NEAR + k] - near.far[i * NEAR]); p[k] = std::exp(-beta * d); sum += p[k]; dot += p[k] * d; }
            const double entropy = std::log(sum) + beta * dot / sum;
            for (double& v : p) v /= sum;
            if (std::abs(entropy - want) < 1e-5) break;
            if (entropy > want) { lo = beta; beta = hi > 1e8 ? beta * 2 : (lo + hi) / 2; } else { hi = beta; beta = (lo + hi) / 2; }
        }
        for (size_t k = 0; k < NEAR; k++) {
            const uint32_t j = near.id[i * NEAR + k];
            const float v = static_cast<float>(p[k] / (2 * static_cast<double>(n)));
            row[i].push_back({j, v});
            row[j].push_back({static_cast<uint32_t>(i), v});
        }
    }
    Links out;
    out.start.push_back(0);
    for (auto& r : row) {
        std::sort(r.begin(), r.end(), [](auto a, auto b) { return a.first < b.first; });
        for (size_t k = 0; k < r.size(); k++) if (k && r[k].first == r[k - 1].first) out.p.back() += r[k].second; else { out.to.push_back(r[k].first); out.p.push_back(r[k].second); }
        out.start.push_back(static_cast<uint32_t>(out.to.size()));
    }
    return out;
}

struct Place { Vec x, y, z; };

/// The pull and push on every asset, and the sum that makes the pushes chances. Written to `force` (3 per asset).
inline double forces(const Links& l, const Place& at, float pull, Vec& force) {
    const size_t n = at.x.size();
    std::vector<double> total(n);
    Vec push(n * 3);
    parallel(n, [&](size_t from, size_t to) {
        for (size_t i = from; i < to; i++) {
            const float a = at.x[i], b = at.y[i], c = at.z[i];
            float sum = 0, fx = 0, fy = 0, fz = 0;
#pragma clang loop vectorize(enable)
            for (size_t j = 0; j < n; j++) {
                const float dx = a - at.x[j], dy = b - at.y[j], dz = c - at.z[j], q = 1 / (1 + dx * dx + dy * dy + dz * dz), qq = q * q;
                sum += q; fx += qq * dx; fy += qq * dy; fz += qq * dz;
            }
            total[i] = static_cast<double>(sum) - 1;
            push[i * 3] = fx; push[i * 3 + 1] = fy; push[i * 3 + 2] = fz;
            fx = fy = fz = 0;
            for (size_t k = l.start[i]; k < l.start[i + 1]; k++) {
                const size_t j = l.to[k];
                const float dx = a - at.x[j], dy = b - at.y[j], dz = c - at.z[j], f = pull * l.p[k] / (1 + dx * dx + dy * dy + dz * dz);
                fx += f * dx; fy += f * dy; fz += f * dz;
            }
            force[i * 3] = fx; force[i * 3 + 1] = fy; force[i * 3 + 2] = fz;
        }
    });
    double z = 0;
    for (double v : total) z += v;
    for (size_t i = 0; i < n * 3; i++) force[i] = 4 * (force[i] - push[i] / static_cast<float>(z));
    return z;
}

/// Step 4. `home` marks assets that already had a place, which a spring of strength `hold` keeps near it.
inline void arrange(const Links& l, Place& at, const std::vector<uint8_t>& home, float hold, int early, int steps, float pull) {
    const size_t n = at.x.size();
    const Place was = at;
    Vec force(n * 3), speed(n * 3), gain(n * 3, 1.0f);
    const float rate = std::max(50.0f, static_cast<float>(n) / 12);
    for (int s = 0; s < early + steps; s++) {
        forces(l, at, s < early ? 12 : pull, force);
        const float keep = s < early ? 0.5f : 0.8f;
        Vec* axis[3] = {&at.x, &at.y, &at.z};
        const Vec* from[3] = {&was.x, &was.y, &was.z};
        for (size_t c = 0; c < 3; c++) for (size_t i = 0; i < n; i++) {
            const size_t k = i * 3 + c;
            const float g = force[k] + (home[i] ? hold / static_cast<float>(n) * ((*axis[c])[i] - (*from[c])[i]) : 0);
            gain[k] = std::max(0.01f, (g > 0) != (speed[k] > 0) ? gain[k] + 0.2f : gain[k] * 0.8f);
            speed[k] = keep * speed[k] - rate * gain[k] * g;
            (*axis[c])[i] += std::clamp(speed[k], -5.0f, 5.0f);
        }
    }
}

}  // namespace universe
