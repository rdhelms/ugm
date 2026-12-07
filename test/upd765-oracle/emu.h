// The few parts of MAME's emulation framework that MAME's machine/upd765.cpp, machine/fdc_pll.cpp and
// machine/pc_fdc.cpp (BSD-3-Clause) use, so that test/upd765-oracle.cpp can compile those files, fetched at test time
// and never stored in this repository, on their own. This file is UGM's own work (MIT OR Apache-2.0); it stands in
// for MAME's emu.h and implements only what those files call: time in attoseconds; timers, which the driver fires in
// the order of their times (test/upd765-oracle.cpp, fire_next); callbacks that the driver sets; and no-op save
// states, logging, address maps and machine configuration.
#pragma once
#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <functional>
#include <string>
#include <vector>

using u8 = uint8_t;
using u16 = uint16_t;
using u32 = uint32_t;
using u64 = uint64_t;
using s32 = int32_t;
using offs_t = uint32_t;
using attoseconds_t = int64_t;
enum { CLEAR_LINE = 0, ASSERT_LINE = 1 };
constexpr bool BIT(uint32_t x, int n) { return (x >> n) & 1; }
#define NAME(x) 0
#define FUNC(x) &x
template <typename... T> inline void osd_printf_debug(T &&...) {}
template <typename... T> inline void osd_printf_verbose(T &&...) {}
namespace util {
template <typename... T> inline std::string string_format(T &&...) { return ""; }
}

// Time, in attoseconds; `never` is the largest value.
struct attotime {
  int64_t as = 0;
  static const attotime never, zero;
  static constexpr int64_t SECOND = 1000000000000000000LL;
  static attotime from_hz(int64_t hz) { return attotime{SECOND / hz}; }
  static attotime from_msec(int64_t n) { return attotime{n * 1000000000000000LL}; }
  static attotime from_usec(int64_t n) { return attotime{n * 1000000000000LL}; }
  static attotime from_nsec(int64_t n) { return attotime{n * 1000000000LL}; }
  // As MAME's attotime does: whole seconds (rounded down) and the attoseconds after them.
  static attotime from_double(double s) {
    const double secs = std::floor(s);
    return attotime{int64_t(secs) * SECOND + int64_t((s - secs) * double(SECOND))};
  }
  int64_t seconds() const { return as >= 0 ? as / SECOND : -1 - (-as - 1) / SECOND; }
  int64_t attoseconds() const { return as - seconds() * SECOND; }
  double as_double() const { return double(seconds()) + double(attoseconds()) * 1e-18; }
  bool is_never() const { return as == INT64_MAX; }
  bool is_zero() const { return as == 0; }
  attotime operator+(const attotime &o) const { return is_never() || o.is_never() ? never : attotime{as + o.as}; }
  attotime operator-(const attotime &o) const { return is_never() ? never : attotime{as - o.as}; }
  attotime &operator+=(const attotime &o) { *this = *this + o; return *this; }
  attotime &operator-=(const attotime &o) { *this = *this - o; return *this; }
  attotime operator*(int64_t m) const { return is_never() ? *this : attotime{as * m}; }
  attotime operator/(int64_t d) const { return is_never() ? *this : attotime{as / d}; }
  bool operator>(const attotime &o) const { return as > o.as; }
  bool operator<(const attotime &o) const { return as < o.as; }
  bool operator>=(const attotime &o) const { return as >= o.as; }
  bool operator<=(const attotime &o) const { return as <= o.as; }
  bool operator==(const attotime &o) const { return as == o.as; }
  bool operator!=(const attotime &o) const { return as != o.as; }
  const char *to_string() const { return ""; }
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

// A timer fires at `when`, and again every `period` after that unless the period is never.
struct emu_timer {
  timer_fn fn;
  attotime when = attotime::never, period = attotime::never;
  int param_value = 0;
  int param() const { return param_value; }
  void adjust(attotime after, int p = 0, attotime per = attotime::never) {
    when = after.is_never() ? attotime::never : scheduler_instance().now + after;
    param_value = p;
    period = per;
  }
};
inline emu_timer *device_scheduler::timer_alloc(timer_expired_delegate d) {
  auto *t = new emu_timer{d.fn};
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
// A crystal's frequency.
struct XTAL {
  double hz;
  constexpr XTAL(double f) : hz(f) {}
  constexpr double value() const { return hz; }
};
// A device type: the driver makes the devices itself, so making one by its type does nothing.
struct device_type_impl {
  template <typename... T> void operator()(T &&...) const {}
};
using device_type = const device_type_impl &;
#define DECLARE_DEVICE_TYPE(Type, Class) class Class; extern const device_type_impl Type;
#define DEFINE_DEVICE_TYPE(Type, Class, ShortName, FullName) const device_type_impl Type;

// An address map: the driver calls the devices' handlers itself, so a map records nothing.
struct address_map_entry {
  template <typename... T> address_map_entry &r(T &&...) { return *this; }
  template <typename... T> address_map_entry &w(T &&...) { return *this; }
  template <typename... T> address_map_entry &rw(T &&...) { return *this; }
  template <typename... T> address_map_entry &m(T &&...) { return *this; }
};
struct address_map {
  address_map_entry e;
  address_map_entry &operator()(offs_t, offs_t) { return e; }
};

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
  // No device has subdevices: the driver connects the devices itself.
  template <typename T> T *subdevice(const char *) const { return nullptr; }
  void reset() { device_reset(); }
  virtual void device_start() {}
  virtual void device_reset() {}
  virtual void device_add_mconfig(machine_config &) {}

private:
  const char *m_tag;
  u32 m_clock;
};

// A required device: found by the driver (test/upd765-oracle.cpp), which sets `target`.
template <typename T> struct required_device {
  T *target = nullptr;
  required_device(device_t &, const char *) {}
  T *operator->() const { return target; }
  operator T *() const { return target; }
};

// Callbacks: a write line or an 8-bit write calls what the driver set, if anything; a read line reads 0, and is unset.
struct devcb_write_line {
  std::function<void(int)> fn;
  devcb_write_line(device_t &) {}
  void operator()(int state) { if (fn) fn(state); }
  devcb_write_line &bind() { return *this; }
  template <typename... T> void set(T &&...) {}
};
struct devcb_write8 {
  std::function<void(int)> fn;
  devcb_write8(device_t &) {}
  void operator()(int v) { if (fn) fn(v); }
  devcb_write8 &bind() { return *this; }
  template <typename... T> void set(T &&...) {}
};
struct devcb_read8 {
  devcb_read8(device_t &, int = 0) {}
  u8 operator()() { return 0; }
  bool isunset() const { return true; }
  devcb_read8 &bind() { return *this; }
  template <typename... T> void set(T &&...) {}
};
struct devcb_read_line {
  devcb_read_line(device_t &, int = 0) {}
  int operator()() { return 0; }
  bool isunset() const { return true; }
  devcb_read_line &bind() { return *this; }
  template <typename... T> void set(T &&...) {}
};

template <typename T> struct delegate;
// A delegate to a member function of the device that sets it, or nothing.
template <typename R, typename... A> struct delegate<R(A...)> {
  std::function<R(A...)> fn;
  delegate() {}
  template <typename C> delegate(R (C::*m)(A...), C *obj) : fn([m, obj](A... a) { return (obj->*m)(a...); }) {}
  bool isnull() const { return !fn; }
  R operator()(A... a) const { return fn(a...); }
};
