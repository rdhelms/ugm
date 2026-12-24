// A driver for the MC6847 of floooh/chips (zlib), which test/mc6847.test.ts compiles at test time with floooh/chips' own files
// at the check's revision, fetched then and never stored in this repository, to compare machines/mc6847 with it. This
// file is UGM's own work (MIT OR Apache-2.0).
//
// oracle FILE: FILE holds 8 KiB of memory, a byte that is 1 when bits 7 and 6 of each byte read drive AS and INV, and the mode pins for
// each of the frame's 262 lines from the upper border's first (the bits of machines/mc6847/bench.ugm's `mode`). It writes the picture that the
// description takes, 320 x 243, a byte for each pixel's colour, by the numbers of the description's colours.

#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#define CHIPS_IMPL
#include "chips_common.h"
#include "mc6847.h"

static uint8_t file[8192 + 1 + MC6847_ALL_LINES], picture[MC6847_FRAMEBUFFER_SIZE_BYTES];

static uint64_t fetch(uint64_t pins, void* user) {
    (void)user;
    const uint8_t byte = file[MC6847_GET_ADDR(pins) & 0x1FFF];
    MC6847_SET_DATA(pins, (uint64_t)byte);
    if (file[8192]) {
        pins &= ~(MC6847_AS | MC6847_INV);
        if (byte & 0x80) pins |= MC6847_AS;
        if (byte & 0x40) pins |= MC6847_INV;
    }
    return pins;
}

static uint64_t pins_of(uint8_t mode) {
    static const uint64_t PINS[8] = { MC6847_CSS, MC6847_GM0, MC6847_GM1, MC6847_GM2, MC6847_AG, MC6847_INTEXT, MC6847_AS, MC6847_INV };
    uint64_t pins = 0;
    for (int k = 0; k < 8; k++) if (mode & (1 << k)) pins |= PINS[k];
    return pins;
}

int main(int argc, char** argv) {
    static const uint8_t COLORS[MC6847_HWCOLOR_NUM] = { 0, 1, 2, 3, 4, 5, 6, 7, 0, 9, 11, 10, 8 };
    FILE* f = argc == 2 ? fopen(argv[1], "rb") : 0;
    if (!f || fread(file, 1, sizeof file, f) != sizeof file) return 1;
    fclose(f);
    mc6847_t vdg;
    mc6847_init(&vdg, &(mc6847_desc_t){ .tick_hz = 1000000, .framebuffer = { picture, sizeof picture }, .fetch_cb = fetch });
    for (int lines = 0; lines < 2 * MC6847_ALL_LINES; ) {
        const int line = vdg.l_count;
        // The line that begins when this one ends, counted from the upper border's first.
        mc6847_tick(&vdg, pins_of(file[8193 + (line + 1 + MC6847_ALL_LINES - MC6847_VBLANK_LINES) % MC6847_ALL_LINES]));
        if (vdg.l_count != line) lines++;
    }
    for (int y = 0; y < MC6847_DISPLAY_HEIGHT; y++)
        for (int x = 0; x < MC6847_DISPLAY_WIDTH; x++) putchar(COLORS[picture[y * MC6847_FRAMEBUFFER_WIDTH + x]]);
    return 0;
}
