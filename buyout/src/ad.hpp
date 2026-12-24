// Reverse-mode automatic differentiation over SIMD lanes.
//
// Code written once as a template runs three ways: on plain numbers, on lanes (several paths or rows at a time), and on Var,
// which also records every operation. Walking that record backwards gives the exact slope of one output against every input
// for a few times the cost of one run, however many inputs there are. Banks use the same method (they call it AAD) for risk.
#pragma once
#include <cmath>
#include <cstdint>
#include <vector>

#ifdef __wasm__
#define PER_THREAD                                                             // the page runs one thread and has no thread library
#else
#define PER_THREAD thread_local
#endif

namespace ad {

template <class R, int N> struct Lanes {
    typedef R V __attribute__((vector_size(N * sizeof(R))));
    using Real = R;
    static constexpr int size = N;
    V v;
    Lanes() : v{} {}
    Lanes(V x) : v(x) {}
    Lanes(double x) : v(V{} + static_cast<R>(x)) {}
    R operator[](int i) const { return v[i]; }
    void set(int i, double x) { v[i] = static_cast<R>(x); }
    double sum() const { double s = 0; for (int i = 0; i < N; i++) s += static_cast<double>(v[i]); return s; }
    friend Lanes operator+(Lanes a, Lanes b) { return a.v + b.v; }
    friend Lanes operator-(Lanes a, Lanes b) { return a.v - b.v; }
    friend Lanes operator*(Lanes a, Lanes b) { return a.v * b.v; }
    friend Lanes operator/(Lanes a, Lanes b) { return a.v / b.v; }
    friend Lanes operator-(Lanes a) { return -a.v; }
    friend Lanes& operator+=(Lanes& a, Lanes b) { a.v += b.v; return a; }
};
using F8 = Lanes<float, 8>;
using D4 = Lanes<double, 4>;

template <class R, int N> auto above(Lanes<R, N> a, Lanes<R, N> b) { return a.v > b.v; }
template <class M, class R, int N> Lanes<R, N> pick(M m, Lanes<R, N> a, Lanes<R, N> b) { return m ? a.v : b.v; }
template <class R, int N> Lanes<R, N> each(Lanes<R, N> a, R (*f)(R)) { for (int i = 0; i < N; i++) a.v[i] = f(a.v[i]); return a; }
inline D4 exp(D4 a) { return each<double, 4>(a, std::exp); }
inline D4 log(D4 a) { return each<double, 4>(a, std::log); }
template <class R, int N> Lanes<R, N> sqrt(Lanes<R, N> a) { return each<R, N>(a, std::sqrt); }

// Single-precision exp and log over eight lanes, within 2 parts in ten million (test.cpp holds them to it).
inline F8 exp(F8 a) {
    typedef int32_t I __attribute__((vector_size(32)));
    a = pick(above(a, F8(88)), F8(88), pick(above(F8(-87), a), F8(-87), a));
    const F8::V n0 = a.v * 1.44269504f;
    const I n = __builtin_convertvector(n0 + (n0 > 0 ? F8(0.5).v : F8(-0.5).v), I);
    const F8::V k = __builtin_convertvector(n, F8::V), r = (a.v - k * 0.693359375f) + k * 2.12194440e-4f;
    const F8::V p = 1.0f + r * (1.0f + r * (0.5f + r * (0.166666667f + r * (0.0416666667f + r * (0.00833333333f + r * 0.00138888889f)))));
    return p * reinterpret_cast<F8::V>((n + 127) << 23);
}
inline F8 log(F8 a) {
    typedef int32_t I __attribute__((vector_size(32)));
    const I bits = reinterpret_cast<I>(a.v), e = (bits - 0x3f3504f3) >> 23;            // mantissa ends up in [0.707, 1.414)
    const F8::V m = reinterpret_cast<F8::V>(bits - (e << 23)), k = __builtin_convertvector(e, F8::V);
    const F8::V s = (m - 1.0f) / (m + 1.0f), z = s * s;
    return 2.0f * s * (1.0f + z * (0.333333333f + z * (0.2f + z * (0.142857143f + z * 0.111111111f)))) + k * 0.693359375f - k * 2.12194440e-4f;
}

template <class V> struct Tape {
    struct Node { uint32_t a, b; V da, db; };
    std::vector<Node> node;
    std::vector<V> slope;
    static Tape& now() { static PER_THREAD Tape t; return t; }
    uint32_t push(uint32_t a, V da, uint32_t b, V db) { node.push_back({a, b, da, db}); return static_cast<uint32_t>(node.size() - 1); }
    void clear() { node.clear(); push(0, V(0.0), 0, V(0.0)); }                           // node 0 stands for every constant
    void back(uint32_t from, V seed) {
        slope.assign(node.size(), V(0.0));
        slope[from] = seed;
        for (uint32_t i = from; i > 0; i--) {
            const Node& n = node[i];
            slope[n.a] += slope[i] * n.da;
            slope[n.b] += slope[i] * n.db;
        }
    }
};

template <class V> struct Var {
    V v;
    uint32_t i = 0;
    Var() : v(0.0) {}
    Var(double x) : v(x) {}
    Var(V x) : v(x) {}
    Var(V x, uint32_t at) : v(x), i(at) {}
    static Var input(V x) { return {x, Tape<V>::now().push(0, V(0.0), 0, V(0.0))}; }
    V slope() const { return Tape<V>::now().slope[i]; }
};
template <class V> Var<V> node(V v, Var<V> a, V da, Var<V> b = {}, V db = V(0.0)) {
    if (!a.i && !b.i) return Var<V>(v);
    return {v, Tape<V>::now().push(a.i, da, b.i, db)};
}
template <class V> Var<V> operator+(Var<V> a, Var<V> b) { return node(a.v + b.v, a, V(1.0), b, V(1.0)); }
template <class V> Var<V> operator-(Var<V> a, Var<V> b) { return node(a.v - b.v, a, V(1.0), b, V(-1.0)); }
template <class V> Var<V> operator*(Var<V> a, Var<V> b) { return node(a.v * b.v, a, b.v, b, a.v); }
template <class V> Var<V> operator/(Var<V> a, Var<V> b) { const V q = a.v / b.v; return node(q, a, V(1.0) / b.v, b, -q / b.v); }
template <class V> Var<V> operator-(Var<V> a) { return node(-a.v, a, V(-1.0)); }
template <class V> Var<V> exp(Var<V> a) { const V e = exp(a.v); return node(e, a, e); }
template <class V> Var<V> log(Var<V> a) { return node(log(a.v), a, V(1.0) / a.v); }
template <class V> Var<V> sqrt(Var<V> a) { const V r = sqrt(a.v); return node(r, a, V(0.5) / r); }
template <class V> auto above(Var<V> a, Var<V> b) { return above(a.v, b.v); }
template <class M, class V> Var<V> pick(M m, Var<V> a, Var<V> b) { return node(pick(m, a.v, b.v), a, pick(m, V(1.0), V(0.0)), b, pick(m, V(0.0), V(1.0))); }

inline double exp(double a) { return std::exp(a); }
inline double log(double a) { return std::log(a); }
inline double sqrt(double a) { return std::sqrt(a); }
inline bool above(double a, double b) { return a > b; }
inline double pick(bool m, double a, double b) { return m ? a : b; }

template <class T> T larger(T a, T b) { return pick(above(a, b), a, b); }
template <class T> T smaller(T a, T b) { return pick(above(a, b), b, a); }

}  // namespace ad
