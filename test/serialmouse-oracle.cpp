// A driver for MAME's Microsoft serial mouse (src/devices/bus/rs232/hlemouse.cpp, hle_msft_mouse_device, BSD-3-Clause)
// and MAME's serial interface (src/emu/diserial.cpp), which test/serialmouse-mame.test.ts compiles at test time with
// MAME's own sources at the check's revision, fetched then and never stored in this repository, and with
// test/serialmouse-oracle/emu.h and rs232.h in place of MAME's framework, to compare machines/serialmouse with it.
// This file is UGM's own work (MIT OR Apache-2.0).
//
// It reads commands from standard input, one per line, numbers in hexadecimal: "p D R" sets DTR and RTS (1:
// asserted; MAME's device takes 0 as asserted); "m X Y B" sets the mouse's X and Y counts and its buttons (bit 0 the
// left button, bit 1 the right, 1 while held), then tells the device that its inputs changed, as MAME's input ports
// do; "w" fires the device's timers in the order of their times until none is pending. It reads the device's RxD
// line (the line the mouse sends on) one bit for each bit the serial interface gives, as characters of a start bit
// (0) and 7 data bits, low bit first, followed by a mark (1), and writes a line "b DD" for each character, as its
// stop bit arrives.

#include "emu.h"
#define protected public // the driver starts the device and calls its input-changed member itself
#define private public
#include "hlemouse.h"
#undef private
#undef protected

// Fires the timer due first; false when no timer is pending.
static bool fire_next() {
  device_scheduler &s = scheduler_instance();
  emu_timer *next = nullptr;
  for (emu_timer *t : s.timers)
    if (!t->when.is_never() && (!next || t->when.as < next->when.as)) next = t;
  if (!next) return false;
  s.now = next->when;
  next->when = next->period.is_never() ? attotime::never : attotime{next->when.as + next->period.as};
  next->fn(next->param);
  return true;
}

int main() {
  machine_config config;
  bus::rs232::hle_msft_mouse_device mouse(config, "mouse", nullptr, 0);
  int bits = -1; // -1: waiting for a start bit; 0..7: the bits of the character so far; 8: the stop bit is next
  unsigned ch = 0;
  mouse.rxd_out = [&](int state) {
    if (bits < 0) {
      if (state == 0) { bits = 0; ch = 0; }
    } else if (bits < 7) {
      ch |= unsigned(state & 1) << bits;
      bits++;
    } else {
      if (state == 1) std::printf("b %02x\n", ch);
      bits = -1;
    }
  };
  mouse.start();
  mouse.input_dtr(1);
  mouse.input_rts(1);
  char line[64];
  ioport_field field;
  while (std::fgets(line, sizeof line, stdin)) {
    unsigned a, b, c;
    if (std::sscanf(line, "p %x %x", &a, &b) == 2) {
      mouse.input_dtr(a ? 0 : 1);
      mouse.input_rts(b ? 0 : 1);
    } else if (std::sscanf(line, "m %x %x %x", &a, &b, &c) == 3) {
      port_values()["X"] = a;
      port_values()["Y"] = b;
      port_values()["BTN"] = (c & 1 ? 0x02 : 0) | (c & 2 ? 0x01 : 0);
      mouse.input_changed(field, 0, 0, 0);
    } else if (line[0] == 'w') {
      while (fire_next()) {}
    }
  }
  return 0;
}
