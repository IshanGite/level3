#include "model.hpp"

#include <algorithm>
#include <cmath>

namespace risk {

static double fade(double life, double days) { return std::exp2(-days / life); }

Model::Model(int stocks, Knobs k) : F(K, K), knobs(k), stock_(size_t(stocks)), info(W, W), eta(size_t(W)), slow(K, K), fast(K, K) {
    // A plain starting guess, worth twenty days of evidence and faded out like any other.
    for (int i = 0; i < K; i++) {
        const double sd = i == 0 ? 0.010 : i <= SECTORS ? 0.007 : 0.003;
        F[i][i] = sd * sd;
        slow[i][i] = fast[i][i] = 20 * sd * sd;
    }
    slow_n = fast_n = 20;
    for (int d = 0; d < LAG; d++) for (int i = 0; i < K; i++) info[d * K + i][d * K + i] = 1 / F[i][i];
}

void Model::decay(Stock& s, int day) const {
    if (day <= s.seen) return;
    const double a = fade(knobs.own_life, day - s.seen);
    s.own *= a; s.own_n *= a; s.all *= a; s.all_n *= a; s.bm *= a; s.mm *= a;
    s.seen = day;
}

double Model::beta(int stock) const {
    const Stock& s = stock_[size_t(stock)];
    const double prior = 20 * 1e-4;                                 // twenty days of a 1% market, at a beta of one
    return (s.bm + prior) / (s.mm + prior);
}

void Model::traits(int day, std::span<const Trait> t) {
    Month m;
    m.day = day;
    m.at.assign(stock_.size(), -1);
    m.rows.reserve(t.size());
    std::vector<std::array<double, STYLES>> raw;
    double total = 0;
    for (const Trait& q : t) {
        Stock& s = stock_[size_t(q.stock)];
        decay(s, day);
        std::array<double, STYLES> v{};
        std::copy(q.v.begin(), q.v.end(), v.begin());
        v[GIVEN] = s.mm > 0 ? beta(q.stock) : NAN;
        v[GIVEN + 1] = s.all_n > 5 ? 0.5 * std::log(s.all / s.all_n + 1e-8) : NAN;
        raw.push_back(v);
        Row r{q.stock, q.cap >= knobs.min_cap, {}};
        r.x[0] = 1;
        r.x[size_t(1 + q.sector)] = 1;
        m.at[size_t(q.stock)] = int(m.rows.size());
        m.rows.push_back(r);
        if (r.teaches) { m.share[size_t(q.sector)] += q.cap; total += q.cap; }
    }
    for (double& s : m.share) s /= std::max(total, 1.0);
    // Each trait becomes a score: clipped at the 1st and 99th percentile, zero for the market as a whole, one deviation wide, never past three.
    for (int j = 0; j < STYLES; j++) {
        std::vector<double> v;
        for (size_t i = 0; i < raw.size(); i++) if (m.rows[i].teaches && std::isfinite(raw[i][size_t(j)])) v.push_back(raw[i][size_t(j)]);
        if (v.size() < 100) continue;
        std::sort(v.begin(), v.end());
        const double lo = v[v.size() / 100], hi = v[v.size() - 1 - v.size() / 100];
        double mean = 0, cap = 0, avg = 0, sq = 0, n = 0;
        for (size_t i = 0; i < raw.size(); i++) if (m.rows[i].teaches && std::isfinite(raw[i][size_t(j)])) {
            const double x = std::clamp(raw[i][size_t(j)], lo, hi);
            mean += x * t[i].cap; cap += t[i].cap; avg += x; sq += x * x; n++;
        }
        mean /= cap; avg /= n;
        const double sd = std::sqrt(std::max(sq / n - avg * avg, 1e-12));
        for (size_t i = 0; i < raw.size(); i++) {
            const double x = raw[i][size_t(j)];
            m.rows[i].x[size_t(1 + SECTORS + j)] = std::isfinite(x) ? std::clamp((std::clamp(x, lo, hi) - mean) / sd, -3.0, 3.0) : 0;
        }
    }
    // What a company with little history is assumed to do on its own: the average for its size tenth, moved by its sector.
    std::vector<std::pair<double, int>> order;
    for (size_t i = 0; i < t.size(); i++) order.push_back({t[i].cap, int(i)});
    std::sort(order.begin(), order.end());
    std::array<double, SECTORS> off{}, off_n{};
    std::vector<double> base(t.size());
    std::vector<double> lv(t.size(), NAN);
    for (size_t i = 0; i < t.size(); i++) { const Stock& s = stock_[size_t(t[i].stock)]; if (s.own_n > 10 && s.own > 0) lv[i] = std::log(s.own / s.own_n); }
    for (size_t b = 0; b < 10; b++) {
        const size_t a = order.size() * b / 10, z = order.size() * (b + 1) / 10;
        double s = 0, n = 0;
        for (size_t k = a; k < z; k++) { const double l = lv[size_t(order[k].second)]; if (std::isfinite(l)) { s += std::exp(l); n++; } }
        const double level = n > 20 ? std::log(s / n) : std::log(6e-4);     // the mean, not the typical: jumps are rare and count
        for (size_t k = a; k < z; k++) { const size_t i = size_t(order[k].second); base[i] = level; if (std::isfinite(lv[i])) { off[size_t(t[i].sector)] += std::exp(lv[i] - level) - 1; off_n[size_t(t[i].sector)]++; } }
    }
    for (size_t i = 0; i < t.size(); i++) { const size_t g = size_t(t[i].sector); stock_[size_t(t[i].stock)].prior = std::exp(base[i]) * (1 + off[g] / (off_n[g] + 20)); }
    if (months.size() == 2) months.erase(months.begin());
    months.push_back(std::move(m));
}

/// Integrate the oldest day out of the joint distribution and open an empty newest one.
void Model::roll() {
    Mat l(K, K);
    for (int i = 0; i < K; i++) for (int j = 0; j <= i; j++) l[i][j] = info[i][j];
    cholesky(l);
    Mat gain(K, W);                                                 // info[0,0]^-1 info[0,·], one column at a time
    std::vector<double> col(size_t(K), 0.0), e0(eta.begin(), eta.begin() + K);
    for (int j = K; j < W; j++) {
        for (int i = 0; i < K; i++) col[size_t(i)] = info[j][i];
        solve(l, col.data());
        for (int i = 0; i < K; i++) gain[i][j] = col[size_t(i)];
    }
    solve(l, e0.data());
    Mat next(W, W);
    std::vector<double> en(size_t(W), 0.0);
    for (int i = K; i < W; i++) {
        double* to = next[i - K];
        for (int j = K; j <= i; j++) to[j - K] = info[i][j];
        for (int k = 0; k < K; k++) axpy(-info[i][k], gain[k] + K, to, i - K + 1);
        en[size_t(i - K)] = eta[size_t(i)] - dot(info[i], e0.data(), K);
    }
    for (int i = 0; i < W; i++) for (int j = 0; j < i; j++) next[j][i] = next[i][j];
    Mat f = F;
    cholesky(f);
    const Mat p = inverse(f);
    const int o = W - K;
    for (int i = 0; i < K; i++) for (int j = 0; j < K; j++) next[o + i][o + j] = p[i][j];
    // Sector returns are measured against the market, so weighted by size they add to nothing.
    if (!months.empty()) for (int i = 0; i < SECTORS; i++) for (int j = 0; j < SECTORS; j++) next[o + 1 + i][o + 1 + j] += months.back().share[size_t(i)] * months.back().share[size_t(j)] * 1e9;
    info = std::move(next);
    eta = std::move(en);
}

void Model::step(int day, std::span<const Close> closes) {
    roll();
    day_ = day;
    struct Obs { int stock, start; double r, gap, var; const Row* row; };
    std::vector<Obs> obs;
    obs.reserve(closes.size());
    for (const Close& c : closes) {
        Stock& s = stock_[size_t(c.stock)];
        const int gap = day - s.day;
        decay(s, day);
        if (s.day >= 0 && gap <= LAG) {
            const Month* m = nullptr;
            for (const Month& q : months) if (q.day <= s.day) m = &q;
            const int at = m ? m->at[size_t(c.stock)] : -1;
            obs.push_back({c.stock, s.day, c.y - s.y, double(gap), own_var(c.stock), at < 0 ? nullptr : &m->rows[size_t(at)]});
        }
        s.day = day; s.y = c.y;
    }
    // Every return ends today, so one that started g days ago touches exactly the last g days: sum by start, then accumulate.
    std::vector<double> mean(size_t(W), 0.0), sum(size_t(K) * (LAG + 1), 0.0), weight(obs.size(), 1.0);
    Mat post, l;
    std::vector<double> b;
    used = 0;
    for (int pass = 0; pass < 3; pass++) {
        std::vector<Mat> g(LAG + 1, Mat(K, K));
        Mat h(LAG + 1, K);
        used = 0;
        for (size_t o = 0; o < obs.size(); o++) {
            const Obs& q = obs[o];
            if (!q.row || !q.row->teaches) continue;
            used++;
            const double w = weight[o] / (q.var * q.gap);
            const double* x = q.row->x.data();
            Mat& to = g[size_t(q.gap)];
            for (int i = 0; i < K; i++) if (x[i] != 0) axpy(w * x[i], x, to[i], i + 1);
            axpy(w * q.r, x, h[int(q.gap)], K);
        }
        for (int s = LAG - 1; s >= 1; s--) { for (size_t i = 0; i < g[0].a.size(); i++) g[size_t(s)].a[i] += g[size_t(s + 1)].a[i]; axpy(1, h[s + 1], h[s], K); }
        l = info; b = eta;
        for (int a = 0; a < LAG; a++) {                             // a, c count days back from today
            const int ra = (LAG - 1 - a) * K;
            axpy(1, h[a + 1], b.data() + ra, K);
            for (int c = a; c < LAG; c++) {                         // the older of the two days decides which returns span both
                const int rc = (LAG - 1 - c) * K;
                const Mat& m = g[size_t(c + 1)];
                for (int i = 0; i < K; i++) for (int j = 0; j < K; j++) l[ra + i][rc + j] += i >= j ? m[i][j] : m[j][i];
            }
        }
        post = l;
        cholesky(l);
        mean = b;
        solve(l, mean.data());
        std::fill(sum.begin(), sum.end(), 0.0);
        for (int gap = 1; gap <= LAG; gap++) for (int i = 0; i < K; i++) sum[size_t(gap * K + i)] = sum[size_t((gap - 1) * K + i)] + mean[size_t((LAG - gap) * K + i)];
        for (size_t o = 0; o < obs.size(); o++) if (obs[o].row) {
            const double e = obs[o].r - dot(obs[o].row->x.data(), sum.data() + int(obs[o].gap) * K, K);
            const double z = std::abs(e) / std::sqrt(obs[o].var * obs[o].gap);
            weight[o] = z > knobs.huber ? knobs.huber / z : 1;
        }
    }
    for (int i = 0; i < W; i++) for (int j = 0; j < i; j++) post[j][i] = post[i][j];
    info = std::move(post);
    eta = std::move(b);

    // What each company did on its own, and how lively all of them are at the moment.
    double zz = 0, zn = 0, jz = 0, jn = 0;
    for (const Obs& q : obs) {
        Stock& s = stock_[size_t(q.stock)];
        const double* m = sum.data() + int(q.gap) * K;
        const double cut = 100 * all_var(q.stock) * q.gap;          // one bad print must not own the estimate
        s.all += std::min(q.r * q.r, cut); s.all_n += q.gap;
        s.bm += std::clamp(q.r, -std::sqrt(cut), std::sqrt(cut)) * m[0]; s.mm += m[0] * m[0];
        if (!q.row) continue;
        const double e = q.r - dot(q.row->x.data(), m, K), e2 = std::min(e * e, 100 * q.var * q.gap);
        if (q.row->teaches) { zz += std::min(e2 / q.var, 16 * q.gap); zn += q.gap; }
        s.own += e2 / pace; s.own_n += q.gap;
        if (q.row->teaches) { jz += std::min(e2 / (q.var * q.gap), 100.0); jn++; }
    }
    if (jn > 200) jumps += (1 - fade(knobs.corr_life, 1)) * (jz / jn - jumps);
    if (zn > 200) pace *= std::exp((1 - fade(knobs.own_pace, 1)) * std::log(std::clamp(zz / zn, 0.2, 5.0)));

    // Factor covariance: second moments of every day's returns, counting how unsure each one still is.
    const Mat cov = inverse(l);
    auto add = [&](Mat& to, double w, int d) {
        for (int i = 0; i < K; i++) for (int j = 0; j < K; j++) to[i][j] += w * (cov[d * K + i][d * K + j] + mean[size_t(d * K + i)] * mean[size_t(d * K + j)]);
    };
    std::copy_n(mean.end() - K, K, fresh.begin());
    std::copy_n(mean.begin(), K, settled.begin());
    const double as = fade(knobs.corr_life, 1), af = fade(knobs.var_life, 1);
    for (double& x : slow.a) x *= as;
    for (double& x : fast.a) x *= af;
    slow_n *= as; fast_n *= af;
    if (day >= LAG) { add(slow, fade(knobs.corr_life, LAG - 1), 0); add(fast, fade(knobs.var_life, LAG - 1), 0); slow_n += fade(knobs.corr_life, LAG - 1); fast_n += fade(knobs.var_life, LAG - 1); }
    Mat s = slow, f = fast;
    double fn = fast_n;
    for (int d = 1; d < LAG; d++) if (day - (LAG - 1 - d) > 0) { const int age = LAG - 1 - d; add(s, fade(knobs.corr_life, age), d); add(f, fade(knobs.var_life, age), d); fn += fade(knobs.var_life, age); }
    for (int i = 0; i < K; i++) for (int j = 0; j < K; j++)
        F[i][j] = s[i][j] / std::sqrt(s[i][i] * s[j][j]) * std::sqrt(f[i][i] * f[j][j]) / fn;
    for (int i = 0; i < K; i++) F[i][i] *= 1 + 1e-6;
}

}  // namespace risk
