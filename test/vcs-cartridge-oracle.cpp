// A driver for MAME's Atari 2600 cartridges (src/devices/bus/vcs/rom.cpp and dpc.cpp, BSD-3-Clause), which
// test/vcs-cartridge.test.ts compiles at test time with MAME's own sources at the checks' revision, fetched then and
// never stored in this repository, and with test/vcs-cartridge-oracle/ in place of MAME's framework, to compare
// machines/atari2600's vcs_cartridge (checks/vcs-cartridge-mame.ts) and machines/dpc (checks/dpc-mame.ts) with them.
// This file is UGM's own work (MIT OR Apache-2.0).
//
// Usage: vcs-cartridge-oracle KIND ROM. KIND is a cartridge's scheme (2k4k, f8, f8sc, f6, f6sc, f4, f4sc, fa, fe, 3f,
// e0, e7, dpc), whose ROM is the file ROM; or "chip", MAME's DPC alone, whose display ROM is the file ROM.
// It reads commands from standard input, one per line, each an access (addresses and bytes in hexadecimal):
//   r A     a read at A, whose byte it writes to standard output
//   x A D   a read at A, the byte on the bus D where no part of the cartridge drives it; it writes nothing
//   w A D   a write of D at A
//   o       a clock of the DPC's oscillator
// A cartridge's addresses are the 2600's 13; the chip's are its A6..A0 (reads at 00h-3Fh, writes at 40h-7Fh).

#include "emu.h"
#define protected public // the driver starts, resets and clocks the devices itself
#define private public
#include "rom.h"
#include "dpc.h"
#undef private
#undef protected
#include <cstring>
#include <fstream>
#include <iterator>
#include <new>
#include <string>

// A device made in zeroed memory, so that what its constructor leaves unset starts at 0, as UGM's state does.
template <typename T> T *zeroed(machine_config &config) {
  void *p = ::operator new(sizeof(T));
  std::memset(p, 0, sizeof(T));
  return new (p) T(config, "cart", nullptr, 0);
}

int main(int argc, char **argv) {
  if (argc != 3) return 2;
  const std::string kind = argv[1];
  std::ifstream file(argv[2], std::ios::binary);
  std::vector<u8> rom((std::istreambuf_iterator<char>(file)), std::istreambuf_iterator<char>());
  machine_config config;
  address_space space;
  dpc_device *chip = nullptr;
  a26_rom_base_device *cart = nullptr;
  if (kind == "chip") {
    chip = zeroed<dpc_device>(config);
    chip->set_display_data(rom.data());
  } else {
    size_t ram = 0;
    if (kind == "2k4k") cart = zeroed<a26_rom_2k_4k_device>(config);
    else if (kind == "f8" || kind == "f8sc") cart = zeroed<a26_rom_f8_device>(config), ram = kind == "f8sc" ? 0x80 : 0;
    else if (kind == "f6" || kind == "f6sc") cart = zeroed<a26_rom_f6_device>(config), ram = kind == "f6sc" ? 0x80 : 0;
    else if (kind == "f4" || kind == "f4sc") cart = zeroed<a26_rom_f4_device>(config), ram = kind == "f4sc" ? 0x80 : 0;
    else if (kind == "fa") cart = zeroed<a26_rom_fa_device>(config), ram = 0x100;
    else if (kind == "fe") cart = zeroed<a26_rom_fe_device>(config);
    else if (kind == "3f") cart = zeroed<a26_rom_3f_device>(config);
    else if (kind == "e0") cart = zeroed<a26_rom_e0_device>(config);
    else if (kind == "e7") cart = zeroed<a26_rom_e7_device>(config), ram = 0x800;
    else if (kind == "dpc") cart = zeroed<a26_rom_dpc_device>(config);
    else return 2;
    cart->m_rom = rom.data();
    cart->m_rom_size = rom.size();
    cart->m_ram.assign(ram, 0);
    cart->device_add_mconfig(config);
    if (kind == "dpc") {
      a26_rom_dpc_device *d = static_cast<a26_rom_dpc_device *>(cart);
      void *p = d->m_dpc.target;
      std::memset(static_cast<void *>(&d->m_dpc.target->m_df), 0, sizeof d->m_dpc.target->m_df);
      (void)p;
      chip = d->m_dpc.target;
      cart->setup_addon_ptr(rom.data() + 0x2000);
    }
    cart->device_start();
    cart->install_memory_handlers(&space);
    cart->device_reset();
  }
  if (chip) {
    chip->device_start();
    chip->device_reset();
  }
  char text[64];
  while (std::fgets(text, sizeof text, stdin)) {
    unsigned a, d;
    if (text[0] == 'o') {
      if (chip) chip->oscillator_tick(0);
    } else if (std::sscanf(text, "r %x", &a) == 1) {
      std::fputc(chip && !cart ? chip->read(a) : space.read(a, 0), stdout);
    } else if (std::sscanf(text, "x %x %x", &a, &d) == 2) {
      if (chip && !cart) chip->read(a);
      else space.read(a, u8(d));
    } else if (std::sscanf(text, "w %x %x", &a, &d) == 2) {
      if (chip && !cart) chip->write(a - 0x40, u8(d));
      else space.write(a, u8(d));
    }
  }
  return 0;
}
