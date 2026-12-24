#!/bin/sh
# Builds the map's layout engine with Clang from the pinned ziglang wheel, like risk/build.sh, and runs its tests.
set -eu
cd "$(dirname "$0")"
CXX="${CXX:-../.venv/bin/python -m ziglang c++}"
FLAGS="-std=c++20 -O3 -mcpu=native -ffast-math -fno-finite-math-only -Wall -Wextra -Wconversion -Wno-sign-conversion"
mkdir -p build
$CXX $FLAGS src/draw.cpp -o build/draw & one=$!
$CXX $FLAGS src/test.cpp -o build/test
wait $one
build/test
