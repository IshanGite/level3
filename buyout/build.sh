#!/bin/sh
# Builds the buyout engine with Clang from the pinned ziglang wheel, like risk/build.sh.
#   ./build.sh        build/fit and build/test, then runs the tests
#   ./build.sh wasm   web/src/lbo/buyout.wasm
set -eu
cd "$(dirname "$0")"
CXX="${CXX:-../.venv/bin/python -m ziglang c++}"
FLAGS="-std=c++20 -O3 -ffast-math -fno-finite-math-only -Wall -Wextra -Wconversion -Wno-sign-conversion"
mkdir -p build
if [ "${1:-}" = wasm ]; then
    mkdir -p ../web/src/lbo
    $CXX $FLAGS --target=wasm32-wasi -mexec-model=reactor -msimd128 -fno-exceptions -s src/wasm.cpp -o ../web/src/lbo/buyout.wasm
    ls -l ../web/src/lbo/buyout.wasm
    exit
fi
$CXX $FLAGS -mcpu=native src/fit.cpp -o build/fit
[ "${1:-}" = fit ] && exit
$CXX $FLAGS -mcpu=native src/test.cpp -o build/test
build/test
