// The few parts of MAME's emulation framework that MAME's saa5050.cpp (BSD-3-Clause) uses, so that test/saa5050-oracle.cpp
// can compile that file, fetched at test time and never stored in this repository, on its own. This file is UGM's own work
// (MIT OR Apache-2.0); it stands in for MAME's emu.h and implements only what saa5050.cpp calls: a device; a ROM whose
// bytes the driver sets; and callbacks, ROM lists, a screen and save states that do nothing.
#pragma once
#include <cstdint>
#include <cstdio>
#include <vector>

using offs_t = uint32_t;
#define BIT(x, n) (((x) >> (n)) & 1)
#define NAME(x) 0

struct machine_config {};
struct device_type_impl {};
using device_type = const device_type_impl &;
#define DECLARE_DEVICE_TYPE(Type, Class) extern const device_type_impl Type;
#define DEFINE_DEVICE_TYPE(Type, Class, ShortName, FullName) const device_type_impl Type;

struct tiny_rom_entry {};
#define ROM_NAME(name) rom_##name
#define ROM_START(name) static const tiny_rom_entry ROM_NAME(name)[] = {
#define ROM_REGION(length, tag, flags)
#define ROM_LOAD(name, offset, length, hash)
#define ROM_END {} };

class device_t {
public:
  device_t(const machine_config &, device_type, const char *, device_t *, uint32_t) {}
  virtual ~device_t() {}
  virtual void device_start() {}
  virtual void device_reset() {}
  virtual const tiny_rom_entry *device_rom_region() const { return nullptr; }
  template <typename T> void save_item(T) {}
};

extern uint8_t the_rom[0x500];
struct required_region_ptr_u8 {
  required_region_ptr_u8(device_t &, const char *) {}
  uint8_t operator[](size_t n) const { return n < sizeof the_rom ? the_rom[n] : 0; }
};
template <typename T> using required_region_ptr = required_region_ptr_u8;

struct devcb_read8 {
  devcb_read8(device_t &, int) {}
  int bind() { return 0; }
  uint8_t operator()(offs_t) { return 0; }
};

struct rgb_t { // holds the number of a colour
  uint32_t v = 0;
  rgb_t(uint32_t n = 0) : v(n) {}
  rgb_t(int, int, int) {}
  operator uint32_t() const { return v; }
};
struct rectangle {};
struct bitmap_rgb32 { uint32_t p = 0; uint32_t &pix(int, int) { return p; } };
struct screen_device {};
