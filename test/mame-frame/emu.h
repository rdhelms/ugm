// The parts of MAME's emulation framework that the processors of MAME (src/devices/cpu, BSD-3-Clause) use, so that a
// driver of UGM's can compile one of them, fetched at test time and never stored in this repository, on its own
// (test/mame-processor.ts). This file is UGM's own work (MIT OR Apache-2.0) and stands in for MAME's emu.h. A device
// here has address spaces whose accesses the driver answers (`bus_read`, `bus_write`), and nothing of MAME's scheduler,
// save states or debugger: what registers a device's state with those does nothing.
#pragma once
#include <algorithm>
#include <cassert>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <functional>
#include <memory>
#include <string>
#include <utility>
#include <vector>

using u8 = uint8_t;
using u16 = uint16_t;
using u32 = uint32_t;
using u64 = uint64_t;
using s8 = int8_t;
using s16 = int16_t;
using s32 = int32_t;
using s64 = int64_t;
using offs_t = uint32_t;

#define LSB_FIRST 1
#define ATTR_FORCE_INLINE
#define ATTR_COLD
#define UNEXPECTED(x) (x)
#define DEVICE_SELF 0
#define NAME(x) 0
#define STRUCT_MEMBER(x, member) 0
#define FUNC(x) &x, #x

enum { CLEAR_LINE = 0, ASSERT_LINE = 1, HOLD_LINE = 2 };
enum { INPUT_LINE_IRQ0 = 0, INPUT_LINE_NMI = 32, INPUT_LINE_RESET = 33, INPUT_LINE_HALT = 34 };
enum { STATE_GENPC = -1, STATE_GENPCBASE = -2, STATE_GENFLAGS = -3 };
enum { AS_PROGRAM = 0, AS_DATA = 1, AS_IO = 2, AS_OPCODES = 3 };
enum endianness_t { ENDIANNESS_LITTLE, ENDIANNESS_BIG };

template <typename T, typename N> constexpr T BIT(T x, N n) { return (x >> n) & 1; }
template <typename T, typename N, typename W> constexpr T BIT(T x, N n, W w) { return (x >> n) & ((T(1) << w) - 1); }

// The bits of `x` that are named, the first the highest.
template <unsigned Bits, typename T, typename... N> constexpr T bitswap(T x, N... n) {
  T out = 0;
  ((out = out << 1 | (x >> n & 1)), ...);
  return out;
}

union PAIR16 {
  struct { u8 l, h; } b;
  struct { s8 l, h; } sb;
  u16 w;
};
union PAIR {
  struct { u8 l, h, h2, h3; } b;
  struct { u16 l, h; } w;
  struct { s16 l, h; } sw;
  u32 d;
  s32 sd;
};

#define COMBINE_DATA(varptr) (*(varptr) = (*(varptr) & ~mem_mask) | (data & mem_mask))
inline u32 rotr_32(u32 v, int by) { by &= 31; return by ? v >> by | v << (32 - by) : v; }

[[noreturn]] inline void fatalerror(const char *text, ...) {
  fputs(text, stderr);
  exit(3);
}

struct rectangle {
  int min_x = 0, max_x = -1, min_y = 0, max_y = -1;
  bool contains(int x, int y) const { return x >= min_x && x <= max_x && y >= min_y && y <= max_y; }
};

struct bitmap_ind16 {
  int width = 0;
  std::vector<u16> dots;
  u16 &pix(int y, int x = 0) { return dots[y * width + x]; }
  void fill(u16 colour) { std::fill(dots.begin(), dots.end(), colour); }
  void fill(u16 colour, const rectangle &r) {
    for (int y = r.min_y; y <= r.max_y; y++) for (int x = r.min_x; x <= r.max_x; x++) pix(y, x) = colour;
  }
  void plot_box(int x, int y, int w, int h, u16 colour) {
    for (int r = y; r < y + h; r++) for (int c = x; c < x + w; c++) pix(r, c) = colour;
  }
};
inline void copybitmap(bitmap_ind16 &, bitmap_ind16 &, int, int, int, int, const rectangle &) {}

struct machine_config {};
template <typename... A> void osd_printf_error(A &&...) {}
struct device_type_base {};
using device_type = const device_type_base &;
template <typename Class> struct device_type_impl : device_type_base {};
#define DECLARE_DEVICE_TYPE(Type, Class) class Class; extern const device_type_impl<Class> Type;
#define DEFINE_DEVICE_TYPE(Type, Class, ShortName, FullName) const device_type_impl<Class> Type;

inline float u2f(u32 v) { return std::bit_cast<float>(v); }
inline u32 f2u(float v) { return std::bit_cast<u32>(v); }
inline u16 swapendian_int16(u16 v) { return u16(v << 8 | v >> 8); }
struct emu_fatalerror : std::runtime_error {
  template <typename... T> emu_fatalerror(const char *text, T &&...) : std::runtime_error(text) {}
};

// The driver's memory, by address space; `bus_bytes` is the width of the access.
inline int bus_bytes = 0;
inline std::function<u32(int space, offs_t address)> bus_read;
inline std::function<void(int space, offs_t address, u32 data)> bus_write;

struct memory_view;
struct address_map {
  address_map &operator()(offs_t, offs_t) { return *this; }
  template <typename... T> address_map &r(T &&...) { return *this; }
  template <typename... T> address_map &w(T &&...) { return *this; }
  template <typename... T> address_map &rw(T &&...) { return *this; }
  template <typename... T> address_map &lr8(T &&...) { return *this; }
  address_map &rom() { return *this; }
  address_map &ram() { return *this; }
  address_map &mirror(offs_t) { return *this; }
  address_map &noprw() { return *this; }
  address_map &nopw() { return *this; }
  address_map &share(const char *) { return *this; }
  address_map &region(int, offs_t) { return *this; }
  address_map &view(memory_view &) { return *this; }
};
struct address_map_constructor {
  template <typename... T> address_map_constructor(T &&...) {}
};
struct memory_view {
  template <typename... T> memory_view(T &&...) {}
  address_map &operator[](int) { static address_map m; return m; }
  bool exists() const { return false; }
  void select(int) {}
  void disable() {}
};
struct address_space_config {
  template <typename... T> address_space_config(T &&...) {}
};

struct address_space {
  int number = 0;
  address_space &space() { return *this; }
  offs_t addrmask() const { return ~offs_t(0); }
  u8 read_byte(offs_t a) const { bus_bytes = 1; return bus_read(number, a); }
  u16 read_word(offs_t a) const { bus_bytes = 2; return bus_read(number, a); }
  u32 read_dword(offs_t a) const { bus_bytes = 4; return bus_read(number, a); }
  void write_byte(offs_t a, u8 d) const { bus_bytes = 1; bus_write(number, a, d); }
  void write_word(offs_t a, u16 d) const { bus_bytes = 2; bus_write(number, a, d); }
  void write_dword(offs_t a, u32 d) const { bus_bytes = 4; bus_write(number, a, d); }
  u32 read_dword(offs_t a, u32) const { return read_dword(a); }
  void write_dword(offs_t a, u32 d, u32) const { write_dword(a, d); }
  template <typename T> void cache(T &t) const { t.number = number; }
  template <typename T> void specific(T &t) const { t.number = number; }
};
template <int Highbits, int Width, int Shift, endianness_t Endian> struct memory_access {
  using cache = address_space;
  using specific = address_space;
};

class device_t;
struct tiny_rom_entry {};
class screen_device;
#define TIMER_CALLBACK_MEMBER(name) void name(s32 param)
struct timer_expired_delegate {
  template <typename... T> timer_expired_delegate(T &&...) {}
};
struct scheduler {
  void trigger(int) {}
  void synchronize(timer_expired_delegate, int = 0) {}
};
struct attotime {
  static constexpr int zero = 0;
  static const attotime never;
  s64 ticks = -1;
  static int from_hz(u32) { return 0; }
  static attotime from_ticks(u64 ticks, u32) { return {s64(ticks)}; }
  attotime operator*(u32 times) const { return {ticks * times}; }
};
inline const attotime attotime::never{};
struct emu_timer {
  attotime set; // when it is due, for a driver that counts the time itself
  void adjust(attotime due) { set = due; }
  template <typename... T> void adjust(T &&...) {}
};
struct running_machine {
  void debug_break() const {}
  scheduler &scheduler() { static ::scheduler s; return s; }
  std::string describe_context() const { return ""; }
  int time() const { return 0; }
  bool side_effects_disabled() const { return false; }
  u32 rand() const { return 0; }
  int disable_side_effects() const { return 0; }
};

template <typename F> struct devcb;
template <typename R, typename... A> struct devcb<R(A...)> {
  std::function<R(A...)> f;
  R otherwise{};
  template <typename... T> devcb(device_t &, T... d) : otherwise(R(d)...) {}
  devcb &bind() { return *this; }
  bool isunset() const { return !f; }
  R operator()(A... a) { return f ? f(a...) : otherwise; }
};
template <typename... A> struct devcb<void(A...)> {
  std::function<void(A...)> f;
  devcb(device_t &) {}
  devcb &bind() { return *this; }
  void operator()(A... a) { if (f) f(a...); }
};
template <typename Callback, size_t Count> struct devcb_array : std::vector<Callback> {
  template <typename... T> devcb_array(device_t &d, T... otherwise) : std::vector<Callback>(Count, Callback(d, otherwise...)) {}
};
using devcb_write_line = devcb<void(int)>;
struct devcb_read_line : devcb<int()> {
  template <size_t Count> using array = devcb_array<devcb_read_line, Count>;
  using devcb<int()>::devcb;
};
struct devcb_write16 : devcb<void(u16)> {
  using devcb<void(u16)>::devcb;
  using devcb<void(u16)>::operator();
  std::function<void(offs_t, u16)> at; // of a chip that has several such outputs
  void operator()(offs_t a, u16 d) { if (at) at(a, d); }
  void operator()(offs_t, u16 d, u16 mask) { if (mask) (*this)(d); }
};
using devcb_write32 = devcb<void(u32)>;
template <typename R> struct devcb_read : devcb<R(offs_t)> {
  template <size_t Count> using array = devcb_array<devcb_read, Count>;
  using devcb<R(offs_t)>::devcb;
  R operator()(offs_t a = 0) { return devcb<R(offs_t)>::operator()(a); }
  R operator()(offs_t a, R) { return (*this)(a); }
};
struct devcb_write8 : devcb<void(u8)> {
  template <size_t Count> using array = devcb_array<devcb_write8, Count>;
  using devcb<void(u8)>::devcb;
  using devcb<void(u8)>::operator();
  void operator()(offs_t, u8 d, u8 mask = 0xff) { if (mask) (*this)(d); }
};
template <typename F> struct device_delegate : std::function<F> {
  void resolve_safe(int) {}
  device_delegate(device_t &) {}
  bool isnull() const { return !*this; }
  void resolve() {}
  template <typename... T> void set(T &&...) {}
};
using clock_update_delegate = device_delegate<void(u32)>;
using devcb_read8 = devcb_read<u8>;
using devcb_read16 = devcb_read<u16>;
using devcb_read32 = devcb_read<u32>;

struct device_state_entry {
  int m_index;
  int index() const { return m_index; }
  template <typename... T> device_state_entry &formatstr(T &&...) { return *this; }
  template <typename T> device_state_entry &mask(T) { return *this; }
  device_state_entry &callimport() { return *this; }
  device_state_entry &callexport() { return *this; }
  device_state_entry &noshow() { return *this; }
  device_state_entry &readonly() { return *this; }
};
template <typename... T> std::string string_format(T &&...) { return ""; }

namespace util {
struct disasm_interface { virtual ~disasm_interface() {} };
struct read_stream {};
struct write_stream {};
// How much of a file was read or written: here nothing.
template <typename... T> std::pair<std::error_condition, size_t> read(T &&...) { return {}; }
template <typename... T> std::pair<std::error_condition, size_t> write(T &&...) { return {}; }
}

struct validity_checker {};
class device_t {
public:
  device_t(const machine_config &, device_type, const char *, device_t *, u32 clock) : m_clock(clock) {}
  virtual ~device_t() {}
  running_machine &machine() const { static running_machine m; return m; }
  template <typename... T> void save_item(T &&...) {}
  template <typename... T> void save_pointer(T &&...) {}
  template <typename... T> void logerror(T &&...) const {}
  template <typename T> u64 attotime_to_clocks(T) const { return 0; }
  virtual const tiny_rom_entry *device_rom_region() const { return nullptr; }
  virtual void device_start() {}
  virtual void device_reset() {}
  virtual void device_validity_check(validity_checker &) const {}
  bool configured() const { return false; }
  virtual void device_pre_save() {}
  virtual void device_post_load() {}
  virtual void device_stop() {}
  virtual void device_config_complete() {}
  virtual void device_add_mconfig(machine_config &) {}
  template <typename... T> emu_timer *timer_alloc(T &&...) { static emu_timer t; return &t; }
  u32 clock() const { return m_clock; }
  void set_unscaled_clock(u32 clock) { m_clock = clock; }
  void set_clock_scale(double) {}
  u32 unscaled_clock() const { return m_clock; }
  void notify_clock_changed() {}

protected:
  u32 m_clock;
};

class device_nvram_interface {
public:
  device_nvram_interface(const machine_config &, device_t &) {}
  virtual ~device_nvram_interface() {}
  virtual void nvram_default() {}
  virtual bool nvram_read(util::read_stream &) { return false; }
  virtual bool nvram_write(util::write_stream &) { return false; }
};

class device_video_interface {
public:
  device_video_interface(const machine_config &, device_t &) {}
  void set_screen(screen_device *s) { m_screen = s; }
  screen_device &screen() const { return *m_screen; }
  bool has_screen() const { return m_screen != nullptr; }
private:
  screen_device *m_screen = nullptr;
};

// Sound, of which a driver takes what the chip puts in a stream.
struct stream_buffer { using sample_t = float; };
struct read_stream_view {};
struct write_stream_view {
  std::vector<float> taken;
  int samples() const { return int(taken.size()); }
  void put(int at, float v) { taken[at] = v; }
};
struct sound_stream {
  void update() {}
};
class device_sound_interface {
public:
  device_sound_interface(const machine_config &, device_t &) {}
  sound_stream *stream_alloc(int, int, u32) { static sound_stream s; return &s; }
  virtual void sound_stream_update(sound_stream &, std::vector<read_stream_view> const &, std::vector<write_stream_view> &) {}
};

class cpu_device : public device_t {
public:
  using space_config_vector = std::vector<std::pair<int, const address_space_config *>>;
  using device_t::device_t;
  address_space &space(int n = 0) const {
    static address_space spaces[4] = {{0}, {1}, {2}, {3}};
    return spaces[n];
  }
  bool has_space(int n) const { return n != AS_OPCODES; }
  bool has_configured_map(int n) const { return n != AS_OPCODES; }
  bool debugger_enabled() const { return false; }
  void debugger_instruction_hook(offs_t) {}
  void debugger_exception_hook(int) {}
  template <typename... T> device_state_entry &state_add(int, const char *, T &&...) {
    static device_state_entry e;
    return e;
  }
  template <typename T, typename... A> device_state_entry &state_add(int, const char *, A &&...) {
    static device_state_entry e;
    return e;
  }
  void set_icountptr(int &) {}
  void set_input_line(int, int) {}
  void yield() {}
  const char *tag() const { return ""; }
  // What a chip that stops the processor or interrupts it tells the driver.
  std::function<void(int cycles)> on_stop; // -1: until the chip's trigger
  std::function<void(int line)> on_pulse;
  int cycles_to_attotime(int cycles) const { return cycles; }
  void spin_until_time(int cycles) { on_stop(cycles); }
  void spin_until_trigger(int) { on_stop(-1); }
  template <typename T> void pulse_input_line(int line, T) { on_pulse(line); }
  int standard_irq_callback(int line, offs_t = 0) { return on_irq ? on_irq(line) : 0; }
  std::function<int(int)> on_irq;
  virtual u32 execute_min_cycles() const noexcept { return 1; }
  virtual u32 execute_max_cycles() const noexcept { return 1; }
  virtual void execute_run() {}
  virtual void execute_set_input(int, int) {}
  virtual bool execute_input_edge_triggered(int) const noexcept { return false; }
  virtual u64 execute_clocks_to_cycles(u64 c) const noexcept { return c; }
  virtual u64 execute_cycles_to_clocks(u64 c) const noexcept { return c; }
  virtual space_config_vector memory_space_config() const { return {}; }
  virtual std::unique_ptr<util::disasm_interface> create_disassembler() { return nullptr; }
  virtual void state_import(const device_state_entry &) {}
  virtual void state_export(const device_state_entry &) {}
  virtual void state_string_export(const device_state_entry &, std::string &) const {}
};
using device_memory_interface = cpu_device;

// Memory that MAME's address map shares with the device, which the driver gives.
template <typename T> struct required_shared_ptr {
  T *m_bytes = nullptr;
  required_shared_ptr(device_t &, const char *) {}
  operator T *() const { return m_bytes; }
};
template <typename T> using optional_shared_ptr = required_shared_ptr<T>;

// A chip's own ROM, whose bytes the driver gives.
#define ROM_START(name) static const tiny_rom_entry rom_##name[] = {{}
#define ROM_REGION(length, tag, flags)
#define ROM_LOAD(name, offset, length, hash)
#define ROM_END };
#define ROM_NAME(name) rom_##name
template <typename T> struct required_region_ptr {
  T *m_bytes = nullptr;
  required_region_ptr(device_t &, const char *) {}
  operator T *() const { return m_bytes; }
};
template <typename T> using optional_region_ptr = required_region_ptr<T>;

// A device that another uses, which the driver names with set_tag.
struct finder_base { static constexpr int DUMMY_TAG = 0; };
struct XTAL {
  u32 hz;
  u32 value() const { return hz; }
};
template <typename Class> class required_device {
public:
  required_device(device_t &, int) {}
  void set_tag(Class *device) { m_device = device; }
  Class *operator->() const { return m_device; }
private:
  Class *m_device = nullptr;
};

// A device that a device may have, here none unless the driver names one with set_tag, and a region of ROM, here none.
template <typename Class> struct optional_device {
  optional_device(device_t &, const char *) {}
  void set_tag(Class *device) { m_device = device; }
  bool operator==(std::nullptr_t) const { return m_device == nullptr; }
  Class *operator->() const { return m_device; }
private:
  Class *m_device = nullptr;
};
struct optional_memory_region {
  optional_memory_region(device_t &, const char *) {}
  bool operator==(std::nullptr_t) const { return true; }
  bool found() const { return false; }
  u32 bytes() const { return 0; }
  u8 *base() const { return nullptr; }
  const optional_memory_region *operator->() const { return this; }
  u16 &as_u16() const { static u16 none; return none; }
};
