// The few parts of MAME's emulation framework that MAME's sn76496.cpp (BSD-3-Clause) uses, so that
// test/sn76489-oracle.cpp can compile that file, fetched at test time and never stored in this repository, on its
// own. This file is UGM's own work (MIT OR Apache-2.0); it stands in for MAME's emu.h and implements only what
// sn76496.cpp calls: a device with a clock, one mono sound stream whose samples the driver takes, and no-op
// timers, callbacks, save states and logging.
#pragma once
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <vector>

using u8 = uint8_t;
using u32 = uint32_t;
enum { CLEAR_LINE = 0, ASSERT_LINE = 1 };

struct machine_config {};
struct device_type_impl {};
using device_type = const device_type_impl &;
#define DECLARE_DEVICE_TYPE(Type, Class) extern const device_type_impl Type;
#define DEFINE_DEVICE_TYPE(Type, Class, ShortName, FullName) const device_type_impl Type;

struct attotime {
  static attotime from_hz(u32) { return {}; }
};
struct emu_timer {
  void adjust(attotime) {}
};

class device_t {
public:
  device_t(const machine_config &, device_type, const char *, device_t *, u32 clock) : m_clock(clock) {}
  virtual ~device_t() {}
  u32 clock() const { return m_clock; }
  template <typename F, typename O> emu_timer *timer_alloc(F, O *) { return &m_timer; }
  template <typename T> void save_item(T &&, const char *) {}
  template <typename... A> void logerror(const char *, A...) {}
  virtual void device_start() {}
  virtual void device_clock_changed() {}

private:
  u32 m_clock;
  emu_timer m_timer;
};
#define NAME(x) x, #x
#define FUNC(x) &x
#define TIMER_CALLBACK_MEMBER(name) void name(int32_t param)
template <typename... A> [[noreturn]] void fatalerror(const char *f, A...) { std::fputs(f, stderr); std::exit(1); }

struct devcb_write_line {
  explicit devcb_write_line(device_t &) {}
  devcb_write_line &bind() { return *this; }
  void operator()(int) {}
};

// The samples of one call of sound_stream_update, as sn76496.cpp writes them.
struct write_stream_view {
  std::vector<int32_t> samples_out;
  int samples() const { return int(samples_out.size()); }
  void put_int(int index, int32_t value, int32_t) { samples_out[index] = value; }
};
struct read_stream_view {};
struct sound_stream {
  void update() {}
  void set_sample_rate(u32) {}
};
class device_sound_interface {
public:
  device_sound_interface(const machine_config &, device_t &) {}
  virtual ~device_sound_interface() {}
  sound_stream *stream_alloc(int, int, u32) { return &m_stream; }
  virtual void sound_stream_update(sound_stream &, std::vector<read_stream_view> const &, std::vector<write_stream_view> &) = 0;

private:
  sound_stream m_stream;
};
