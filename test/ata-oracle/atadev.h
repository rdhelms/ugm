// Stands in for MAME's bus/ata/atadev.h (see emu.h): a drive's side of the ATA cable, of which the driver reads the
// interrupt request. UGM's own work (MIT OR Apache-2.0).
#pragma once
#include "emu.h"
class device_ata_interface {
public:
  device_ata_interface(const machine_config &, device_t &) {}
  virtual ~device_ata_interface() {}
  virtual uint16_t read_dma() = 0;
  virtual uint16_t read_cs0(offs_t, uint16_t) = 0;
  virtual uint16_t read_cs1(offs_t, uint16_t) = 0;
  virtual void write_dma(uint16_t) = 0;
  virtual void write_cs0(offs_t, uint16_t, uint16_t) = 0;
  virtual void write_cs1(offs_t, uint16_t, uint16_t) = 0;
  virtual void write_dmack(int) = 0;
  virtual void write_csel(int) = 0;
  virtual void write_dasp(int) = 0;
  virtual void write_pdiag(int) = 0;
  int irq = 0;
  void set_irq(int state) { irq = state; }
  void set_dmarq(int) {}
  void set_dasp(int) {}
  void set_pdiag(int) {}
};
