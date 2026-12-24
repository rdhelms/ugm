// The parts of MAME's palettes that its video chips use, as test/mame-frame/emu.h stands in for its framework. UGM's own
// work (MIT OR Apache-2.0).
#pragma once
#include "emu.h"

struct rgb_t {
  u8 r, g, b;
};
struct palette_device {
  template <size_t Count> void set_pen_colors(int, const rgb_t (&)[Count]) {}
};
