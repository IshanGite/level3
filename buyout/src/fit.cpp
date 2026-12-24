// Learns how sales, margins and prices of listed companies really move over one to five years, from panel.txt.
//
//   fit freeze DIR FILE      one set of parameters per quarter end, each using only what was known on that day
//   fit score DIR FROM TO [KEEP]   forecasts made with parameters a horizon old, scored on outcomes in quarters FROM to TO
//
// For each of three things (log sales, margin, price premium) the change over h years is
//     mean(company, h) + scale(company) * h^(kappa/2) * Student-t
// kappa says how surprises build up: 1 is a random walk, near 0 is noise that comes back, above 1 is momentum.
#include <algorithm>
#include <array>
#include <atomic>
#include <cstdio>
#include <cstring>
#include <map>
#include <string>
#include <thread>
#include "ad.hpp"
#include "deal.hpp"
#include "rules.hpp"

using namespace buyout;
using ad::D4;
using V = ad::Var<D4>;

struct Pair { int from, to, h; };
struct Data { std::vector<Row> row; std::vector<Pair> pair; std::vector<double> five; };        // five: the Treasury yield each quarter end

static Data load(const std::string& dir) {
    Data d;
    FILE* f = std::fopen((dir + "/panel.txt").c_str(), "r");
    if (!f) { std::fprintf(stderr, "no panel.txt\n"); std::exit(1); }
    Row r;
    std::map<std::pair<int, int>, int> at;
    while (std::fscanf(f, "%d %d %d %lf %lf %lf %lf %lf %lf %lf %lf", &r.t, &r.cik, &r.sector, &r.s, &r.m, &r.g, &r.b, &r.x, &r.da, &r.w, &r.r) == 11) {
        at[{r.cik, r.t}] = static_cast<int>(d.row.size());
        d.row.push_back(r);
    }
    std::fclose(f);
    f = std::fopen((dir + "/quarters.txt").c_str(), "r");
    int t; char day[16]; double y;
    while (f && std::fscanf(f, "%d %15s %lf", &t, day, &y) == 3) d.five.push_back(y);
    if (f) std::fclose(f);
    for (int i = 0; i < static_cast<int>(d.row.size()); i++)
        for (int h = 1; h <= 5; h++) {
            auto j = at.find({d.row[i].cik, d.row[i].t + 4 * h});
            if (j != at.end()) d.pair.push_back({i, j->second, h});
        }
    return d;
}

// The price rule: what the market pays for a dollar of sales, given margin, growth, stock pay and capex, sector by sector.
static void price_rule(const std::vector<Row>& row, int upto, Params& p) {
    std::map<int, std::vector<const Row*>> cell;
    for (const Row& r : row) if (r.t <= upto) cell[r.t * SECTORS + r.sector].push_back(&r);
    std::array<double, LOOKS> beta{};
    std::map<int, double> level;
    auto fitted = [&](const Row& r) { const auto l = looks(r); double s = 0; for (int k = 0; k < LOOKS; k++) s += beta[k] * l[k]; return s; };
    double width = 0.6;
    for (int round = 0; round < 30; round++) {
        double a[LOOKS][LOOKS + 1] = {};
        for (int k = 0; k < LOOKS; k++) a[k][k] = 1;
        double dev = 0, n = 0;
        for (auto& [c, rs] : cell) {
            std::vector<double> w(rs.size(), 1);
            if (round) for (size_t i = 0; i < rs.size(); i++) { const double e = (rs[i]->s - level[c] - fitted(*rs[i])) / width; w[i] = 5 / (4 + e * e); }
            std::array<double, LOOKS + 1> mean{};
            double tot = 0;
            for (size_t i = 0; i < rs.size(); i++) { const auto l = looks(*rs[i]); tot += w[i]; for (int k = 0; k < LOOKS; k++) mean[k] += w[i] * l[k]; mean[LOOKS] += w[i] * rs[i]->s; }
            for (double& m : mean) m /= tot;
            for (size_t i = 0; i < rs.size(); i++) {
                const auto l = looks(*rs[i]);
                for (int k = 0; k < LOOKS; k++) { for (int j = 0; j < LOOKS; j++) a[k][j] += w[i] * (l[k] - mean[k]) * (l[j] - mean[j]); a[k][LOOKS] += w[i] * (l[k] - mean[k]) * (rs[i]->s - mean[LOOKS]); }
            }
            level[c] = mean[LOOKS];
            for (int k = 0; k < LOOKS; k++) level[c] -= beta[k] * mean[k];
        }
        for (int k = 0; k < LOOKS; k++) for (int j = 0; j < LOOKS; j++) if (j != k) { const double m = a[j][k] / a[k][k]; for (int q = k; q <= LOOKS; q++) a[j][q] -= m * a[k][q]; }
        for (int k = 0; k < LOOKS; k++) beta[k] = a[k][LOOKS] / a[k][k];
        for (auto& [c, rs] : cell) {
            double s = 0, tot = 0;
            for (const Row* r : rs) { const double e = r->s - fitted(*r), z = round ? (e - level[c]) / width : 0, w = 5 / (4 + z * z); s += w * e; tot += w; }
            level[c] = s / tot;
            for (const Row* r : rs) { const double e = r->s - fitted(*r) - level[c]; dev += std::min(e * e, 9 * width * width); n++; }
        }
        width = 0.8 * std::sqrt(dev / n);
    }
    p.beta = beta;
    p.level.assign(static_cast<size_t>(upto + 1) * SECTORS, 0);
    for (auto& [c, l] : level) p.level[c] = l;
}

// Shocks every company in a sector shares in the same year: to its value (the market) and to its sales (the economy).
// They are measured on sector medians and taken out before the company's own movements are learned.
struct Shared { std::map<std::array<int, 3>, double> sales; };
static Shared shared_shocks(const Data& d, int upto, Params& p) {
    std::map<std::array<int, 3>, std::array<std::vector<double>, 2>> cell;
    for (const Pair& q : d.pair) if (d.row[q.to].t <= upto) {
        const Row &a = d.row[q.from], &b = d.row[q.to];
        auto& c = cell[{a.t, a.sector, q.h}];
        c[0].push_back(b.s + b.r - a.s - a.r);
        c[1].push_back(b.r - a.r);
    }
    double drift[2] = {}, years = 0, sq[2][6] = {}, n[6] = {};
    std::map<std::array<int, 3>, std::array<double, 2>> mid;
    for (auto& [k, v] : cell) if (v[0].size() >= 15) {
        for (int i = 0; i < 2; i++) { auto& x = v[i]; std::nth_element(x.begin(), x.begin() + x.size() / 2, x.end()); mid[k][i] = x[x.size() / 2]; }
        const double w = std::sqrt(static_cast<double>(v[0].size()));
        for (int i = 0; i < 2; i++) drift[i] += w * mid[k][i];
        years += w * k[2];
    }
    Shared out;
    for (auto& [k, v] : mid) {
        const double w = std::sqrt(static_cast<double>(cell[k][0].size()));
        n[k[2]] += w;
        for (int i = 0; i < 2; i++) { const double e = v[i] - drift[i] / years * k[2]; sq[i][k[2]] += w * e * e; if (i) out.sales[k] = e; }
    }
    p.market = std::sqrt(sq[0][1] / n[1]);
    p.economy = std::sqrt(sq[1][1] / n[1]);
    return out;
}

// Student-t log likelihood of a standardised surprise. Its slope against the tail number nu needs digamma, done by difference.
static double shape(double nu) { return std::lgamma((nu + 1) / 2) - std::lgamma(nu / 2) - 0.5 * std::log(nu * M_PI); }

struct Batch { D4 x[24]; D4 y, h, w; int sector[4]; };

template <int PART> static double loss(const std::vector<Batch>& bs, const std::vector<double>& at, std::vector<double>& grad, const std::vector<double>& prior) {
    auto& tape = ad::Tape<D4>::now();
    double total = 0;
    grad.assign(at.size(), 0);
    const int shared = static_cast<int>(at.size()) - SECTORS;
    std::vector<V> q(static_cast<size_t>(shared));
    for (const Batch& b : bs) {
        tape.clear();
        for (int i = 0; i < shared; i++) q[i] = V::input(D4(at[i]));
        D4 base;
        for (int l = 0; l < 4; l++) base.set(l, at[static_cast<size_t>(shared + b.sector[l])]);
        const V sec = V::input(base);
        const V nu = V(2.5) + exp(q[0]), kappa = q[1];
        const auto [mean, spread] = motion<PART>(b.x, V(b.h), sec, q.data());
        const V scale = log(spread) + kappa * V(log(b.h)) * V(0.5), z = (V(b.y) - mean) / exp(scale);
        D4 c, dc;
        for (int l = 0; l < 4; l++) { const double n = nu.v[l]; c.set(l, shape(n)); dc.set(l, (shape(n + 1e-4) - shape(n - 1e-4)) / 2e-4); }
        const V ll = ad::node(c, nu, dc) - scale - (nu + V(1.0)) * V(0.5) * log(V(1.0) + z * z / nu);
        total -= (ll.v * b.w).sum();
        tape.back(ll.i, -b.w);
        for (int i = 0; i < shared; i++) grad[i] += q[i].slope().sum();
        for (int l = 0; l < 4; l++) grad[static_cast<size_t>(shared + b.sector[l])] += sec.slope()[l];
    }
    double mean = 0;
    for (int s = 0; s < SECTORS; s++) mean += at[shared + s] / SECTORS;
    for (int s = 0; s < SECTORS; s++) { const double d = at[shared + s] - mean, k = 1 / (prior[0] * prior[0]); total += k * d * d / 2; grad[shared + s] += k * d; }
    return total;
}

// Limited-memory BFGS: remembers the last few steps to guess the curvature, then walks downhill.
template <int PART> static std::vector<double> climb(const std::vector<Batch>& bs, std::vector<double> x, const std::vector<double>& prior) {
    const size_t n = x.size();
    std::vector<double> g, g1, d(n);
    std::vector<std::vector<double>> S, Y;
    double f = loss<PART>(bs, x, g, prior);
    for (int it = 0; it < 200; it++) {
        d = g;
        std::vector<double> al(S.size());
        auto dot = [&](const std::vector<double>& a, const std::vector<double>& b) { double s = 0; for (size_t i = 0; i < n; i++) s += a[i] * b[i]; return s; };
        for (size_t k = S.size(); k-- > 0;) { al[k] = dot(S[k], d) / dot(S[k], Y[k]); for (size_t i = 0; i < n; i++) d[i] -= al[k] * Y[k][i]; }
        const double scale = S.empty() ? 0.05 / std::sqrt(dot(g, g)) : dot(S.back(), Y.back()) / dot(Y.back(), Y.back());
        for (double& v : d) v *= scale;
        for (size_t k = 0; k < S.size(); k++) { const double b = dot(Y[k], d) / dot(S[k], Y[k]); for (size_t i = 0; i < n; i++) d[i] += (al[k] - b) * S[k][i]; }
        double step = 1, f1 = 0;
        const double slope = dot(g, d);
        std::vector<double> x1(n);
        for (int t = 0;; t++, step /= 2) {
            for (size_t i = 0; i < n; i++) x1[i] = x[i] - step * d[i];
            f1 = loss<PART>(bs, x1, g1, prior);
            if (std::isfinite(f1) && f1 <= f - 1e-4 * step * slope) break;
            if (t > 25) return x;
        }
        std::vector<double> s(n), y(n);
        for (size_t i = 0; i < n; i++) { s[i] = x1[i] - x[i]; y[i] = g1[i] - g[i]; }
        if (dot(s, y) > 1e-12) { S.push_back(s); Y.push_back(y); if (S.size() > 12) { S.erase(S.begin()); Y.erase(Y.begin()); } }
        const double gain = f - f1;
        x = x1; g = g1; f = f1;
        if (gain < 1e-6 * std::fabs(f)) break;
    }
    return x;
}

// Everything known by quarter `upto`: a pair counts only once its outcome is in.
static Params learn(const Data& d, int upto) {
    Params p;
    price_rule(d.row, upto, p);
    const Shared common = shared_shocks(d, upto, p);
    auto grown = [&](const Row& a, const Row& b, int h) { const auto c = common.sales.find({a.t, a.sector, h}); return std::clamp(b.r - a.r - (c == common.sales.end() ? 0 : c->second), -3.0, 3.0); };
    std::vector<const Pair*> use;
    for (const Pair& q : d.pair) if (d.row[q.to].t <= upto) use.push_back(&q);
    auto batches = [&](auto fill) {
        std::vector<Batch> bs((use.size() + 3) / 4);
        for (size_t i = 0; i < bs.size() * 4; i++) {
            const Pair& q = *use[std::min(i, use.size() - 1)];
            const Row &a = d.row[q.from], &b = d.row[q.to];
            Batch& o = bs[i / 4];
            const int l = static_cast<int>(i % 4);
            const auto x = traits(a, premium(a, p));
            for (int k = 0; k < TRAITS; k++) o.x[k].set(l, x[k]);
            o.h.set(l, q.h);
            o.sector[l] = a.sector;
            // Quarter ends overlap, and so do horizons: count each company once a year per horizon.
            o.w.set(l, i < use.size() ? 0.25 : 0);
            fill(o, l, a, b, q.h);
        }
        return bs;
    };
    auto start = [](std::initializer_list<double> v) { std::vector<double> x(v); x.resize(x.size() + SECTORS, 0); return x; };
    p.sales = climb<SALES>(batches([&](Batch& o, int l, const Row& a, const Row& b, int h) { o.y.set(l, grown(a, b, h)); }),
                           start({0.5, 1.0, -2.0, -0.1, 1.0, 1.0, 0.3, 0.2, 0.5, 0.0, 0.5}), {0.03});
    auto miss = [&](const Row& a, const Row& b, int h) { return grown(a, b, h) - expect<SALES>(a, p, h); };
    p.margin = climb<MARGIN>(batches([&](Batch& o, int l, const Row& a, const Row& b, int h) { o.y.set(l, b.m - a.m); o.x[TRAITS].set(l, miss(a, b, h)); }),
                             start({0.5, 0.2, -3.0, -0.2, 2.0, 1.0, 0.3, -0.2, -0.5, 0.0, 0.1, 0.0}), {0.03});
    p.premium = climb<PREMIUM>(batches([&](Batch& o, int l, const Row& a, const Row& b, int h) {
        const double sales = miss(a, b, h);
        o.y.set(l, premium(b, p) - premium(a, p));
        o.x[TRAITS].set(l, sales);
        o.x[TRAITS + 1].set(l, b.m - a.m - expect<MARGIN>(a, p, h, sales));
    }), start({0.8, 0.2, -1.0, -0.05, 0.5, 0.5, 0.2, -0.5, 0.0, -0.3, -1.0}), {0.03});
    return p;
}

// The history holds seven strong years and only the companies that lived through them, so the rules alone say that buying
// everything beats the Treasury by far. No market offers that. One drift, the same for every company, is taken off prices so
// that the whole market, weighted by value and with no debt, is expected to earn the Treasury yield plus EXTRA.
constexpr double EXTRA = 0.05;
static void settle(const Data& d, int upto, Params& p) {
    Shocks z(1024, 3);
    double value = 0, cash = 0, weight = 0;
    for (const Row& r : d.row) if (r.t == upto) {
        const Futures f(r, p, z);
        Terms t;
        t.in[PRICE] = 1; t.in[CAPEX] = r.x; t.in[TAX] = 0.24;
        t.kept = t.sell_cost = 0;
        const Result o = run(f, t, z.n);
        double v = 0, c = 0;
        for (int i = 0; i < z.n; i++) { v += std::min(o.value[i], 20.0f); c -= std::clamp(o.debt[i], -20.0f, 20.0f); }
        const double w = std::exp(r.s + r.r - 21) / z.n;
        value += v * w; cash += c * w; weight += w * z.n;
    }
    p.fair = std::log((std::pow(1 + d.five[static_cast<size_t>(upto)] + EXTRA, 5) - cash / weight) / (value / weight)) / 5;
}

// Every quarter's parameters, a few quarters at a time.
static std::map<int, Params> learn_all(const Data& d, int from, int to) {
    std::map<int, Params> all;
    for (int t = from; t <= to; t++) all[t];
    std::atomic<int> next = from;
    std::vector<std::thread> team;
    for (int i = 0; i < 8; i++) team.emplace_back([&] { for (int t; (t = next++) <= to;) { Params p = learn(d, t); settle(d, t, p); all.at(t) = p; } });
    for (auto& t : team) t.join();
    return all;
}

static void write(FILE* f, int t, const Params& p) {
    auto list = [&](const char* name, const std::vector<double>& v) { std::fprintf(f, "%d %s", t, name); for (double x : v) std::fprintf(f, " %.6g", x); std::fprintf(f, "\n"); };
    list("beta", {p.beta.begin(), p.beta.end()});
    list("shared", {p.market, p.economy, p.fair});
    list("sales", p.sales);
    list("margin", p.margin);
    list("premium", p.premium);
    list("level", {p.level.end() - SECTORS, p.level.end()});
}

// Continuous ranked probability score of a sample: the average miss, less half the sample's own spread. Lower is better.
static double crps(std::vector<float>& s, double y) {
    std::sort(s.begin(), s.end());
    const double n = static_cast<double>(s.size());
    double a = 0, b = 0;
    for (size_t i = 0; i < s.size(); i++) { a += std::fabs(s[i] - y); b += s[i] * (2.0 * static_cast<double>(i) - n + 1); }
    return a / n - b / (n * n);
}

static void score(const Data& d, int from, int to, const char* keep) {
    const std::map<int, Params> known = learn_all(d, 7, to - 4);
    std::vector<std::thread> team;
    std::array<std::string, 6> said;
    for (int h = 1; h <= 5; h++) team.emplace_back([&, h] {
        Shocks z(2048, 7);
        // Three measures: company value, sales, and margin. The rival is what every company did over the same horizon so far.
        const char* name[4] = {"value", "sales", "margin", "raw"};
        double mine[4] = {}, rival[4] = {}, in80[4] = {}, in95[4] = {}, below[4] = {}, r80[4] = {};
        long n = 0;
        std::map<int, std::array<std::vector<float>, 3>> past;
        FILE* rows = keep ? std::fopen((keep + std::to_string(h) + ".txt").c_str(), "w") : nullptr;
        for (const Pair& q : d.pair) {
            const Row &a = d.row[q.from], &b = d.row[q.to];
            if (q.h != h || b.t < from || b.t > to || a.t < 7) continue;
            const Params& p = known.at(a.t);
            if (!past.count(a.t)) {
                auto& o = past[a.t];
                for (const Pair& e : d.pair) if (e.h == std::min(h, (a.t) / 4) && d.row[e.to].t <= a.t) {
                    const Row &u = d.row[e.from], &v = d.row[e.to];
                    o[0].push_back(static_cast<float>(v.s + v.r - u.s - u.r)); o[1].push_back(static_cast<float>(v.r - u.r)); o[2].push_back(static_cast<float>(v.m - u.m));
                }
                for (auto& v : o) { std::sort(v.begin(), v.end()); std::vector<float> s; for (int i = 0; i < 512; i++) s.push_back(v[static_cast<size_t>((i + 0.5) / 512 * static_cast<double>(v.size()))]); v = s; }
            }
            const double truth[4] = {b.s + b.r - a.s - a.r, b.r - a.r, b.m - a.m, b.s + b.r - a.s - a.r};
            const auto w = walk(a, p, z, h);
            // "raw" is value again without the drift that makes the whole market's return fair.
            std::array<std::vector<float>, 4> sample{w[0], w[1], w[2], w[0]};
            for (float& v : sample[3]) v -= static_cast<float>(p.fair * h);
            if (rows) std::fprintf(rows, "%d %d", a.cik, b.t);
            for (int k = 0; k < 4; k++) {
                auto& s = sample[k];
                const auto& o = past[a.t][k % 3];
                const double c = crps(s, truth[k]), e = crps(past[a.t][k % 3], truth[k]);
                mine[k] += c; rival[k] += e;
                auto at = [&](const std::vector<float>& v, double u) { return v[static_cast<size_t>(u * static_cast<double>(v.size()))]; };
                in80[k] += truth[k] >= at(s, 0.1) && truth[k] <= at(s, 0.9);
                in95[k] += truth[k] >= at(s, 0.025) && truth[k] <= at(s, 0.975);
                r80[k] += truth[k] >= at(o, 0.1) && truth[k] <= at(o, 0.9);
                below[k] += truth[k] < at(s, 0.5);
                if (rows) std::fprintf(rows, " %.5f %.5f", c, e);
            }
            if (rows) std::fprintf(rows, "\n");
            n++;
        }
        if (rows) std::fclose(rows);
        if (n) for (int k = 0; k < 4; k++) {
            const double c = static_cast<double>(n);
            char line[256];
            std::snprintf(line, sizeof line, "%dy %-6s n %6ld  miss %.4f  rival %.4f  better %5.1f%%  80%% range holds %.1f%% (rival %.1f%%)  95%% %.1f%%  below middle %.1f%%\n", h, name[k], n, mine[k] / c, rival[k] / c,
                        100 * (1 - mine[k] / rival[k]), 100 * in80[k] / c, 100 * r80[k] / c, 100 * in95[k] / c, 100 * below[k] / c);
            said[h] += line;
        }
    });
    for (auto& t : team) t.join();
    for (const auto& s : said) std::printf("%s", s.c_str());
}

int main(int argc, char** argv) {
    if (argc < 4) return 1;
    const Data d = load(argv[2]);
    if (!std::strcmp(argv[1], "score")) { score(d, std::atoi(argv[3]), std::atoi(argv[4]), argc > 5 ? argv[5] : nullptr); return 0; }
    FILE* f = std::fopen(argv[3], "w");
    int last = 0;
    for (const Row& r : d.row) last = std::max(last, r.t);
    for (const auto& [t, p] : learn_all(d, 7, last)) write(f, t, p);
    std::fclose(f);
}
