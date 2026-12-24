// A driver for MAME's Neo Geo CD (src/mame/shared/megacdcd.cpp, and the parts of src/mame/neogeo/neogeocd.cpp that have its registers,
// its copying and its interrupts, BSD-3-Clause), which test/neo-geo-cd-mame.test.ts compiles at test time with MAME's own sources at the
// check's revision, fetched then and never stored in this repository, and with test/neo-geo-cd-mame-oracle/ in place of MAME's
// framework, to compare machines/neo-geo/cd.ugm with it. This file is UGM's own work (MIT OR Apache-2.0).
//
// Its arguments are the disc's tracks: the sectors of each, and d for data or a for sound. It reads commands from standard input,
// one per line, their numbers hexadecimal, as checks/neo-geo-cd-mame.ts (Command) says what they are, and writes to standard output, high
// byte first, a word for each word read, for each interrupt looked at or taken, and for what is set for the board.

#include "emu.h"
#include "megacdcd.h"

#define printf(...) do {} while (0)
#include "neogeocd-parts.h"
#undef printf

struct controller : lc89510_temp_device {
  using lc89510_temp_device::lc89510_temp_device;
  cdrom_image_device disc;
  cdda_device sound;
  void start(ngcd_state &board) {
    m_cdrom.device = &disc;
    m_cdda.device = &sound;
    set_is_neoCD(true);
    set_type1_interrupt_callback([&board] { board.interrupt_callback_type1(); });
    set_type2_interrupt_callback([&board] { board.interrupt_callback_type2(); });
    set_type3_interrupt_callback([&board] { board.interrupt_callback_type3(); });
    reset_cd();
    NeoCDCommsReset();
  }
  void sector_passes() { segacd_access_timer_callback(); }
};

int main(int argc, char **argv) {
  machine_config config;
  ngcd_state board(config, 0, "");
  controller cd(config, "", nullptr, 0);
  uint32_t at = 0;
  for (int k = 1; k < argc; k++) {
    const uint32_t sectors = std::strtoul(argv[k], nullptr, 10);
    cd.disc.table.tracks[k - 1] = { std::strchr(argv[k], 'd') ? cdrom_file::CD_TRACK_MODE1 : cdrom_file::CD_TRACK_AUDIO, at, sectors };
    at += sectors;
    cd.disc.count = k;
  }
  cd.disc.table.tracks[cd.disc.count] = { cdrom_file::CD_TRACK_AUDIO, at, 0 };
  cd.start(board);
  board.m_tempcdc.device = &cd;
  board.m_system_region = NEOCD_REGION_US;
  board.audiocpu.lines[INPUT_LINE_HALT] = board.audiocpu.lines[INPUT_LINE_RESET] = ASSERT_LINE;

  static address_space memory;
  auto put = [](unsigned v) { std::putchar(v >> 8 & 0xff); std::putchar(v & 0xff); };
  char text[64];
  while (std::fgets(text, sizeof text, stdin)) {
    unsigned a = 0, b = 0, c = 0;
    std::sscanf(text + 1, "%x %x %x", &a, &b, &c);
    int &line = board.maincpu.lines[2];
    switch (text[0]) {
      case 'w': board.control_w(memory, a >> 1, b, 0xffff); break;
      case 'b': board.control_w(memory, a >> 1, b, 0x00ff); break;
      case 'r': put(board.control_r(a >> 1)); break;
      case 'm': memory.write_word(a, b); break;
      case 'd': for (unsigned i = 0; i < b; i++) put(memory.read_word(a + 2 * i) & c); break;
      case 'n': while (a--) cd.sector_passes(); break;
      case 'i': put(line ? board.m_irq_vector : 0); break;
      case 'a': put(line ? board.cdc_irq_ack() : 0); line = 0; break;
      case 's': put(!board.m_has_sprite_bus << 12 | !board.m_has_text_bus << 11 | (board.audiocpu.lines[INPUT_LINE_HALT] != 0) << 10
        | (board.audiocpu.lines[INPUT_LINE_RESET] != 0) << 9 | (board.m_use_cart_vectors != 0) << 8 | board.m_active_transfer_area << 3
        | board.m_sprite_transfer_bank >> 20 << 1 | board.m_adpcm_transfer_bank >> 19); break;
    }
  }
}
