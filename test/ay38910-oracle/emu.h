// The few parts of MAME's emulation framework that MAME's ay8910.cpp, c6280.cpp, k051649.cpp and okim6258.cpp
// (BSD-3-Clause) use, so that test/ay38910-oracle.cpp, test/huc6280-psg-oracle.cpp, test/k051649-oracle.cpp and
// test/msm6258-oracle.cpp can compile those files, fetched at test time and never stored in this repository, on their own.
// This file is UGM's own work (MIT OR Apache-2.0); it stands in for MAME's emu.h and implements only what they call: a
// device with a clock and a type; sound streams whose samples the driver takes; callbacks, of which a port's read gives its
// default (0xFF, the pins pulled high) and a write does nothing; an address space with nothing on it (0xFF); and no-op
// address maps, save states and logging.
#pragma once
#include <cstdint>
#include <cstdio>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <functional>
#include <memory>
#include <vector>

using u8 = uint8_t;
using u16 = uint16_t;
using u32 = uint32_t;
using s8 = int8_t;
using s16 = int16_t;
using s32 = int32_t;
using offs_t = uint32_t;
constexpr bool BIT(uint32_t x, int n) { return (x >> n) & 1; }

struct machine_config {};
struct device_type_impl {};
// A device's type: which DEFINE_DEVICE_TYPE object names it.
struct device_type {
  const device_type_impl *p;
  device_type(const device_type_impl &t) : p(&t) {}
  bool operator==(const device_type &o) const { return p == o.p; }
};
#define DECLARE_DEVICE_TYPE(Type, Class) class Class; extern const device_type_impl Type;
#define DEFINE_DEVICE_TYPE(Type, Class, ShortName, FullName) const device_type_impl Type;
#define NAME(x) 0
#define STRUCT_MEMBER(s, m) 0

template <typename T> std::unique_ptr<T> make_unique_clear(size_t n) {
  return std::unique_ptr<T>(new typename std::remove_extent<T>::type[n]());
}

struct address_space {
  u8 unmap() const { return 0xFF; }
};
struct address_map {
  address_map &operator()(offs_t, offs_t) { return *this; }
  address_map &mirror(offs_t) { return *this; }
  template <typename... T> address_map &w(T...) { return *this; }
  template <typename... T> address_map &rw(T...) { return *this; }
};
#define FUNC(x) &x, #x

struct running_machine {
  const char *describe_context() const { return ""; }
  bool side_effects_disabled() const { return false; }
};

class device_t {
public:
  using feature_type = int;
  struct feature { static constexpr feature_type SOUND = 1; };
  device_t(const machine_config &, device_type type, const char *, device_t *, u32 clock) : m_type(type), m_clock(clock) {}
  virtual ~device_t() {}
  running_machine &machine() const { static running_machine m; return m; }
  device_type type() const { return m_type; }
  u32 clock() const { return m_clock; }
  const char *name() const { return ""; }
  const char *tag() const { return ""; }
  template <typename... T> void save_item(T &&...) {}
  virtual void device_start() {}
  virtual void device_reset() {}
  virtual void device_clock_changed() {}
  void notify_clock_changed() { device_clock_changed(); }
  template <typename... A> void logerror(const char *, A...) const {}
  virtual void device_post_load() {}

private:
  device_type m_type;
  u32 m_clock;
};

// Callbacks: the driver sets none; a read gives the default that ay8910.cpp gives it, and a write does nothing. Each
// counts as set, so that ay8910.cpp reads a port through its callback, as it does on a board whose port pins are
// wired (here, to nothing: pulled high).
template <typename F> struct callback;
template <typename R, typename... A> struct callback<R(A...)> {
  R dflt{};
  callback(device_t &, R d) : dflt(d) {}
  bool isunset() const { return false; }
  callback &bind() { return *this; }
  template <typename... X> R operator()(X...) { return dflt; }
};
template <typename... A> struct callback<void(A...)> {
  callback(device_t &) {}
  bool isunset() const { return false; }
  callback &bind() { return *this; }
  template <typename... X> void operator()(X...) {}
};
using devcb_read8 = callback<u8(offs_t)>;
using devcb_write8 = callback<void(offs_t, u8)>;

struct stream_buffer {
  using sample_t = float;
};
// The samples of one call of sound_stream_update, as a device writes them.
struct write_stream_view {
  std::vector<stream_buffer::sample_t> samples_out;
  int samples() const { return int(samples_out.size()); }
  void put(int index, stream_buffer::sample_t value) { samples_out[index] = value; }
  void put_int(int index, s32 value, s32 max) { samples_out[index] = float(value) / max; }
  void add_int(int index, s32 value, s32 max) { samples_out[index] += float(value) / max; }
  void fill(stream_buffer::sample_t value) { for (auto &s : samples_out) s = value; }
};
struct read_stream_view {};
struct sound_stream {
  void update() {}
  void set_sample_rate(u32) {}
};
class device_sound_interface {
public:
  device_sound_interface(const machine_config &, device_t &) {}
  virtual ~device_sound_interface() {}
  sound_stream *stream_alloc(int, int, u32) { return &m_stream; }
  void set_output_gain(int, float) {}
  virtual void sound_stream_update(sound_stream &, std::vector<read_stream_view> const &, std::vector<write_stream_view> &) = 0;

private:
  sound_stream m_stream;
};
template <typename... A> [[noreturn]] void fatalerror(const char *f, A...) { std::fputs(f, stderr); std::exit(1); }
