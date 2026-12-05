// The few parts of MAME's emulation framework that MAME's Atari 2600 cartridges (src/devices/bus/vcs/rom.cpp and
// dpc.cpp, BSD-3-Clause) use, so that test/vcs-cartridge-oracle.cpp can compile those files, fetched at test time and
// never stored in this repository, on their own. This file is UGM's own work (MIT OR Apache-2.0); it stands in for
// MAME's emu.h and implements only what those files call: devices; an address space of 8 KiB (the 2600's 13 address
// lines) in which a device installs ROM, banks of memory, handlers, views and taps; and no-op timers, save states and
// logging.
//
// The address space: each address has at most one reader and one writer (the last installed over it), each either a
// bank or ROM (a byte at an offset of a base), a handler (called with the address's offset from the start of the range
// it was installed over), or a view (whose selected entry's own reader or writer applies; none selected, none
// applies). A read of an address without a reader gives the byte on the bus that the driver passes. Taps are kept
// apart from readers and writers and run after each access to their range, in the order they were installed, with the
// address and the byte read or written.
#pragma once
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <functional>
#include <memory>
#include <string>
#include <vector>

using u8 = uint8_t;
using u16 = uint16_t;
using u32 = uint32_t;
using s32 = int32_t;
using offs_t = uint32_t;

constexpr bool BIT(uint32_t x, int n) { return (x >> n) & 1; }
template <int N, typename T, typename... B> T bitswap(T v, B... bits) {
  T out = 0;
  for (int b : {int(bits)...}) out = T((out << 1) | ((v >> b) & 1));
  return out;
}

struct machine_config {};
class device_t;
struct device_type_base {};
using device_type = const device_type_base &;
template <typename Class> struct device_finder;
template <typename Class> struct device_type_impl : device_type_base {
  // Makes the device, as MAME's device types do when a configuration adds a device.
  template <typename Finder> Class &operator()(machine_config &config, Finder &finder, u32 clock) const;
};
#define DECLARE_DEVICE_TYPE(Type, Class) class Class; extern const device_type_impl<Class> Type;
#define DEFINE_DEVICE_TYPE(Type, Class, ShortName, FullName) const device_type_impl<Class> Type;

struct attotime {
  static attotime from_hz(u32) { return {}; }
};
struct emu_timer {
  void adjust(attotime, int = 0, attotime = attotime()) {}
  void reset() {}
};
struct running_machine {
  bool side_effects_disabled() const { return false; }
  const char *describe_context() const { return ""; }
};

#define FUNC(x) &x, #x
#define NAME(x) 0
#define STRUCT_MEMBER(s, m) 0
#define TIMER_CALLBACK_MEMBER(name) void name(s32 param)

class device_t {
public:
  device_t(const machine_config &config, device_type, const char *, device_t *, u32) : m_config(config) {}
  virtual ~device_t() {}
  running_machine &machine() { static running_machine m; return m; }
  template <typename... T> void save_item(T &&...) {}
  template <typename... T> void logerror(T &&...) {}
  template <typename... A> emu_timer *timer_alloc(A &&...) { timers.emplace_back(new emu_timer); return timers.back().get(); }
  virtual void device_start() {}
  virtual void device_reset() {}
  virtual void device_add_mconfig(machine_config &) {}
  const machine_config &m_config;
  std::vector<std::unique_ptr<emu_timer>> timers;
};
struct device_interface {
  device_interface(const machine_config &, device_t &) {}
  virtual ~device_interface() {}
};

template <typename Class> struct device_finder {
  device_finder(device_t &, const char *) {}
  Class *target = nullptr;
  Class *operator->() const { return target; }
  operator Class *() const { return target; }
};
template <typename Class> using required_device = device_finder<Class>;
template <typename Class> template <typename Finder> Class &device_type_impl<Class>::operator()(machine_config &config, Finder &finder, u32 clock) const {
  finder.target = new Class(config, "device", nullptr, clock);
  return *finder.target;
}

// A bank: entries, each a base, of which one is selected (at first entry 0).
struct memory_bank {
  std::vector<u8 *> entries;
  int selected = 0;
  void configure_entries(int first, int count, u8 *base, offs_t stride) {
    if (entries.size() < size_t(first + count)) entries.resize(first + count, nullptr);
    for (int i = 0; i < count; i++) entries[first + i] = base + i * stride;
  }
  void configure_entry(int i, u8 *base) { configure_entries(i, 1, base, 0); }
  void set_entry(int i) { selected = i; }
  int entry() const { return selected; }
  u8 *base() const { return entries.empty() ? nullptr : entries[selected]; }
};
struct memory_bank_creator {
  memory_bank_creator() {}
  memory_bank_creator(device_t &, const char *) {}
  std::shared_ptr<memory_bank> bank = std::make_shared<memory_bank>();
  memory_bank *operator->() const { return bank.get(); }
};
template <int N> struct memory_bank_array_creator {
  memory_bank_array_creator(device_t &, const char *, unsigned) {}
  memory_bank_creator banks[N];
  memory_bank_creator &operator[](int i) { return banks[i]; }
};

struct read8sm_delegate {
  std::function<u8(offs_t)> f;
  template <typename O, typename C> read8sm_delegate(O &obj, u8 (C::*m)(offs_t), const char *) : f([&obj, m](offs_t o) { return (static_cast<C &>(obj).*m)(o); }) {}
  template <typename C> read8sm_delegate(device_finder<C> &obj, u8 (C::*m)(offs_t), const char *) : f([&obj, m](offs_t o) { return (obj.target->*m)(o); }) {}
};
struct write8sm_delegate {
  std::function<void(offs_t, u8)> f;
  template <typename O, typename C> write8sm_delegate(O &obj, void (C::*m)(offs_t, u8), const char *) : f([&obj, m](offs_t o, u8 d) { (static_cast<C &>(obj).*m)(o, d); }) {}
  template <typename C> write8sm_delegate(device_finder<C> &obj, void (C::*m)(offs_t, u8), const char *) : f([&obj, m](offs_t o, u8 d) { (obj.target->*m)(o, d); }) {}
};

using reader = std::function<bool(offs_t, u8 &)>; // false: no reader at that address
using writer = std::function<void(offs_t, u8)>;
using tap = std::function<void(offs_t, u8 &, u8)>;
struct memory_passthrough_handler {};
constexpr offs_t SPACE = 0x2000;

// The readers and writers of every address, where a range is installed. A range with a mirror covers each address
// whose bits outside the mirror lie in it, at the offset that those bits give.
struct map_table {
  std::vector<reader> readers = std::vector<reader>(SPACE);
  std::vector<writer> writers = std::vector<writer>(SPACE);
  template <typename F> static void each(offs_t lo, offs_t hi, offs_t mirror, F f) {
    for (offs_t a = 0; a < SPACE; a++) if ((a & ~mirror) >= lo && (a & ~mirror) <= hi) f(a, (a & ~mirror) - lo);
  }
  void install_rom(offs_t lo, offs_t hi, offs_t mirror, u8 *base) {
    each(lo, hi, mirror, [&](offs_t a, offs_t o) { readers[a] = [base, o](offs_t, u8 &d) { d = base[o]; return true; }; });
  }
  void install_rom(offs_t lo, offs_t hi, u8 *base) { install_rom(lo, hi, 0, base); }
  void install_read_bank(offs_t lo, offs_t hi, offs_t mirror, memory_bank_creator &b) {
    auto bank = b.bank;
    each(lo, hi, mirror, [&](offs_t a, offs_t o) { readers[a] = [bank, o](offs_t, u8 &d) { if (!bank->base()) return false; d = bank->base()[o]; return true; }; });
  }
  void install_read_bank(offs_t lo, offs_t hi, memory_bank_creator &b) { install_read_bank(lo, hi, 0, b); }
  void install_write_bank(offs_t lo, offs_t hi, memory_bank_creator &b) {
    auto bank = b.bank;
    each(lo, hi, 0, [&](offs_t a, offs_t o) { writers[a] = [bank, o](offs_t, u8 d) { if (bank->base()) bank->base()[o] = d; }; });
  }
  void install_read_handler(offs_t lo, offs_t hi, read8sm_delegate h) {
    each(lo, hi, 0, [&](offs_t a, offs_t o) { readers[a] = [h, o](offs_t, u8 &d) { d = h.f(o); return true; }; });
  }
  void install_write_handler(offs_t lo, offs_t hi, write8sm_delegate h) {
    each(lo, hi, 0, [&](offs_t a, offs_t o) { writers[a] = [h, o](offs_t, u8 d) { h.f(o, d); }; });
  }
};

struct memory_view {
  memory_view(device_t &, const char *) {}
  std::vector<map_table> entries;
  int selected = -1;
  map_table &operator[](int i) { if (entries.size() <= size_t(i)) entries.resize(i + 1); return entries[i]; }
  void select(int i) { selected = i; }
};

class address_space : public map_table {
public:
  struct tapped { offs_t lo, hi, mirror; tap t; bool covers(offs_t a) const { return (a & ~mirror) >= lo && (a & ~mirror) <= hi; } };
  std::vector<tapped> read_taps, write_taps;
  void install_view(offs_t lo, offs_t hi, memory_view &v) {
    memory_view *view = &v;
    for (offs_t a = lo; a <= hi; a++) {
      readers[a] = [view](offs_t x, u8 &d) { return view->selected >= 0 && size_t(view->selected) < view->entries.size() && view->entries[view->selected].readers[x] && view->entries[view->selected].readers[x](x, d); };
      writers[a] = [view](offs_t x, u8 d) { if (view->selected >= 0 && size_t(view->selected) < view->entries.size() && view->entries[view->selected].writers[x]) view->entries[view->selected].writers[x](x, d); };
    }
  }
  memory_passthrough_handler install_read_tap(offs_t lo, offs_t hi, const char *, tap t) { read_taps.push_back({lo, hi, 0, t}); return {}; }
  memory_passthrough_handler install_write_tap(offs_t lo, offs_t hi, const char *, tap t) { write_taps.push_back({lo, hi, 0, t}); return {}; }
  memory_passthrough_handler install_readwrite_tap(offs_t lo, offs_t hi, offs_t mirror, const char *, tap r, tap w) {
    read_taps.push_back({lo, hi, mirror, r});
    write_taps.push_back({lo, hi, mirror, w});
    return {};
  }
  memory_passthrough_handler install_readwrite_tap(offs_t lo, offs_t hi, const char *n, tap r, tap w) { return install_readwrite_tap(lo, hi, 0, n, r, w); }

  // A read of address a, the bus holding `bus` from elsewhere.
  u8 read(offs_t a, u8 bus) {
    u8 d = bus;
    if (readers[a]) readers[a](a, d);
    for (auto &t : read_taps) if (t.covers(a)) t.t(a, d, 0xFF);
    return d;
  }
  void write(offs_t a, u8 d) {
    if (writers[a]) writers[a](a, d);
    for (auto &t : write_taps) if (t.covers(a)) t.t(a, d, 0xFF);
  }
};
