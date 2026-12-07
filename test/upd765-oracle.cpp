// A driver for MAME's IBM PC floppy disk controller: MAME's pc_fdc_xt_device (src/devices/machine/pc_fdc.cpp, the
// adapter's digital output register) around MAME's upd765a_device (src/devices/machine/upd765.cpp and fdc_pll.cpp),
// all BSD-3-Clause, which test/upd765-mame.test.ts compiles at test time with MAME's own sources at the check's
// revision, fetched then and never stored in this repository, and with test/upd765-oracle/emu.h and
// test/upd765-oracle/imagedev/floppy.h in place of MAME's framework and drive, to compare machines/upd765 with it.
// This file is UGM's own work (MIT OR Apache-2.0).
//
// Drives 0 and 1 hold disks whose bytes are image_byte below (checks/upd765-mame.ts, pattern, gives the same bytes).
// The driver fires the devices' timers in the order of their times, and whenever the adapter asks for a DMA transfer
// it makes one at once: a byte read from the controller (dma_r), or written to it (dma_w). It reads commands from
// standard input, one per line, numbers in hexadecimal:
//   "o D"        writes D to the digital output register;
//   "m"          reads the main status register, and writes "m DD";
//   "i"          lets time pass until the adapter asks for an interrupt, or 3 s have passed, and writes "i 1" or "i 0";
//   "t N"        lets N microseconds pass;
//   "c T S N B1..BN K D1..DK"
//                gives a command: bytes B1..BN, each written to the data register once the main status register
//                reads RQM = 1 and DIO = 0 (or "x" is written if it does not within 3 s, and the command is
//                abandoned); then lets time pass, making the transfers asked for, until the main status register
//                reads RQM = 1 with DIO = 1 (the result phase) or CB = 0 (no command in progress), or 3 s have
//                passed ("x"); then reads the data register while it reads RQM = 1 and DIO = 1, and writes "r DD" for
//                each byte. A transfer from the controller writes "d DD". A transfer to the controller writes Dk for
//                its kth byte if K > 0, else byte k of the data seeded by S (write_byte below). The Tth transfer
//                (T > 0) is made with the DMA's terminal count asserted, and no transfer after it (as the IBM PC's
//                DMA controller masks its channel then). Not compared, and written "r --": READ ID's
//                sector number, and FORMAT TRACK's cylinder, head and sector numbers; and after a read or write with
//                MT, ST0 is written without its head bit (checks/upd765-mame.ts, result).

#include "emu.h"
#include "imagedev/floppy.h"
#define protected public // the driver starts the devices, connects them and reads their lines itself
#define private public
#include "upd765.h"
#include "pc_fdc.h"
#undef private
#undef protected

static u8 image_byte(int drive, uint32_t at) { return u8(at * 7 + (at >> 9) * 13 + (at >> 3) + drive * 101); }
static u8 write_byte(unsigned seed, unsigned k) { return u8(seed * 37 + k * 11 + (k >> 5)); }

static const attotime LIMIT = attotime::from_msec(3000);

// Fires the timer due first, if it is due by `until`, else lets time pass to `until`.
static void advance(attotime until) {
  device_scheduler &s = scheduler_instance();
  emu_timer *next = nullptr;
  for (emu_timer *t : s.timers)
    if (!t->when.is_never() && (!next || t->when < next->when)) next = t;
  if (!next || next->when > until) { s.now = until; return; }
  s.now = next->when;
  next->when = next->period.is_never() ? attotime::never : next->when + next->period;
  next->fn(next->param_value);
}

int main() {
  machine_config config;
  std::vector<u8> images[2];
  for (int d = 0; d < 2; d++) {
    images[d].resize(737280);
    for (uint32_t i = 0; i < images[d].size(); i++) images[d][i] = image_byte(d, i);
  }
  floppy_image_device drive0(config, "0", images[0]), drive1(config, "1", images[1]);
  upd765a_device fdc(config, "upd765", nullptr, 8000000, false, false);
  pc_fdc_xt_device adapter(config, "fdc", nullptr, 0);
  adapter.fdc.target = &fdc;
  bool irq = false, drq = false;
  fdc.intrq_cb.fn = [&](int s) { adapter.irq_w(s); };
  fdc.drq_cb.fn = [&](int s) { adapter.drq_w(s); };
  adapter.intrq_cb.fn = [&](int s) { irq = s; };
  adapter.drq_cb.fn = [&](int s) { drq = s; };
  fdc.device_start();
  fdc.device_reset();
  adapter.device_start();
  adapter.device_reset();
  adapter.floppy[0] = &drive0;
  adapter.floppy[1] = &drive1;

  // The transfers of the command in progress.
  bool to_controller = false;
  unsigned transfers = 0, tc_at = 0, seed = 0;
  std::vector<u8> data;
  auto service = [&]() {
    while (drq && (tc_at == 0 || transfers < tc_at)) {
      transfers++;
      const bool last = tc_at != 0 && transfers == tc_at;
      if (last) adapter.tc_w(true);
      if (to_controller) adapter.dma_w(data.empty() ? write_byte(seed, transfers - 1) : transfers <= data.size() ? data[transfers - 1] : 0);
      else std::printf("d %02x\n", adapter.dma_r());
      if (last) adapter.tc_w(false);
    }
  };
  // Lets time pass, making transfers, until `done` or `limit` past now; false if the limit came first.
  auto wait = [&](auto done) {
    const attotime until = scheduler_instance().now + LIMIT;
    service();
    while (!done()) {
      if (scheduler_instance().now >= until) return false;
      advance(until);
      service();
    }
    return true;
  };
  auto msr = [&]() { return fdc.msr_r(); };

  char line[4096];
  while (std::fgets(line, sizeof line, stdin)) {
    unsigned v;
    if (std::sscanf(line, "o %x", &v) == 1) {
      adapter.dor_w(u8(v));
    } else if (line[0] == 'm') {
      std::printf("m %02x\n", msr());
    } else if (line[0] == 'i') {
      std::printf("i %d\n", wait([&]() { return irq; }) ? 1 : 0);
    } else if (std::sscanf(line, "t %x", &v) == 1) {
      const attotime until = scheduler_instance().now + attotime::from_usec(v);
      while (scheduler_instance().now < until) { advance(until); service(); }
    } else if (line[0] == 'c') {
      std::vector<unsigned> f;
      for (char *p = line + 1; *p;) {
        char *end;
        const unsigned long x = std::strtoul(p, &end, 16);
        if (end == p) break;
        f.push_back(unsigned(x));
        p = end;
      }
      tc_at = f[0];
      seed = f[1];
      const unsigned n = f[2];
      const unsigned k = f[3 + n];
      data.assign(f.begin() + 4 + n, f.begin() + 4 + n + k);
      const unsigned c = f[3] & 0x1f;
      to_controller = c == 0x05 || c == 0x09 || c == 0x0d;
      transfers = 0;
      bool ok = true;
      for (unsigned i = 0; i < n && ok; i++) {
        ok = wait([&]() { return (msr() & 0xc0) == 0x80; });
        if (ok) fdc.fifo_w(u8(f[3 + i]));
      }
      if (ok) ok = wait([&]() { const u8 m = msr(); return (m & 0xc0) == 0xc0 || (m & 0x90) == 0x80; });
      if (!ok) { std::printf("x\n"); continue; }
      for (unsigned i = 0; (msr() & 0xc0) == 0xc0; i++) {
        const u8 r = fdc.fifo_r();
        if ((c == 0x0a && i == 5) || (c == 0x0d && i >= 3 && i <= 5)) std::printf("r --\n");
        else std::printf("r %02x\n", (c == 0x05 || c == 0x06) && (f[3] & 0x80) && i == 0 ? r & 0xfb : r);
      }
    }
  }
  return 0;
}
