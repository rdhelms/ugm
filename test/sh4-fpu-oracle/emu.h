// What MAME's sh4fpu.cpp uses of MAME's framework, for test/sh4-fpu-oracle.cpp. This file is UGM's own work (MIT OR
// Apache-2.0).
#pragma once
#include <cstdint>
#include <cstdlib>
using u8 = uint8_t; using u16 = uint16_t; using u32 = uint32_t; using u64 = uint64_t; using s32 = int32_t; using s64 = int64_t;
template <typename T> constexpr T BIT(T x, unsigned n, unsigned w = 1) { return (x >> n) & ((T(1) << w) - 1); }
namespace util {
constexpr s32 sext(u32 v, unsigned w) { return s32(v << (32 - w)) >> (32 - w); }
template <typename T> constexpr T make_bitmask(unsigned n) { return (T(1) << n) - 1; }
}
