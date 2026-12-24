// The parts of MAME's screen that its video chips use, as test/mame-frame/emu.h stands in for its framework. UGM's own
// work (MIT OR Apache-2.0): a beam that is where the driver says.
#pragma once
#include "emu.h"

class screen_device : public device_t {
public:
  screen_device(const machine_config &c, int width, int height) : device_t(c, device_type_base(), "", nullptr, 0), m_width(width), m_height(height) {}
  void register_screen_bitmap(bitmap_ind16 &b) { b.width = m_width; b.dots.assign(m_width * m_height, 0); }
  int vpos() const { return line; }
  int line = 0;
private:
  int m_width, m_height;
};
