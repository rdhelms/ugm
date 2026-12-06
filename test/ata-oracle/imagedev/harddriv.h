// Stands in for MAME's imagedev/harddriv.h (see emu.h): a hard disk image held in memory by the driver
// (test/ata-oracle.cpp), with the geometry it sets and no inquiry data, so that MAME's drive builds its own IDENTIFY
// DEVICE answer. UGM's own work (MIT OR Apache-2.0).
#pragma once
#include <vector>
#include "harddisk.h"
struct harddisk_image_device {
  hard_disk_file::info geometry{};
  std::vector<uint8_t> sectors;
  bool exists() const { return true; }
  const hard_disk_file::info &get_info() const { return geometry; }
  void get_inquiry_data(std::vector<uint8_t> &data) const { data.clear(); }
  int read(uint32_t lba, void *buffer) {
    if (size_t(lba + 1) * 512 > sectors.size()) return 0;
    std::memcpy(buffer, &sectors[size_t(lba) * 512], 512);
    return 1;
  }
  int write(uint32_t lba, const void *buffer) {
    if (size_t(lba + 1) * 512 > sectors.size()) return 0;
    std::memcpy(&sectors[size_t(lba) * 512], buffer, 512);
    return 1;
  }
};
#define HARDDISK(config, tag, intf) (void)0
