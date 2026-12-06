// The few parts of MAME's emulation framework that MAME's am9517a.cpp (BSD-3-Clause) uses, so that
// test/i8237-oracle.cpp can compile that file, fetched at test time and never stored in this repository, on its own.
// This file is UGM's own work (MIT OR Apache-2.0); it stands in for MAME's emu.h and implements only what
// am9517a.cpp calls: a device with a clock; an execute interface whose instruction counter the driver sets and whose
// suspension a trigger ends; callbacks, of which a read gives its default and a write does nothing; and no-op save
// states and logging.
#pragma once
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>

using u8 = uint8_t;
using u16 = uint16_t;
using u32 = uint32_t;
using offs_t = uint32_t;
enum { CLEAR_LINE = 0, ASSERT_LINE = 1 };
constexpr bool BIT(uint32_t x, int n) { return (x >> n) & 1; }
#define COMBINE_DATA(varptr) (*(varptr) = (*(varptr) & ~mem_mask) | (data & mem_mask))

struct machine_config {};
struct device_type_impl {};
using device_type = const device_type_impl &;
#define DECLARE_DEVICE_TYPE(Type, Class) class Class; extern const device_type_impl Type;
#define DEFINE_DEVICE_TYPE(Type, Class, ShortName, FullName) const device_type_impl Type;
#define NAME(x) 0
#define STRUCT_MEMBER(s, m) 0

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
  bool configured() const { return false; }
  template <typename... T> void save_item(T &&...) {}
  template <typename... T> void logerror(T &&...) const {}
  virtual void device_start() {}
  virtual void device_reset() {}

private:
  u32 m_clock;
};

// The execute interface: the driver sets the instruction counter and calls execute_run itself, and does not while
// the device is suspended; a trigger ends the suspension.
class device_execute_interface {
public:
  device_execute_interface(const machine_config &, device_t &) {}
  virtual ~device_execute_interface() {}
  void set_icountptr(int &) {}
  void suspend_until_trigger(int, bool) { m_suspended = true; }
  void trigger(int) { m_suspended = false; }
  virtual void execute_run() = 0;
  bool m_suspended = false;
};

// Callbacks: the driver sets none; a read gives its default and a write does nothing.
template <typename T> struct read_cb {
  T dflt{};
  read_cb() {}
  read_cb(device_t &, T d = 0) : dflt(d) {}
  bool isunset() const { return true; }
  read_cb &bind() { return *this; }
  template <typename... X> T operator()(X...) { return dflt; }
  template <unsigned N> struct array {
    read_cb items[N];
    template <typename... X> array(X &&...) {}
    read_cb &operator[](int i) { return items[i]; }
  };
};
struct write_cb {
  write_cb() {}
  write_cb(device_t &) {}
  bool isunset() const { return true; }
  write_cb &bind() { return *this; }
  template <typename... X> void operator()(X...) {}
  template <unsigned N> struct array {
    write_cb items[N];
    template <typename... X> array(X &&...) {}
    write_cb &operator[](int i) { return items[i]; }
  };
};
using devcb_read8 = read_cb<u8>;
using devcb_read16 = read_cb<u16>;
using devcb_write8 = write_cb;
using devcb_write16 = write_cb;
using devcb_write_line = write_cb;
