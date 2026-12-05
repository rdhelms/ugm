// The part of MAME's src/devices/bus/vcs/vcs_slot.h that MAME's Atari 2600 cartridges (rom.cpp, dpc.cpp; BSD-3-Clause)
// use: the cartridge's interface, which holds its ROM and RAM. test/vcs-cartridge-oracle.cpp fills them. This file is
// UGM's own work (MIT OR Apache-2.0).
#pragma once
#include "emu.h"

class device_vcs_cart_interface : public device_interface {
public:
  virtual ~device_vcs_cart_interface() {}
  virtual void install_memory_handlers(address_space *space) {}
  virtual void setup_addon_ptr(uint8_t *ptr) {}
  uint8_t *get_rom_base() { return m_rom; }
  uint8_t *get_ram_base() { return &m_ram[0]; }
  uint32_t get_rom_size() { return m_rom_size; }
  uint32_t get_ram_size() { return m_ram.size(); }

  device_vcs_cart_interface(const machine_config &mconfig, device_t &device) : device_interface(mconfig, device) {}
  uint8_t *m_rom = nullptr;
  uint32_t m_rom_size = 0;
  std::vector<uint8_t> m_ram;
};
