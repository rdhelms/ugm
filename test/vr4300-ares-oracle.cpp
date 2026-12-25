// The processor of ares's Nintendo 64 (https://github.com/ares-emulator/ares, ISC) with its memory, for the cases of
// checks/vr4300-ares.ts. test/vr4300-ares.test.ts fetches ares's sources at the check's revision (never stored here),
// compiles them with this file, and runs it.
//
// Argument: a file of 64-bit numbers. First the entries of the page table, 4 numbers each (their count before them):
// PageMask, EntryHi, EntryLo0, EntryLo1. Then the number of cases, and for each: the number of instructions to run,
// whether its clocks count, whether its RAM goes on from the last case, the processor's state in the check's order, and
// the words to put in RAM, each as address * 2^32 + word (their count before them). For each case it writes the state
// afterwards.

#include <ares/ares.hpp>
#define private public
#include <n64/n64.hpp>
#undef private
#include <ares/debug/debug.cpp>
#include <nall/gdb/server.cpp>
#include <ares/node/node.cpp>
using namespace ares;
namespace N64 = ares::Nintendo64;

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

struct Host : ares::Platform {};

static constexpr u32 WORDS = 65536;
static std::vector<u64> out;
static u32 pattern[WORDS];

static auto wordAt(u32 i) -> u32 {
  if(i < 0x400) return 0;
  u32 x = (i * 4 ^ 0x5bd1e995) * 0x9e3779b1;
  x = (x ^ x >> 15) * 0x85ebca6b;
  return x ^ x >> 13;
}
struct Digest {
  u32 a = 1, b = 2;
  auto put(u32 v) -> void {
    a = (a ^ v) * 0x01000193;
    b = (b ^ a >> 15) * 0x85ebca6b;
  }
  auto value() -> u64 { return u64(a) << 32 | b; }
};

int main(int argc, char** argv) {
  if(argc != 2) { fprintf(stderr, "usage: file\n"); return 2; }
  FILE* results = fdopen(dup(1), "wb");
  freopen("/dev/null", "w", stdout);
  std::vector<u64> in;
  FILE* file = fopen(argv[1], "rb");
  if(!file) { fprintf(stderr, "cannot read %s\n", argv[1]); return 1; }
  for(u64 v; fread(&v, 8, 1, file) == 1;) in.push_back(v);
  fclose(file);

  Host host;
  platform = &host;
  auto root = std::make_shared<Core::Object>("root");
  auto& cpu = N64::cpu;
  auto& ram = N64::rdram.ram;
  N64::mi.load(root);
  N64::ri.load(root);
  N64::rdram.load(root);
  N64::rsp.load(root);
  cpu.load(root);
  ram.allocate(WORDS * 4);
  N64::rdram.hidden.data = new u8[WORDS * 2]();
  N64::mi.power(false);
  cpu.power(false);
  N64::rdram.mapIdentity = 1;
  for(u32 i = 0; i < WORDS; i++) pattern[i] = wordAt(i);

  const u64* p = in.data();
  u32 entries = *p++;
  const u64* table = p;
  p += entries * 4;
  u32 number = 0;
  for(u32 cases = *p++; cases; cases--, number++) {
    u32 steps = *p++, timed = *p++, goesOn = *p++;
    if(!goesOn) {
      for(u32 i = 0; i < WORDS; i++) *(u32*)&ram.data[i * 4] = pattern[i];
      memset(N64::rdram.hidden.data, 0, WORDS * 2);
      for(u32 i = 0; i < 1024; i++) N64::rsp.dmem.write<N64::Word>(i * 4, pattern[i + 0x400]);
      cpu.icache.power(false);
      cpu.dcache.power(false);
    }
    for(auto& entry : cpu.tlb.entry) entry = {}, entry.synchronize();
    for(auto& entry : cpu.tlb.tlbCache.entry) entry = {};
    cpu.scc = {};
    cpu.scc.status.errorLevel = 0;
    cpu.context.setMode();
    for(u32 k = 0; k < entries; k++) {
      const u32 names[] = {5, 10, 2, 3};
      for(u32 j = 0; j < 4; j++) cpu.setControlRegister(names[j], table[k * 4 + j]);
      cpu.setControlRegister(0, k);
      cpu.TLBWI();
    }
    cpu.Thread::clock = 0;
    cpu.countClock = 0;
    cpu.ipu.r[0].u64 = 0;
    for(u32 k = 0; k < 32; k++) cpu.ipu.r[k].u64 = *p++;
    cpu.ipu.hi.u64 = *p++;
    cpu.ipu.lo.u64 = *p++;
    cpu.pipeline.setPc(*p++);
    cpu.pipeline.state = cpu.pipeline.nstate = 0;
    for(u32 k = 0; k < 32; k++) cpu.fpu.r[k].u64 = *p++;
    for(u32 name : {0, 2, 3, 4, 5, 6, 9, 10, 11, 12, 13, 14, 16, 17, 18, 19, 20, 26, 28, 30}) cpu.setControlRegister(name, *p++);
    cpu.scc.badVirtualAddress = 0;
    cpu.scc.llbit = *p++;
    u32 fcsr = *p++;
    cpu.setControlRegisterFPU(31, fcsr & ~0x3f000);
    cpu.scc.latch = *p++;
    cpu.cop2.latch = *p++;
    for(u32 count = *p++; count; count--, p++) ram.write<N64::Word>(*p >> 32, u32(*p), N64::RBusDevice::ARES_DEBUGGER);
    for(u32 k = 0; k < steps; k++) {
      cpu.instruction();
      cpu.flushCount();
    }
    size_t first = out.size();
    for(u32 k = 0; k < 32; k++) out.push_back(cpu.ipu.r[k].u64);
    out.push_back(cpu.ipu.hi.u64);
    out.push_back(cpu.ipu.lo.u64);
    out.push_back(cpu.ipu.pc);
    for(u32 k = 0; k < 32; k++) out.push_back(cpu.fpu.r[k].u64);
    for(u32 name : {0, 2, 3, 4, 5, 6, 8, 10, 11, 12, 13, 14, 16, 17, 18, 19, 20, 26, 28, 30, 31}) out.push_back(cpu.getControlRegister(name));
    out.push_back(cpu.scc.llbit);
    out.push_back(cpu.getControlRegisterFPU(31));
    out.push_back(cpu.cop2.latch);
    out.push_back(cpu.scc.sysadFrozen);
    out.push_back(timed ? cpu.Thread::clock / 2 : 0);
    Digest memory;
    for(u32 i = 0; i < WORDS; i++) {
      memory.put(*(u32*)&ram.data[i * 4]);
      if(u32 nibble = N64::rdram.hidden.nibble(i * 4)) memory.put(nibble << 24 | i);
    }
    for(u32 i = 0; i < 1024; i++) memory.put(N64::rsp.dmem.read<N64::Word>(i * 4));
    out.push_back(memory.value());
    Digest caches;
    for(auto& line : cpu.icache.lines) if(line.valid()) { caches.put(line.tagKey); for(u32 w : line.words) caches.put(w); }
    for(auto& line : cpu.dcache.lines) if(line.valid()) { caches.put(line.tagKey | (line.dirty ? 2 : 0)); for(u32 w : line.words) caches.put(w); }
    out.push_back(caches.value());
    Digest pages;
    for(auto& e : cpu.tlb.entry) {
      pages.put(e.pageMask);
      pages.put(u64(e.virtualAddress) >> 32 | u32(e.region) << 30);
      pages.put(u32(e.virtualAddress) | e.globals << 12 | e.addressSpaceID);
      for(u32 k : {0, 1}) pages.put(u32(e.physicalAddress[k] >> 12) << 6 | e.cacheAlgorithm[k] << 3 | e.dirty[k] << 2 | e.valid[k] << 1 | e.global[k]);
    }
    out.push_back(pages.value());
    // A processor that has stopped for good: ares goes on with its instruction, and the result is that alone.
    if(cpu.scc.sysadFrozen) for(size_t k = first; k < out.size(); k++) out[k] = k == first + 91;
  }
  fwrite(out.data(), 8, out.size(), results);
  fflush(results);
  _exit(0);
}
