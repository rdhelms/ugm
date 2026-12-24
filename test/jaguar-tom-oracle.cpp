// MAME's Jaguar blitter and object processor (src/mame/atari/jagblit.ipp and jagobj.ipp, BSD-3-Clause) alone, for the
// cases of checks/jaguar-tom-mame.ts. test/jaguar-tom-mame.test.ts compiles them at test time with MAME's own sources at
// the check's revision, fetched then and never stored in this repository, and with test/mame-frame/ in place of MAME's
// framework. This file is UGM's own work (MIT OR Apache-2.0); it declares the parts of MAME's jaguar_state that the two
// are written in.
//
// Argument: a file of 32-bit words, the low byte first: for each unit, 1 for lists of objects, the words of the memory
// that it starts with (16384 of the RAM, 16384 of the cartridge) and the number of cases; for each case its words as
// checks/jaguar-tom-mame.ts gives them. It writes what that file's Runner gives.

#include "emu.h"
#include <algorithm>
#include <cstring>

#define BYTE_XOR_BE(a) ((a) ^ 1)
#define BYTE4_XOR_BE(a) ((a) ^ 3)
#define LOGMASKED(...)
#define logerror(...)
#define osd_printf_debug(...)
#define ENABLE_BORDERS 0
namespace util { inline s32 sext(u32 v, int bits) { return s32(v << (32 - bits)) >> (32 - bits); } }

std::vector<u32> ram(524288 + 65536), rom(1572864 + 65536);

// The registers' places in Tom, divided by 2.
enum { OB_HH = 0x08, OB_HL, OB_LH, OB_LL, OLP_L = 0x10, OLP_H, OBF = 0x13, BG = 0x2c };

struct Bus {
  static u32 word(offs_t a) { a &= 0xffffff; return a < 0x400000 ? ram[a >> 2 & 0x7ffff] : a >= 0x800000 && a < 0xe00000 ? rom[(a - 0x800000) >> 2] : 0; }
  static void put(offs_t a, u32 v, u32 bits) { a &= 0xffffff; if (a < 0x400000) { u32 &w = ram[a >> 2 & 0x7ffff]; w = (w & ~bits) | (v & bits); } }
  u8 read_byte(offs_t a) const { return word(a) >> (~a & 3) * 8; }
  u16 read_word(offs_t a) const { return word(a) >> (~a & 2) * 8; }
  u32 read_dword(offs_t a) const { return word(a); }
  void write_byte(offs_t a, u8 v) const { put(a, v * 0x01010101u, 0xffu << (~a & 3) * 8); }
  void write_word(offs_t a, u16 v) const { put(a, v * 0x00010001u, 0xffffu << (~a & 2) * 8); }
  void write_dword(offs_t a, u32 v) const { put(a, v, 0xffffffff); }
};
struct Gpu {
  bool asked = false;
  Bus &space(int) const { static Bus b; return b; }
  void set_input_line(int, int) { asked = true; }
};

class jaguar_state {
public:
  Gpu gpu, *m_gpu = &gpu;
  bool cpu_asked = false;
  u32 m_blitter_regs[40]{}, m_gpu_clut[128]{};
  u16 m_gpu_regs[128]{};
  u8 m_blend_y[65536]{}, m_blend_cc[65536]{};
  u8 *memory_base(u32 a) {
    a &= 0xffffff;
    return a < 0x400000 ? reinterpret_cast<u8 *>(&ram[a >> 2 & 0x7ffff]) : a >= 0x800000 && a < 0xe00000 ? reinterpret_cast<u8 *>(&rom[(a - 0x800000) >> 2]) : nullptr;
  }
  void trigger_host_cpu_irq(int) { cpu_asked = true; }
  void generic_blitter(u32, u32, u32);

  void jagobj_init();
  u32 *process_bitmap(u16 *, u32 *, int);
  u32 *process_scaled_bitmap(u16 *, u32 *, int);
  u32 *process_branch(u32 *, int);
  void process_object_list(int, u16 *);
  using indexed = void (jaguar_state::*)(u16 *, s32, s32, u32 *, s32, u16 *);
  using direct = void (jaguar_state::*)(u16 *, s32, s32, u32 *, s32);
  static const indexed bitmap4[8], bitmap8[8];
  static const direct bitmap16[8], bitmap32[8];
  void bitmap_4_draw(u16 *, s32, s32, u32 *, s32, u8, s32, u16 *);
  void bitmap_8_draw(u16 *, s32, s32, u32 *, s32, u8, s32, u16 *);
  void bitmap_16_draw(u16 *, s32, s32, u32 *, s32, u8, s32);
  void bitmap_32_draw(u16 *, s32, s32, u32 *, s32, u8, s32);
#define EIGHT(f) f(0) f(1) f(2) f(3) f(4) f(5) f(6) f(7)
#define DRAWS(n) void bitmap_4_##n(u16 *, s32, s32, u32 *, s32, u16 *); void bitmap_8_##n(u16 *, s32, s32, u32 *, s32, u16 *); \
  void bitmap_16_##n(u16 *, s32, s32, u32 *, s32); void bitmap_32_##n(u16 *, s32, s32, u32 *, s32);
  EIGHT(DRAWS)
};

#include "atari/jagblit.h"
#define FUNCNAME generic_blitter
#define COMMAND command
#define A1FIXED a1flags
#define A2FIXED a2flags
#include "atari/jagblit.ipp"
#define INCLUDE_OBJECT_PROCESSOR
#include "atari/jagobj.ipp"

int main(int argc, char **argv) {
  std::vector<u32> file, out;
  FILE *f = argc == 2 ? fopen(argv[1], "rb") : nullptr;
  if (!f) return 1;
  for (u32 w; fread(&w, 4, 1, f) == 1;) file.push_back(w);
  fclose(f);
  size_t at = 0;
  auto next = [&] { return file[at++]; };
  static jaguar_state state;
  state.jagobj_init();
  while (at < file.size()) {
    const bool objects = next();
    std::fill(ram.begin(), ram.end(), 0);
    std::fill(rom.begin(), rom.end(), 0);
    for (int i = 0; i < 16384; i++) ram[i] = next();
    for (int i = 0; i < 16384; i++) rom[i] = next();
    for (u32 cases = next(); cases--;) {
      if (!objects) {
        for (int i = 0; i < 39; i++) state.m_blitter_regs[i] = next();
        const u32 told = next(); // whether the pointers are compared
        state.generic_blitter(state.m_blitter_regs[B_CMD], state.m_blitter_regs[A1_FLAGS], state.m_blitter_regs[A2_FLAGS]);
        for (int r : {A1_PIXEL, A1_FPIXEL, A2_PIXEL}) out.push_back(told ? state.m_blitter_regs[r] : 0);
        continue;
      }
      const u32 list = next(), line = next(), lines = next(), set = next();
      for (u32 &w : state.m_gpu_clut) w = next();
      for (u32 n = next(); n--;) { const u32 a = next(); ram[a >> 2] = next(); }
      state.m_gpu_regs[OLP_L] = list;
      state.m_gpu_regs[OLP_H] = list >> 16;
      state.m_gpu_regs[BG] = set >> 16;
      state.m_gpu_regs[OBF] = set & 1;
      for (u32 i = 0; i < lines; i++) {
        static u16 scanline[760];
        state.cpu_asked = state.gpu.asked = false;
        state.process_object_list(line + i * 2, scanline);
        for (int x = 0; x < 720; x += 2) out.push_back(u32(scanline[x]) << 16 | scanline[x + 1]);
        out.push_back(state.cpu_asked | state.gpu.asked << 1);
        const u16 *ob = &state.m_gpu_regs[OB_HH];
        for (int k : {0, 2}) out.push_back(state.gpu.asked ? u32(ob[k]) << 16 | ob[k + 1] : 0);
      }
    }
    out.insert(out.end(), ram.begin(), ram.begin() + 32768);
  }
  return fwrite(out.data(), 4, out.size(), stdout) == out.size() ? 0 : 1;
}
