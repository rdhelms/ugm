// The TLCS-900/H of ares (https://github.com/ares-emulator/ares, ISC) alone, for the cases of checks/tlcs900h-ares.ts.
// test/tlcs900h-ares.test.ts fetches ares's sources at the check's revision (never stored here), compiles them with this
// file, and runs it.
//
// Arguments: a file and the number of states. The file holds the memory's 64 KiB, then the cases, as 32-bit numbers with
// the low byte first, in the order of the check's Case. The memory, the bus controller and the taking of interrupts are
// written here as the headers of machines/tlcs900h/bench.ugm and tlcs900h.ugm say; the instructions, their time, the
// queue, the sequence of an interrupt and the DMA's transfers are ares's. For each case it writes every transfer up to
// that state: the state, the kind (1 a write, 2 two bytes), the address (three bytes, the low one first) and the value
// (two), then a byte FFh.

#include <ares/ares.hpp>
#include <component/processor/tlcs900h/tlcs900h.hpp>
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

struct Processor : TLCS900H {
  u32 clock = 0, last = 0;
  u32 places[5], starts[4], masks[4], everywhere;
  u32 asks = 0, levels[25], dmaStarts[4];
  std::vector<u8> memory;

  auto step(u32 clocks) -> void override {
    clock += clocks;
    if(clock > last * 2) throw Done{};
  }
  auto chosen(u32 address, u32 n) -> bool {
    return (places[n] & 8) && !((address ^ starts[n] << 16) & ~masks[n] & 0xffffff);
  }
  auto place(u32 address) -> u32 {
    if(address < 0x100) return 7;
    if(address >= 0xff0000 || (address >= 0x4000 && address < 0xc000)) return 3;
    if(chosen(address, 0)) return places[0];
    if(chosen(address, 1)) return places[1];
    if((places[2] & 8) && (everywhere || chosen(address, 2))) return places[2];
    if(chosen(address, 3)) return places[3];
    return places[4];
  }
  auto clocks(u32 address) -> u32 {
    static const u32 table[4] = {4, 6, 4, 2};
    return table[place(address) & 3];
  }
  auto width(n24 address) -> u32 override { return place(address) & 4 ? Byte : Word; }
  auto speed(u32 size, n24 address) -> n32 override { return clocks(address) * (size == Word && width(address) == Word && address & 1 ? 2 : 1); }
  auto transfers(u32 size, u32 address, u32 data, bool writes) -> u32 {
    u32 value = 0;
    for(u32 at = 0; at < size;) {
      u32 to = address + at & 0xffffff;
      bool two = size - at >= 2 && !(to & 1) && width(to) == Word;
      step(clocks(to));
      u32 low = to & 0xffff, high = low + 1 & 0xffff;
      if(writes) {
        memory[low] = data >> at * 8;
        if(two) memory[high] = data >> at * 8 + 8;
      }
      u32 moved = memory[low] | (two ? memory[high] << 8 : 0);
      value |= moved << at * 8;
      for(u32 byte : {clock / 2 - 1, u32(writes + two * 2), to & 255, to >> 8 & 255, to >> 16, moved & 255, moved >> 8}) written.push_back(byte);
      at += two ? 2 : 1;
    }
    return value;
  }
  auto read(u32 size, n24 address) -> n32 override { return transfers(size, address, 0, false); }
  auto write(u32 size, n24 address, n32 data) -> void override { transfers(size, address, data, true); }

  auto channel(u32 vector) -> int {
    for(u32 k = 0; k < 4; k++) if(dmaStarts[k] == vector) return k;
    return -1;
  }
  // Takes the interrupt that is next, if there is one.
  auto take() -> bool {
    u32 level = 0, next = 0;
    for(u32 n = 0; n < 25; n++) {
      if(!(asks >> n & 1)) continue;
      u32 own = levels[n] == 7 ? 0 : levels[n];
      if(IFF != 7 && n < 21 && channel(0x20 + n * 4) >= 0) own = 6;
      if(n < 2) own = 7;
      if(n == 1) own = 7;
      if(own > level) level = own, next = n;
    }
    if(!level || level < IFF) return false;
    asks &= ~(1 << next);
    u32 vector = 0x20 + next * 4;
    int by = channel(vector);
    if(by >= 0) {
      if(dma(by)) dmaStarts[by] = 0, asks |= 1 << 21 + by;
    } else {
      interrupt(vector);
      IFF = level == 7 ? 7 : level + 1;
    }
    return true;
  }
};

int main(int argc, char** argv) {
  if(argc != 3) { fprintf(stderr, "usage: file states\n"); return 2; }
  // ares prints a line for every undefined opcode.
  FILE* out = fdopen(dup(1), "wb");
  if(!out || !freopen("/dev/null", "w", stdout)) return 1;
  std::vector<u8> file;
  FILE* f = fopen(argv[1], "rb");
  if(!f) { fprintf(stderr, "cannot read %s\n", argv[1]); return 1; }
  for(int c = fgetc(f); c != EOF; c = fgetc(f)) file.push_back(c);
  fclose(f);
  std::vector<u8> image(file.begin(), file.begin() + (1 << 16));
  for(u32 at = 1 << 16; at < file.size();) {
    auto number = [&]() -> u32 { at += 4; return file[at - 4] | file[at - 3] << 8 | file[at - 2] << 16 | file[at - 1] << 24; };
    Processor p;
    p.power();
    p.last = atoi(argv[2]);
    p.memory = image;
    for(u32 bank = 0; bank < 4; bank++) {
      p.r.xwa[bank].l.l0 = number();
      p.r.xbc[bank].l.l0 = number();
      p.r.xde[bank].l.l0 = number();
      p.r.xhl[bank].l.l0 = number();
    }
    p.r.xix.l.l0 = number();
    p.r.xiy.l.l0 = number();
    p.r.xiz.l.l0 = number();
    p.r.xsp.l.l0 = number();
    for(auto& v : p.r.dmam) v.l.l0 = number();
    for(auto& v : p.r.dmas) v.l.l0 = number();
    for(auto& v : p.r.dmad) v.l.l0 = number();
    p.store(TLCS900H::StatusRegister{}, number());
    p.store(TLCS900H::FlagRegister{1}, number());
    p.r.intnest.l.l0 = number();
    for(auto& v : p.places) v = number();
    for(auto& v : p.starts) v = number();
    for(auto& v : p.masks) v = number();
    p.everywhere = number();
    p.asks = number();
    for(auto& v : p.levels) v = number();
    for(auto& v : p.dmaStarts) v = number();
    u32 pc = number();
    p.r.pc.l.l0 = pc;
    u32 length = number();
    for(u32 k = 0; k < length; k++) p.memory[pc + k & 0xffff] = number();
    try {
      while(true) {
        if(p.take()) p.HALT = 0;
        else if(p.HALT) p.step(16);
        else p.instruction();
      }
    } catch(Done) {}
    written.push_back(0xff);
  }
  fwrite(written.data(), 1, written.size(), out);
  fflush(out);
  _exit(0);
}
