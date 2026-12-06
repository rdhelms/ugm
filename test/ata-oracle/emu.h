// The few parts of MAME's emulation framework that MAME's machine/atahle.cpp and machine/atastorage.cpp
// (BSD-3-Clause) use, so that test/ata-oracle.cpp can compile those files, fetched at test time and never stored in
// this repository, on their own. This file is UGM's own work (MIT OR Apache-2.0); it stands in for MAME's emu.h and
// implements only what those files call: time in attoseconds; timers, which the driver fires in the order of their
// times (test/ata-oracle.cpp, fire_next); and no-op save states, logging and machine configuration.
#pragma once
#include <algorithm>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <functional>
#include <string>
#include <vector>

using u8 = uint8_t;
using u16 = uint16_t;
using u32 = uint32_t;
using s32 = int32_t;
using offs_t = uint32_t;
enum { CLEAR_LINE = 0, ASSERT_LINE = 1 };
constexpr bool BIT(uint32_t x, int n) { return (x >> n) & 1; }
#define NAME(x) 0
#define FUNC(x) &x
template <typename... T> inline void osd_printf_debug(T &&...) {}
template <typename... T> inline void osd_printf_verbose(T &&...) {}

// Time, in attoseconds; `never` is the largest value.
struct attotime {
  int64_t as = 0;
  static const attotime never, zero;
  static attotime from_hz(int64_t hz) { return attotime{1000000000000000000LL / hz}; }
  static attotime from_msec(int64_t n) { return attotime{n * 1000000000000000LL}; }
  static attotime from_usec(int64_t n) { return attotime{n * 1000000000000LL}; }
  static attotime from_nsec(int64_t n) { return attotime{n * 1000000000LL}; }
  bool is_never() const { return as == INT64_MAX; }
  attotime operator+(const attotime &o) const { return is_never() || o.is_never() ? never : attotime{as + o.as}; }
  attotime operator-(const attotime &o) const { return attotime{as - o.as}; }
  attotime operator*(int64_t m) const { return is_never() ? *this : attotime{as * m}; }
  attotime operator/(int64_t d) const { return is_never() ? *this : attotime{as / d}; }
  bool operator>(const attotime &o) const { return as > o.as; }
  bool operator<(const attotime &o) const { return as < o.as; }
};
inline const attotime attotime::never{INT64_MAX};
inline const attotime attotime::zero{0};

using timer_fn = std::function<void(int)>;
struct timer_expired_delegate {
  timer_fn fn;
  timer_expired_delegate() {}
  template <typename C> timer_expired_delegate(void (C::*m)(int), C *obj) : fn([m, obj](int p) { (obj->*m)(p); }) {}
};
#define TIMER_CALLBACK_MEMBER(name) void name(int param)

// The scheduler: the time now, and every timer.
struct emu_timer;
struct device_scheduler {
  attotime now{0};
  std::vector<emu_timer *> timers;
  emu_timer *timer_alloc(timer_expired_delegate d);
};
inline device_scheduler &scheduler_instance() { static device_scheduler s; return s; }

// A timer fires at `when` (unless disabled), and again every `period` after that unless the period is never.
struct emu_timer {
  timer_fn fn;
  attotime when = attotime::never, period = attotime::never, start{0};
  int param_value = 0;
  bool on = true;
  int param() const { return param_value; }
  void adjust(attotime after, int p = 0, attotime per = attotime::never) {
    start = scheduler_instance().now;
    when = after.is_never() ? attotime::never : start + after;
    param_value = p;
    period = per;
    on = true;
  }
  void enable(bool e) { on = e; }
  attotime elapsed() const { return scheduler_instance().now - start; }
};
inline emu_timer *device_scheduler::timer_alloc(timer_expired_delegate d) {
  auto *t = new emu_timer{d.fn};
  t->start = now;
  timers.push_back(t);
  return t;
}

struct running_machine {
  device_scheduler &scheduler() const { return scheduler_instance(); }
  attotime time() const { return scheduler_instance().now; }
  const char *describe_context() const { return ""; }
  bool side_effects_disabled() const { return false; }
};

struct machine_config {};
struct device_type_impl {};
using device_type = const device_type_impl &;
#define DECLARE_DEVICE_TYPE(Type, Class) class Class; extern const device_type_impl Type;
#define DEFINE_DEVICE_TYPE(Type, Class, ShortName, FullName) const device_type_impl Type;

class device_t {
public:
  device_t(const machine_config &, device_type, const char *tag, device_t *, u32 clock) : m_tag(tag), m_clock(clock) {}
  virtual ~device_t() {}
  running_machine &machine() const { static running_machine m; return m; }
  const char *tag() const { return m_tag; }
  u32 clock() const { return m_clock; }
  template <typename... T> void save_item(T &&...) {}
  template <typename... T> void logerror(T &&...) const {}
  template <typename C> emu_timer *timer_alloc(void (C::*m)(int), C *obj) { return scheduler_instance().timer_alloc(timer_expired_delegate(m, obj)); }
  virtual void device_start() {}
  virtual void device_reset() {}
  virtual void device_add_mconfig(machine_config &) {}

private:
  const char *m_tag;
  u32 m_clock;
};

// A required device: found by the driver (test/ata-oracle.cpp), which sets `target`.
template <typename T> struct required_device {
  T *target = nullptr;
  required_device(device_t &, const char *) {}
  T *operator->() const { return target; }
};
