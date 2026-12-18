// A stand-in for MAME's cpu/m68000/m68000.h, for test/sega315-5313-oracle.cpp: the 68000's memory, which the VDP's
// transfers read, as 16 MiB of bytes that the driver sets, big-endian. UGM's own work (MIT OR Apache-2.0).
#pragma once
#include "emu.h"
class m68000_base_device {
public:
  address_space &space(int = 0) { return m_space; }
  void spin_until_time(attotime) {}

private:
  address_space m_space{size_t(1) << 24, true};
};
