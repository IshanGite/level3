// Dense linear algebra for symmetric matrices of a few hundred rows: all the engine needs, and nothing to install.
#pragma once
#include <cmath>
#include <cstddef>
#include <vector>

namespace risk {

struct Mat {
    int r = 0, c = 0;
    std::vector<double> a;
    Mat() = default;
    Mat(int rows, int cols, double v = 0) : r(rows), c(cols), a(size_t(rows) * size_t(cols), v) {}
    double* operator[](int i) { return a.data() + size_t(i) * size_t(c); }
    const double* operator[](int i) const { return a.data() + size_t(i) * size_t(c); }
};

inline double dot(const double* __restrict x, const double* __restrict y, int n) {
    double s0 = 0, s1 = 0, s2 = 0, s3 = 0;
    int i = 0;
    for (; i + 4 <= n; i += 4) { s0 += x[i] * y[i]; s1 += x[i + 1] * y[i + 1]; s2 += x[i + 2] * y[i + 2]; s3 += x[i + 3] * y[i + 3]; }
    for (; i < n; i++) s0 += x[i] * y[i];
    return s0 + s1 + s2 + s3;
}
inline void axpy(double k, const double* __restrict x, double* __restrict y, int n) { for (int i = 0; i < n; i++) y[i] += k * x[i]; }

/// A = L L'. Reads the lower triangle, leaves L there. False if A is not positive definite.
inline bool cholesky(Mat& m) {
    for (int j = 0; j < m.r; j++) {
        double* lj = m[j];
        double d = lj[j] - dot(lj, lj, j);
        if (!(d > 0)) return false;
        lj[j] = d = std::sqrt(d);
        for (int i = j + 1; i < m.r; i++) { double* li = m[i]; li[j] = (li[j] - dot(li, lj, j)) / d; }
    }
    return true;
}
/// x := (L L')^-1 x
inline void solve(const Mat& l, double* x) {
    const int n = l.r;
    for (int i = 0; i < n; i++) x[i] = (x[i] - dot(l[i], x, i)) / l[i][i];
    for (int i = n - 1; i >= 0; i--) { x[i] /= l[i][i]; axpy(-x[i], l[i], x, i); }
}
/// (L L')^-1, whole.
inline Mat inverse(const Mat& l) {
    const int n = l.r;
    Mat v(n, n), out(n, n);                                        // v = L^-1 transposed: row j holds column j of L^-1
    for (int j = 0; j < n; j++) {
        v[j][j] = 1 / l[j][j];
        for (int i = j + 1; i < n; i++) v[j][i] = -dot(l[i] + j, v[j] + j, i - j) / l[i][i];
    }
    for (int i = 0; i < n; i++) for (int j = 0; j <= i; j++) out[i][j] = out[j][i] = dot(v[i] + i, v[j] + i, n - i);
    return out;
}
inline double quad(const Mat& m, const double* x) {
    double s = 0;
    for (int i = 0; i < m.r; i++) s += x[i] * dot(m[i], x, m.r);
    return s;
}

}  // namespace risk
