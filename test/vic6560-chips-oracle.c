// A driver for the 6561 of floooh/chips (zlib), which test/vic6560.test.ts compiles at test time with floooh/chips' own files
// at the check's revision, fetched then and never stored in this repository, to compare machines/vic6560 with it. This
// file is UGM's own work (MIT OR Apache-2.0).
//
// oracle FILE CYCLES: FILE holds 16 KiB of memory, 1 KiB of colour memory, and then writes of 6 bytes each: the cycle
// from power-on at whose end the register takes the value (4 bytes, the lowest first), the register, the value. It runs CYCLES cycles and writes
// the picture that the description takes, 232 x 272, a byte for each pixel's colour (checks/vic6560-chips.ts).

#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define CHIPS_IMPL
#include "chips_common.h"
#include "m6561.h"

enum { LATER = 3 };  // floooh/chips' cycle 0 of a line is the description's cycle 3

static uint8_t file[1 << 20], picture[M6561_FRAMEBUFFER_SIZE_BYTES];
static m6561_t vic;

static uint16_t fetch(uint16_t addr, void* user) {
    (void)user;
    addr &= 0x3FFF;
    return (uint16_t)(file[addr] | (file[0x4000 + (addr & 0x3FF)] << 8));
}

int main(int argc, char** argv) {
    FILE* f = fopen(argv[1], "rb");
    if (argc != 3 || !f) return 1;
    const size_t size = fread(file, 1, sizeof file, f);
    fclose(f);
    m6561_init(&vic, &(m6561_desc_t){
        .framebuffer = { picture, sizeof picture }, .screen = { 0, 0, 232, 272 }, .fetch_cb = fetch, .tick_hz = 1108404, .sound_hz = 44100, .sound_magnitude = 1.0f,
    });
    vic.debug_vis = true;  // the whole of each line and frame, from floooh/chips' cycle 0 and line 0
    size_t next = 0x4400;
    const long cycles = atol(argv[2]);
    for (long t = 0; t < cycles - LATER; t++) {
        // Every write that has taken effect before the description's cycle t + LATER; the last one goes with this cycle.
        for (; next < size; next += 6) {
            const long at = file[next] | (file[next + 1] << 8) | (file[next + 2] << 16) | ((long)file[next + 3] << 24);
            if (at >= t + LATER) break;
            const uint8_t reg = file[next + 4];
            vic.regs[reg] = file[next + 5];
            _m6561_regs_dirty(&vic);
            vic.border.top = (uint16_t)(vic.regs[1] * 2);
            vic.border.bottom = (uint16_t)(vic.border.top + ((vic.regs[3] >> 1) & 0x3F) * vic.rs.row_height);
        }
        m6561_tick(&vic, 0);
    }
    for (int y = 0; y < 272; y++) fwrite(picture + (28 + y) * M6561_FRAMEBUFFER_WIDTH + (10 - LATER) * 4, 1, 232, stdout);
    return 0;
}
