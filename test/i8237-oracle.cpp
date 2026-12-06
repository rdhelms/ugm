// A driver for MAME's 8237A (src/devices/machine/am9517a.cpp, BSD-3-Clause), which test/i8237.test.ts compiles at test
// time with MAME's own sources at the check's revision, fetched then and never stored in this repository, and with
// test/i8237-oracle/emu.h in place of MAME's framework, to compare machines/i8237 with it. This file is UGM's own
// work (MIT OR Apache-2.0).
//
// The chip is MAME's am9517a_device, its DREQ inputs active high at power-on. The driver runs it one clock at a time
// (one call of execute_run, unless the chip is suspended) and, after each clock, gives the bus to the chip (hold
// acknowledge) exactly when the chip asks for it (hold request). It reads commands from standard input, one per line,
// numbers in hexadecimal: "w A D" writes D to register A; "r A" reads register A; "q M" sets the DREQ inputs to the
// bits of M; "t N" runs clocks until N transfers have ended, or the chip has not asked for the bus in 16 clocks in a
// row, or 100 000 clocks have passed. It writes a line for each read, "r D", and for each transfer, as it
// ends, "t C AAAA K E": the channel, the address, the kind (r: read from memory, w: write to memory, v: neither) and
// whether the transfer ends the channel's count (1) or not (0).

#include "emu.h"
#define protected public // the driver calls device_start, device_reset and execute_run itself, and reads the state
#define private public
#include "am9517a.h"
#undef private
#undef protected

int main() {
  machine_config config;
  am9517a_device chip(config, "dma", nullptr, 4772727);
  chip.device_start();
  chip.device_reset();
  char line[64];
  while (std::fgets(line, sizeof line, stdin)) {
    unsigned a, d;
    if (std::sscanf(line, "w %x %x", &a, &d) == 2) {
      chip.write(a, u8(d));
    } else if (std::sscanf(line, "r %x", &a) == 1) {
      std::printf("r %02x\n", chip.read(a));
    } else if (std::sscanf(line, "q %x", &d) == 1) {
      for (int c = 0; c < 4; c++) chip.dma_request(c, BIT(d, c));
    } else if (std::sscanf(line, "t %x", &d) == 1) {
      unsigned ended = 0, quiet = 0;
      for (unsigned clock = 0; clock < 100000 && ended < d && quiet < 16; clock++) {
        if (!chip.m_suspended) {
          const bool ends = chip.m_state == 7; // STATE_S4
          const int c = chip.m_current_channel;
          if (ends) {
            const u8 kind = chip.m_channel[c].m_mode & 0x0c;
            std::printf("t %d %04x %c %d\n", c, chip.m_channel[c].m_address & 0xffff, kind == 0x08 ? 'r' : kind == 0x04 ? 'w' : 'v',
              chip.m_channel[c].m_count == 0 ? 1 : 0);
          }
          chip.m_icount = 1;
          chip.execute_run();
          if (ends) ended++;
        }
        if (chip.m_hreq != chip.m_hack) chip.hack_w(chip.m_hreq);
        quiet = chip.m_hreq == 1 ? 0 : quiet + 1;
      }
    }
  }
  return 0;
}
