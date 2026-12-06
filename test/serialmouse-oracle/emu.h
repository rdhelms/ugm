// The few parts of MAME's emulation framework that MAME's diserial.cpp and bus/rs232/hlemouse.cpp (BSD-3-Clause) use,
// so that test/serialmouse-oracle.cpp can compile those files, fetched at test time and never stored in this
// repository, on their own. This file is UGM's own work (MIT OR Apache-2.0); it stands in for MAME's emu.h and
// implements only what those files call: time in attoseconds; timers, which the driver fires in the order of their
// times (test/serialmouse-oracle.cpp, fire_next); input ports, whose values the driver sets by tag; and no-op save
// states, logging and input port definitions.
#pragma once
#include <cassert>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <functional>
#include <map>
#include <string>
#include <type_traits>
#include <vector>

using u8 = uint8_t;
using u16 = uint16_t;
using u32 = uint32_t;
using s16 = int16_t;
using offs_t = uint32_t;
using ioport_value = uint32_t;
constexpr bool BIT(uint32_t x, int n) { return (x >> n) & 1; }
template <typename T> constexpr T make_bitmask(unsigned n) { return T(n >= sizeof(T) * 8 ? ~T(0) : (T(1) << n) - 1); }
#define NAME(x) 0
#define FUNC(x) &x

// Time, in attoseconds; `never` is the largest value.
struct attotime {
  int64_t as = 0;
  static const attotime never;
  static attotime from_hz(int hz) { return attotime{1000000000000000000LL / hz}; }
  bool is_never() const { return as == INT64_MAX; }
  attotime operator/(int d) const { return is_never() ? *this : attotime{as / d}; }
  attotime operator*(int m) const { return is_never() ? *this : attotime{as * m}; }
  const char *to_string() const { return ""; }
};
inline const attotime attotime::never{INT64_MAX};

using timer_expired_delegate_fn = std::function<void(int)>;
struct timer_expired_delegate {
  timer_expired_delegate_fn fn;
  template <typename C> timer_expired_delegate(void (C::*m)(int), C *obj) : fn([m, obj](int p) { (obj->*m)(p); }) {}
};
#define TIMER_CALLBACK_MEMBER(name) void name(int param)

// A timer fires at `when`, and again every `period` after that unless the period is never.
struct emu_timer {
  timer_expired_delegate_fn fn;
  attotime when = attotime::never, period = attotime::never;
  int param = 0;
  void adjust(attotime start, int p = 0, attotime per = attotime::never);
};

// The scheduler: the time now, and every timer.
struct device_scheduler {
  attotime now{0};
  std::vector<emu_timer *> timers;
  emu_timer *timer_alloc(timer_expired_delegate d) { auto *t = new emu_timer{d.fn}; timers.push_back(t); return t; }
  void synchronize(timer_expired_delegate d) { d.fn(0); }
};
inline device_scheduler &scheduler_instance() { static device_scheduler s; return s; }
inline void emu_timer::adjust(attotime start, int p, attotime per) {
  when = start.is_never() ? attotime::never : attotime{scheduler_instance().now.as + start.as};
  param = p;
  period = per;
}

struct running_machine {
  device_scheduler &scheduler() const { return scheduler_instance(); }
  attotime time() const { return scheduler_instance().now; }
  bool side_effects_disabled() const { return false; }
};

// Input ports: each port reads the value that the driver last set for its tag.
inline std::map<std::string, ioport_value> &port_values() { static std::map<std::string, ioport_value> v; return v; }
struct ioport_port {
  std::string tag;
  ioport_value read() const { return port_values()[tag]; }
};
struct ioport_field {};
using ioport_constructor = void (*)();
#define INPUT_PORTS_START(name) [[maybe_unused]] void construct_ioport_##name() {
#define INPUT_PORTS_END }
#define INPUT_PORTS_NAME(name) construct_ioport_##name
#define PORT_START(tag)
#define PORT_MODIFY(tag)
#define PORT_INCLUDE(name)
#define PORT_BIT(mask, def, type)
#define PORT_CODE(code)
#define PORT_SENSITIVITY(s)
#define PORT_KEYDELTA(d)
#define PORT_CHANGED_MEMBER(dev, cls, fn, param)
#define DECLARE_INPUT_CHANGED_MEMBER(name) void name(ioport_field &field, u32 param, ioport_value oldval, ioport_value newval)
#define INPUT_CHANGED_MEMBER(name) void name(ioport_field &field, u32 param, ioport_value oldval, ioport_value newval)

struct machine_config {};
struct device_type_impl {};
using device_type = const device_type_impl &;
#define DECLARE_DEVICE_TYPE(Type, Class) class Class; extern const device_type_impl Type;
#define DECLARE_DEVICE_TYPE_NS(Type, NS, Class) namespace NS { class Class; } extern const device_type_impl Type;
#define DEFINE_DEVICE_TYPE(Type, Class, ShortName, FullName) const device_type_impl Type;

class device_t;
struct required_ioport {
  ioport_port port;
  required_ioport(device_t &, const char *tag) : port{tag} {}
  ioport_port *operator->() { return &port; }
  ioport_port &operator*() { return port; }
};

class device_interface;
class device_t {
public:
  device_t(const machine_config &, device_type, const char *, device_t *, u32 clock) : m_clock(clock) {}
  virtual ~device_t() {}
  running_machine &machine() const { static running_machine m; return m; }
  u32 clock() const { return m_clock; }
  template <typename... T> void save_item(T &&...) {}
  template <typename... T> void logerror(T &&...) const {}
  virtual void device_resolve_objects() {}
  virtual void device_start() {}
  virtual void device_reset() {}
  virtual ioport_constructor device_input_ports() const { return nullptr; }
  std::vector<device_interface *> interfaces;
  // What MAME does to start a device: its interfaces before and after the device itself.
  void start();

private:
  u32 m_clock;
};

class device_interface {
public:
  device_interface(device_t &d, const char *) : m_device(d) { d.interfaces.push_back(this); }
  virtual ~device_interface() {}
  device_t &device() const { return m_device; }
  virtual void interface_pre_start() {}
  virtual void interface_post_start() {}

private:
  device_t &m_device;
};

inline void device_t::start() {
  device_resolve_objects();
  for (auto *i : interfaces) i->interface_pre_start();
  device_start();
  for (auto *i : interfaces) i->interface_post_start();
}
