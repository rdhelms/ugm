// The few parts of MAME's emulation framework that MAME's mc146818.cpp (BSD-3-Clause) uses, so that
// test/mc146818-oracle.cpp can compile that file, fetched at test time and never stored in this repository, on its
// own. This file is UGM's own work (MIT OR Apache-2.0); it stands in for MAME's emu.h and implements only what
// mc146818.cpp calls: a device with a clock; timers on one time line, in attoseconds, which the driver runs; the IRQ
// callback, which the driver records; and no-op NVRAM, save states and logging.
#pragma once
#include <cassert>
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
using offs_t = uint32_t;
enum { CLEAR_LINE = 0, ASSERT_LINE = 1 };

// Time in attoseconds; never is the largest.
using attoseconds = __int128;
struct attotime {
  attoseconds as;
  static attotime from_hz(double hz) { return {attoseconds(1000000000000000000.0 / hz)}; }
  static attotime from_usec(long long us) { return {attoseconds(us) * 1000000000000}; }
  static const attotime never;
};
inline const attotime attotime::never = {~(attoseconds(1) << 127)};

// The time line: every timer, and the present.
struct emu_timer {
  std::function<void(int)> fire;
  attoseconds expire;
  attoseconds period;
  int param = 0;
  void adjust(attotime start, int p = 0, attotime per = attotime::never);
};
struct timeline {
  attoseconds now = 0;
  std::vector<std::unique_ptr<emu_timer>> timers;
  // Fires every timer due at or before t, earliest first, then makes t the present.
  void run_until(attoseconds t) {
    for (;;) {
      emu_timer *next = nullptr;
      for (auto &x : timers) if (x->expire <= t && (!next || x->expire < next->expire)) next = x.get();
      if (!next) break;
      now = next->expire;
      next->expire = next->period == attotime::never.as ? attotime::never.as : next->expire + next->period;
      next->fire(next->param);
    }
    now = t;
  }
};
inline timeline &the_timeline() { static timeline t; return t; }
inline void emu_timer::adjust(attotime start, int p, attotime per) {
  param = p;
  period = per.as;
  expire = start.as == attotime::never.as ? attotime::never.as : the_timeline().now + start.as;
}

struct machine_config {};
struct device_type_impl {};
using device_type = const device_type_impl &;
#define DECLARE_DEVICE_TYPE(Type, Class) class Class; extern const device_type_impl Type;
#define DEFINE_DEVICE_TYPE(Type, Class, ShortName, FullName) const device_type_impl Type;
#define NAME(x) 0
#define TIMER_CALLBACK_MEMBER(name) void name(int param)
#define FUNC(x) &x

struct running_machine {
  bool side_effects_disabled() const { return false; }
  const char *describe_context() const { return ""; }
};

class device_t {
public:
  device_t(const machine_config &, device_type, const char *, device_t *, u32 clock) : m_clock(clock) {}
  virtual ~device_t() {}
  running_machine &machine() const { static running_machine m; return m; }
  u32 clock() const { return m_clock; }
  template <typename... T> void save_item(T &&...) {}
  template <typename... T> void save_pointer(T &&...) {}
  template <typename... T> void logerror(T &&...) const {}
  virtual void device_start() {}
  virtual void device_reset() {}
  template <typename C> emu_timer *timer_alloc(void (C::*f)(int), C *self) {
    auto t = std::make_unique<emu_timer>();
    t->fire = [self, f](int p) { (self->*f)(p); };
    t->expire = attotime::never.as;
    t->period = attotime::never.as;
    the_timeline().timers.push_back(std::move(t));
    return the_timeline().timers.back().get();
  }

private:
  u32 m_clock;
};

namespace util { struct read_stream {}; struct write_stream {}; }
class device_nvram_interface {
public:
  device_nvram_interface(const machine_config &, device_t &) {}
  virtual ~device_nvram_interface() {}
  virtual void nvram_default() = 0;
  virtual bool nvram_read(util::read_stream &) = 0;
  virtual bool nvram_write(util::write_stream &) = 0;
  struct result { int err; size_t actual; };
  result read(util::read_stream &, void *, size_t) { return {1, 0}; }
  result write(util::write_stream &, const void *, size_t) { return {1, 0}; }
};

// The region that MAME's NVRAM default would come from: none.
struct optional_memory_region {
  optional_memory_region(device_t &, const char *) {}
  bool found() const { return false; }
  u32 bytes() const { return 0; }
  u8 *base() const { return nullptr; }
  const optional_memory_region *operator->() const { return this; }
};
#define DEVICE_SELF ""

// The IRQ and square wave callbacks: the driver reads the IRQ line's last state.
struct write_cb {
  int *line = nullptr;
  write_cb() {}
  write_cb(device_t &) {}
  write_cb &bind() { return *this; }
  void operator()(int state) { if (line) *line = state; }
};
using devcb_write_line = write_cb;

template <typename T> std::unique_ptr<T> make_unique_clear(size_t n) { return std::unique_ptr<T>(new std::remove_extent_t<T>[n]()); }
