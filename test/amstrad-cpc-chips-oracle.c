// A driver for the Amstrad CPC 6128 of floooh/chips (zlib), which test/amstrad-cpc-chips.test.ts compiles at test time with
// floooh/chips' own files at the check's revision, fetched then and never stored in this repository, to compare
// machines/amstrad-cpc with it. This file is UGM's own work (MIT OR Apache-2.0).
//
// oracle FIRMWARE DISK_ROM SAMPLES LEAD SAMPLE [ROW BIT]...: powers a CPC 6128 with an HD6845S on with the ROMs in the files
// FIRMWARE (the lower ROM, then BASIC's) and DISK_ROM, and runs LEAD - SAMPLE T-states, and then SAMPLES times SAMPLE
// T-states, with the keys given held in every second of them. After each it writes the FNV-1a hashes of the picture
// (red, green and blue of each pixel of the 768 x 272) and of the 128 KiB of RAM (checks/amstrad-cpc-chips.ts, saw).

#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define CHIPS_IMPL
#include "chips_common.h"
#include "z80.h"
#include "ay38910.h"
#include "i8255.h"
#include "mc6845.h"
#include "am40010.h"
#include "upd765.h"
#include "mem.h"
#include "kbd.h"
#include "clk.h"
#include "fdd.h"
#include "fdd_cpc.h"
#include "cpc.h"

static cpc_t cpc;
static uint8_t firmware[0x8000], disk_rom[0x4000];
static uint8_t held[16];

static uint8_t keys(int port, void* user) {
    (void)user;
    if (port != AY38910_PORT_A) return 0xFF;
    for (int row = 0; row < 16; row++) if (cpc.kbd.active_columns == 1 << row) return (uint8_t)~held[row];
    return 0xFF;
}

static void load(const char* name, uint8_t* to, size_t size) {
    FILE* f = fopen(name, "rb");
    if (!f || fread(to, 1, size, f) != size) exit(1);
    fclose(f);
}

static uint32_t fnv(uint32_t h, uint32_t x) { return (h ^ x) * 0x01000193u; }

int main(int argc, char** argv) {
    load(argv[1], firmware, sizeof firmware);
    load(argv[2], disk_rom, sizeof disk_rom);
    const int samples = atoi(argv[3]), lead = atoi(argv[4]), length = atoi(argv[5]);
    cpc_desc_t desc = { .type = CPC_TYPE_6128 };
    desc.roms.cpc6128.os = (chips_range_t){ firmware, 0x4000 };
    desc.roms.cpc6128.basic = (chips_range_t){ firmware + 0x4000, 0x4000 };
    desc.roms.cpc6128.amsdos = (chips_range_t){ disk_rom, 0x4000 };
    cpc_init(&cpc, &desc);
    mc6845_init(&cpc.crtc, MC6845_TYPE_UM6845);
    cpc.psg.in_cb = keys;
    uint64_t pins = cpc.pins;
    for (int i = 0; i < lead - length; i++) pins = _cpc_tick(&cpc, pins);
    for (int k = 0; k < samples; k++) {
        memset(held, 0, sizeof held);
        if (k % 2) for (int i = 6; i + 1 < argc; i += 2) held[atoi(argv[i])] |= (uint8_t)(1 << atoi(argv[i + 1]));
        for (int i = 0; i < length; i++) pins = _cpc_tick(&cpc, pins);
        uint32_t a = 0x811c9dc5u, b = a;
        for (int y = 0; y < AM40010_DISPLAY_HEIGHT; y++) {
            for (int x = 0; x < AM40010_DISPLAY_WIDTH; x++) {
                const uint32_t c = cpc.ga.hw_colors[cpc.fb[y * AM40010_FRAMEBUFFER_WIDTH + x]];
                a = fnv(fnv(fnv(a, c & 0xFF), (c >> 8) & 0xFF), (c >> 16) & 0xFF);
            }
        }
        for (size_t i = 0; i < 0x20000; i++) b = fnv(b, ((uint8_t*)cpc.ram)[i]);
        printf("%08x %08x\n", a, b);
    }
    return 0;
}
