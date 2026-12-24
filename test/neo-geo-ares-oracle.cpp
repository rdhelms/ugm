// The whole Neo Geo of ares (https://github.com/ares-emulator/ares, ISC), built headless, for the runs of
// checks/neo-geo-ares.ts. test/neo-geo-ares.test.ts fetches ares's sources at the check's revision (never stored here),
// compiles them with this file and with the cartridge in test/neo-geo-ares-oracle/, and runs it.
//
// Arguments: the console (AES or MVS), the start-up ROM, the cartridge's .neo file, the file of the 131072 colours (each red,
// green, blue: that of each word of the palettes, and then those in shadow), the number of frames, what the
// two players hold (bits as machines/neo-geo has them on the AES), and what is held on the cabinet (coin 1, coin 2,
// service, test).
//
// It writes the picture of the last frame, lines 16 to 239 of ares's 256; then of the RAM, the video memory, the
// palettes, the Z80's RAM and the backup RAM what the check compares.

#include <ng/ng.hpp>
#include <ares/resource/resource.hpp>
// ares's own parts that its sources compile together with its front end.
#include <ares/debug/debug.cpp>
#include <nall/gdb/server.cpp>
#include <ares/node/node.cpp>
using namespace ares;
namespace NG = ares::NeoGeo;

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
namespace ares::NeoGeo {
CartridgeSlot cartridgeSlot;
Cartridge& cartridge = cartridgeSlot.cartridge;
}

static const char* BUTTONS[10] = {"Up", "Down", "Left", "Right", "A", "B", "C", "D", "Start", "Select"};
static const char* CABINET[4] = {"Player 1 Coin", "Player 2 Coin", "Service", "Test"};

struct Host : ares::Platform {
  std::shared_ptr<vfs::directory> systemPak, otherPak;
  Node::System root;
  Node::Peripheral players[2];
  u32 held[2] = {0, 0};
  u32 cabinet = 0;
  std::vector<u32> picture;
  std::atomic<u32> pictures = 0;

  auto pak(Node::Object node) -> std::shared_ptr<vfs::directory> override {
    return node == root ? systemPak : otherPak;
  }
  auto video(Node::Video::Screen screen, const u32*, u32, u32, u32) -> void override {
    auto pixels = screen->pixels(1);
    picture.assign(pixels.begin(), pixels.end());
    pictures++;
  }
  auto input(Node::Input::Input node) -> void override {
    auto button = node->cast<Node::Input::Button>();
    if(!button) return;
    for(u32 k = 0; k < 4; k++) if(button->name() == CABINET[k]) button->setValue(cabinet >> k & 1);
    for(u32 p = 0; p < 2; p++) {
      if(Node::parent(node) != players[p]) continue;
      for(u32 k = 0; k < 10; k++) if(button->name() == BUTTONS[k]) button->setValue(held[p] >> k & 1);
    }
  }
};

static auto contents(const char* name) -> std::vector<u8> {
  std::vector<u8> out;
  FILE* f = fopen(name, "rb");
  if(!f) { fprintf(stderr, "cannot read %s\n", name); exit(1); }
  for(int c = fgetc(f); c != EOF; c = fgetc(f)) out.push_back(c);
  fclose(f);
  return out;
}

int main(int argc, char** argv) {
  if(argc != 9) { fprintf(stderr, "usage: console bios cartridge colours frames player1 player2 cabinet\n"); return 2; }
  bool mvs = string{argv[1]} == "MVS";
  Host host;
  ares::platform = &host;
  auto bios = contents(argv[2]);
  for(u32 k = 0; k + 1 < bios.size(); k += 2) std::swap(bios[k], bios[k + 1]); // ares takes the high byte of a word first
  auto neo = contents(argv[3]);
  auto colours = contents(argv[4]);
  u32 frames = atoi(argv[5]);
  host.held[0] = atoi(argv[6]);
  host.held[1] = atoi(argv[7]);
  host.cabinet = atoi(argv[8]);
  auto& cartridge = NG::cartridge;
  u32 at = 4096, header = 4;
  for(auto part : {&cartridge.program, &cartridge.fixed, &cartridge.sound, &cartridge.sampleA, &cartridge.sampleB, &cartridge.sprites}) {
    u32 size = neo[header] | neo[header + 1] << 8 | neo[header + 2] << 16 | neo[header + 3] << 24;
    header += 4;
    part->assign(neo.begin() + at, neo.begin() + at + size);
    at += size;
  }
  host.systemPak = std::make_shared<vfs::directory>();
  host.otherPak = std::make_shared<vfs::directory>();
  host.systemPak->append("bios.rom", std::span<const u8>(bios.data(), bios.size()));

  if(!NG::load(host.root, mvs ? "[SNK] Neo Geo MVS" : "[SNK] Neo Geo AES")) { fprintf(stderr, "ares did not load its console\n"); return 1; }
  const char* ports[2] = {"Controller Port 1", "Controller Port 2"};
  for(u32 p = 0; p < 2; p++) {
    if(auto port = host.root->find<Node::Port>(ports[p])) { host.players[p] = port->allocate("Arcade Stick"); port->connect(); }
  }
  host.root->power(false);
  // ares fills the memories with 1s, machines/neo-geo with 0s.
  for(auto memory : {&NG::system.wram, &NG::system.sram, &NG::lspc.vram, &NG::lspc.pram}) {
    for(u32 a = 0; a < memory->size(); a++) memory->write(a, 0);
  }
  for(u32 a = 0; a < NG::apu.ram.size(); a++) NG::apu.ram.write(a, 0);
  for(u32 frame = 0; frame < frames; frame++) host.root->run();
  while(host.pictures < frames) usleep(1000);

  std::vector<u8> out;
  auto half = [&](u32 v) { out.push_back(v); out.push_back(v >> 8); };
  for(u32 y = 16; y < 240; y++) {
    for(u32 x = 0; x < 320; x++) {
      u32 colour = host.picture[y * 320 + x];
      for(u32 k = 0; k < 3; k++) out.push_back(colours[3 * colour + k]);
    }
  }
  for(u32 a = 0; a < 0x7800; a++) half(NG::system.wram[a]);
  for(u32 a = 0; a < 0x8600; a++) half(NG::lspc.vram[a]);
  for(u32 a = 0; a < 0x2000; a++) half(NG::lspc.pram[a ^ 0x1000]); // ares keeps the two banks in the opposite order
  for(u32 a = 0; a < 0x700; a++) out.push_back(NG::apu.ram[a]);
  if(mvs) for(u32 a = 0; a < 0x8000; a++) half(NG::system.sram[a]);
  fwrite(out.data(), 1, out.size(), stdout);
  fflush(stdout);
  _exit(0); // ares's threads have no other end here
}
