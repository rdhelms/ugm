// The SH-2 of ares (https://github.com/ares-emulator/ares, ISC) alone, for the cases of checks/sh2-ares.ts.
// test/sh2-ares.test.ts fetches ares's sources at the check's revision (never stored here), compiles them with this
// file, and runs it.
//
// Argument: a file of 32-bit numbers. First the number of cases, and for each its registers in the check's order (23),
// whether the cache is on, and its two or three instructions, the count of them first; then the number of programs, and
// for each its registers and the words of its RAM. For each case it writes the registers when the processor comes to a
// SLEEP, the number of its writes, and for each the address, the size (0, 1 or 2) and the data; for each program the
// registers, the RAM, and the cache as the check has it.

#include <ares/ares.hpp>
#include <component/processor/sh2/sh2.hpp>
#include <ares/debug/debug.cpp>
#include <nall/gdb/server.cpp>
#include <ares/node/node.cpp>
#include <map>
using namespace ares;

namespace ares {
Platform* platform = nullptr;
atomic<bool> _runAhead = false;
const string Name = "ares";
const string Version = "0";
const string Copyright = "ares team";
const string License = "ISC";
const string LicenseURI = "https://opensource.org/licenses/ISC";
const string Website = "ares-emu.net";
const string WebsiteURI = "https://ares-emu.net/";
const u32 SerializerSignature = 0x31545342;
}

static constexpr u32 RAM = 65536;
static std::vector<u32> out;

static auto wordAt(u32 address) -> u32 {
  u32 a = address & 0x1ffffffc;
  u32 x = (a ^ 0x5bd1e995) * 0x9e3779b1;
  x = (x ^ x >> 15) * 0x85ebca6b;
  x = x ^ x >> 13;
  u32 area = a >> 24;
  return area == 1 ? 0x001b001b : area == 2 ? 0x21000000 | x & 0xfffffe : x;
}

struct Processor : SH2 {
  bool whole = false;
  std::vector<u32> ram;
  std::map<u32, u32> changed;
  std::vector<u32> writes;
  u16 opcode = 0;
  u32 at = 0;
  bool slot = false;
  u32 number = 0;

  auto instructionPrologue(u16 instruction) -> void override {
    opcode = instruction;
    at = regs.PC - 4;
    slot = inDelaySlot();
  }
  auto step(u32) -> void override {}
  auto word(u32 a) -> u32 {
    a &= ~3;
    if(whole) return ram[a >> 2 & RAM - 1];
    auto it = changed.find(a);
    return it == changed.end() ? wordAt(a) : it->second;
  }
  auto put(u32 a, u32 bits, u32 data) -> void {
    a &= ~3;
    u32 v = word(a) & ~bits | data & bits;
    if(whole) ram[a >> 2 & RAM - 1] = v; else changed[a] = v;
  }
  auto busReadByte(u32 a) -> u32 override { return word(a) >> (~a & 3) * 8 & 0xff; }
  auto busReadWord(u32 a) -> u32 override { return word(a) >> (~a & 2) * 8 & 0xffff; }
  auto busReadLong(u32 a) -> u32 override { return word(a); }
  auto busWriteByte(u32 a, u32 d) -> void override {
    u32 down = (~a & 3) * 8;
    put(a, 0xff << down, d << down);
    for(u32 v : {a, 0u, d & 0xff}) writes.push_back(v);
  }
  auto busWriteWord(u32 a, u32 d) -> void override {
    u32 down = (~a & 2) * 8;
    put(a, 0xffff << down, d << down);
    for(u32 v : {a, 1u, d & 0xffff}) writes.push_back(v);
  }
  auto busWriteLong(u32 a, u32 d) -> void override {
    put(a, ~0, d);
    for(u32 v : {a, 2u, d}) writes.push_back(v);
  }

  auto start(const u32* r, bool enable) -> void {
    power(false);
    exceptions = 0;
    for(u32 k = 0; k < 16; k++) regs.R[k] = r[k];
    regs.PC = r[16] + 4;
    regs.PR = r[17];
    regs.GBR = r[18];
    regs.VBR = r[19];
    regs.MACH = r[20];
    regs.MACL = r[21];
    regs.SR = r[22];
    cache.enable = enable;
    for(u32& tag : cache.tags) tag |= Cache::Invalid;
    for(u8& lru : cache.lrus) lru = 0;
  }
  // Runs to a SLEEP, and puts out the registers.
  auto run() -> void {
    number++;
    for(u32 count = 0;; count++) {
      if(count == 1 << 20) { fprintf(stderr, "no SLEEP in case %u, now at %08x, %04x\n", number, regs.PC - 4, opcode); exit(1); }
      opcode = 0;
      instruction();
      dmac.run();
      if(opcode == 0x001b && !slot) {
        for(u32 k = 0; k < 16; k++) out.push_back(regs.R[k]);
        for(u32 v : {at, regs.PR, regs.GBR, regs.VBR, regs.MACH, regs.MACL, u32(regs.SR)}) out.push_back(v);
        return;
      }
    }
  }
};

int main(int argc, char** argv) {
  if(argc != 2) { fprintf(stderr, "usage: file\n"); return 2; }
  // ares writes a line for each illegal instruction; the results go past it.
  FILE* results = fdopen(dup(1), "wb");
  freopen("/dev/null", "w", stdout);
  std::vector<u32> in;
  FILE* f = fopen(argv[1], "rb");
  if(!f) { fprintf(stderr, "cannot read %s\n", argv[1]); return 1; }
  for(u32 v; fread(&v, 4, 1, f) == 1;) in.push_back(v);
  fclose(f);
  const u32* p = in.data();
  static Processor* sh = new Processor;
  for(u32 n = *p++; n; n--) {
    sh->changed.clear();
    sh->writes.clear();
    sh->start(p, p[23]);
    p += 24;
    for(u32 count = *p++, k = 0; k < count; k++) {
      u32 a = (sh->regs.PC - 4 & 0x1fffffff) + k * 2, down = (~a & 2) * 8;
      sh->put(a, 0xffff << down, *p++ << down);
    }
    sh->run();
    out.push_back(sh->writes.size() / 3);
    out.insert(out.end(), sh->writes.begin(), sh->writes.end());
  }
  sh->whole = true;
  for(u32 n = *p++; n; n--) {
    sh->start(p, 0);
    p += 23;
    sh->ram.assign(p, p + RAM);
    p += RAM;
    sh->run();
    out.insert(out.end(), sh->ram.begin(), sh->ram.end());
    for(u8 lru : sh->cache.lrus) out.push_back(lru);
    for(u32 tag : sh->cache.tags) out.push_back(tag >> 19 ? ~0u : tag);
    for(u32 k = 0; k < 256; k++) for(u32 v : sh->cache.lines[k].longs) out.push_back(sh->cache.tags[k] >> 19 ? 0 : bswap32(v));
  }
  fwrite(out.data(), 4, out.size(), results);
  fflush(results);
  _exit(0);
}
