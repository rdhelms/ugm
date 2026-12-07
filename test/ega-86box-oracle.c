// A driver for 86Box's EGA (src/video/vid_ega.c and src/video/vid_ega_render.c, GPL-2.0-or-later), which
// test/ega-86box.test.ts compiles at test time with 86Box's own sources and headers at the check's revision, fetched
// then and never stored in this repository, to compare machines/ega with it. This file is UGM's own work (MIT OR
// Apache-2.0): it defines the few parts of 86Box's framework that those files call, each doing only what this driver
// needs, and drives the card through its own entry points.
//
// The card is IBM's EGA with 256 KiB and the IBM Color Display (switches 1001b), with no option ROM. The driver reads
// commands from standard input, one per line, numbers in hexadecimal: "o P V" writes V to port P; "i P" reads port P;
// "w A H" writes the bytes of the hexadecimal string H to memory from address A (each byte one processor write);
// "r A" reads memory at address A (which loads the latches); "f" runs the card to the start of the next frame, then
// through it, and writes the frame's first 200 displayed lines, each a line of 640 hexadecimal digits: the number
// (0 to F) of each of the line's first 640 dots' colour among the Color Display's 16 colours, or "?" for any other.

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
#include <86box/vid_ati_eeprom.h>
#include <86box/vid_ega.h>

void ega_poll(void *priv);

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
void ati_eeprom_load(ati_eeprom_t *eeprom, char *fn, int type) { (void) eeprom; (void) fn; (void) type; }
void ati_eeprom_write(ati_eeprom_t *eeprom, int ena, int scl, int sda) { (void) eeprom; (void) ena; (void) scl; (void) sda; }
int ati_eeprom_read(ati_eeprom_t *eeprom) { (void) eeprom; return 0; }
void video_inform_monitor(int type, const video_timings_t *ptr, int monitor_index) { (void) type; (void) ptr; (void) monitor_index; }
void video_wait_for_buffer_monitor(int monitor_index) { (void) monitor_index; }
void video_blit_memtoscreen_monitor(int x, int y, int w, int h, int monitor_index) { (void) x; (void) y; (void) w; (void) h; (void) monitor_index; }
uint8_t video_force_resize_get_monitor(int monitor_index) { (void) monitor_index; return 0; }
void video_force_resize_set_monitor(uint8_t res, int monitor_index) { (void) res; (void) monitor_index; }
void set_screen_size(int x, int y) { (void) x; (void) y; }

// Tables that 86Box defines elsewhere (in its SVGA core) and the EGA's renderer reads, made here from what they mean.
// edatlookup[a][b]: from two pixels' bits of two planes (a of the lower plane, b of the higher; bit 1 the left
// pixel's), the left pixel's two bits in bits 4 and 5 and the right pixel's in bits 0 and 1. egaremap2bpp[x]: bits
// 0, 2, 4 and 6 of x in bits 0 to 3.
uint8_t edatlookup[4][4];
uint8_t egaremap2bpp[256];
static void tables(void) {
  for (int a = 0; a < 4; a++)
    for (int b = 0; b < 4; b++) edatlookup[a][b] = (uint8_t) (((a >> 1) & 1) << 4 | ((b >> 1) & 1) << 5 | (a & 1) | (b & 1) << 1);
  for (int x = 0; x < 256; x++) egaremap2bpp[x] = (uint8_t) ((x & 1) | ((x >> 1) & 2) | ((x >> 2) & 4) | ((x >> 3) & 8));
}

static const uint32_t COLOURS[16] = { 0x000000, 0x0000AA, 0x00AA00, 0x00AAAA, 0xAA0000, 0xAA00AA, 0xAA5500, 0xAAAAAA,
                                      0x555555, 0x5555FF, 0x55FF55, 0x55FFFF, 0xFF5555, 0xFF55FF, 0xFFFF55, 0xFFFFFF };

static int hex(int c) { return c <= '9' ? c - '0' : (c | 0x20) - 'a' + 10; }

int main(void) {
  tables();
  static bitmap_t bitmap;
  static uint32_t dots[2112 * 2048];
  for (int y = 0; y < 2112; y++) bitmap.line[y] = dots + (size_t) y * 2048;
  monitors[0].target_buffer = &bitmap;
  monitors[0].mon_overscan_x = 16;
  monitors[0].mon_overscan_y = 28;
  ega_t *ega = calloc(1, sizeof(ega_t));
  ega_set_type(ega, EGA_IBM);
  ega_init(ega, 0x09, 0);
  static char line[1 << 20];
  static char out[200][641];
  while (fgets(line, sizeof line, stdin)) {
    unsigned a, v;
    int n;
    if (line[0] == 'o' && sscanf(line + 1, "%x %x", &a, &v) == 2) {
      ega_out((uint16_t) a, (uint8_t) v, ega);
    } else if (line[0] == 'i' && sscanf(line + 1, "%x", &a) == 1) {
      (void) ega_in((uint16_t) a, ega);
    } else if (line[0] == 'r' && sscanf(line + 1, "%x", &a) == 1) {
      (void) ega_read(a, ega);
    } else if (line[0] == 'w' && sscanf(line + 1, "%x %n", &a, &n) == 1) {
      for (char *h = line + 1 + n; h[0] && h[1] && h[0] != '\n'; h += 2, a++) ega_write(a, (uint8_t) (hex(h[0]) << 4 | hex(h[1])), ega);
    } else if (line[0] == 'f') {
      // Runs to the start of the next frame (the line counter returns to 0 when the vertical total is reached), then
      // takes each displayed line as the card draws it. 86Box shows each line of a 200-line mode (vres) twice; the
      // first of the two is taken.
      int started = 0, rows = 0;
      for (long k = 0; k < 10000000 && rows < 200; k++) {
        int before = ega->displine, vc = ega->vc, drawing = ega->linepos == 0 && ega->dispon;
        ega_poll(ega);
        if (!started) { started = ega->vc == 0 && vc != 0; continue; }
        if (!drawing) continue;
        for (int x = 0; x < 640; x++) {
          uint32_t c = bitmap.line[(before + ega->y_add) * (ega->vres + 1)][x + (overscan_x >> 1)] & 0xFFFFFF;
          int k16 = 0;
          while (k16 < 16 && COLOURS[k16] != c) k16++;
          out[rows][x] = k16 < 16 ? "0123456789ABCDEF"[k16] : '?';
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
