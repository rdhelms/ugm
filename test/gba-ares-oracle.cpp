// The whole Game Boy Advance of ares (https://github.com/ares-emulator/ares, ISC), built headless, for the runs of
// checks/gba-ares.ts and checks/homebrew.ts. test/ares.ts fetches ares's sources at the check's revision (never stored here) and compiles them
// with this file; test/gba-ares.test.ts and test/homebrew.test.ts run it.
//
// Arguments: the BIOS (UGM's), the cartridge's program, the number of frames, the cartridge's backup memory (none, ram,
// flash64, flash128, eeprom512 or eeprom8k), and in a run of sound how many samples later UGM's sound is.
//
// The console has ares's accurate PPU, and a backup memory filled with 0xFF. It runs `frames` frames (to the start of
// line 160), then writes: the two work RAMs, video memory, the palette, the objects, the backup memory, the picture (15
// bits a pixel, as ares's screen thread is given it), and in a run of sound the 3,300 samples that the check compares.
//
// With `buttons=` and the name of a file in place of the fifth argument, it instead writes the picture of every frame.
// The file has the buttons held in each frame from its line 80 on (two bytes, as KEYINPUT's bits, 1 where held).

#include <gba/gba.hpp>
#include <ares/resource/resource.hpp>
// ares's own parts that its sources compile together with its front end.
#include <ares/debug/debug.cpp>
#include <nall/gdb/server.cpp>
#include <ares/node/node.cpp>
using namespace ares;
namespace GBA = ares::GameBoyAdvance;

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
  std::shared_ptr<vfs::directory> systemPak, gamePak;
  Node::System root;
  std::vector<u32> picture;
  std::atomic<u32> pictures = 0;
  std::vector<u8> all; // every picture, 15 bits a pixel
  u32 buttons = 0, before = 0; // the buttons held in this frame from line 80 on, and before that
  std::vector<s16> heard; // left and right, 262144 of each a second

  auto pak(Node::Object node) -> std::shared_ptr<vfs::directory> override {
    if(node->name() == "Game Boy Advance") return systemPak;
    if(node->name() == "Game Boy Advance Cartridge") return gamePak;
    return {};
  }
  auto video(Node::Video::Screen screen, const u32*, u32, u32, u32) -> void override {
    auto pixels = screen->pixels(1);
    picture.assign(pixels.begin(), pixels.end());
    for(u32 v : pixels) { all.push_back(v); all.push_back(v >> 8); }
    pictures++;
  }
  auto input(Node::Input::Input node) -> void override {
    static const string names[] = {"A", "B", "Select", "Start", "Right", "Left", "Up", "Down", "R", "L"};
    auto button = node->cast<Node::Input::Button>();
    if(!button) return;
    for(u32 k = 0; k < 10; k++) if(button->name() == names[k]) button->setValue((GBA::display.io.vcounter >= 80 ? buttons : before) >> k & 1);
  }
  auto audio(Node::Audio::Stream stream) -> void override {
    f64 sample[2];
    while(stream->pending()) {
      stream->read(sample);
      for(f64 v : sample) heard.push_back(lround(v * 32768));
    }
  }
};

static std::vector<u8> contents(const char* path) {
  std::vector<u8> bytes;
  FILE* file = fopen(path, "rb");
  if(!file) { fprintf(stderr, "cannot read %s\n", path); exit(1); }
  for(int c = fgetc(file); c != EOF; c = fgetc(file)) bytes.push_back(c);
  fclose(file);
  return bytes;
}

int main(int argc, char** argv) {
  Host host;
  ares::platform = &host;
  auto bios = contents(argv[1]);
  auto rom = contents(argv[2]);
  u32 frames = atoi(argv[3]);
  std::string kind = argv[4];
  u32 size = kind == "ram" ? 32768 : kind == "flash64" ? 65536 : kind == "flash128" ? 131072 : kind == "eeprom512" ? 512 : kind == "eeprom8k" ? 8192 : 0;

  host.systemPak = std::make_shared<vfs::directory>();
  host.systemPak->append("bios.rom", std::span<const u8>(bios.data(), bios.size()));
  host.gamePak = std::make_shared<vfs::directory>();
  host.gamePak->setAttribute("title", string{"UGM"});
  host.gamePak->append("program.rom", std::span<const u8>(rom.data(), rom.size()));
  std::vector<u8> blank(size, 0xff);
  string save = kind == "ram" ? "save.ram" : kind.substr(0, 5) == "flash" ? "save.flash" : "save.eeprom";
  if(size) host.gamePak->append(save, std::span<const u8>(blank.data(), blank.size()));
  if(save == "save.flash" && size) host.gamePak->read(save)->setAttribute("manufacturer", string{"Macronix"});

  GBA::option("Pixel Accuracy", "true");
  if(!GBA::load(host.root, "[Nintendo] Game Boy Advance")) { fprintf(stderr, "ares did not load its console\n"); return 1; }
  auto port = host.root->find<Node::Port>("Cartridge Slot");
  port->allocate();
  port->connect();
  // The sound as the mixer gives it: no filter, and as many samples as it makes.
  GBA::apu.stream->resetFilters();
  GBA::apu.stream->setResamplerFrequency(GBA::apu.stream->frequency());
  host.root->power(false);
  if(argc > 5 && string{argv[5]}.beginsWith("buttons=")) {
    auto held = contents(argv[5] + 8);
    // The picture of a run is the one before it (see below), and that of the first run is blank.
    for(u32 frame = 0; frame <= frames; frame++) {
      host.before = host.buttons;
      host.buttons = frame ? held[2 * frame - 2] | held[2 * frame - 1] << 8 : 0;
      host.root->run();
      while(host.pictures < frame) usleep(50);
      host.heard.clear();
    }
    while(host.pictures < frames + 1) usleep(50);
    fwrite(host.all.data() + 2 * 240 * 160, 1, 2 * 240 * 160 * frames, stdout);
    fflush(stdout);
    _exit(0);
  }
  for(u32 frame = 0; frame < frames; frame++) host.root->run();

  std::vector<u8> out;
  auto half = [&](u32 v) { out.push_back(v); out.push_back(v >> 8); };
  for(u32 a = 0; a < 262144; a++) out.push_back(GBA::cpu.ewram[a]);
  for(u32 a = 0; a < 32768; a++) out.push_back(GBA::cpu.iwram[a]);
  for(u32 a = 0; a < 98304; a++) out.push_back(GBA::ppu.vram[a]);
  for(u32 a = 0; a < 512; a++) half(GBA::ppu.pram[a]);
  for(u32 a = 0; a < 512; a++) half(GBA::ppu.oam[a]);
  for(u32 a = 0; a < size; a++) {
    out.push_back(save == "save.ram" ? GBA::cartridge.sram.data[a] : save == "save.flash" ? GBA::cartridge.flash.data[a] : GBA::cartridge.eeprom.data[a]);
  }
  // ares gives a frame's picture to its screen only at the frame's last line, so it comes in the run of the next frame.
  host.root->run();
  while(host.pictures < frames + 1) usleep(1000);
  for(u32 pixel : host.picture) half(pixel);
  if(argc > 5) {
    // One sample each 512 cycles, of ares's one each 64, from the first after the mixer's own.
    s32 later = atoi(argv[5]);
    for(s32 k = 200; k < 3500; k++) for(u32 c = 0; c < 2; c++) half(host.heard[2 * (8 * (k - later) + 1) + c]);
  }
  fwrite(out.data(), 1, out.size(), stdout);
  fflush(stdout);
  _exit(0); // ares's threads have no other end here
}
