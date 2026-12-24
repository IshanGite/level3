// Reads one binary table per quarter, oldest first, and writes places and nearest neighbours.
//   in   u32 assets, holders, rows; u32 id[assets] (the same number for the same asset in every quarter); f32 market[assets];
//        u32 start[assets + 1]; u32 holder[rows]; f32 weight[rows]
//   out  f32 x, y, z per asset, then u32 id of SHOWN neighbours per asset
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <map>
#include <string>

#include "layout.hpp"
using namespace universe;

template <class T> static std::vector<T> take(std::ifstream& f, size_t n) {
    std::vector<T> v(n);
    f.read(reinterpret_cast<char*>(v.data()), static_cast<std::streamsize>(n * sizeof(T)));
    if (!f) { std::fprintf(stderr, "short file\n"); std::exit(1); }
    return v;
}

int main(int argc, char** argv) {
    std::map<uint32_t, std::array<float, 3>> last;
    for (int a = 1; a < argc; a++) {
        const auto t0 = std::chrono::steady_clock::now();
        std::ifstream f(argv[a], std::ios::binary);
        const auto head = take<uint32_t>(f, 3);
        Table t{head[0], head[1], {}, {}, {}};
        const auto id = take<uint32_t>(f, t.assets);
        const auto market = take<float>(f, t.assets);
        t.start = take<uint32_t>(f, t.assets + 1);
        t.holder = take<uint32_t>(f, head[2]);
        t.weight = take<float>(f, head[2]);
        lift(t, market);
        const size_t n = t.assets;
        const Near near = nearest(squeeze(t), n);
        const Links l = links(near, n);
        Place at{Vec(n), Vec(n), Vec(n)};
        std::vector<uint8_t> home(n);
        std::mt19937 rng(11);
        std::normal_distribution<float> normal;
        for (size_t i = 0; i < n; i++) if (auto it = last.find(id[i]); it != last.end()) { home[i] = 1; at.x[i] = it->second[0]; at.y[i] = it->second[1]; at.z[i] = it->second[2]; }
        for (size_t i = 0; i < n; i++) if (!home[i]) {                        // a newcomer starts among its neighbours
            float s = 0, p[3] = {0, 0, 0};
            for (size_t k = 0; k < NEAR; k++) if (const size_t j = near.id[i * NEAR + k]; home[j]) { s++; p[0] += at.x[j]; p[1] += at.y[j]; p[2] += at.z[j]; }
            at.x[i] = (s > 0 ? p[0] / s : 0) + normal(rng) * (last.empty() ? 0.01f : 0.5f);
            at.y[i] = (s > 0 ? p[1] / s : 0) + normal(rng) * (last.empty() ? 0.01f : 0.5f);
            at.z[i] = (s > 0 ? p[2] / s : 0) + normal(rng) * (last.empty() ? 0.01f : 0.5f);
        }
        const bool first = last.empty();
        arrange(l, at, home, 0.02f, first ? 250 : 0, first ? 750 : 260, 3.0f);
        double moved = 0, wide = 0; size_t kept = 0;
        for (size_t i = 0; i < n; i++) { const double r = std::hypot(static_cast<double>(at.x[i]), static_cast<double>(at.y[i]), static_cast<double>(at.z[i])); wide += r; if (home[i]) { const auto& p = last[id[i]]; moved += std::hypot(static_cast<double>(at.x[i] - p[0]), static_cast<double>(at.y[i] - p[1]), static_cast<double>(at.z[i] - p[2])); kept++; } }
        for (size_t i = 0; i < n; i++) last[id[i]] = {at.x[i], at.y[i], at.z[i]};
        std::ofstream o(std::string(argv[a]) + ".out", std::ios::binary);
        for (size_t i = 0; i < n; i++) { const float p[3] = {at.x[i], at.y[i], at.z[i]}; o.write(reinterpret_cast<const char*>(p), 12); }
        for (size_t i = 0; i < n; i++) for (size_t k = 0; k < SHOWN; k++) o.write(reinterpret_cast<const char*>(&id[near.id[i * NEAR + k]]), 4);
        const std::string name(argv[a]);
        std::printf("%s  %zu assets, mean radius %.1f, moved %.2f, %.1f s\n", name.substr(name.rfind('/') + 1).c_str(), n, wide / static_cast<double>(n), kept ? moved / static_cast<double>(kept) : 0, std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count());
        std::fflush(stdout);
    }
}
