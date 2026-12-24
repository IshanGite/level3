// One portfolio under the factor model: how much it can lose, where that comes from, and the fewest trades that shrink it.
//
//     variance(z) = b' F b + sum of own[i] z[i]²,      b = sum of z[i] x[i]
//
// Fewest trades. Selling part or all of k holdings (or buying back part of a short) must bring the variance down to a target.
// Choosing which k is a hard combinatorial problem, but F is a covariance, so for any vector u
//
//     b' F b  >=  2 u' F b - u' F u
//
// and the right side is linear in b. With b replaced that way every holding can be settled alone, so the most any k trades
// can achieve is a base figure plus the k largest single gains. If that still misses the target, no k trades reach it, whatever they
// are, and u is the proof. Where one u is not enough the question is split on a holding, traded or left alone, and each half gets its own.
#pragma once
#include <algorithm>
#include <numeric>
#include <span>
#include <vector>

#include "model.hpp"

namespace risk {

struct Holding { double w, own; std::array<double, K> x; };         // share of capital (negative if short), own variance a day, traits

struct Split { std::array<double, K> b{}, factor{}; double variance = 0, own = 0; std::vector<double> part; };

struct Trim {
    bool found = false, proven = false;                              // proven: no smaller number of trades can do it
    int least = 0, nodes = 0;                                        // fewer trades than this are ruled out
    double variance = 0;
    std::vector<std::pair<int, double>> trades;                      // holding, new weight
    std::vector<double> proof;                                       // preorder: holding >= 0 then its two halves (traded, left alone), or -1 then u
};

class Book {
public:
    Book(std::vector<Holding> h, Mat f) : hold(std::move(h)), F(std::move(f)) {}
    std::vector<Holding> hold;
    Mat F;

    Split split() const {
        Split s;
        for (const Holding& h : hold) axpy(h.w, h.x.data(), s.b.data(), K);
        const auto fb = times(s.b);
        for (int k = 0; k < K; k++) s.variance += s.factor[size_t(k)] = s.b[size_t(k)] * fb[size_t(k)];
        for (const Holding& h : hold) {
            s.own += h.w * h.w * h.own;
            s.part.push_back(h.w * (dot(h.x.data(), fb.data(), K) + h.w * h.own));
        }
        s.variance += s.own;
        return s;
    }

    /// The fewest holdings to trim so that the variance is at most `target`, looking at no more than `budget` cases.
    Trim trim(double target, int budget) const {                     // any target above zero can be met: sell everything
        Trim out;
        const int n = int(hold.size());
        const Split now = split();
        out.variance = now.variance;
        if (now.variance <= target) { out.found = out.proven = true; return out; }
        // A good answer first: grow greedily, then drop and swap.
        std::vector<int> have = greedy(target);
        std::vector<double> last;
        int k = 1;
        for (; k < int(have.size()); k++) {
            Search s{*this, target, budget - out.nodes, {}, {}, {}};
            s.state.assign(size_t(n), 0);
            const int verdict = s.visit(now.b, k);
            out.nodes += s.nodes;
            if (verdict == 1) { have = s.answer; break; }
            if (verdict == 0) { out.least = k; finish(out, have, target); out.proof = last; return out; }     // out of time
            last = std::move(s.proof);
        }
        out.least = k; out.proven = true; out.proof = std::move(last);
        finish(out, have, target);
        return out;
    }

private:
    std::array<double, K> times(const std::array<double, K>& u) const { std::array<double, K> r; for (int i = 0; i < K; i++) r[size_t(i)] = dot(F[i], u.data(), K); return r; }

    /// The best a holding can do alone against the pull p of the rest: its new weight and what that saves.
    static std::pair<double, double> alone(const Holding& h, double p) {
        const double z = std::clamp(-p / h.own, std::min(h.w, 0.0), std::max(h.w, 0.0));
        return {z, h.own * (h.w * h.w - z * z) + 2 * p * (h.w - z)};
    }

    /// Exact best weights when only the marked holdings may be trimmed. Coordinate descent on a convex problem.
    std::pair<std::vector<double>, double> best(const std::vector<char>& may) const {
        std::vector<double> z;
        std::vector<int> set;
        std::array<double, K> b{};
        double own = 0;
        for (size_t i = 0; i < hold.size(); i++) { z.push_back(hold[i].w); axpy(hold[i].w, hold[i].x.data(), b.data(), K); own += hold[i].own * hold[i].w * hold[i].w; if (may[i]) set.push_back(int(i)); }
        auto fb = times(b);
        std::vector<std::array<double, K>> fx;
        std::vector<double> d;
        for (int i : set) { fx.push_back(times(hold[size_t(i)].x)); d.push_back(dot(fx.back().data(), hold[size_t(i)].x.data(), K) + hold[size_t(i)].own); }
        for (int pass = 0; pass < 400; pass++) {
            double moved = 0;
            for (size_t j = 0; j < set.size(); j++) {
                const Holding& h = hold[size_t(set[j])]; double& zi = z[size_t(set[j])];
                const double g = dot(h.x.data(), fb.data(), K) + h.own * zi, to = std::clamp(zi - g / d[j], std::min(h.w, 0.0), std::max(h.w, 0.0)), step = to - zi;
                if (step == 0) continue;
                axpy(step, fx[j].data(), fb.data(), K); axpy(step, h.x.data(), b.data(), K);
                own += h.own * (to * to - zi * zi); zi = to; moved = std::max(moved, std::abs(step));
            }
            if (moved < 1e-9) break;
        }
        return {z, dot(b.data(), times(b).data(), K) + own};
    }
    double with(const std::vector<int>& set) const { std::vector<char> may(hold.size(), 0); for (int i : set) may[size_t(i)] = 1; return best(may).second; }

    std::vector<int> greedy(double target) const {
        std::vector<int> set;
        std::vector<char> may(hold.size(), 0);
        for (;;) {
            auto [z, v] = best(may);
            if (v <= target || set.size() == hold.size()) break;
            std::array<double, K> b{};
            for (size_t i = 0; i < z.size(); i++) axpy(z[i], hold[i].x.data(), b.data(), K);
            const auto fb = times(b);
            int pick = -1; double top = -1;
            for (size_t i = 0; i < z.size(); i++) if (!may[i]) {     // how far this one trade alone would bring it down from here
                const Holding& h = hold[i];
                const double g = dot(h.x.data(), fb.data(), K) + h.own * h.w, d = quad(F, h.x.data()) + h.own;
                const double step = std::clamp(-g / d, std::min(-h.w, 0.0), std::max(-h.w, 0.0)), gain = -(2 * g * step + d * step * step);
                if (gain > top) { top = gain; pick = int(i); }
            }
            may[size_t(pick)] = 1; set.push_back(pick);
        }
        for (bool again = true; again;) {                            // drop what is no longer needed
            again = false;
            for (size_t j = 0; j < set.size(); j++) { auto t = set; t.erase(t.begin() + long(j)); if (!t.empty() && with(t) <= target) { set = t; again = true; break; } }
        }
        return set;
    }

    void finish(Trim& out, const std::vector<int>& set, double target) const {
        std::vector<char> may(hold.size(), 0);
        for (int i : set) may[size_t(i)] = 1;
        auto [z, v] = best(may);
        if (v > target) return;
        // Sell no more than it takes: walk back along the straight line to the target.
        double lo = 0, hi = 1;
        auto at = [&](double t) { std::array<double, K> b{}; double own = 0; for (size_t i = 0; i < z.size(); i++) { const double x = hold[i].w + t * (z[i] - hold[i].w); axpy(x, hold[i].x.data(), b.data(), K); own += hold[i].own * x * x; } return dot(b.data(), times(b).data(), K) + own; };
        for (int i = 0; i < 50; i++) { const double mid = (lo + hi) / 2; (at(mid) <= target ? hi : lo) = mid; }
        out.found = true; out.variance = at(hi);
        for (int i : set) out.trades.push_back({i, hold[size_t(i)].w + hi * (z[size_t(i)] - hold[size_t(i)].w)});
        std::sort(out.trades.begin(), out.trades.end(), [&](auto a, auto b) { return std::abs(hold[size_t(a.first)].w - a.second) > std::abs(hold[size_t(b.first)].w - b.second); });
    }

    struct Search {
        const Book& book; double target; int budget;
        std::vector<int8_t> state;                                   // 1: counted among the trades, -1: left alone
        std::vector<double> proof; std::vector<int> answer;
        int nodes = 0;

        /// 1: found a set of k that reaches the target; -1: proved there is none in this half; 0: out of budget.
        int visit(std::array<double, K> u, int left) {
            if (++nodes > budget) return 0;
            const size_t n = book.hold.size();
            std::array<double, K> top = u;
            double bound = -1;
            std::vector<double> gain(n), z(n), often(n, 0);
            std::vector<int> free;
            for (size_t i = 0; i < n; i++) if (!state[i]) free.push_back(int(i));
            const int take = std::min(left, int(free.size()));
            const int rounds = 160;
            for (int r = 0; r < rounds; r++) {
                const auto fu = book.times(u);
                double v = -dot(u.data(), fu.data(), K);
                std::array<double, K> b{};
                for (size_t i = 0; i < n; i++) {
                    const Holding& h = book.hold[i];
                    const double p = dot(h.x.data(), fu.data(), K);
                    std::tie(z[i], gain[i]) = alone(h, p);
                    v += h.own * h.w * h.w + 2 * p * h.w;
                    if (state[i] == 1) v -= gain[i];
                }
                if (take < int(free.size())) std::nth_element(free.begin(), free.begin() + take, free.end(), [&](int a, int c) { return gain[size_t(a)] != gain[size_t(c)] ? gain[size_t(a)] > gain[size_t(c)] : a < c; });
                for (int j = 0; j < take; j++) v -= gain[size_t(free[size_t(j)])];
                if (v > bound) { bound = v; top = u; }
                if (bound > target * (1 + 1e-9)) { proof.push_back(-1); proof.insert(proof.end(), top.begin(), top.end()); return -1; }
                if (r == 0 || r == 40 || r == rounds - 1) {          // is the set this bound points at already good enough?
                    std::vector<int> set;
                    for (size_t i = 0; i < n; i++) if (state[i] == 1) set.push_back(int(i));
                    set.insert(set.end(), free.begin(), free.begin() + take);
                    if (book.with(set) <= target) { answer = set; return 1; }
                }
                std::vector<char> in(n, 0);
                for (int j = 0; j < take; j++) in[size_t(free[size_t(j)])] = 1;
                for (size_t i = 0; i < n; i++) { const bool on = state[i] == 1 || in[i]; axpy(on ? z[i] : book.hold[i].w, book.hold[i].x.data(), b.data(), K); if (in[i] && r >= rounds / 2) often[i]++; }
                const double a = 2.0 / (r + 3);
                for (int j = 0; j < K; j++) u[size_t(j)] += a * (b[size_t(j)] - u[size_t(j)]);
            }
            // Split on the holding the bound cannot make up its mind about.
            int pick = -1; double close = 2;
            for (int i : free) { const double f = std::abs(2 * often[size_t(i)] / (rounds / 2) - 1); if (f < close || (f == close && gain[size_t(i)] > gain[size_t(pick)])) { close = f; pick = i; } }
            if (pick < 0 || !take) return leaf();
            proof.push_back(pick);
            state[size_t(pick)] = 1;
            const int a = visit(top, left - 1);
            if (a >= 0) { state[size_t(pick)] = 0; return a; }
            state[size_t(pick)] = -1;
            const int b = visit(top, left);
            state[size_t(pick)] = 0;
            return b;
        }
        /// Every trade is decided: the best weights say it outright, and their exposures are the tightest u.
        int leaf() {
            std::vector<char> may(book.hold.size(), 0);
            for (size_t i = 0; i < may.size(); i++) may[i] = state[i] == 1;
            auto [z, v] = book.best(may);
            if (v <= target) { for (size_t i = 0; i < may.size(); i++) if (may[i]) answer.push_back(int(i)); return 1; }
            std::array<double, K> b{};
            for (size_t i = 0; i < z.size(); i++) axpy(z[i], book.hold[i].x.data(), b.data(), K);
            proof.push_back(-1); proof.insert(proof.end(), b.begin(), b.end());
            return -1;
        }
    };
};

}  // namespace risk
