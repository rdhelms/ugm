// A driver of this project's for TIC-80's own core (test/tic80-original.ts): it runs a cartridge, and writes what is in memory and in
// the picture after each frame.
//
// Arguments: the cartridge's file, and a file with, for each frame, 32-bit numbers: the gamepads, the mouse, the keys, how
// many times the program asks for the time, and what it is told each time, in 7,864,320ths of a second.

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "blip_buf.h"
#include "core/core.h"
#include "ext/gif.h"
#include "ext/png.h"
#include "studio/project.h"
#include "tools.h"

static u32 frame[4], times[65536], asked;
static int begins;   // the game begins, and the core asks when that is
static u64 counter(void* data) {
  if (begins) return begins = 0;
  return asked < frame[3] ? times[asked++] : times[frame[3] ? frame[3] - 1 : 0];
}
static u64 freq(void* data) { return 7864320; }
static void say(const char* text) { fprintf(stderr, "%s\n", text ? text : "nil"); }
static void trace(const char* text, u8 color) {}
// Where TIC-80 goes back to its studio, UGM's begins the game anew.
static int left;
static void leave(void) { left = 1; }

// The numbers that `random` gives, and the time of day.
static u64 seed;
int ugm_rand(void) {
  seed = 6364136223846793005ULL * seed + 1;
  return seed >> 33;
}
void ugm_srand(unsigned s) { seed = s - 1; }
time_t time(time_t* to) { return 1000000000; }

// What is not compared here: the samples of sound, and cartridges that are compressed or in pictures.
static blip_buffer_t* blip;
blip_buffer_t* blip_new(int n) { return blip; }
void blip_delete(blip_buffer_t* b) {}
void blip_set_rates(blip_buffer_t* b, double c, double s) {}
void blip_add_delta(blip_buffer_t* b, unsigned t, int d) {}
void blip_end_frame(blip_buffer_t* b, unsigned t) {}
int blip_read_samples(blip_buffer_t* b, short out[], int n, int stereo) { return 0; }
png_buffer png_create(s32 size) { return (png_buffer){0}; }
png_buffer png_decode(png_buffer cover) { return (png_buffer){0}; }
gif_image* gif_read_data(const void* data, s32 size) { return 0; }
void gif_close(gif_image* image) {}
u32 tic_tool_unzip(void* to, s32 n, const void* from, s32 size) { return 0; }

int main(int argc, char** argv) {
  static char file[1 << 21];
  FILE* f = fopen(argv[1], "rb");
  s32 size = fread(file, 1, sizeof file - 1, f);
  fclose(f);
  f = fopen(argv[2], "rb");
  tic80* tic = tic80_create(44100, TIC80_PIXEL_COLOR_RGBA8888);
  tic->callback.trace = trace;
  tic->callback.error = say;
  tic->callback.exit = leave;
  tic_core* core = (tic_core*)tic;
  if (file[3]) {
    tic_project_load("program.lua", file, size, &core->memory.cart);
    tic_api_reset(&core->memory);
  } else {
    tic80_load(tic, file, size);
  }
  while (fread(frame, 4, 4, f) == 4) {
    if (fread(times, 4, frame[3], f) != frame[3]) return 1;
    if (left) {
      u32 keys = core->state.keyboard.now.data, pads = core->state.gamepads.now.data;
      memset(&core->memory.ram->vram, 0, sizeof(tic_vram));
      tic_api_reset(&core->memory);
      core->state.keyboard.previous.data = keys;
      core->state.gamepads.previous.data = pads;
      left = 0;
    }
    asked = 0;
    begins = !core->state.initialized;
    tic80_input input;
    input.gamepads.data = frame[0];
    memcpy(&input.mouse, &frame[1], 4);
    if (core->memory.ram->input.mouse.relative) {   // and the mouse does not move
      input.mouse.relative = 1;
      input.mouse.x = input.mouse.y = 0;
    }
    input.keyboard.data = frame[2];
    memset(&core->memory.ram->mapping, 0, sizeof core->memory.ram->mapping);
    memcpy(&core->memory.ram->mapping, "\x3A\x3B\x3C\x3D\x1A\x18\x01\x13", 8);
    tic80_tick(tic, input, counter, freq);
    fwrite(core->memory.ram, 1, sizeof(tic_ram), stdout);
    fwrite(&core->state.vbank.mem, 1, sizeof(tic_vram), stdout);
    fwrite(tic->screen, 4, 256 * 144, stdout);
    fputc(core->state.vbank.id, stdout);
  }
  return 0;
}
