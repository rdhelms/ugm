// What MAME's neogeo_v.cpp, and the part of its neogeo.cpp that gives the interrupts, use of MAME's neogeo.h, for
// test/lspc2-oracle.cpp. This file is UGM's own work (MIT OR Apache-2.0); it declares the driver's state that
// those two define and read.
#pragma once
#include "emu.h"
#include "neogeo_spr.h"

#define NEOGEO_MASTER_CLOCK 24000000
#define NEOGEO_PIXEL_CLOCK (NEOGEO_MASTER_CLOCK / 4)
#define NEOGEO_VBLANK_IRQ_HTIM (attotime::from_ticks(56 + 2, NEOGEO_MASTER_CLOCK))

struct address_space {};
struct m68000_device {
  int lines[8] = {};
  int pc() const { return 0; }
  void set_input_line(int level, int state) { lines[level] = state; }
};

class neogeo_base_state {
public:
  neogeo_base_state(neosprite_optimized_device *sprites) : m_sprgen(sprites) {}
  template <typename F, typename O> emu_timer *timer_alloc(F f, O *o) { return new_timer(f, o); }
  running_machine &machine() { return m_machine; }
  uint16_t unmapped_r(address_space &) { return 0; }

  uint16_t paletteram_r(offs_t offset);
  void paletteram_w(offs_t offset, uint16_t data);
  uint16_t video_register_r(address_space &space, offs_t offset, uint16_t mem_mask = ~0);
  void video_register_w(offs_t offset, uint16_t data, uint16_t mem_mask = ~0);
  TIMER_CALLBACK_MEMBER(display_position_interrupt_callback);
  TIMER_CALLBACK_MEMBER(display_position_vblank_callback);
  TIMER_CALLBACK_MEMBER(vblank_interrupt_callback);
  uint32_t screen_update(screen_device &screen, bitmap_rgb32 &bitmap, const rectangle &cliprect);
  void set_screen_shadow(int state);
  void set_palette_bank(int state);
  void video_start();
  void video_reset();
  void update_interrupts();
  void create_interrupt_timers();
  void start_interrupt_timers();
  void acknowledge_interrupt(uint16_t data);
  void adjust_display_position_interrupt_timer();
  void set_display_position_interrupt_control(uint16_t data);
  void set_display_counter_msb(uint16_t data);
  void set_display_counter_lsb(uint16_t data);
  void set_video_control(uint16_t data);
  void create_rgb_lookups();
  void set_pens();
  uint16_t get_video_control();

  running_machine m_machine;
  m68000_device cpu, *m_maincpu = &cpu;
  neosprite_optimized_device *m_sprgen;
  screen_device *m_screen = &the_screen;
  palette_device palette, *m_palette = &palette;
  const pen_t *m_bg_pen = nullptr;
  uint8_t m_vblank_level = 1;
  uint8_t m_raster_level = 2;
  emu_timer *m_display_position_interrupt_timer = nullptr;
  emu_timer *m_display_position_vblank_timer = nullptr;
  emu_timer *m_vblank_interrupt_timer = nullptr;
  uint32_t m_display_counter = 0;
  uint8_t m_vblank_interrupt_pending = 0;
  uint8_t m_display_position_interrupt_pending = 0;
  uint8_t m_irq3_pending = 1;
  uint8_t m_display_position_interrupt_control = 0;
  std::vector<uint16_t> m_paletteram;
  uint8_t m_palette_lookup[32][4]{};
  int m_screen_shadow = 0;
  int m_palette_bank = 0;
};
