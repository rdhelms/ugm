// Stands in for MAME's bus/rs232/rs232.h (see emu.h) with the two classes that MAME's hlemouse.cpp builds on: the
// port interface of a device at the end of an RS-232 cable, whose RxD line (the line the device sends on) the driver
// watches through `rxd_out`, and a device that sends bytes through MAME's buffered serial interface (diserial.h), one
// bit on the line for each bit that interface gives. UGM's own work (MIT OR Apache-2.0).
#pragma once
#include "diserial.h"

class device_rs232_port_interface : public device_interface {
public:
  device_rs232_port_interface(const machine_config &, device_t &device) : device_interface(device, "rs232") {}
  virtual void input_txd(int state) {}
  virtual void input_dtr(int state) {}
  virtual void input_rts(int state) {}
  void output_rxd(int state) { if (rxd_out) rxd_out(state); }
  std::function<void(int)> rxd_out;
};

template <uint32_t FIFO_LENGTH>
class buffered_rs232_device : public device_t, public device_buffered_serial_interface<FIFO_LENGTH>, public device_rs232_port_interface {
public:
  virtual void input_txd(int state) override { device_buffered_serial_interface<FIFO_LENGTH>::rx_w(state); }

protected:
  buffered_rs232_device(const machine_config &mconfig, device_type type, const char *tag, device_t *owner, uint32_t clock)
    : device_t(mconfig, type, tag, owner, clock), device_buffered_serial_interface<FIFO_LENGTH>(mconfig, *this),
      device_rs232_port_interface(mconfig, *this) {}
  virtual void device_start() override {}
  virtual void tra_callback() override { output_rxd(this->transmit_register_get_data_bit()); }
};
