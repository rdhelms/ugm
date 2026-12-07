// A driver for 86Box's VGA (src/video/vid_vga.c, with its SVGA core src/video/vid_svga.c and
// src/video/vid_svga_render.c, GPL-2.0-or-later), which test/vga-86box.test.ts compiles at test time with 86Box's own
// sources and headers at the check's revision, fetched then and never stored in this repository, to compare
// machines/vga with it. This file is UGM's own work (MIT OR Apache-2.0): it defines the few parts of 86Box's framework
// that those files call, each doing only what this driver needs, and drives the card through its own entry points.
//
// The card is IBM's VGA with 256 KiB on an 8-bit slot, with no option ROM. The driver reads commands from standard
// input, one per line, numbers in hexadecimal: "o P V" writes V to port P; "i P" reads port P; "w A H" writes the
// bytes of the hexadecimal string H to memory from address A (each byte one processor write); "r A" reads memory at
// address A (which loads the latches); "f" runs the card to the start of the next frame, then through it, and writes
// the frame: a line "W H", its width in dots and its number of lines, then each of its H lines, the colour of each of
// its W dots as 6 hexadecimal digits (red, green, blue).

#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>
#include <math.h>
#include <86box/86box.h>
#include "cpu.h"
#include <86box/io.h>
#include <86box/timer.h>
#include <86box/pit.h>
#include <86box/mem.h>
#include <86box/rom.h>
#include <86box/device.h>
#include <86box/video.h>
#include <86box/vid_svga.h>
#include <86box/vid_vga.h>

void svga_poll(void *priv);

// The framework's state that the EGA's files read or write.
uint64_t TIMER_USEC = 1000;
uint64_t tsc;
double cpuclock = 4772727.0;
cpu_state_t cpu_state;
int enable_overscan;
int suppress_overscan;
int frames;
int monitor_index_global;
monitor_t monitors[MONITORS_NUM];

int device_get_config_int(const char *name) { (void) name; return 0; }
void timer_add(pc_timer_t *timer, void (*callback)(void *priv), void *priv, int start_timer) {
  timer->callback = callback;
  timer->priv = priv;
  (void) start_timer;
}
void timer_enable(pc_timer_t *timer) { (void) timer; }
void timer_disable(pc_timer_t *timer) { (void) timer; }
void mem_mapping_add(mem_mapping_t *m, uint32_t base, uint32_t size, uint8_t (*rb)(uint32_t, void *), uint16_t (*rw)(uint32_t, void *),
                     uint32_t (*rl)(uint32_t, void *), void (*wb)(uint32_t, uint8_t, void *), void (*ww)(uint32_t, uint16_t, void *),
                     void (*wl)(uint32_t, uint32_t, void *), uint8_t *exec, uint32_t flags, void *priv) {
  (void) m; (void) base; (void) size; (void) rb; (void) rw; (void) rl; (void) wb; (void) ww; (void) wl; (void) exec; (void) flags; (void) priv;
}
void mem_mapping_disable(mem_mapping_t *m) { (void) m; }
void mem_mapping_set_addr(mem_mapping_t *m, uint32_t base, uint32_t size) { (void) m; (void) base; (void) size; }
void io_sethandler(uint16_t base, uint16_t size, uint8_t (*inb)(uint16_t, void *), uint16_t (*inw)(uint16_t, void *),
                   uint32_t (*inl)(uint16_t, void *), void (*outb)(uint16_t, uint8_t, void *), void (*outw)(uint16_t, uint16_t, void *),
                   void (*outl)(uint16_t, uint32_t, void *), void *priv) {
  (void) base; (void) size; (void) inb; (void) inw; (void) inl; (void) outb; (void) outw; (void) outl; (void) priv;
}
void io_removehandler(uint16_t base, uint16_t size, uint8_t (*inb)(uint16_t, void *), uint16_t (*inw)(uint16_t, void *),
                      uint32_t (*inl)(uint16_t, void *), void (*outb)(uint16_t, uint8_t, void *), void (*outw)(uint16_t, uint16_t, void *),
                      void (*outl)(uint16_t, uint32_t, void *), void *priv) {
  (void) base; (void) size; (void) inb; (void) inw; (void) inl; (void) outb; (void) outw; (void) outl; (void) priv;
}
int rom_init(rom_t *rom, const char *fn, uint32_t address, int size, int mask, int file_offset, uint32_t flags) {
  (void) rom; (void) fn; (void) address; (void) size; (void) mask; (void) file_offset; (void) flags;
  return 0;
}
int rom_init_interleaved(rom_t *rom, const char *fn_low, const char *fn_high, uint32_t address, int size, int mask, int file_offset, uint32_t flags) {
  (void) rom; (void) fn_low; (void) fn_high; (void) address; (void) size; (void) mask; (void) file_offset; (void) flags;
  return 0;
}
int rom_present(const char *fn) { (void) fn; return 0; }
void video_inform_monitor(int type, const video_timings_t *ptr, int monitor_index) { (void) type; (void) ptr; (void) monitor_index; }
void video_wait_for_buffer_monitor(int monitor_index) { (void) monitor_index; }
void video_blit_memtoscreen_monitor(int x, int y, int w, int h, int monitor_index) { (void) x; (void) y; (void) w; (void) h; (void) monitor_index; }
uint8_t video_force_resize_get_monitor(int monitor_index) { (void) monitor_index; return 0; }
void video_force_resize_set_monitor(uint8_t res, int monitor_index) { (void) res; (void) monitor_index; }
void set_screen_size(int x, int y) { (void) x; (void) y; }

// What 86Box's SVGA core reads of its other cards (the 8514/A and XGA, absent here) and of the framework.
uint64_t VGACONST1 = (uint64_t) 1 << 32, VGACONST2 = (uint64_t) 1 << 32;
int ibm8514_active, xga_active;
void ibm8514_recalctimings(svga_t *svga) { (void) svga; }
void ibm8514_set_poll(svga_t *svga) { (void) svga; }
void xga_recalctimings(svga_t *svga) { (void) svga; }
void xga_set_poll(svga_t *svga) { (void) svga; }
uint8_t xga_read_test(uint32_t addr, void *priv) { (void) addr; (void) priv; return 0xFF; }
void xga_write_test(uint32_t addr, uint8_t val, void *priv) { (void) addr; (void) val; (void) priv; }
void mem_mapping_enable(mem_mapping_t *m) { (void) m; }
void mem_mapping_set_handler(mem_mapping_t *m, uint8_t (*rb)(uint32_t, void *), uint16_t (*rw)(uint32_t, void *), uint32_t (*rl)(uint32_t, void *),
                             void (*wb)(uint32_t, uint8_t, void *), void (*ww)(uint32_t, uint16_t, void *), void (*wl)(uint32_t, uint32_t, void *)) {
  (void) m; (void) rb; (void) rw; (void) rl; (void) wb; (void) ww; (void) wl;
}
void set_screen_size_monitor(int x, int y, int monitor_index) { (void) x; (void) y; (void) monitor_index; }
dbcs_font_t *fontdatksc5601;
dbcs_font_t *fontdatksc5601_user;
// Colour tables that 86Box fills in its video core, made here from what they mean: video_6to8, a DAC's 6-bit value
// as 8 bits (the 6 bits, then their top 2); video_15to32 and video_16to32, 15- and 16-bit colours as 32 bits (not
// used by the modes driven here).
static uint32_t six_to_8[256], from15[65536], from16[65536];
uint32_t *video_6to8 = six_to_8;
uint32_t *video_15to32 = from15;
uint32_t *video_16to32 = from16;
uint8_t edatlookup[4][4];
static void tables(void) {
  for (int v = 0; v < 256; v++) video_6to8[v] = (uint32_t) ((v & 63) << 2 | (v & 63) >> 4);
  for (int a = 0; a < 4; a++)
    for (int b = 0; b < 4; b++) edatlookup[a][b] = (uint8_t) (((a >> 1) & 1) << 4 | ((b >> 1) & 1) << 5 | (a & 1) | (b & 1) << 1);
}

static int hex(int c) { return c <= '9' ? c - '0' : (c | 0x20) - 'a' + 10; }

int main(void) {
  tables();
  static bitmap_t bitmap;
  static uint32_t dots[2112 * 2048];
  for (int y = 0; y < 2112; y++) bitmap.line[y] = dots + (size_t) y * 2048;
  monitors[0].target_buffer = &bitmap;
  static const device_t isa8 = { .name = "VGA", .flags = DEVICE_ISA };
  vga_t *vga = calloc(1, sizeof(vga_t));
  vga_init(&isa8, vga, 1);
  svga_t *svga = &vga->svga;
  static char line[1 << 20];
  static uint32_t frame[1024][1024];
  while (fgets(line, sizeof line, stdin)) {
    unsigned a, v;
    int n;
    if (line[0] == 'o' && sscanf(line + 1, "%x %x", &a, &v) == 2) {
      vga_out((uint16_t) a, (uint8_t) v, vga);
    } else if (line[0] == 'i' && sscanf(line + 1, "%x", &a) == 1) {
      (void) vga_in((uint16_t) a, vga);
    } else if (line[0] == 'r' && sscanf(line + 1, "%x", &a) == 1) {
      (void) svga_read(a, svga);
    } else if (line[0] == 'w' && sscanf(line + 1, "%x %n", &a, &n) == 1) {
      for (char *h = line + 1 + n; h[0] && h[1] && h[0] != '\n'; h += 2, a++) svga_write(a, (uint8_t) (hex(h[0]) << 4 | hex(h[1])), svga);
    } else if (line[0] == 'f') {
      // Runs to the start of the next frame (the line counter returns to 0 when the vertical total is reached), then
      // takes each displayed line as the card draws it, from the dot where the display's picture begins (the left
      // overscan's end), which horizontal panning moves the card's drawing to the left of.
      int started = 0, rows = 0, width = 0, moved = 0;
      for (long k = 0; k < 20000000 && !(moved && svga->vc == 0); k++) {
        int before = svga->displine, vc = svga->vc, drawing = svga->linepos == 0 && svga->dispon;
        svga_poll(svga);
        if (!started) { started = svga->vc == 0 && vc != 0; continue; }
        moved |= svga->vc != 0;
        if (!drawing || rows >= 1024) continue;
        width = svga->hdisp < 1024 ? svga->hdisp : 1024;
        for (int x = 0; x < width; x++) frame[rows][x] = bitmap.line[before + svga->y_add][x + svga->left_overscan] & 0xFFFFFF;
        rows++;
      }
      printf("%d %d\n", width, rows);
      for (int y = 0; y < rows; y++) {
        for (int x = 0; x < width; x++) printf("%06X", (unsigned) frame[y][x]);
        printf("\n");
      }
      fflush(stdout);
    }
  }
  return 0;
}
