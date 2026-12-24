// The V30MZ of ares (https://github.com/ares-emulator/ares, ISC) alone, for the cases of checks/v30mz-ares.ts.
// test/v30mz-ares.test.ts fetches ares's sources at the check's revision (never stored here), compiles them with this
// file, and runs it.
//
// Arguments: a file and the number of clocks. The file holds the memory's 1 MiB, then for each case, as 16-bit numbers
// with the low byte first: the registers in the check's order (14), the interrupt requests, the number of line 0's
// vector, the length of its code, and the code, a byte in each. Ports, widths and clocks are those of
// machines/v30mz/bench.ugm. For each case it writes every byte moved up to that clock: the clock, the kind, the address
// (three bytes, the low one first) and the value, then two bytes FFh.

#include <ares/ares.hpp>
#include <component/processor/v30mz/v30mz.hpp>
#include <ares/debug/debug.cpp>
#include <nall/gdb/server.cpp>
#include <ares/node/node.cpp>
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

static std::vector<u8> written;
struct Done {};

struct Processor : V30MZ {
  u32 clock = 0, last = 0;
  u8 requests = 0, base = 0;
  std::vector<u8> memory;

  auto moved(u32 kind, u32 address, u8 value) -> void {
    for(u32 byte : {clock, kind, address & 255, address >> 8 & 255, address >> 16, u32(value)}) written.push_back(byte);
  }
  auto step(u32 clocks) -> void override {
    clock += clocks;
    if(clock > last) throw Done{};
  }
  auto width(n20 address) -> u32 override { return address & 0x20000 ? Byte : Word; }
  auto speed(n20 address) -> n32 override { return address & 0x40000 ? 2 : 1; }
  auto ioWidth(n16 port) -> u32 override { return port & 0x40 ? Byte : Word; }
  auto ioSpeed(n16 port) -> n32 override { return port & 0x80 ? 2 : 1; }
  auto read(n20 address) -> n8 override { moved(0, address, memory[address]); return memory[address]; }
  auto write(n20 address, n8 data) -> void override { moved(1, address, data); memory[address] = data; }
  auto in(n16 port) -> n8 override { u8 data = u8(port) ^ 0x5a; moved(2, port, data); return data; }
  auto out(n16 port, n8 data) -> void override { moved(3, port, data); }
};

int main(int argc, char** argv) {
  if(argc != 3) { fprintf(stderr, "usage: file clocks\n"); return 2; }
  std::vector<u8> file;
  FILE* f = fopen(argv[1], "rb");
  if(!f) { fprintf(stderr, "cannot read %s\n", argv[1]); return 1; }
  for(int c = fgetc(f); c != EOF; c = fgetc(f)) file.push_back(c);
  fclose(f);
  std::vector<u8> image(file.begin(), file.begin() + (1 << 20));
  for(u32 at = 1 << 20; at < file.size();) {
    auto word = [&]() -> u32 { at += 2; return file[at - 2] | file[at - 1] << 8; };
    Processor p;
    p.last = atoi(argv[2]);
    p.memory = image;
    p.power();
    for(u32 k = 0; k < 8; k++) *p.RW[k] = word();
    for(u32 k = 0; k < 4; k++) *p.RS[k] = word();
    p.PC = word();
    p.PSW = word();
    p.requests = word();
    p.base = word();
    u32 length = word();
    for(u32 k = 0; k < length; k++) p.memory[p.PS * 16 + u16(p.PC + k)] = word();
    p.PF.flush();
    p.PFP = p.PC;
    p.PFW = 0;
    try {
      while(true) {
        if(p.state.poll) for(int line = 7; line >= 0; line--) {
          if(p.requests >> line & 1) { p.interrupt((p.base & ~7) | line); break; }
        }
        p.instruction();
      }
    } catch(Done) {}
    written.push_back(0xff);
    written.push_back(0xff);
  }
  fwrite(written.data(), 1, written.size(), stdout);
  fflush(stdout);
  _exit(0);
}
