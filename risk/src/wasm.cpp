// The browser's door: doubles in, doubles out. The page writes n numbers at input(n), calls a function, and reads as many
// numbers back from output() as the call returned.
//
//   in   market[K*(K+1)/2]: each factor's daily volatility on the diagonal, correlations below it, row by row
//        then for each holding: share of capital, own variance a day, K traits
#include <cmath>
#include <vector>

#include "book.hpp"

#define DOOR(name) __attribute__((export_name(name), visibility("default")))

static std::vector<double> in, out;

static risk::Book read(int holdings) {
    using namespace risk;
    const double* p = in.data();
    Mat f(K, K);
    for (int i = 0; i < K; i++) for (int j = 0; j <= i; j++) f[i][j] = *p++;
    std::vector<double> sd;
    for (int i = 0; i < K; i++) sd.push_back(f[i][i]);
    for (int i = 0; i < K; i++) for (int j = 0; j <= i; j++) f[i][j] = f[j][i] = sd[size_t(i)] * sd[size_t(j)] * (i == j ? 1 : f[i][j]);
    std::vector<Holding> h(size_t(holdings), Holding{});
    for (Holding& q : h) { q.w = *p++; q.own = *p++; for (double& x : q.x) x = *p++; }
    return Book(std::move(h), std::move(f));
}

extern "C" {
DOOR("input") double* input(int n) { in.assign(size_t(n), 0.0); return in.data(); }
DOOR("output") const double* output() { return out.data(); }

/// variance a day, the part from the companies themselves, exposures[K], variance by factor[K], variance by holding[n]
DOOR("split") int split(int holdings) {
    const risk::Split s = read(holdings).split();
    out = {s.variance, s.own};
    out.insert(out.end(), s.b.begin(), s.b.end());
    out.insert(out.end(), s.factor.begin(), s.factor.end());
    out.insert(out.end(), s.part.begin(), s.part.end());
    return int(out.size());
}

/// found, proven, fewer trades than this are ruled out, cases, variance after, trades, (holding, new share)..., proof...
DOOR("trim") int trim(int holdings, double target, int budget) {
    const risk::Trim t = read(holdings).trim(target, budget);
    out = {double(t.found), double(t.proven), double(t.least), double(t.nodes), t.variance, double(t.trades.size())};
    for (auto [i, w] : t.trades) { out.push_back(i); out.push_back(w); }
    out.insert(out.end(), t.proof.begin(), t.proof.end());
    return int(out.size());
}
}
