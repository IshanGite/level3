// A factor risk model for prices that arrive with holes in them.
//
// The only free daily closes cover about a third of companies on any one day. So a company's return is known over a run of
// days (s, t], not for each day. The model says that return is the company's traits times the factor returns of all those
// days added up, plus noise of its own:
//
//     y(t) - y(s) = x · (f[s+1] + ... + f[t]) + e,      e ~ N(0, own² (t - s)),      f[d] ~ N(0, F)
//
// No run used is longer than LAG days, so a close printed today says nothing directly about days before that. Keeping the
// joint distribution of the last LAG days of factor returns is therefore enough: each morning the oldest day is integrated
// out exactly, a new one is added, and the day's closes update them all together. Nothing ever uses a later close.
#pragma once
#include <array>
#include <cstdint>
#include <span>
#include <vector>

#include "linalg.hpp"

namespace risk {

constexpr int SECTORS = 15, GIVEN = 10, STYLES = GIVEN + 2;          // ten traits from the accounts; beta and volatility from prices
constexpr int K = 1 + SECTORS + STYLES, LAG = 10, W = K * LAG;
constexpr int BETA = 1 + SECTORS + GIVEN, VOL = BETA + 1;

struct Knobs {
    double corr_life = 200, var_life = 40, own_life = 120, own_pace = 5;    // half-lives in trading days
    double own_prior = 12;          // days of evidence the average company of the same size and sector counts for
    double huber = 3.5;             // residuals beyond this many deviations stop gaining influence
    double min_cap = 2e8;           // smaller companies are priced by the model but do not teach it
};
struct Trait { int stock, sector; double cap; std::array<double, GIVEN> v; };   // NaN where the accounts do not say
struct Close { int stock; double y; };                                          // log price in constant shares

struct Row { int stock; bool teaches; std::array<double, K> x; };
struct Month { int day = -1; std::vector<Row> rows; std::vector<int> at; std::array<double, SECTORS> share{}; };   // at: stock -> row, or -1

struct Stock {
    int day = -1; double y = 0;                 // latest close
    double own = 0, own_n = 0;                  // decayed squared residual per day, and its weight
    double all = 0, all_n = 0;                  // the same for the whole return
    double bm = 0, mm = 0;                      // decayed products with the market factor
    int seen = 0;                               // day the decays run to
    double prior = 6e-4;                        // own variance of the average company like it
};

class Model {
public:
    explicit Model(int stocks, Knobs k = {});
    /// One day of closes. Call in date order; every day needs a call.
    void step(int day, std::span<const Close> closes);
    /// New traits, known at the end of `day` and used for returns that start on it or later.
    void traits(int day, std::span<const Trait> t);

    const Row* row(int stock) const { return months.empty() || months.back().at[size_t(stock)] < 0 ? nullptr : &months.back().rows[size_t(months.back().at[size_t(stock)])]; }
    double own_var(int stock) const { const Stock& s = stock_[size_t(stock)]; return (s.own + knobs.own_prior * s.prior) / (s.own_n + knobs.own_prior) * pace; }
    /// The same, raised for jumps too rare to show in most companies' own history. For whole portfolios.
    double jump_var(int stock) const { return own_var(stock) * jumps; }
    double all_var(int stock) const { const Stock& s = stock_[size_t(stock)]; return (s.all + 10 * 1e-3) / (s.all_n + 10); }
    double beta(int stock) const;
    const Stock& stock(int i) const { return stock_[size_t(i)]; }

    Mat F;                                      // tomorrow's factor covariance
    double pace = 1;                            // how far companies' own moves run above or below their long-run size now
    double jumps = 1;                           // how much larger squared surprises have been than the size of most of them implied
    std::array<double, K> fresh{};              // today's factor returns, as known today
    std::array<double, K> settled{};            // factor returns of day - LAG + 1, final once this day is in
    int used = 0;                               // returns the last step learnt from
    std::vector<Month> months;                  // the newest two are enough for any run of LAG days
    Knobs knobs;

private:
    std::vector<Stock> stock_;
    Mat info;                                   // precision of the last LAG days of factor returns, oldest first
    std::vector<double> eta;                    // precision times mean
    Mat slow, fast; double slow_n = 0, fast_n = 0;   // decayed second moments of settled days
    int day_ = -1;
    void decay(Stock& s, int day) const;
    void roll();
};

}  // namespace risk
