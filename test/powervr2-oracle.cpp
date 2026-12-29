// Draws one scene of checks/powervr2-refsw.ts with the reference renderer of Reicast (test/powervr2-refsw.test.ts
// compiles both). Arguments: a file with the 8 MiB of video memory and the registers, and the file for the picture, 128 by
// 128 dots of 0xAARRGGBB.

#include <cstdio>
#include <cstring>

#include "Renderer_if.h"
#include "pvr_mem.h"
#include "pvr_regs.h"

settings_t settings;
Renderer* rend_refsw(u8* vram);

static u8 vram[VRAM_SIZE];
static u32 picture[128][128];

void tile_done(int left, int top, const u8* colours) {
  for (int y = 0; y < 32; y++) memcpy(&picture[top + y][left], colours + y * 128, 128);
}
void os_DebugBreak() { exit(1); }

int main(int argc, char** argv) {
  FILE* f = fopen(argv[1], "rb");
  if (argc != 3 || !f || fread(vram, 1, VRAM_SIZE, f) != VRAM_SIZE || fread(pvr_regs, 1, 0x2000, f) != 0x2000) return 1;
  fclose(f);
  Renderer* renderer = rend_refsw(vram);
  renderer->Init();
  renderer->RenderPVR();
  f = fopen(argv[2], "wb");
  fwrite(picture, 1, sizeof picture, f);
  fclose(f);
  return 0;
}
