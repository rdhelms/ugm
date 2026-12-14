// The BCD conversions of MAME's coreutil.h, for test/mc146818-oracle.cpp. This file is UGM's own work (MIT OR
// Apache-2.0).
#pragma once
inline int bcd_2_dec(int a) { return ((a >> 4) & 0xf) * 10 + (a & 0xf) + ((a >> 8) & 0xff) * 100; }
inline int dec_2_bcd(int a) { int r = 0, s = 0; while (a) { r |= (a % 10) << s; a /= 10; s += 4; } return r; }
