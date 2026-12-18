// The parts of MAME's emulation framework that MAME's 315_5124.cpp and 315_5313.cpp (and the sn76496.cpp they
// include; all BSD-3-Clause) use, so that test/sega315-5124-oracle.cpp and test/sega315-5313-oracle.cpp can compile
// them, fetched at test time and never stored in this repository, on their own. This file is UGM's own work (MIT OR
// Apache-2.0); it stands in for MAME's emu.h and implements only what those files call: a device with a clock; 16 KiB
// of video RAM as its address space; palette devices; graphics elements decoded from memory by their layouts;
// bitmaps; a screen whose line and position the driver sets; timers that keep their last parameter and are fired by
// the driver, and a timer device whose time since it last fired the driver sets; and no-op callbacks, delegates,
// sound routes, save states and logging.
#pragma once
#include <algorithm>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <functional>
#include <memory>
#include <utility>
#include <vector>

using u8 = uint8_t;
using u16 = uint16_t;
using u32 = uint32_t;
using s32 = int32_t;
using offs_t = uint32_t;
enum { CLEAR_LINE = 0, ASSERT_LINE = 1, ALL_OUTPUTS = -1, AUTO_ALLOC_INPUT = 65535 };
enum { AS_DATA = 0, AS_PROGRAM = 0 };
enum endianness_t { ENDIANNESS_BIG, ENDIANNESS_LITTLE };
constexpr int BIT(int x, int n) { return (x >> n) & 1; }
constexpr u8 pal1bit(u8 b) { return (b & 1) ? 0xff : 0x00; }
constexpr u8 pal2bit(u8 b) { b &= 3; return u8((b << 6) | (b << 4) | (b << 2) | b); }
constexpr u8 pal3bit(u8 b) { b &= 7; return u8((b << 5) | (b << 2) | (b >> 1)); }
constexpr u8 pal4bit(u8 b) { b &= 0xf; return u8((b << 4) | b); }
constexpr u8 pal5bit(u8 b) { b &= 0x1f; return u8((b << 3) | (b >> 2)); }

using attoseconds_t = long long;
constexpr attoseconds_t ATTOSECONDS_PER_SECOND = 1000000000000000000LL;
// A time: the timers here keep no time, so only "never", and a span that the driver sets, are meaningful.
struct attotime {
  bool is_never = false;
  attoseconds_t span = 0;
  static const attotime zero;
  static const attotime never;
  static attotime from_hz(double) { return {}; }
  static attotime from_usec(long long) { return {}; }
  static attotime from_nsec(long long) { return {}; }
  attoseconds_t attoseconds() const { return span; }
  double as_hz() const { return span ? double(ATTOSECONDS_PER_SECOND) / double(span) : 0.0; }
  attotime operator/(double d) const { attotime t = *this; t.span = attoseconds_t(double(span) / d); return t; }
};
inline const attotime attotime::zero{};
inline const attotime attotime::never{true};
inline bool operator==(const attotime &a, const attotime &b) { return a.is_never == b.is_never; }

// A timer: the driver fires it; adjust() arms it with its parameter, and a time of never disarms it.
struct emu_timer {
  std::function<void(s32)> callback;
  bool armed = false;
  s32 param = 0;
  void adjust(attotime t, s32 p = 0, attotime = attotime()) { armed = !t.is_never; param = p; }
  void fire() { if (armed) { armed = false; callback(param); } }
  bool enabled() const { return armed; }
  attotime remaining() const { return attotime::zero; }
};

struct device_scheduler {
  void synchronize() {}
};
struct running_machine {
  bool side_effects_disabled() const { return false; }
  const char *describe_context() const { return ""; }
  // MAME's code reads this only where it leaves a value undefined; the checks never compare those values.
  u32 rand() { return 0; }
  device_scheduler &scheduler() { return m_scheduler; }
  device_scheduler m_scheduler;
};

struct rgb_t {
  uint32_t v = 0;
  rgb_t() {}
  rgb_t(uint32_t x) : v(x) {}
  rgb_t(uint8_t r, uint8_t g, uint8_t b) : v((uint32_t(r) << 16) | (uint32_t(g) << 8) | b) {}
  static rgb_t black() { return rgb_t(0, 0, 0); }
  static rgb_t white() { return rgb_t(255, 255, 255); }
  operator uint32_t() const { return v; }
};

struct rectangle {
  int min_x = 0, max_x = -1, min_y = 0, max_y = -1;
  rectangle() {}
  rectangle(int x0, int x1, int y0, int y1) : min_x(x0), max_x(x1), min_y(y0), max_y(y1) {}
  void set(int x0, int x1, int y0, int y1) { min_x = x0; max_x = x1; min_y = y0; max_y = y1; }
};
template <typename T> struct bitmap_t {
  int m_width = 0, m_height = 0;
  std::vector<T> pixels;
  bitmap_t() {}
  bitmap_t(int w, int h) { allocate(w, h); }
  int width() const { return m_width; }
  int height() const { return m_height; }
  void allocate(int w, int h) { m_width = w; m_height = h; pixels.assign(size_t(w) * h, 0); }
  T &pix(int y, int x = 0) { return pixels[size_t(y) * m_width + x]; }
  void fill(T v, const rectangle &r) {
    for (int y = std::max(r.min_y, 0); y <= std::min(r.max_y, m_height - 1); y++)
      for (int x = std::max(r.min_x, 0); x <= std::min(r.max_x, m_width - 1); x++) pix(y, x) = v;
  }
  void fill(T v) { std::fill(pixels.begin(), pixels.end(), v); }
};
using bitmap_rgb32 = bitmap_t<uint32_t>;
using bitmap_ind8 = bitmap_t<uint8_t>;
using bitmap_ind16 = bitmap_t<uint16_t>;
template <typename... A> void copybitmap(A &&...) {}

struct machine_config {
  machine_config &replace() { return *this; }
};

class device_t;
// A device type: calling it adds nothing to a configuration here; what it returns accepts any configuration.
struct config_stub {
  template <typename... A> config_stub &add_route(A &&...) { return *this; }
  template <typename... A> config_stub &set_init(A &&...) { return *this; }
  template <typename... A> config_stub &set_entries(A &&...) { return *this; }
};
struct device_type_impl {
  template <typename... A> config_stub operator()(A &&...) const { return {}; }
};
using device_type = const device_type_impl &;
#define DECLARE_DEVICE_TYPE(Type, Class) extern const device_type_impl Type;
#define DEFINE_DEVICE_TYPE(Type, Class, ShortName, FullName) const device_type_impl Type;
inline const device_type_impl PALETTE;
#define DERIVED_CLOCK(n, d) 0

// The screen: the line and the position that the driver sets.
struct screen_device {
  int line = 0, pos = 0, lines = 262;
  int vpos() const { return line; }
  int hpos() const { return pos; }
  int height() const { return lines; }
  int width() const { return 342; }
  long long frame_number() const { return 0; }
  attotime time_until_pos(int, int = 0) const { return {}; }
  attotime scan_period() const { return {}; }
  template <typename B> void register_screen_bitmap(B &b) { b.allocate(342, 313); }
  bool has_screen_update() const { return true; }
  template <typename... A> void set_screen_update(A &&...) {}
  long refresh_attoseconds() const { return 1; }
  template <typename... A> void set_raw(A...) {}
  template <typename... A> void configure(A &&...) {}
  const rectangle &visible_area() const { static rectangle r(0, 341, 0, 312); return r; }
  // A frame of 1/60 second, the Mega Drive's NTSC frame rate in MAME.
  attotime frame_period() const { attotime t; t.span = ATTOSECONDS_PER_SECOND / 60; return t; }
  bool update_partial(int) { return true; }
};

class device_t {
public:
  device_t(const machine_config &, device_type, const char *, device_t *, u32 clock) : m_clock(clock) {}
  virtual ~device_t() {}
  u32 clock() const { return m_clock; }
  const char *tag() const { return "vdp"; }
  running_machine &machine() { return m_machine; }
  template <typename F, typename O> emu_timer *timer_alloc(F f, O *o) {
    m_timers.emplace_back(new emu_timer);
    m_timers.back()->callback = [f, o](s32 p) { (o->*f)(p); };
    return m_timers.back().get();
  }
  template <typename T> void save_item(T &&, const char *) {}
  template <typename T> void save_pointer(T &&, const char *, size_t) {}
  template <typename... A> void logerror(const char *, A...) {}
  attotime clocks_to_attotime(int) const { return {}; }
  virtual void device_config_complete() {}
  virtual void device_start() {}
  virtual void device_reset() {}
  virtual void device_post_load() {}
  virtual void device_clock_changed() {}
  virtual void device_add_mconfig(machine_config &) {}

private:
  u32 m_clock;
  running_machine m_machine;
  std::vector<std::unique_ptr<emu_timer>> m_timers;
};
#define NAME(x) x, #x
#define FUNC(x) &x
#define TIMER_CALLBACK_MEMBER(name) void name(int32_t param)
template <typename... A> [[noreturn]] void fatalerror(const char *f, A...) { std::fputs(f, stderr); std::exit(1); }

struct devcb_write_line {
  explicit devcb_write_line(device_t &) {}
  devcb_write_line &bind() { return *this; }
  bool isunset() const { return true; }
  void operator()(int) {}
};

// The video RAM: the address space that the device reads and writes, 16 KiB.
struct address_map_entry {
  address_map_entry &ram() { return *this; }
};
struct address_map {
  address_map_entry operator()(offs_t, offs_t) { return {}; }
};
template <typename F, typename O> struct address_map_constructor_t {};
template <typename F, typename O> address_map_constructor_t<F, O> address_map_constructor(F, O *) { return {}; }
struct address_space_config {
  template <typename M> address_space_config(const char *, endianness_t, int, int, int, M) {}
};
// An address space of RAM: by default 16 KiB, little-endian (the 315-5124's video RAM).
struct address_space {
  explicit address_space(size_t size = 0x4000, bool big_endian = false) : ram(size), mask(offs_t(size - 1)), big(big_endian) {}
  std::vector<u8> ram;
  offs_t mask;
  bool big;
  u8 read_byte(offs_t a) { return ram[a & mask]; }
  u16 read_word(offs_t a) {
    const u8 lo = ram[a & mask], hi = ram[(a + 1) & mask];
    return big ? u16((lo << 8) | hi) : u16(lo | (hi << 8));
  }
  void write_byte(offs_t a, u8 d) { ram[a & mask] = d; }
};
class device_memory_interface {
public:
  using space_config_vector = std::vector<std::pair<int, const address_space_config *>>;
  device_memory_interface(const machine_config &, device_t &) {}
  virtual ~device_memory_interface() {}
  address_space &space(int = 0) { return m_space; }
  bool has_configured_map(int) const { return false; }
  virtual space_config_vector memory_space_config() const = 0;

private:
  address_space m_space;
};

class device_palette_interface {};
class palette_device : public device_palette_interface {
public:
  enum { BLACK = 0 };
  int entries() const { return int(pens.size()); }
  void set_pen_color(int i, rgb_t c) { pens.resize(std::max<size_t>(pens.size(), i + 1)); pens[i] = c; }
  void set_pen_color(int i, u8 r, u8 g, u8 b) { set_pen_color(i, rgb_t(r, g, b)); }
  rgb_t pen(int i) const { return i < int(pens.size()) ? pens[i] : rgb_t(); }
  rgb_t pen_color(int i) const { return pen(i); }
  template <typename... A> palette_device &set_init(A &&...) { return *this; }
  template <typename... A> palette_device &set_entries(A &&...) { return *this; }
  std::vector<rgb_t> pens;
};

// A required device: the driver makes it.
struct finder_base {
  static constexpr const char *DUMMY_TAG = "";
};
template <typename T> struct required_device;
template <typename T> using optional_device = required_device<T>;
template <typename T> struct required_device {
  T *ptr = nullptr;
  template <typename O> required_device(O &, const char *) {}
  template <typename S> void set_tag(S &&) {}
  T *operator->() const { return ptr; }
  T &operator*() const { return *ptr; }
  operator T *() const { return ptr; }
  required_device &operator=(T *p) { ptr = p; return *this; }
};

class device_video_interface {
public:
  device_video_interface(const machine_config &, device_t &) {}
  bool has_screen() const { return true; }
  screen_device &screen() { return m_screen; }

private:
  screen_device m_screen;
};

class device_mixer_interface {
public:
  device_mixer_interface(const machine_config &, device_t &, int = 1) {}
  virtual ~device_mixer_interface() {}
};

// What sn76496.cpp needs of the sound system (it is compiled for the PSG that 315_5124.cpp configures).
struct write_stream_view {
  std::vector<int32_t> samples_out;
  int samples() const { return int(samples_out.size()); }
  void put_int(int index, int32_t value, int32_t) { samples_out[index] = value; }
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
  template <typename... A> device_sound_interface &add_route(A &&...) { return *this; }
  virtual void sound_stream_update(sound_stream &, std::vector<read_stream_view> const &, std::vector<write_stream_view> &) = 0;

private:
  sound_stream m_stream;
};

// What 315_5313.cpp needs besides.
#define ACCESSING_BITS_0_7 ((mem_mask & 0x00ffU) != 0)
#define ACCESSING_BITS_8_15 ((mem_mask & 0xff00U) != 0)
#define COMBINE_DATA(varptr) (*(varptr) = (*(varptr) & ~mem_mask) | (data & mem_mask))
inline u16 swapendian_int16(u16 v) { return u16((v << 8) | (v >> 8)); }
template <typename... A> void osd_printf_debug(const char *, A...) {}

// A delegate that is never set: isnull() is true.
template <typename S> struct device_delegate;
template <typename R, typename... A> struct device_delegate<R(A...)> {
  explicit device_delegate(device_t &) {}
  template <typename... T> void set(T &&...) {}
  void resolve() {}
  bool isnull() const { return true; }
  R operator()(A...) const { return R(); }
};

// A graphics layout, and the elements it decodes from memory: each pixel's bits read most significant first, plane 0
// the pixel's most significant bit, as MAME decodes them. get_data decodes the element each time it is called.
#define STEP2(s, i) (s), (s) + (i)
#define STEP4(s, i) STEP2(s, i), STEP2((s) + 2 * (i), i)
#define STEP8(s, i) STEP4(s, i), STEP4((s) + 4 * (i), i)
#define STEP16(s, i) STEP8(s, i), STEP8((s) + 8 * (i), i)
struct gfx_layout {
  u16 width, height;
  u32 total;
  u16 planes;
  u32 planeoffset[8];
  u32 xoffset[32];
  u32 yoffset[32];
  u32 charincrement;
};
class gfx_element {
public:
  gfx_element(palette_device *, const gfx_layout &l, const u8 *base, u32, u32, u32) : m_layout(l), m_base(base), m_pixels(size_t(l.total) * l.width * l.height) {}
  u16 width() const { return m_layout.width; }
  u16 height() const { return m_layout.height; }
  u32 elements() const { return m_layout.total; }
  u32 rowbytes() const { return m_layout.width; }
  void mark_dirty(u32) {}
  void mark_all_dirty() {}
  const u8 *get_data(u32 code) {
    const u32 start = code * m_layout.charincrement;
    u8 *out = &m_pixels[size_t(code) * m_layout.width * m_layout.height];
    for (int y = 0; y < m_layout.height; y++)
      for (int x = 0; x < m_layout.width; x++) {
        u8 v = 0;
        for (int p = 0; p < m_layout.planes; p++) {
          const u32 bit = start + m_layout.planeoffset[p] + m_layout.xoffset[x] + m_layout.yoffset[y];
          v = u8((v << 1) | ((m_base[bit / 8] >> (7 - bit % 8)) & 1));
        }
        out[size_t(y) * m_layout.width + x] = v;
      }
    return out;
  }

private:
  gfx_layout m_layout;
  const u8 *m_base;
  std::vector<u8> m_pixels;
};
class device_gfx_interface {
public:
  device_gfx_interface(const machine_config &, device_t &, const void *, const char *) {}
  virtual ~device_gfx_interface() {}
  gfx_element *gfx(int i) const { return m_gfx[i].get(); }
  void set_gfx(int i, std::unique_ptr<gfx_element> &&e) { m_gfx[i] = std::move(e); }
  palette_device &palette() { return m_palette; }

private:
  std::unique_ptr<gfx_element> m_gfx[8];
  palette_device m_palette;
};
