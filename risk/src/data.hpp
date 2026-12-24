// Reads the text files pipeline/risk_inputs.py writes.
#pragma once
#include <algorithm>
#include <charconv>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

#include "model.hpp"

namespace risk {

struct Data {
    std::vector<std::string> days;
    int stocks = 0;
    std::vector<std::vector<Close>> closes;      // by day
    std::vector<std::vector<Trait>> traits;      // by day, empty except at month ends
    std::vector<float> y;                        // days × stocks, NaN where nothing printed
    float at(int day, int stock) const { return y[size_t(day) * size_t(stocks) + size_t(stock)]; }
};

inline std::string slurp(const std::string& path) {
    FILE* f = std::fopen(path.c_str(), "rb");
    if (!f) { std::fprintf(stderr, "cannot open %s\n", path.c_str()); std::exit(1); }
    std::fseek(f, 0, SEEK_END);
    std::string s(size_t(std::ftell(f)), '\0');
    std::rewind(f);
    if (std::fread(s.data(), 1, s.size(), f) != s.size()) std::exit(1);
    std::fclose(f);
    return s;
}

struct Reader {
    std::string text; const char *p, *end;
    explicit Reader(const std::string& path) : text(slurp(path)), p(text.data()), end(p + text.size()) {}
    bool more() { while (p < end && (*p == ' ' || *p == '\n' || *p == '\r')) p++; return p < end; }
    double num() {
        more();
        if (*p == 'n') { while (p < end && *p > ' ') p++; return NAN; }
        char* q; const double v = std::strtod(p, &q);
        if (q == p) { std::fprintf(stderr, "not a number: %.30s\n", p); std::exit(1); }
        p = q; return v;
    }
    std::string word() { more(); const char* a = p; while (p < end && *p > ' ') p++; return {a, p}; }
};

inline Data load(const std::string& dir) {
    Data d;
    for (Reader r(dir + "/days.txt"); r.more();) d.days.push_back(r.word());
    for (Reader r(dir + "/stocks.txt"); r.more(); d.stocks++) r.word();
    d.closes.resize(d.days.size()); d.traits.resize(d.days.size());
    d.y.assign(d.days.size() * size_t(d.stocks), NAN);
    for (Reader r(dir + "/closes.txt"); r.more();) {
        const int i = int(r.num()), t = int(r.num()); const double y = r.num();
        d.closes[size_t(t)].push_back({i, y});
        d.y[size_t(t) * size_t(d.stocks) + size_t(i)] = float(y);
    }
    for (Reader r(dir + "/traits.txt"); r.more();) {
        const int t = int(r.num()); Trait q{};
        q.stock = int(r.num()); q.sector = int(r.num()); q.cap = r.num();
        for (double& v : q.v) v = r.num();
        d.traits[size_t(t)].push_back(q);
    }
    return d;
}

}  // namespace risk
