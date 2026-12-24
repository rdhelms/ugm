// The parts of MAME's emulation framework that its neogeo_spr.cpp, neogeo_v.cpp, resnet.cpp and the part of its
// neogeo.cpp that gives the interrupts (all BSD-3-Clause) use, so that test/lspc2-oracle.cpp can compile them, fetched at
// test time and never stored in this repository, on their own. This file is UGM's own work (MIT OR Apache-2.0); it stands
// in for MAME's emu.h and implements only what those files call: times counted in cycles of the console's 24 MHz clock,
// timers run in the order of their times, the screen's place at each time, a bitmap, a palette, the 68000's interrupt inputs, and
// no-op save states and logging.
#pragma once
#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <functional>
#include <memory>
#include <vector>

using u8 = uint8_t;
using u16 = uint16_t;
using u32 = uint32_t;
using s16 = int16_t;
using s32 = int32_t;
using offs_t = uint32_t;
using pen_t = uint32_t;
enum { CLEAR_LINE = 0, ASSERT_LINE = 1 };

constexpr int64_t MASTER = 24000000;
struct attotime {
  int64_t cycles = 0;
  static attotime from_ticks(uint64_t n, uint32_t hz) { return {int64_t(n) * (MASTER / hz)}; }
  attotime operator+(attotime o) const { return {cycles + o.cycles}; }
};

inline int64_t now = 0; // the time
struct emu_timer {
  std::function<void(s32)> callback;
  int64_t at = -1; // -1: it does not run
  s32 param = 0;
  void adjust(attotime t, s32 p = 0) { at = now + t.cycles; param = p; }
};
inline std::vector<std::unique_ptr<emu_timer>> timers;
template <typename F, typename O> emu_timer *new_timer(F f, O *o) {
  timers.emplace_back(new emu_timer);
  timers.back()->callback = [f, o](s32 p) { (o->*f)(p); };
  return timers.back().get();
}
// Runs every timer whose time comes before `end`, in the order of their times, and then sets the time to `end`.
inline void run_until(int64_t end) {
  for (;;) {
    emu_timer *next = nullptr;
    for (auto &t : timers)
      if (t->at >= 0 && t->at < end && (!next || t->at < next->at)) next = t.get();
    if (!next) break;
    now = next->at;
    next->at = -1;
    next->callback(next->param);
  }
  now = end;
}

struct rgb_t {
  uint32_t v = 0;
  rgb_t() {}
  rgb_t(u8 r, u8 g, u8 b) : v((u32(r) << 16) | (u32(g) << 8) | b) {}
};
struct rectangle {
  int min_x = 0, max_x = -1, min_y = 0, max_y = -1;
};
struct bitmap_rgb32 {
  std::vector<uint32_t> pixels = std::vector<uint32_t>(400 * 264);
  uint32_t &pix(int y, int x = 0) { return pixels[size_t(y) * 400 + x]; }
  void fill(uint32_t v, const rectangle &r) {
    for (int y = r.min_y; y <= r.max_y; y++)
      for (int x = r.min_x; x <= r.max_x; x++) pix(y, x) = v;
  }
};

// The screen: 1536 cycles a line, 264 lines a frame, from the time 0 on.
struct screen_device {
  std::function<void(int)> draw; // draws a line
  int vpos() const { return int(now / 1536 % 264); }
  int hpos() const { return int(now % 1536 / 4); }
  // The time to the next start of a line, a whole frame when that line starts now.
  attotime time_until_pos(int line) const {
    const int64_t frame = 1536 * 264, d = (line * 1536 - now % frame + frame) % frame;
    return {d ? d : frame};
  }
  void update_partial(int line) { draw(line); }
};
inline screen_device the_screen;

struct running_machine {
  const char *describe_context() const { return ""; }
};
struct machine_config {};
struct device_type_impl {};
using device_type = const device_type_impl &;
#define DECLARE_DEVICE_TYPE(Type, Class) extern const device_type_impl Type;
#define DEFINE_DEVICE_TYPE(Type, Class, ShortName, FullName) const device_type_impl Type;

class device_t {
public:
  device_t(const machine_config &, device_type, const char *, device_t *, u32) {}
  virtual ~device_t() {}
  running_machine &machine() { return m_machine; }
  template <typename F, typename O> emu_timer *timer_alloc(F f, O *o) { return new_timer(f, o); }

protected:
  virtual void device_start() {}
  virtual void device_reset() {}

private:
  running_machine m_machine;
};
struct device_video_interface {
  device_video_interface(const machine_config &, device_t &) {}
  screen_device &screen() { return the_screen; }
};

struct memory_region {
  std::vector<u8> data;
  u8 *base() { return data.data(); }
  u32 bytes() const { return u32(data.size()); }
};
inline memory_region zoomy; // the region "zoomy", the only one that a finder of these files finds
template <typename T> struct required_region_ptr {
  template <typename O> required_region_ptr(O &, const char *) {}
  const T &operator[](size_t i) const { return zoomy.data[i]; }
};

struct palette_device {
  std::vector<pen_t> colours = std::vector<pen_t>(4096 * 2 * 2);
  const pen_t *pens() const { return colours.data(); }
  void set_pen_color(int i, u8 r, u8 g, u8 b) { colours[i] = rgb_t(r, g, b).v; }
};

#define NAME(x) x
#define FUNC(x) &x
#define TIMER_CALLBACK_MEMBER(name) void name(int32_t param)
#define LOGMASKED(...) do {} while (0)
template <typename... A> void save_item(A &&...) {}
template <typename... A> void save_pointer(A &&...) {}
template <typename... A> void logerror(const char *, A...) {}
template <typename... A> void osd_printf_info(const char *, A...) {}
template <typename... A> [[noreturn]] void fatalerror(const char *f, A...) { std::fputs(f, stderr); std::exit(1); }
