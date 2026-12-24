#!/bin/sh
# Builds the risk engine with Clang from the pinned ziglang wheel (pip install ziglang==0.17.1), so no system compiler is needed.
#   ./build.sh        build/fit, build/books and build/test, then runs the tests
#   ./build.sh wasm   web/src/port/risk.wasm
set -eu
cd "$(dirname "$0")"
CXX="${CXX:-../.venv/bin/python -m ziglang c++}"
FLAGS="-std=c++20 -O3 -ffast-math -fno-finite-math-only -Wall -Wextra -Wconversion -Wno-sign-conversion"
mkdir -p build
if [ "${1:-}" = wasm ]; then
    mkdir -p ../web/src/port
    $CXX $FLAGS --target=wasm32-wasi -mexec-model=reactor -msimd128 -fno-exceptions -s src/wasm.cpp -o ../web/src/port/risk.wasm
    ls -l ../web/src/port/risk.wasm
    exit
fi
$CXX $FLAGS -mcpu=native src/fit.cpp src/model.cpp -o build/fit
$CXX $FLAGS -mcpu=native src/books.cpp -o build/books
$CXX $FLAGS -mcpu=native src/test.cpp src/model.cpp -o build/test
build/test
