// Stands in for MAME's harddisk.h (see emu.h): a hard disk's geometry. UGM's own work (MIT OR Apache-2.0).
#pragma once
#include <cstdint>
struct hard_disk_file {
  struct info { uint32_t cylinders, heads, sectors, sectorbytes; };
};
