// The few parts of MAME's emulation framework that MAME's avgdvg.cpp and avgdvg.h (BSD-3-Clause) use, so that test/dvg-oracle.cpp can compile them, fetched at test time and never stored in this repository, on their own. This
// file is UGM's own work (MIT OR Apache-2.0); it stands in for MAME's emu.h, screen.h and video/vector.h, and implements only what they call: 8 KiB of memory, a PROM, and timers that only keep when they are due.
#pragma once
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <utility>

using u8 = uint8_t; using u16 = uint16_t; using u32 = uint32_t; using s32 = int32_t; using s64 = int64_t; using offs_t = uint32_t;
template <typename T> constexpr T BIT(T x, int n) { return (x >> n) & 1; }
template <unsigned N, typename T, typename... B> constexpr T bitswap(T x, B... b) { T r = 0; ((r = (r << 1) | BIT(x, b)), ...); return r; }

struct attotime { int cycles; static const attotime zero; static attotime from_hz(int) { return {1}; } attotime operator*(int n) const { return {cycles * n}; } };
inline const attotime attotime::zero{0};
struct emu_timer { bool set = false; int due = 0; void adjust(attotime at, int = 0) { set = true; due = at.cycles; } };
#define TIMER_CALLBACK_MEMBER(name) void name(int param)
#define FUNC(name) &name

struct machine_config {};
struct running_machine { u32 rand() { return 0; } int disable_side_effects() { return 0; } };
#define DEVICE_SELF ""
struct device_type {};
#define DECLARE_DEVICE_TYPE(type, name) class name; extern const device_type type;
#define DEFINE_DEVICE_TYPE(type, name, tag, full) const device_type type{};
struct device_t {
  device_t(const machine_config &, device_type, const char *, device_t *, u32) {}
  virtual ~device_t() {}
  virtual void device_start() {}
  running_machine &machine() { static running_machine one; return one; }
  template <typename F, typename T> emu_timer *timer_alloc(F, T *) { return new emu_timer; }
  template <typename T> void save_item(T &) {}
};
#define NAME(x) x
struct device_missing_dependencies {};

inline u8 the_memory[0x2000], the_prom[0x100];
struct finder_base { static constexpr const char *DUMMY_TAG = ""; };
struct address_space { u8 read_byte(offs_t at) { return the_memory[at & 0x1fff]; } u16 read_word(offs_t) { return 0; } };
struct required_address_space {
  required_address_space(device_t &, const char *, int) {}
  void set_tag(const char *, int) {}
  address_space *operator->() { static address_space one; return &one; }
};
template <typename T> struct required_region_ptr { required_region_ptr(device_t &, const char *) {} T &operator[](int i) { return reinterpret_cast<T *>(the_prom)[i]; } };
template <typename T> struct required_shared_ptr { required_shared_ptr(device_t &, const char *) {} T &operator[](int) { static T none; return none; } };
template <typename T> struct required_device { required_device(device_t &, const char *) {} void set_tag(const char *) {} T *operator->() { static T one; return &one; } };

struct rgb_t { rgb_t(int = 0) {} rgb_t(int, int, int) {} };
struct rectangle { int min_x = 512, min_y = 0, max_x = 0, max_y = 0; };
struct screen_device { rectangle area; const rectangle &visible_area() { return area; } };
struct vector_device {
  screen_device one;
  bool started() { return true; }
  screen_device &screen() { return one; }
  static rgb_t color111(int) { return {}; }
  void clear_list() {}
  void add_point(int, int, rgb_t, int) {}
};
