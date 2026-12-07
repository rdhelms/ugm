// A driver for 86Box's CGA (src/video/vid_cga.c, GPL-2.0-or-later), which test/cga-86box.test.ts compiles at test time
// with 86Box's own sources and headers at the check's revision, fetched then and never stored in this repository, to
// compare machines/cga with it. This file is UGM's own work (MIT OR Apache-2.0): it defines the few parts of 86Box's
// framework that vid_cga.c calls, each doing only what this driver needs, and drives the card through its own entry
// points.
//
// The card is set up as an RGB monitor's (no composite colour), with lines not doubled. Its character glyphs are the
// 2048 bytes of the file named by the program's argument (8 bytes for each of 256 codes, the top row first). It then
// reads commands from standard input, one per line, numbers in hexadecimal: "o P V" writes V to port P; "m A H" writes
// the bytes of the hexadecimal string H to the video memory from address A (B8000h + A); "f" runs the card to the end
// of the next whole frame and writes the frame's first 200 displayed lines, each a line of 640 hexadecimal digits: the
// colour (0 to F, of the 16 RGBI colours) of each of the line's first 640 dots.

#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>
#include <86box/86box.h>
#include "cpu.h"
#include <86box/io.h>
#include <86box/timer.h>
#include <86box/pit.h>
#include <86box/mem.h>
#include <86box/rom.h>
#include <86box/device.h>
#include <86box/video.h>
#include <86box/vid_cga.h>
#include <86box/vid_cga_comp.h>

void cga_poll(void *priv);
void *cga_standalone_init(const device_t *info);

// The framework's state that vid_cga.c reads or writes.
uint64_t CGACONST = (uint64_t) 1 << 32;
uint64_t tsc;
cpu_state_t cpu_state;
int enable_overscan;
int frames;
int monitor_index_global;
monitor_t monitors[MONITORS_NUM];
uint8_t fontdat[2048][8];
static int palette;

int device_get_config_int(const char *name) {
  (void) name;
  return 0; // RGB display, old composite type, no snow, RGB type 0, lines not doubled, font 0
}
void video_load_font(char *path, int format, int offset) { (void) path; (void) format; (void) offset; }
void timer_add(pc_timer_t *timer, void (*callback)(void *priv), void *priv, int start_timer) {
  timer->callback = callback;
  timer->priv = priv;
  (void) start_timer;
}
void timer_enable(pc_timer_t *timer) { (void) timer; }
void mem_mapping_add(mem_mapping_t *m, uint32_t base, uint32_t size, uint8_t (*rb)(uint32_t, void *), uint16_t (*rw)(uint32_t, void *),
                     uint32_t (*rl)(uint32_t, void *), void (*wb)(uint32_t, uint8_t, void *), void (*ww)(uint32_t, uint16_t, void *),
                     void (*wl)(uint32_t, uint32_t, void *), uint8_t *exec, uint32_t flags, void *priv) {
  (void) m; (void) base; (void) size; (void) rb; (void) rw; (void) rl; (void) wb; (void) ww; (void) wl; (void) exec; (void) flags; (void) priv;
}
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
void hline(bitmap_t *b, int x1, int y, int x2, uint32_t col) {
  for (int x = x1; x < x2; x++) b->line[y][x] = col;
}
void video_inform_monitor(int type, const video_timings_t *ptr, int monitor_index) { (void) type; (void) ptr; (void) monitor_index; }
void video_wait_for_buffer_monitor(int monitor_index) { (void) monitor_index; }
void video_process_8_monitor(int x, int y, int monitor_index) { (void) x; (void) y; (void) monitor_index; }
void video_blit_memtoscreen_monitor(int x, int y, int w, int h, int monitor_index) { (void) x; (void) y; (void) w; (void) h; (void) monitor_index; }
uint8_t video_force_resize_get_monitor(int monitor_index) { (void) monitor_index; return 0; }
void video_force_resize_set_monitor(uint8_t res, int monitor_index) { (void) res; (void) monitor_index; }
void set_screen_size(int x, int y) { (void) x; (void) y; }
void cgapal_rebuild_monitor(int monitor_index) { (void) monitor_index; }
void update_cga16_color(uint8_t cgamode, uint8_t cgacol) { (void) cgamode; (void) cgacol; }
void cga_comp_init(int revision) { (void) revision; }
uint32_t *Composite_Process(uint8_t cgamode, uint8_t border, uint32_t blocks, uint32_t *line) { (void) cgamode; (void) border; (void) blocks; return line; }

static int hex(int c) { return c <= '9' ? c - '0' : (c | 0x20) - 'a' + 10; }

int main(int argc, char **argv) {
  if (argc != 2) return 2;
  FILE *f = fopen(argv[1], "rb");
  if (!f || fread(fontdat, 1, 2048, f) != 2048) return 2; // codes 0 to 255 of the font's table
  fclose(f);
  static bitmap_t bitmap;
  static uint32_t dots[2112 * 2048];
  for (int y = 0; y < 2112; y++) bitmap.line[y] = dots + (size_t) y * 2048;
  monitors[0].target_buffer = &bitmap;
  monitors[0].mon_cga_palette = &palette;
  cga_t *cga = cga_standalone_init(NULL);
  static char line[1 << 16];
  static char out[200][641];
  while (fgets(line, sizeof line, stdin)) {
    if (line[0] == 'o') {
      unsigned p, v;
      if (sscanf(line + 1, "%x %x", &p, &v) == 2) cga_out((uint16_t) p, (uint8_t) v, cga);
    } else if (line[0] == 'm') {
      unsigned a;
      int n;
      if (sscanf(line + 1, "%x %n", &a, &n) != 1) continue;
      for (char *h = line + 1 + n; h[0] && h[1] && h[0] != '\n'; h += 2, a++) cga_write(0xb8000 + a, (uint8_t) (hex(h[0]) << 4 | hex(h[1])), cga);
    } else if (line[0] == 'f') {
      // Runs to the start of the next frame (the line counter wraps to 0 at vertical sync), then takes each displayed
      // line as the card draws it.
      int started = 0, rows = 0;
      for (long k = 0; k < 10000000 && rows < 200; k++) {
        int before = cga->displine, drawing = cga->linepos == 0 && cga->cgadispon;
        cga_poll(cga);
        if (!started) { started = cga->displine == 0 && before != 0; continue; }
        if (!drawing) continue;
        for (int x = 0; x < 640; x++) {
          uint32_t c = bitmap.line[before][x + 8];
          out[rows][x] = "0123456789ABCDEF"[(c >= 16 ? c - 16 : c) & 15];
        }
        out[rows][640] = 0;
        rows++;
      }
      for (int y = 0; y < 200; y++) printf("%s\n", rows > y ? out[y] : "");
      fflush(stdout);
    }
  }
  return 0;
}
