// The whole PC Engine of ares (https://github.com/ares-emulator/ares, ISC), built headless, for the runs of
// checks/pc-engine-ares.ts. test/pc-engine-ares.test.ts fetches ares's sources at the check's revision (never stored
// here), compiles them with this file, and runs it.
//
// Arguments: the HuCard's ROM, ares's name for its board, the number of frames, and the pad's buttons (bits as
// machines/pc-engine has them); and for the console with the CD-ROM unit, for checks/pc-engine-cd-ares.ts, the disc's cue
// sheet and the frame from which on the buttons are held; or for the SuperGrafx, for checks/supergrafx-ares.ts, its name.
//
// The console is ares's TurboGrafx 16 with its accurate picture chips, its sprite table set to 0 after power-on (ares
// fills it with random values), as machines/pc-engine starts it. It runs `frames` frames (to the end of the last
// line), then writes: the picture as ares's screen thread is given it, cycles 56 to 1159 of lines 20 to 259, each
// pixel's red, green and blue as machines/huc6260 shows them; the RAM, the video memory, the sprite table, the
// colours, the sound generator's registers, and the card's RAM; with the CD-ROM unit, not the last but the first 32 KiB of the unit's
// RAM, the battery's RAM and the first 8 KiB of the sampled sound's memory, and 0s in place of the stack, which
// tells only where in a wait the last interrupt came; with the SuperGrafx, not the card's RAM but the second display
// controller's video memory and sprite table.

#include <ares/ares.hpp>
#define private public // the driver reads the sound generator's registers
#include <pce/pce.hpp>
#undef private
#include <ares/resource/resource.hpp>
// ares's own parts that its sources compile together with its front end.
#include <ares/debug/debug.cpp>
#include <nall/gdb/server.cpp>
#include <ares/node/node.cpp>
#include <nall/vfs/cdrom.hpp>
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

static const char* BUTTONS[8] = {"I", "II", "Select", "Run", "Up", "Right", "Down", "Left"};

struct Host : ares::Platform {
  std::shared_ptr<vfs::directory> systemPak, gamePak, discPak;
  Node::System root;
  u32 pad = 0;
  std::vector<u32> picture;
  std::atomic<u32> pictures = 0;

  auto pak(Node::Object node) -> std::shared_ptr<vfs::directory> override {
    if(node == root) return systemPak;
    if(node->name() == "PC Engine CD Disc") return discPak;
    return gamePak;
  }
  auto video(Node::Video::Screen screen, const u32*, u32, u32, u32) -> void override {
    auto pixels = screen->pixels(1);
    picture.assign(pixels.begin(), pixels.end());
    pictures++;
  }
  auto input(Node::Input::Input node) -> void override {
    if(auto button = node->cast<Node::Input::Button>()) {
      for(u32 k = 0; k < 8; k++) if(button->name() == BUTTONS[k]) button->setValue(pad >> k & 1);
    }
  }
};

int main(int argc, char** argv) {
  bool cd = argc == 7, second = argc == 6 && string{argv[5]} == "SuperGrafx";
  if(argc != 5 && !cd && !second) { fprintf(stderr, "usage: rom board frames buttons [sheet from | SuperGrafx]\n"); return 2; }
  Host host;
  ares::platform = &host;
  std::vector<u8> rom;
  FILE* file = fopen(argv[1], "rb");
  if(!file) { fprintf(stderr, "cannot read %s\n", argv[1]); return 1; }
  for(int c = fgetc(file); c != EOF; c = fgetc(file)) rom.push_back(c);
  fclose(file);
  u32 frames = atoi(argv[3]);
  u32 pad = atoi(argv[4]), from = cd ? atoi(argv[6]) : 0;
  host.systemPak = std::make_shared<vfs::directory>();
  host.gamePak = std::make_shared<vfs::directory>();
  host.gamePak->setAttribute("title", string{"UGM"});
  host.gamePak->setAttribute("region", string{"NTSC-U"});
  host.gamePak->setAttribute("board", string{argv[2]});
  host.gamePak->append("program.rom", std::span<const u8>(rom.data(), rom.size()));
  std::vector<u8> blank(32768);
  host.gamePak->append("save.ram", std::span<const u8>(blank.data(), blank.size()));

  std::vector<u8> memory(2 * 1024 * 1024);
  if(cd) {
    host.gamePak->append("work.ram", std::span<const u8>(memory.data(), 192 * 1024));
    host.gamePak->append("dynamic.ram", std::span<const u8>(memory.data(), memory.size()));
    host.discPak = std::make_shared<vfs::directory>();
    auto image = vfs::cdrom::open(argv[5]);
    if(!image) { fprintf(stderr, "ares did not read the disc\n"); return 1; }
    host.discPak->append("cd.rom", image);
  }

  PCE::option("Pixel Accuracy", "true");
  if(!PCE::load(host.root, cd ? "[NEC] PC Engine (NTSC-J)" : second ? "[NEC] SuperGrafx (NTSC-J)" : "[NEC] TurboGrafx 16 (NTSC-U)")) { fprintf(stderr, "ares did not load its console\n"); return 1; }
  if(auto port = host.root->find<Node::Port>("Cartridge Slot")) { port->allocate(); port->connect(); }
  if(auto port = host.root->find<Node::Port>("Controller Port")) { port->allocate("Gamepad"); port->connect(); }
  if(cd) { PCE::pcd.tray->allocate(); PCE::pcd.tray->connect(); }
  host.root->power(false);
  for(auto& word : PCE::vdpImpl.vdc0.satb.memory) word = 0;
  if(second) for(auto& word : PCE::vdpImpl.vdc1.satb.memory) word = 0;
  for(u32 frame = 0; frame < frames; frame++) {
    host.pad = frame >= from ? pad : 0;
    host.root->run();
  }
  while(host.pictures < frames) usleep(1000);

  std::vector<u8> out;
  auto half = [&](u32 v) { out.push_back(v); out.push_back(v >> 8); };
  auto spread = [](u32 c) -> u32 { return c << 5 | c << 2 | c >> 1; };
  for(u32 y = 20; y < 260; y++) {
    for(u32 x = 56; x < 1160; x++) {
      u32 color = host.picture[y * 1365 + x];
      u32 g = spread(color >> 6 & 7), r = spread(color >> 3 & 7), b = spread(color & 7);
      if(color >> 9 & 1) r = g = b = (r * 77 + g * 150 + b * 29) >> 8;
      for(u32 v : {r, g, b}) out.push_back(v);
    }
  }
  for(u32 a = 0; a < (second ? 32768 : 8192); a++) out.push_back(cd && a >> 8 == 1 ? 0 : (u32)PCE::cpu.ram.read(a));
  for(auto word : PCE::vdpImpl.vdc0.vram.memory) half(word);
  for(auto word : PCE::vdpImpl.vdc0.satb.memory) half(word);
  for(auto color : PCE::vdpImpl.vce.cram.memory) half(color);
  for(auto& c : PCE::psg.channel) half(c.io.waveFrequency);
  for(auto& c : PCE::psg.channel) out.push_back(c.io.enable << 7 | c.io.direct << 6 | c.io.volume);
  for(auto& c : PCE::psg.channel) out.push_back(c.io.volumeLeft << 4 | c.io.volumeRight);
  for(auto& c : PCE::psg.channel) for(auto sample : c.io.waveBuffer) out.push_back(sample);
  if(cd) {
    for(u32 a = 0; a < 32768; a++) out.push_back(PCE::pcd.wram.read(a));
    for(u32 a = 0; a < 2048; a++) out.push_back(PCE::pcd.bram.read(a));
    for(u32 a = 0; a < 8192; a++) out.push_back(PCE::pcd.adpcm.memory.read(a));
  } else if(second) {
    for(auto word : PCE::vdpImpl.vdc1.vram.memory) half(word);
    for(auto word : PCE::vdpImpl.vdc1.satb.memory) half(word);
  } else {
    host.root->save();
    auto ram = host.gamePak->read("save.ram");
    for(u32 a = 0; a < 32768; a++) out.push_back(ram->read());
  }
  fwrite(out.data(), 1, out.size(), stdout);
  fflush(stdout);
  _exit(0); // ares's threads have no other end here
}
