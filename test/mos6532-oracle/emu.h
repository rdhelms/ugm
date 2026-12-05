// The few parts of MAME's emulation framework that MAME's 6532 (src/devices/machine/mos6530.cpp, BSD-3-Clause) uses, so
// that test/mos6532-oracle.cpp can compile that file, fetched at test time and never stored in this repository, on its
// own. This file is UGM's own work (MIT OR Apache-2.0); it stands in for MAME's emu.h and implements only what
// mos6530.cpp calls: a device with a clock; address maps, whose entries the driver calls; callbacks; RAM; and time,
// counted in half cycles of the device's clock, with timers that the driver fires (emu_timer, attotime, machine().time()).
#pragma once
#include <cstdint>
#include <cstdio>
#include <functional>
#include <memory>
#include <string>
#include <vector>

using u8 = uint8_t;
using u16 = uint16_t;
using u32 = uint32_t;
using s32 = int32_t;
using offs_t = uint32_t;
enum { CLEAR_LINE = 0, ASSERT_LINE = 1 };
enum endianness_t { ENDIANNESS_LITTLE };
constexpr bool BIT(uint32_t x, int n) { return (x >> n) & 1; }

// Time: a count of half cycles of the device's clock (g_clock), so that every time the device asks for is whole.
inline uint32_t g_clock = 1;
inline int64_t g_now = 0;
struct attotime {
  int64_t half = 0;
  static attotime from_ticks(int64_t ticks, uint32_t) { return {2 * ticks}; }
  static attotime from_hz(uint32_t hz) { return {int64_t(2) * g_clock / hz}; }
  int64_t as_ticks(uint32_t) const { return half >= 0 ? half / 2 : -((-half + 1) / 2); }
  attotime operator-(const attotime &o) const { return {half - o.half}; }
  attotime operator+(const attotime &o) const { return {half + o.half}; }
  bool operator<(const attotime &o) const { return half < o.half; }
  const char *as_string() const { return ""; }
};
struct emu_timer {
  std::function<void()> fire;
  int64_t expire = -1; // in half cycles; -1: not running
  void adjust(attotime delay, int = 0, attotime = attotime()) { expire = g_now + delay.half; }
  attotime remaining() const { return {expire - g_now}; }
};
struct running_machine {
  bool side_effects_disabled() const { return false; }
  attotime time() const { return {g_now}; }
  const char *describe_context() const { return ""; }
};

struct machine_config {};
struct device_type_base {};
using device_type = const device_type_base &;
template <typename Class> struct device_type_impl : device_type_base {};
#define DECLARE_DEVICE_TYPE(Type, Class) class Class; extern const device_type_impl<Class> Type;
#define DEFINE_DEVICE_TYPE(Type, Class, ShortName, FullName) const device_type_impl<Class> Type;
#define FUNC(x) &x, #x
#define NAME(x) 0
#define TIMER_CALLBACK_MEMBER(name) void name(s32 param)
#define DEVICE_SELF ""

class device_t;
struct finder_base { static constexpr const char *DUMMY_TAG = ""; };

class device_t {
public:
  device_t(const machine_config &, device_type, const char *, device_t *, u32 clock) : m_clock(clock) { g_clock = clock; }
  virtual ~device_t() {}
  running_machine &machine() const { static running_machine m; return m; }
  u32 clock() const { return m_clock; }
  const char *name() const { return ""; }
  template <typename... T> void save_item(T &&...) {}
  template <typename... T> void logerror(T &&...) const {}
  template <typename T, typename C> emu_timer *timer_alloc(void (C::*f)(s32), const char *, T *obj) {
    timers.emplace_back(new emu_timer);
    timers.back()->fire = [obj, f] { (obj->*f)(0); };
    return timers.back().get();
  }
  virtual void device_start() {}
  virtual void device_reset() {}
  u32 m_clock;
  std::vector<std::unique_ptr<emu_timer>> timers;
};

// Callbacks: unset until the driver sets them; an unset one that reads gives its default.
template <typename F> struct callback;
template <typename R, typename... A> struct callback<R(A...)> {
  std::function<R(A...)> f;
  R dflt{};
  callback() {}
  callback(device_t &) {}
  callback(device_t &, R d) : dflt(d) {}
  bool isunset() const { return !f; }
  callback &bind() { return *this; }
  R operator()(A... a) { return f ? f(a...) : dflt; }
  template <unsigned N> struct array {
    callback items[N];
    template <typename... X> array(X &&...) {}
    callback &operator[](int i) { return items[i]; }
  };
};
template <typename... A> struct callback<void(A...)> {
  std::function<void(A...)> f;
  callback() {}
  callback(device_t &) {}
  bool isunset() const { return !f; }
  callback &bind() { return *this; }
  void operator()(A... a) { if (f) f(a...); }
  template <unsigned N> struct array {
    callback items[N];
    template <typename... X> array(X &&...) {}
    callback &operator[](int i) { return items[i]; }
  };
};
using devcb_write_line = callback<void(int)>;
using devcb_write8 = callback<void(u8)>;
using devcb_read8 = callback<u8()>;
using devcb_read_line = callback<int()>;

template <typename T> struct memory_share_creator {
  std::vector<T> bytes;
  memory_share_creator(device_t &, const char *, u32 size, endianness_t) : bytes(size, 0) {}
  T &operator[](offs_t i) { return bytes[i]; }
};
template <typename T> struct optional_region_ptr {
  optional_region_ptr(device_t &, const char *) {}
  T operator[](offs_t) const { return 0; }
};

// An address map: entries that a device's map function makes, each a range (with a mirror) and its reader or writer,
// called with the address's offset from the range's start (the address's bits outside the mirror). A later entry
// takes the place of an earlier one at an address both cover.
struct address_map;
struct address_map_entry {
  offs_t lo, hi, mirror = 0;
  std::function<u8(offs_t)> reader;
  std::function<void(offs_t, u8)> writer;
  device_t *owner;
  address_map_entry &mirror_(offs_t m) { mirror = m; return *this; }
  template <typename C> address_map_entry &r(u8 (C::*f)(), const char *) { C *o = static_cast<C *>(owner); reader = [o, f](offs_t) { return (o->*f)(); }; return *this; }
  template <typename C> address_map_entry &r(u8 (C::*f)(offs_t), const char *) { C *o = static_cast<C *>(owner); reader = [o, f](offs_t a) { return (o->*f)(a); }; return *this; }
  template <typename C> address_map_entry &w(void (C::*f)(u8), const char *) { C *o = static_cast<C *>(owner); writer = [o, f](offs_t, u8 d) { (o->*f)(d); }; return *this; }
  template <typename C> address_map_entry &w(void (C::*f)(offs_t, u8), const char *) { C *o = static_cast<C *>(owner); writer = [o, f](offs_t a, u8 d) { (o->*f)(a, d); }; return *this; }
  template <typename R, typename W> address_map_entry &rw(R rf, const char *rn, W wf, const char *wn) { r(rf, rn); return w(wf, wn); }
  bool covers(offs_t a) const { return (a & ~mirror) >= lo && (a & ~mirror) <= hi; }
};
struct address_map {
  device_t *owner;
  offs_t mask = ~0u;
  std::vector<address_map_entry> entries;
  explicit address_map(device_t *o) : owner(o) {}
  void global_mask(offs_t m) { mask = m; }
  address_map_entry &operator()(offs_t lo, offs_t hi) { entries.push_back({lo, hi, 0, {}, {}, owner}); return entries.back(); }
  u8 read(offs_t a) {
    a &= mask;
    for (auto e = entries.rbegin(); e != entries.rend(); ++e) if (e->reader && e->covers(a)) return e->reader((a & ~e->mirror) - e->lo);
    return 0;
  }
  void write(offs_t a, u8 d) {
    a &= mask;
    for (auto e = entries.rbegin(); e != entries.rend(); ++e) if (e->writer && e->covers(a)) { e->writer((a & ~e->mirror) - e->lo, d); return; }
  }
};
// MAME writes ".mirror(m)"; an entry's member cannot be named both mirror and mirror(), so the driver renames it.
#define mirror(m) mirror_(m)
