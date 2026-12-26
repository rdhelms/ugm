// The signal processor of ares's Nintendo 64 (https://github.com/ares-emulator/ares, ISC) with its memories, for the
// cases of checks/rsp-ares.ts. test/rsp-ares.test.ts fetches ares's sources at the check's revision (never stored here),
// compiles them with this file, and runs it.
//
// Argument: a file of 64-bit numbers: the number of cases, and for each its fields in the check's order (Case), the
// words to put in the memories each as address * 2^32 + word with their count before them. For each case it writes the
// results in the check's order.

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

static constexpr u32 WORDS = 4096;
static std::vector<u64> out;
static u32 fills[8][1024 + WORDS];

static auto wordAt(u32 i, u32 fill) -> u32 {
  u32 x = (i * 8 + fill ^ 0x5bd1e995) * 0x9e3779b1;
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
  auto& rsp = N64::rsp;
  auto& command = N64::rdp.command;
  auto& ram = N64::rdram.ram;
  N64::mi.load(root);
  N64::ri.load(root);
  N64::rdram.load(root);
  N64::cpu.load(root);
  N64::rdp.load(root);
  rsp.load(root);
  ram.allocate(WORDS * 4);
  N64::rdram.hidden.data = new u8[WORDS * 2]();
  N64::mi.power(false);
  N64::cpu.power(false);
  rsp.power(false);
  N64::rdram.mapIdentity = 1;
  for(u32 f = 0; f < 8; f++) for(u32 i = 0; i < 1024 + WORDS; i++) fills[f][i] = wordAt(i, f);

  const u64* p = in.data();
  for(u32 cases = *p++; cases; cases--) {
    rsp.imem.fill();
    rsp.pipeline = {};
    rsp.dma = {};
    N64::rdp.power(false);
    N64::mi.lower(N64::MI::IRQ::SP);
    auto& vpu = rsp.vpu;
    u32 steps = *p++, fill = *p++;
    for(u32 i = 0; i < 1024; i++) rsp.dmem.write<N64::Word>(i * 4, fills[fill][i]);
    for(u32 i = 0; i < WORDS; i++) *(u32*)&ram.data[i * 4] = fills[fill][1024 + i];
    memset(N64::rdram.hidden.data, 0, WORDS * 2);
    rsp.ipu.pc = *p++;
    rsp.branch.setPc(rsp.ipu.pc);
    for(auto& r : rsp.ipu.r) r.u32 = *p++;
    for(auto& r : vpu.r) r.u128.hi = *p++, r.u128.lo = *p++;
    for(auto* r : {&vpu.acch, &vpu.accm, &vpu.accl}) r->u128.hi = *p++, r->u128.lo = *p++;
    u32 vco = *p++, vcc = *p++, vce = *p++;
    for(u32 n = 0; n < 8; n++) {
      vpu.vcol.set(n, vco >> n & 1), vpu.vcoh.set(n, vco >> 8 + n & 1);
      vpu.vccl.set(n, vcc >> n & 1), vpu.vcch.set(n, vcc >> 8 + n & 1);
      vpu.vce.set(n, vce >> n & 1);
    }
    vpu.divin = *p++, vpu.divout = *p++, vpu.divdp = *p++;
    rsp.status.halted = 0, rsp.status.broken = 0, rsp.status.singleStep = 0;
    rsp.status.interruptOnBreak = *p++;
    for(u32 n = 0, signals = *p++; n < 8; n++) rsp.status.signal[n] = signals >> n & 1;
    rsp.status.semaphore = *p++;
    u32 chip = *p++;
    rsp.dma.pending.pbusAddress = chip & 0xfff;
    rsp.dma.pending.pbusRegion = chip >> 12;
    rsp.dma.pending.dramAddress = *p++;
    rsp.dma.pending.length = *p++;
    rsp.dma.pending.count = *p++;
    rsp.dma.pending.skip = *p++;
    for(u32 count = *p++; count; count--, p++) {
      u32 address = *p >> 32, word = *p;
      if(address >> 16) *(u32*)&ram.data[address & 0xffff] = word;
      else if(address >> 12) rsp.imem.write<N64::Word>(address & 0xfff, word);
      else rsp.dmem.write<N64::Word>(address, word);
    }
    command.ready = 1;
    rsp.Thread::clock = 0;
    N64::rdp.Thread::clock = 0;
    u64 clocks = 0;
    for(u32 k = 0; k < steps && !rsp.status.halted; k++) {
      rsp.Thread::clock = 0;
      rsp.instruction();
      s64 taken = rsp.Thread::clock;
      rsp.dmaStep(taken);
      clocks += taken / 3;
    }
    while(rsp.dma.busy.any()) rsp.dmaStep(3);
    for(auto& r : rsp.ipu.r) out.push_back(r.u32);
    out.push_back(rsp.ipu.pc & 0xffc);  // JR and JALR leave in ares the two bits that the chip has not
    for(auto& r : vpu.r) out.push_back(r.u128.hi), out.push_back(r.u128.lo);
    for(auto* r : {&vpu.acch, &vpu.accm, &vpu.accl}) out.push_back(r->u128.hi), out.push_back(r->u128.lo);
    vco = vcc = vce = 0;
    for(u32 n = 0; n < 8; n++) {
      vco |= vpu.vcol.get(n) << n | vpu.vcoh.get(n) << 8 + n;
      vcc |= vpu.vccl.get(n) << n | vpu.vcch.get(n) << 8 + n;
      vce |= vpu.vce.get(n) << n;
    }
    for(u64 v : {vco, vcc, vce, u32(u16(vpu.divin)), u32(u16(vpu.divout)), u32(vpu.divdp)}) out.push_back(v);
    out.push_back(clocks);
    for(u32 n : {0, 4, 8, 16}) out.push_back(rsp.ioRead(n, rsp));
    out.push_back(rsp.status.semaphore);
    out.push_back(N64::mi.irq.sp.line);
    out.push_back(u64(command.start) << 32 | N64::rdp.readWord(12, rsp));
    Digest data, code, memory;
    for(u32 i = 0; i < 1024; i++) data.put(rsp.dmem.read<N64::Word>(i * 4)), code.put(rsp.imem.read<N64::Word>(i * 4));
    for(u32 i = 0; i < WORDS; i++) {
      memory.put(*(u32*)&ram.data[i * 4]);
      if(u32 nibble = N64::rdram.hidden.nibble(i * 4)) memory.put(nibble << 24 | i);
    }
    for(u64 v : {data.value(), code.value(), memory.value()}) out.push_back(v);
  }
  fwrite(out.data(), 8, out.size(), results);
  fflush(results);
  _exit(0);
}
