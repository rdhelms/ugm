// The few parts of MAME's emulation framework that megacdcd.cpp and the parts of neogeocd.cpp (BSD-3-Clause) that
// test/neo-geo-cd-mame.test.ts takes use, so that test/neo-geo-cd-mame-oracle.cpp can compile them, fetched at test time and never stored
// in this repository, on their own. This file is UGM's own work (MIT OR Apache-2.0): a disc whose tracks the driver gives, a memory of
// 64 KiB, and processors, sound and pictures that only keep the lines set.
#pragma once
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <functional>
#include <memory>
#include <vector>

using offs_t = uint32_t;
using device_type = int;
enum { CLEAR_LINE, ASSERT_LINE, HOLD_LINE };
enum { INPUT_LINE_HALT = 8, INPUT_LINE_RESET = 9 };
constexpr int ALL_OUTPUTS = -1;
#define FUNC(x) &x
#define COMBINE_DATA(p) (*(p) = (*(p) & ~mem_mask) | (data & mem_mask))
#define ACCESSING_BITS_0_7 ((mem_mask & 0x00ff) != 0)
#define LOG(...) do {} while (0)
#define LOGMASKED(...) do {} while (0)
#define DECLARE_DEVICE_TYPE(name, type)
#define DEFINE_DEVICE_TYPE(name, type, tag, about) static constexpr device_type name = 0;
#define DECLARE_INPUT_CHANGED_MEMBER(name) void name()
#define TIMER_DEVICE_CALLBACK_MEMBER(name) void name()
#define TIMER(config, tag) nothing()
#define CDDA(config, tag) the_sound()
[[noreturn]] inline void fatalerror(const char *text) { std::fputs(text, stderr); std::exit(1); }

struct attotime { static int from_hz(int) { return 0; } };
struct nothing { template <typename... T> void configure_periodic(T &&...) {} };
struct machine_config {};
struct address_map {};
struct screen_device {};
struct bitmap_rgb32 {};
struct rectangle {};

struct device_t {
  device_t() {}
  device_t(const machine_config &, device_type, const char *, device_t *, uint32_t) {}
  virtual ~device_t() {}
  virtual void device_start() {}
  virtual void device_reset() {}
  virtual void device_add_mconfig(machine_config &) {}
};
struct finder_base { static constexpr const char *DUMMY_TAG = ""; };
template <typename T> struct required_device {
  T *device = nullptr;
  required_device(device_t &, const char *) {}
  template <typename U> void set_tag(U &&) {}
  T *lookup() { return device; }
  T *operator->() const { return device; }
  operator T *() const { return device; }
};
template <typename T> using optional_device = required_device<T>;
template <typename T> struct required_shared_ptr {
  std::vector<T> cells;
  required_shared_ptr(device_t &, const char *) : cells(0x100000) {}
  T &operator[](size_t i) { return cells[i]; }
};
template <typename F> struct device_delegate;
template <typename... A> struct device_delegate<void(A...)> {
  std::function<void(A...)> fn;
  template <typename T> device_delegate(T &on, void (T::*of)(A...)) : fn([&on, of](A... a) { (on.*of)(a...); }) {}
  void set(std::function<void(A...)> f) { fn = f; }
  void resolve() {}
  void operator()(A... a) { fn(a...); }
};

struct cpu_device : device_t {
  int lines[10] = {};
  void set_input_line(int line, int state) { lines[line] = state; }
};
struct cdda_device : device_t {
  template <typename... T> void add_route(T &&...) {}
  template <typename T> void set_cdrom_tag(T &&) {}
  void start_audio(uint32_t, uint32_t) {}
  void stop_audio() {}
  void pause_audio(int) {}
  void set_output_gain(int, double) {}
};
inline cdda_device &the_sound() { static cdda_device sound; return sound; }
struct ym2610_device : device_t { void reset() {} };
struct neosprite_device : device_t { void optimize_sprite_data() {} };

struct cdrom_file {
  enum { CD_TRACK_MODE1, CD_TRACK_AUDIO };
  struct track { int trktype; uint32_t logframeofs, logframes; };
  struct toc { track tracks[100]; };
  static uint32_t lba_to_msf_alt(int lba) { return uint32_t(lba / 4500) << 16 | uint32_t(lba / 75 % 60) << 8 | uint32_t(lba % 75); }
  static uint32_t msf_to_lba(uint32_t msf) { return (msf >> 16) * 4500 + (msf >> 8 & 0xff) * 75 + (msf & 0xff); }
};
struct cdrom_image_device : device_t {
  cdrom_file::toc table = {};
  int count = 0;
  bool exists() { return true; }
  const cdrom_file::toc &get_toc() { return table; }
  int get_last_track() { return count; }
  int get_track(uint32_t lba) { int k = 0; while (k + 1 < count && table.tracks[k + 1].logframeofs <= lba) k++; return k; }
  void read_data(uint32_t sector, void *into, int) {
    for (uint32_t i = 0; i < 2048; i++) {
      const uint32_t x = (sector * 2048 + i + 1) * 0x9E3779B1u;
      static_cast<uint8_t *>(into)[i] = (x ^ (x >> 13)) >> 24;
    }
  }
};

struct address_space {
  uint8_t bytes[0x10000] = {};
  uint8_t read_byte(uint32_t at) { return bytes[at & 0xffff]; }
  void write_byte(uint32_t at, uint8_t v) { bytes[at & 0xffff] = v; }
  uint16_t read_word(uint32_t at) { return read_byte(at & ~1u) << 8 | read_byte(at | 1); }
  void write_word(uint32_t at, uint16_t v) { write_byte(at & ~1u, v >> 8); write_byte(at | 1, v); }
};

struct running_machine {
  struct scheduler_t { void synchronize() {} } the_scheduler;
  scheduler_t &scheduler() { return the_scheduler; }
};
struct aes_base_state : device_t {
  running_machine the_machine;
  cpu_device maincpu, audiocpu;
  ym2610_device ym;
  neosprite_device sprgen;
  cpu_device *m_maincpu = &maincpu, *m_audiocpu = &audiocpu;
  ym2610_device *m_ym = &ym;
  neosprite_device *m_sprgen = &sprgen;
  int m_use_cart_vectors = 0;
  aes_base_state(const machine_config &, device_type, const char *) {}
  running_machine &machine() { return the_machine; }
};
