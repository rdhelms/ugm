// A driver for MAME's ATAPI CD-ROM drive (atapi_cdrom_device: src/devices/bus/ata/atapicdr.cpp and atapihle.cpp,
// src/devices/machine/atahle.cpp, t10mmc.cpp and t10spc.cpp, src/devices/sound/cdda.cpp; BSD-3-Clause), which
// test/atapi-mame.test.ts compiles at test time with MAME's own sources at the check's revision, fetched then and never
// stored in this repository, and with the headers in test/ata-oracle in place of MAME's framework and its disc images, to
// compare machines/atapi with it. This file is UGM's own work (MIT OR Apache-2.0).
//
// The program's arguments are the discs, each its tracks with a comma between them, a track its kind, its gap's sectors and
// its other sectors with a colon between them ("1:0:200,0:0:40"; kinds: 1 mode 1, 2 mode 2, 0 sound). The drive is device 0
// of its cable (CSEL 0) with no device 1, and starts with the first disc. It then reads commands from standard input, one
// to a line, as checks/atapi-mame.ts says what they are (Command), numbers in hexadecimal, and writes a line for each that
// the check compares. After each write the drive's timers are fired until none is pending.

#define protected public // the driver calls the drive's register members itself
#define private public
#include "emu.h"
#include "bus/ata/atapicdr.h"
#undef private
#undef protected
#include <cstdlib>
#include <iostream>
#include <sstream>

const device_type_impl CDROM, DVDROM, GDROM, ATAPI_GDROM;

static cdrom_image_device disc_of(const std::string &text) {
  cdrom_image_device disc;
  std::istringstream in(text);
  unsigned kind, gap, sectors;
  char c;
  while (in >> kind >> c >> gap >> c >> sectors) {
    const int types[] = {cdrom_file::CD_TRACK_AUDIO, cdrom_file::CD_TRACK_MODE1_RAW, cdrom_file::CD_TRACK_MODE2_RAW};
    disc.tracks.push_back({types[kind], 0, gap ? 2352u : 0u, gap, gap + sectors});
    in >> c;
  }
  return disc;
}

int main(int argc, char **argv) {
  machine_config config;
  cdrom_image_device image = disc_of(argv[1]);
  cdda_device sound(config, "cdda", nullptr, 44100);
  sound.m_disc.target = &image;
  sound.device_start();
  atapi_cdrom_device drive(config, "drive", nullptr, 0);
  drive.parts = {{"image", &image}, {"cdda", &sound}};
  drive.device_start();
  drive.device_reset();
  settle();
  std::string line;
  while (std::getline(std::cin, line)) {
    unsigned c = 0, a = 0, d = 0;
    const char kind = line[0];
    const char *rest = line.c_str() + 1;
    if (kind == 'w' && std::sscanf(rest, "%x %x %x", &c, &a, &d) == 3) {
      if (c == 0) drive.command_w(a, u16(d));
      else drive.control_w(a, u16(d));
      settle();
    } else if (kind == 'r' && std::sscanf(rest, "%x %x", &c, &a) == 2) {
      unsigned v = c == 0 ? drive.command_r(a) : drive.control_r(a);
      if ((c == 0 && a == 7) || c == 1) v &= 0xad;
      std::printf("r %x\n", v & 0xff);
    } else if (kind == 'q') {
      std::printf("q %d\n", drive.irq);
    } else if ((kind == 'd' || kind == 'k') && std::sscanf(rest, "%x", &d) == 1) {
      if (kind == 'd') std::printf("d");
      for (unsigned k = 0; k < d; k++) {
        const unsigned v = drive.command_r(0);
        if (kind == 'd') std::printf(" %x", v);
      }
      if (kind == 'd') std::printf("\n");
    } else if (kind == 's' && std::sscanf(rest, "%x", &d) == 1) {
      sound.m_stream->due = int(d);
      sound.m_stream->update();
      std::printf("s");
      for (unsigned k = 0; k < d; k++) std::printf(" %d %d", sound.m_stream->outputs[0].values[k], sound.m_stream->outputs[1].values[k]);
      std::printf("\n");
    } else if (kind == 'x') {
      const int which = std::atoi(rest);
      const int before = image.sequence;
      image = which < 0 ? cdrom_image_device() : disc_of(argv[1 + which]);
      image.sequence = before + (which < 0 ? 0 : 1);
    }
  }
  return 0;
}
