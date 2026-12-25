// The few parts of MAME's emulation framework that MAME's vertigo_v.cpp and vertigo.h (BSD-3-Clause) use, so that test/vertigo-oracle.cpp can compile
// them, fetched at test time and never stored in this repository, on their own. This file is UGM's own work (MIT OR Apache-2.0); it stands in for MAME's
// emu.h, and for the headers of the devices that vertigo.h includes (exidy440_a.h, 74148.h, adc0808.h and vector.h), and implements only what they call: two
// regions of memory, a shared one, and a screen that says which points it is given.
#pragma once
#include <cstdint>
#include <cstdio>
#include <cstring>

using offs_t = uint32_t;
using u8 = uint8_t;
template <typename T> constexpr T BIT(T x, int n, int w) { return (x >> n) & ((T(1) << w) - 1); }

struct machine_config {};
struct device_type {};
struct address_map {};
struct attotime {};
struct memory_region { void *bytes; void *base() const { return bytes; } };
inline memory_region the_regions[2]; // "user1" and "proms"
inline uint16_t the_shared[0x1000];

struct device_t {};
struct driver_device : device_t {
  driver_device(const machine_config &, device_type, const char *) {}
  virtual ~driver_device() {}
  virtual void machine_start() {}
  virtual void machine_reset() {}
  memory_region *memregion(const char *tag) { return &the_regions[std::strcmp(tag, "proms") == 0]; }
  template <typename T> void save_item(T &, const char *) {}
};
template <typename T> struct required_device {
  required_device(device_t &, const char *) {}
  T *operator->() { static T one; return &one; }
};
template <typename T> struct required_shared_ptr {
  required_shared_ptr(device_t &, const char *) {}
  T &operator[](int i) { return the_shared[i]; }
};
struct cpu_device {};
struct exidy440_sound_device {};
struct ttl74148_device {};
struct adc0808_device {};
void point(int x, int y, uint32_t color, int intensity); // test/vertigo-oracle.cpp's
struct vector_device {
  static uint32_t color444(uint32_t c) { return c; }
  void clear_list() {}
  void add_point(int x, int y, uint32_t color, int intensity) { point(x, y, color, intensity); }
};
#define TIMER_CALLBACK_MEMBER(name) void name(int param)
#define INTERRUPT_GEN_MEMBER(name) void name(device_t &device)
enum { PROFILER_USER1 };
struct { int start(int) { return 0; } } inline g_profiler;
