// Every fund filing at once: how risky each book is, and which books are most alike.
//
//   books DIR OUT      reads DIR/{factor,trait,filings}.txt
//
// filings.txt, sorted: filing, quarter, day, 1 if it is that manager's newest list for the quarter, then stock and share of the book, one position a line.
//   OUT/risk.txt     filing, share of the book the model covers, daily volatility, beta, the companies' own share of variance, sector it
//                    is most in and how much of it, then the twelve style scores of the whole book
//   OUT/alike.txt    filing, filing, overlap: for each of the newest lists, the eight with the most in common.
//                    Overlap is the sum over stocks of the smaller of the two shares: 1 for the same book, 0 for nothing shared.
#include <algorithm>
#include <cstdio>
#include <map>
#include <string>
#include <thread>
#include <vector>

#include "book.hpp"
#include "data.hpp"

using namespace risk;

struct Filing { int id, quarter, day; bool newest; std::vector<std::pair<int, float>> at; };

template <class F> static void across(size_t n, F f) {
    const unsigned c = std::max(1u, std::thread::hardware_concurrency());
    std::vector<std::thread> pool;
    for (unsigned k = 0; k < c; k++) pool.emplace_back([=] { for (size_t i = k; i < n; i += c) f(i); });
    for (auto& t : pool) t.join();
}

int main(int argc, char** argv) {
    if (argc < 3) { std::fprintf(stderr, "books DIR OUT\n"); return 2; }
    const std::string dir = argv[1], to = argv[2];
    std::vector<Filing> all;
    std::map<int, Mat> market; std::map<int, double> loud;
    int stocks = 0;
    for (Reader r(dir + "/filings.txt"); r.more();) {
        const int id = int(r.num()), q = int(r.num()), d = int(r.num()), last = int(r.num()), i = int(r.num());
        if (all.empty() || all.back().id != id) { all.push_back({id, q, d, last == 1, {}}); market[d]; }
        all.back().at.push_back({i, float(r.num())});
        stocks = std::max(stocks, i + 1);
    }
    for (Reader r(dir + "/factor.txt"); r.more();) {
        const int t = int(r.num()); const double pace = r.num(), jumps = r.num();
        std::array<double, K> sd; Mat f(K, K);
        for (int i = 0; i < 2 * K; i++) r.num();
        for (int i = 0; i < K; i++) { sd[size_t(i)] = r.num(); f[i][i] = sd[size_t(i)] * sd[size_t(i)]; }
        for (int i = 0; i < K; i++) for (int j = 0; j < i; j++) f[i][j] = f[j][i] = r.num() * sd[size_t(i)] * sd[size_t(j)];
        if (auto it = market.find(t); it != market.end()) { it->second = f; loud[t] = pace * jumps; }
    }
    std::map<int, std::vector<Holding>> known;                       // by day: every stock's traits, own < 0 where there are none
    for (Reader r(dir + "/trait.txt"); r.more();) {
        const int t = int(r.num()), i = int(r.num()), g = int(r.num()); r.num(); const double own = r.num();
        Holding h{0, 0, {}}; h.x[0] = 1; h.x[size_t(1 + g)] = 1;
        for (int j = 0; j < STYLES; j++) h.x[size_t(1 + SECTORS + j)] = r.num();
        const auto it = market.find(t);
        if (it == market.end()) continue;
        auto& day = known[t];
        if (day.empty()) day.assign(size_t(stocks), Holding{0, -1, {}});
        h.own = own * own * loud[t];
        if (i < stocks) day[size_t(i)] = h;
    }

    FILE* out = std::fopen((to + "/risk.txt").c_str(), "wb");
    for (const Filing& f : all) {
        const auto& day = known[f.day];
        if (day.empty()) { std::fprintf(stderr, "no traits on day %d\n", f.day); return 1; }
        std::vector<Holding> h; double sum = 0;
        for (auto [i, w] : f.at) if (const Holding& q = day[size_t(i)]; q.own >= 0) { h.push_back(q); h.back().w = w; sum += w; }
        if (h.empty()) continue;
        for (Holding& q : h) q.w /= sum;
        const Mat& F = market[f.day];
        const Book b(std::move(h), F);
        const Split s = b.split();
        int most = 0; for (int g = 1; g < SECTORS; g++) if (s.b[size_t(1 + g)] > s.b[size_t(1 + most)]) most = g;
        std::fprintf(out, "%d %.4f %.6f %.4f %.4f %d %.4f", f.id, sum, std::sqrt(s.variance), dot(s.b.data(), F[0], K) / F[0][0], s.own / s.variance, most, s.b[size_t(1 + most)]);
        for (int j = 0; j < STYLES; j++) std::fprintf(out, " %.3f", s.b[size_t(1 + SECTORS + j)]);
        std::fputc('\n', out);
    }
    std::fclose(out);

    out = std::fopen((to + "/alike.txt").c_str(), "wb");
    std::map<int, std::vector<const Filing*>> quarters;
    for (const Filing& f : all) if (f.newest) quarters[f.quarter].push_back(&f);
    for (auto& [q, list] : quarters) {
        // Most pairs of books share little, so go by stock: only the holdings two books have in common are ever touched.
        std::vector<std::vector<std::pair<int, float>>> held(static_cast<size_t>(stocks));
        for (size_t a = 0; a < list.size(); a++) for (auto [i, w] : list[a]->at) held[size_t(i)].push_back({int(a), w});
        std::vector<std::vector<std::pair<float, size_t>>> top(list.size());
        across(list.size(), [&](size_t a) {
            std::vector<double> sum(list.size(), 0);
            for (auto [i, w] : list[a]->at) for (auto [b, x] : held[size_t(i)]) sum[size_t(b)] += double(std::min(w, x));
            std::vector<std::pair<float, size_t>> s;
            for (size_t b = 0; b < sum.size(); b++) if (b != a && sum[b] > 0) s.push_back({float(sum[b]), b});
            const size_t k = std::min<size_t>(8, s.size());
            std::partial_sort(s.begin(), s.begin() + long(k), s.end(), [](auto x, auto y) { return x.first != y.first ? x.first > y.first : x.second < y.second; });
            s.resize(k); top[a] = std::move(s);
        });
        for (size_t a = 0; a < list.size(); a++) for (auto [s, b] : top[a]) std::fprintf(out, "%d %d %.4f\n", list[a]->id, list[b]->id, double(s));
        std::printf("quarter %d: %zu books\n", q, list.size());
    }
    std::fclose(out);
}
