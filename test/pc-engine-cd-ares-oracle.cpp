// The CD-ROM unit of ares's PC Engine (https://github.com/ares-emulator/ares, ISC), with an Arcade Card Pro, for the runs of
// checks/pc-engine-cd-ares.ts. test/pc-engine-cd-ares.test.ts fetches ares's sources at the check's revision (never stored
// here), compiles them with this file, and runs it. This file is UGM's own work (MIT OR Apache-2.0).
//
// Its argument is the disc's cue sheet. It reads a run's steps from standard input, one a line, and writes what they give,
// as UnitAlone in the check does. The unit runs alone, one cycle of its clock at a time.
//
// ares adds up how loud a fading sound is in floating point, whose error a millionth of a sample more hides.

#include <ares/ares.hpp>
#define private public
#include <pce/pce.hpp>
#undef private
#include <ares/resource/resource.hpp>
// ares's own parts that its sources compile together with its front end.
#include <ares/debug/debug.cpp>
#include <nall/gdb/server.cpp>
#include <ares/node/node.cpp>
#include <nall/vfs/cdrom.hpp>
#include <sstream>
using namespace ares;
namespace PCE = ares::PCEngine;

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

struct Host : ares::Platform {
  std::shared_ptr<vfs::directory> systemPak, gamePak, discPak;
  auto pak(Node::Object node) -> std::shared_ptr<vfs::directory> override {
    if(node->name() == "PC Engine CD Disc") return discPak;
    if(node->name().endsWith(" Card")) return gamePak;
    return systemPak;
  }
};

// (Its clock is set back each time, so that it never waits for the processor.)
static void cycles(int n) {
  while(n-- > 0) {
    PCE::pcd.setClock(0);
    PCE::pcd.main();
  }
}
static int access(int bank, int address, int value) {
  int v = 0;
  if(value < 0) v = PCE::cpu.read(bank, address);
  else PCE::cpu.write(bank, address, value);
  cycles(1);
  return v;
}
static int get(int a) { return access(0xff, 0x1800 + a, -1); }
static void put(int a, int v) { access(0xff, 0x1800 + a, v); }
static bool until(int a, int mask, int value) {
  for(int k = 0; k < 376200; k++) {
    if((get(a) & mask) == value) return true;
    cycles(49);
  }
  printf("never\n");
  return false;
}
static s16 faded(int v, double by) { return (s16)(v * by + (v < 0 ? -1e-6 : 1e-6)); }
static void show(s16 v) { printf("%02x%02x", v & 0xff, v >> 8 & 0xff); }

int main(int argc, char** argv) {
  Host host;
  ares::platform = &host;
  host.systemPak = std::make_shared<vfs::directory>();
  host.gamePak = std::make_shared<vfs::directory>();
  host.discPak = std::make_shared<vfs::directory>();
  host.gamePak->setAttribute("board", string{"Arcade Card Pro"});
  std::vector<u8> blank(2 * 1024 * 1024);
  host.gamePak->append("program.rom", std::span<const u8>(blank.data(), 256 * 1024));
  host.gamePak->append("work.ram", std::span<const u8>(blank.data(), 192 * 1024));
  host.gamePak->append("dynamic.ram", std::span<const u8>(blank.data(), blank.size()));
  auto image = vfs::cdrom::open(argv[1]);
  if(!image) { fprintf(stderr, "ares did not read the disc\n"); return 1; }
  host.discPak->append("cd.rom", image);
  PCE::option("Pixel Accuracy", "true");
  Node::System root;
  if(!PCE::load(root, "[NEC] PC Engine (NTSC-J)")) { fprintf(stderr, "ares did not load its console\n"); return 1; }
  if(auto port = root->find<Node::Port>("Cartridge Slot")) { port->allocate(); port->connect(); }
  PCE::pcd.tray->allocate();
  PCE::pcd.tray->connect();
  root->power(false);
  PCE::cpu.setClock(~0ull >> 1);
  cycles(10);

  auto& cd = PCE::pcd;
  static char line[4096];
  while(fgets(line, sizeof line, stdin)) {
    std::istringstream in(line);
    char kind;
    in >> kind;
    std::vector<int> n;
    for(int v; in >> v;) n.push_back(v);
    if(kind == 'w') put(n[0], n[1]);
    if(kind == 'r') printf("%02x\n", get(n[0]));
    if(kind == 'W') access(n[0], n[1], n[2]);
    if(kind == 'R') printf("%02x\n", access(n[0], n[1], -1));
    if(kind == 'c') cycles(n[0]);
    if(kind == 'u') until(n[0], n[1], n[2]);
    if(kind == 'd') {
      std::string got;
      for(int i = 0; i < n[0] && until(0, 0xf8, 0xc8); i++) {
        char hex[3];
        snprintf(hex, 3, "%02x", get(8));
        got += hex;
      }
      printf("%s\n", got.c_str());
    }
    if(kind == 'x' || kind == 'e') {
      if(kind == 'x') put(0, 0x81);
      for(size_t i = 0; i < (kind == 'x' ? n.size() : 2); i++) {
        if(!until(0, 0x40, 0x40)) break;
        if(kind == 'x') put(1, n[i]);
        else {
          int bus = get(0);
          printf("%02x\n", bus);
          printf("%02x\n", get(1));
        }
        int held = get(2);
        put(2, held | 0x80);
        cycles(9);
        put(2, held & 0x7f);
        cycles(9);
      }
      if(kind == 'e') until(0, 0x80, 0);
    }
    if(kind == 's' || kind == 'v') {
      auto& clock = kind == 's' ? cd.clock.cdda : cd.clock.adpcm;
      while(clock != 100) cycles(1);
      for(int count = 0; count < n[0];) {
        do cycles(1); while(clock != 0);
        if(kind == 's') {
          s16 l = faded(cd.cdda.sample.left, cd.fader.cdda()), r = faded(cd.cdda.sample.right, cd.fader.cdda());
          if(!count && !l && !r) continue;
          show(l);
          show(r);
        } else show(cd.adpcm.io.playing ? faded((s32)cd.adpcm.msm5205.sample() * 16, cd.fader.adpcm()) : 0);
        count++;
      }
      while(clock != 100) cycles(1);
      printf("\n");
    }
  }
  fflush(stdout);
  _exit(0); // ares's threads have no other end here
}
