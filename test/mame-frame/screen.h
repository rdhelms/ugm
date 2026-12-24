// The parts of MAME's screen that its video chips use, as test/mame-frame/emu.h stands in for its framework. UGM's own
// work (MIT OR Apache-2.0): a beam that is where the driver says.
#pragma once
#include "emu.h"

class screen_device : public device_t {
public:
  screen_device(const machine_config &c, int width, int height) : device_t(c, device_type_base(), "", nullptr, 0), m_width(width), m_height(height) {}
  void register_screen_bitmap(bitmap_ind16 &b) { b.width = m_width; b.dots.assign(m_width * m_height, 0); }
  int vpos() const { return line; }
  int hpos() const { return dot; }
  int line = 0;
  int dot = 0;
  // What the driver does when the chip wants the picture up to the beam.
  std::function<void()> on_update = [] {};
  void update_now() { on_update(); }
  int refresh_attoseconds() const { return 0; }
  template <typename... T> void set_raw(T &&...) {}
  int time_until_pos(int, int) const { return 0; }
  int frame_period() const { return 0; }
  int scan_period() const { return 0; }
private:
  int m_width, m_height;
};
