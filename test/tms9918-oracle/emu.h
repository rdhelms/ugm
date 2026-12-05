// The few parts of MAME's emulation framework that MAME's tms9928a.cpp (BSD-3-Clause) uses, so that
// test/tms9918-oracle.cpp can compile that file, fetched at test time and never stored in this repository, on its
// own. This file is UGM's own work (MIT OR Apache-2.0); it stands in for MAME's emu.h and implements only what
// tms9928a.cpp calls: a device with a clock; 16 KiB of video RAM as its address space; a palette; a bitmap; a
// screen whose line position the driver sets before it calls the device's line update; and no-op timers,
// callbacks, save states and logging.
#pragma once
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <utility>
#include <vector>

using u8 = uint8_t;
using u16 = uint16_t;
using u32 = uint32_t;
using offs_t = uint32_t;
enum { CLEAR_LINE = 0, ASSERT_LINE = 1 };
enum { AS_DATA = 0 };
enum endianness_t { ENDIANNESS_BIG };

struct machine_config {};
struct device_type_impl {};
using device_type = const device_type_impl &;
#define DECLARE_DEVICE_TYPE(Type, Class) extern const device_type_impl Type;
#define DEFINE_DEVICE_TYPE(Type, Class, ShortName, FullName) const device_type_impl Type;

struct attotime {
  static const attotime zero;
  static attotime from_hz(u32) { return {}; }
};
inline const attotime attotime::zero{};
struct emu_timer {
  void adjust(attotime, int = 0, attotime = attotime()) {}
};

struct running_machine {
  bool side_effects_disabled() const { return false; }
};

struct rgb_t {
  uint32_t v = 0;
  rgb_t() {}
  rgb_t(uint8_t r, uint8_t g, uint8_t b) : v((uint32_t(r) << 16) | (uint32_t(g) << 8) | b) {}
  rgb_t(uint8_t a, uint8_t r, uint8_t g, uint8_t b) : v((uint32_t(a) << 24) | (uint32_t(r) << 16) | (uint32_t(g) << 8) | b) {}
  static rgb_t black() { return rgb_t(0, 0, 0); }
  static rgb_t white() { return rgb_t(255, 255, 255); }
  operator uint32_t() const { return v; }
};

struct rectangle {};
struct bitmap_rgb32 {
  int width = 0;
  std::vector<uint32_t> pixels;
  void allocate(int w, int h) { width = w; pixels.assign(size_t(w) * h, 0); }
  uint32_t &pix(int y, int x = 0) { return pixels[size_t(y) * width + x]; }
};
inline void copybitmap(bitmap_rgb32 &, bitmap_rgb32 &, int, int, int, int, const rectangle &) {}

class device_t;
// The screen: the line that the device's line update draws is the one the driver sets.
struct screen_device {
  int line = 0;
  int vpos() const { return line; }
  int height() const { return 262; }
  attotime time_until_pos(int, int) const { return {}; }
  bool has_screen_update() const { return true; }
  template <typename... A> void set_screen_update(A &&...) {}
  long refresh_attoseconds() const { return 1; }
  template <typename... A> void set_raw(A...) {}
};

class device_t {
public:
  device_t(const machine_config &, device_type, const char *, device_t *, u32 clock) : m_clock(clock) {}
  virtual ~device_t() {}
  u32 clock() const { return m_clock; }
  const char *tag() const { return "vdp"; }
  running_machine &machine() { return m_machine; }
  template <typename F, typename O> emu_timer *timer_alloc(F, O *) { return &m_timers[m_next++ % 4]; }
  template <typename T> void save_item(T &&, const char *) {}
  template <typename... A> void logerror(const char *, A...) {}
  attotime clocks_to_attotime(int) const { return {}; }
  virtual void device_config_complete() {}
  virtual void device_start() {}
  virtual void device_reset() {}

private:
  u32 m_clock;
  running_machine m_machine;
  emu_timer m_timers[4];
  int m_next = 0;
};
#define NAME(x) x, #x
#define FUNC(x) &x
#define TIMER_CALLBACK_MEMBER(name) void name(int32_t param)
template <typename... A> [[noreturn]] void fatalerror(const char *f, A...) { std::fputs(f, stderr); std::exit(1); }

struct devcb_write_line {
  explicit devcb_write_line(device_t &) {}
  devcb_write_line &bind() { return *this; }
  bool isunset() const { return true; }
  void operator()(int) {}
};

// The video RAM: the address space that tms9928a.cpp reads and writes, 16 KiB.
struct address_map_entry {
  address_map_entry &ram() { return *this; }
};
struct address_map {
  address_map_entry operator()(offs_t, offs_t) { return {}; }
};
template <typename F, typename O> struct address_map_constructor_t {};
template <typename F, typename O> address_map_constructor_t<F, O> address_map_constructor(F, O *) { return {}; }
struct address_space_config {
  template <typename M> address_space_config(const char *, endianness_t, int, int, int, M) {}
};
struct address_space {
  u8 ram[0x4000] = {};
  u8 read_byte(offs_t a) { return ram[a & 0x3fff]; }
  void write_byte(offs_t a, u8 d) { ram[a & 0x3fff] = d; }
};
class device_memory_interface {
public:
  using space_config_vector = std::vector<std::pair<int, const address_space_config *>>;
  device_memory_interface(const machine_config &, device_t &) {}
  virtual ~device_memory_interface() {}
  address_space &space(int) { return m_space; }
  bool has_configured_map(int) const { return false; }
  virtual space_config_vector memory_space_config() const = 0;

private:
  address_space m_space;
};

class device_palette_interface {
public:
  device_palette_interface(const machine_config &, device_t &) {}
  virtual ~device_palette_interface() {}
  void set_pen_color(int i, rgb_t c) { m_pens[i & 15] = c; }
  rgb_t pen(int i) const { return m_pens[i & 15]; }
  virtual u32 palette_entries() const noexcept = 0;

private:
  rgb_t m_pens[16];
};

class device_video_interface {
public:
  device_video_interface(const machine_config &, device_t &) {}
  bool has_screen() const { return true; }
  screen_device &screen() { return m_screen; }

private:
  screen_device m_screen;
};
