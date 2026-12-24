// Native runs of the engine over the whole history.
//   fit score DIR FROM TO [knob=value ...]    forecasts made on days FROM..TO against what then happened
//                                             also on real fund books, if DIR has books.txt
//   fit factors DIR                           day, market return as known that day
//   fit export DIR OUT                        what the screens need: OUT/factor.txt by day, OUT/trait.txt by month end
#include <chrono>
#include <cstring>
#include <map>
#include <random>

#include "data.hpp"

using namespace risk;

namespace {

struct Tally {
    double n = 0, zz = 0, o95 = 0, o99 = 0, b95 = 0, b99 = 0, q = 0, q_beta = 0, q_flat = 0, zz_beta = 0, zz_flat = 0;
    std::vector<double> z;                                              // return over forecast deviation
    std::map<std::string, std::array<double, 3>> month;                 // sum of loss gaps against each simple model, and count
};

constexpr double L95 = 1.70, L99 = 2.65;                            // how far down the limits sit, set on 2020 to 2024

struct Leg { int stock; double w; };

struct Guess { double model, beta, flat; };

/// Tomorrow's variance of a portfolio: by the factor model, by market betas alone, and by own volatility with one correlation.
bool guess(const Model& m, const std::vector<Leg>& p, double rho, Guess& g) {
    std::array<double, K> b{};
    double own = 0, wb = 0, resid = 0, v = 0, a = 0;
    for (const Leg& l : p) {
        const Row* r = m.row(l.stock);
        if (!r) return false;
        axpy(l.w, r->x.data(), b.data(), K);
        own += l.w * l.w * m.jump_var(l.stock);
        const double all = m.all_var(l.stock), beta = m.beta(l.stock);
        wb += l.w * beta;
        resid += l.w * l.w * std::max(all - beta * beta * m.F[0][0], 0.1 * all);
        v += l.w * l.w * all; a += l.w * std::sqrt(all);
    }
    g.model = quad(m.F, b.data()) + own;
    g.beta = wb * wb * m.F[0][0] + resid;
    g.flat = (1 - rho) * v + rho * a * a;
    return true;
}

}  // namespace

int main(int argc, char** argv) {
    if (argc < 3) { std::fprintf(stderr, "fit score DIR FROM TO [knob=value ...] | fit factors DIR | fit export DIR OUT\n"); return 2; }
    const std::string cmd = argv[1];
    const auto t0 = std::chrono::steady_clock::now();
    const Data d = load(argv[2]);
    Knobs k;
    const std::string from = argc > 3 ? argv[3] : "", to = argc > 4 ? argv[4] : "";
    for (int i = 5; i < argc; i++) {
        const std::string a = argv[i]; const size_t e = a.find('='); const double v = std::atof(a.c_str() + e + 1); const std::string n = a.substr(0, e);
        std::map<std::string, double*> at{{"corr", &k.corr_life}, {"var", &k.var_life}, {"own", &k.own_life}, {"pace", &k.own_pace}, {"prior", &k.own_prior}, {"huber", &k.huber}, {"cap", &k.min_cap}};
        if (!at.count(n)) { std::fprintf(stderr, "no knob %s\n", n.c_str()); return 2; }
        *at[n] = v;
    }
    const auto t1 = std::chrono::steady_clock::now();
    Model m(d.stocks, k);
    std::map<std::string, Tally> out;
    std::mt19937_64 rng(7);
    const int days = int(d.days.size());
    // Real books: what each manager last reported, from the day the filing became public.
    std::map<int, std::vector<std::pair<int, std::vector<Leg>>>> filed;    // by day: manager, holdings
    if (FILE* f = std::fopen((std::string(argv[2]) + "/books.txt").c_str(), "rb")) {
        std::fclose(f);
        int last = -1;
        for (Reader r(std::string(argv[2]) + "/books.txt"); r.more();) {
            const int t = int(r.num()), who = int(r.num()), b = int(r.num()), i = int(r.num()); const double v = r.num();
            if (b != last) { filed[t].push_back({who, {}}); last = b; }
            filed[t].back().second.push_back({i, v});
        }
    }
    std::map<int, std::vector<Leg>> held;
    double rho_num = 0.3 * 20, rho_den = 20;
    FILE *ff = nullptr, *ft = nullptr;
    if (cmd == "export") { ff = std::fopen((from + "/factor.txt").c_str(), "wb"); ft = std::fopen((from + "/trait.txt").c_str(), "wb"); if (!ff || !ft) return 1; }
    for (int t = 0; t < days; t++) {
        m.step(t, d.closes[size_t(t)]);
        if (ff) {
            std::fprintf(ff, "%d %.5g %.5g", t, m.pace, m.jumps);
            for (double x : m.fresh) std::fprintf(ff, " %.4g", x);
            for (double x : m.settled) std::fprintf(ff, " %.4g", t >= LAG ? x : 0.0);
            for (int i = 0; i < K; i++) std::fprintf(ff, " %.6g", std::sqrt(m.F[i][i]));
            for (int i = 0; i < K; i++) for (int j = 0; j < i; j++) std::fprintf(ff, " %.4f", m.F[i][j] / std::sqrt(m.F[i][i] * m.F[j][j]));
            std::fputc('\n', ff);
        }
        if (cmd == "factors") { std::printf("%s %.6f %.6f %d\n", d.days[size_t(t)].c_str(), m.fresh[0], t >= LAG ? m.settled[0] : 0.0, m.used); }
        if (!d.traits[size_t(t)].empty()) m.traits(t, d.traits[size_t(t)]);
        if (ft && !d.traits[size_t(t)].empty()) for (const Trait& q : d.traits[size_t(t)]) {
            const Row& r = *m.row(q.stock);
            std::fprintf(ft, "%d %d %d %.0f %.5g", t, q.stock, q.sector, q.cap, std::sqrt(m.own_var(q.stock) / m.pace));
            for (int j = 0; j < STYLES; j++) std::fprintf(ft, " %.3f", r.x[size_t(1 + SECTORS + j)]);
            std::fputc('\n', ft);
        }
        if (cmd != "score" || m.months.empty()) continue;
        // Average correlation, for the simplest rival: how much a broad equal-weight basket moved against its members' own volatility.
        double ew = 0, sa = 0, sv = 0, n = 0;
        if (t > 0) for (const Close& c : d.closes[size_t(t)]) if (const float y0 = d.at(t - 1, c.stock); std::isfinite(y0)) if (const Row* r = m.row(c.stock); r && r->teaches) {
            const double v = m.all_var(c.stock); ew += std::clamp(c.y - y0, -0.3, 0.3); sa += std::sqrt(v); sv += v; n++; }
        if (n > 100) { rho_num = rho_num * 0.99 + (ew * ew - sv) / (sa * sa); rho_den = rho_den * 0.99 + 1; }
        const double rho = std::clamp(rho_num / rho_den, 0.02, 0.9);
        if (filed.count(t)) for (auto& [who, legs] : filed[t]) held[who] = legs;
        const std::string& day = d.days[size_t(t)];
        if (day < from || day > to) continue;
        for (const int h : {1, 10}) {
            if (t + h >= days || (h > 1 && t % h)) continue;
            // Only names that printed on both days can be scored. The choice uses no size or sign of the return.
            struct Pick { int stock; double r; const Row* row; };
            std::vector<Pick> all;
            for (const Close& c : d.closes[size_t(t)]) if (const float y1 = d.at(t + h, c.stock); std::isfinite(y1)) if (const Row* r = m.row(c.stock); r && r->teaches) all.push_back({c.stock, y1 - c.y, r});
            if (all.size() < 100) continue;
            auto score = [&](const std::string& name, const std::vector<std::pair<int, double>>& legs) {
                std::vector<Leg> p; double r = 0;
                for (auto [i, w] : legs) { p.push_back({all[size_t(i)].stock, w}); r += w * std::expm1(all[size_t(i)].r); }
                Guess g;
                if (!guess(m, p, rho, g)) return;
                const double hh = h;
                Tally& s = out[name + (h == 1 ? " 1d" : " 10d")];
                const double z = r / std::sqrt(g.model * hh), qm = std::log(g.model * hh) + z * z, qb = std::log(g.beta * hh) + r * r / (g.beta * hh), qf = std::log(g.flat * hh) + r * r / (g.flat * hh);
                s.n++; s.z.push_back(z); s.zz += z * z; s.b95 += z < -L95; s.b99 += z < -L99; s.o95 += r / std::sqrt(g.beta * hh) < -L95; s.o99 += r / std::sqrt(g.beta * hh) < -L99; s.q += qm; s.q_beta += qb; s.q_flat += qf;
                s.zz_beta += r * r / (g.beta * hh); s.zz_flat += r * r / (g.flat * hh);
                auto& mo = s.month[day.substr(0, 7)]; mo[0] += qb - qm; mo[1] += qf - qm; mo[2]++;
            };
            const int N = int(all.size());
            auto some = [&](int n2) { std::vector<int> v; while (int(v.size()) < n2) { const int i = int(rng() % size_t(N)); if (std::find(v.begin(), v.end(), i) == v.end()) v.push_back(i); } return v; };
            std::vector<std::pair<int, double>> legs;
            for (int i = 0; i < N; i++) legs.push_back({i, 1.0 / N});
            score("every name", legs);
            for (int s = 0; s < SECTORS; s++) { legs.clear(); for (int i = 0; i < N; i++) if (all[size_t(i)].row->x[size_t(1 + s)] == 1) legs.push_back({i, 1}); if (legs.size() < 10) continue; for (auto& l : legs) l.second /= double(legs.size()); score("one sector", legs); }
            for (int j = 0; j < STYLES; j++) {
                std::vector<int> o(static_cast<size_t>(N)); for (int i = 0; i < N; i++) o[size_t(i)] = i;
                std::sort(o.begin(), o.end(), [&](int a, int b) { const double x = all[size_t(a)].row->x[size_t(1 + SECTORS + j)], y = all[size_t(b)].row->x[size_t(1 + SECTORS + j)]; return x != y ? x < y : all[size_t(a)].stock < all[size_t(b)].stock; });
                legs.clear(); const int q = N / 5; for (int i = 0; i < q; i++) { legs.push_back({o[size_t(i)], -1.0 / q}); legs.push_back({o[size_t(N - 1 - i)], 1.0 / q}); }
                score("top fifth less bottom fifth", legs);
            }
            for (int r = 0; r < 10; r++) { legs.clear(); for (int i : some(30)) legs.push_back({i, 1.0 / 30}); score("30 random names", legs); }
            for (int r = 0; r < 10; r++) { legs.clear(); int s = 0; for (int i : some(60)) legs.push_back({i, (s++ % 2 ? -1 : 1) / 30.0}); score("30 long, 30 short", legs); }
            if (!held.empty()) {
                std::vector<int> at(size_t(d.stocks), -1), who;
                for (int i = 0; i < N; i++) at[size_t(all[size_t(i)].stock)] = i;
                for (auto& [w, _] : held) who.push_back(w);
                for (int r = 0; r < 100; r++) {                     // the part of the book that printed on both days
                    double in = 0, sum = 0; legs.clear();
                    for (const Leg& l : held[who[rng() % who.size()]]) { sum += l.w; if (const int i = at[size_t(l.stock)]; i >= 0) { legs.push_back({i, l.w}); in += l.w; } }
                    if (legs.size() < 8 || in < 0.2 * sum) continue;
                    for (auto& l : legs) l.second /= in;
                    score("real fund books", legs);
                }
            }
            for (int i : some(20)) score("one name", {{i, 1.0}});
        }
    }
    const auto t2 = std::chrono::steady_clock::now();
    auto ms = [](auto a, auto b) { return double(std::chrono::duration_cast<std::chrono::milliseconds>(b - a).count()); };
    std::fprintf(stderr, "read %.0f ms, ran %.0f ms\n", ms(t0, t1), ms(t1, t2));
    if (cmd == "score") {
        std::printf("%-32s %7s %6s %6s %6s | %6s %6s | %9s %6s %9s %6s\n", "portfolio", "n", "bias", "b95%", "b99%", "beta", "flat", "vs beta", "t", "vs flat", "t");
        for (auto& [name, s] : out) {
            double t[2];
            for (int j = 0; j < 2; j++) { double a = 0, b = 0, n = double(s.month.size()); for (auto& [_, v] : s.month) { const double x = v[size_t(j)] / v[2]; a += x; b += x * x; } a /= n; t[j] = a / std::sqrt((b / n - a * a) / (n - 1)); }
            std::sort(s.z.begin(), s.z.end());
            const size_t z1 = s.z.size() / 100, z5 = s.z.size() / 20;
            double worst = 0; for (size_t i = 0; i < z5; i++) worst -= s.z[i] / double(z5);
            std::printf("[%.3f %.3f %.3f] ", -s.z[z5], -s.z[z1], worst);
            std::printf("%-32s %7.0f %6.3f %6.2f %6.2f | %6.3f %6.3f | %9.4f %6.1f %9.4f %6.1f\n", name.c_str(), s.n, std::sqrt(s.zz / s.n), 100 * s.b95 / s.n, 100 * s.b99 / s.n, std::sqrt(s.zz_beta / s.n), std::sqrt(s.zz_flat / s.n), (s.q_beta - s.q) / s.n, t[0], (s.q_flat - s.q) / s.n, t[1]);
        }
    }
}
