// The whole NES of ares (https://github.com/ares-emulator/ares, ISC), built headless, for the runs of
// checks/nes-ares.ts. test/nes-ares.test.ts fetches ares's sources at the check's revision (never stored here),
// compiles them with this file, and runs it.
//
// Arguments: the PRG ROM's file, the CHR ROM's file, the number of frames, the first pad's buttons (bits as
// machines/nes has them), then any number of name=value: `program` for ares's name of the PRG ROM's memory,
// `attribute.x` for an attribute of the cartridge as ares's front end describes one (board, mirror, ...), `memory.x`
// for a memory of it, so many bytes of 0. `sound=1` asks for the cartridge's sound in place of all else: every sample
// that the board gives, before ares filters and resamples it, as 4 bytes, 65535 for ares's 1.0. `pad=file` asks for
// every picture in place of all else, with the first pad's buttons in each frame from the file, a byte for each.
//
// The console is ares's Famicom (NTSC-U), its RAM, nametable RAM, sprite table and palette set to 0 after power-on (ares
// fills them otherwise), as machines/nes starts them. It runs `frames` frames, then writes: the last picture, 240 lines of
// 256 dots, each two bytes, the colour's number and the emphasis above it; the 2 KiB of RAM; the 2 KiB of the console's
// nametable RAM; then the memories that the arguments named, in their order.

#include <ares/ares.hpp>
#define private public
#include <fc/fc.hpp>
#undef private
#include <ares/resource/resource.hpp>
// ares's own parts that its sources compile together with its front end.
#include <ares/debug/debug.cpp>
#include <nall/gdb/server.cpp>
#include <ares/node/node.cpp>
using namespace ares;
namespace FC = ares::Famicom;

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

namespace Resource::Sprite::Famicom {
const unsigned char Crosshair[1] = {};
}

static const char* BUTTONS[8] = {"A", "B", "Select", "Start", "Up", "Down", "Left", "Right"};

struct Host : ares::Platform {
  std::shared_ptr<vfs::directory> systemPak, gamePak;
  Node::System root;
  u32 pad = 0;
  std::vector<u32> picture;
  std::atomic<u32> pictures = 0;
  Node::Audio::Stream voices;
  std::vector<i32> sound;

  auto pak(Node::Object node) -> std::shared_ptr<vfs::directory> override {
    if(node == root) return systemPak;
    return gamePak;
  }
  auto video(Node::Video::Screen screen, const u32*, u32, u32, u32) -> void override {
    auto pixels = screen->pixels(1);
    picture.assign(pixels.begin(), pixels.end());
    pictures++;
  }
  auto audio(Node::Audio::Stream stream) -> void override {
    f64 sample[2];
    while(stream->pending()) {
      stream->read(sample);
      if(stream == voices) sound.push_back(lround(sample[0] * 65535.0));
    }
  }
  auto input(Node::Input::Input node) -> void override {
    if(auto button = node->cast<Node::Input::Button>()) {
      for(u32 k = 0; k < 8; k++) if(button->name() == BUTTONS[k]) button->setValue(pad >> k & 1);
    }
  }
};

static auto bytesOf(const char* name) -> std::vector<u8> {
  std::vector<u8> bytes;
  FILE* file = fopen(name, "rb");
  if(!file) { fprintf(stderr, "cannot read %s\n", name); exit(1); }
  for(int c = fgetc(file); c != EOF; c = fgetc(file)) bytes.push_back(c);
  fclose(file);
  return bytes;
}

int main(int argc, char** argv) {
  if(argc < 5) { fprintf(stderr, "usage: prg chr frames buttons [name=value...]\n"); return 2; }
  Host host;
  ares::platform = &host;
  auto prg = bytesOf(argv[1]);
  auto chr = bytesOf(argv[2]);
  u32 frames = atoi(argv[3]);
  host.pad = atoi(argv[4]);
  host.systemPak = std::make_shared<vfs::directory>();
  host.gamePak = std::make_shared<vfs::directory>();
  host.gamePak->setAttribute("title", string{"UGM"});
  host.gamePak->setAttribute("region", string{"NTSC-U"});
  if(chr.size()) host.gamePak->append("character.rom", std::span<const u8>(chr.data(), chr.size()));
  std::vector<std::pair<std::string, u32>> memories;
  bool sound = false;
  std::vector<u8> pads;
  for(int k = 5; k < argc; k++) {
    std::string text = argv[k];
    auto equals = text.find('=');
    auto name = text.substr(0, equals), value = text.substr(equals + 1);
    if(name == "sound") {
      sound = true;
    } else if(name == "pad") {
      pads = bytesOf(value.c_str());
    } else if(name == "program") {
      host.gamePak->append(string{value.c_str()}, std::span<const u8>(prg.data(), prg.size()));
    } else if(name.rfind("attribute.", 0) == 0) {
      host.gamePak->setAttribute(string{name.substr(10).c_str()}, string{value.c_str()});
    } else if(name.rfind("memory.", 0) == 0) {
      name = name.substr(7);
      std::vector<u8> blank(atoi(value.c_str()));
      host.gamePak->append(string{name.c_str()}, std::span<const u8>(blank.data(), blank.size()));
      memories.push_back({name, (u32)blank.size()});
    }
  }

  if(!FC::load(host.root, "[Nintendo] Famicom (NTSC-U)")) { fprintf(stderr, "ares did not load its console\n"); return 1; }
  if(auto port = host.root->find<Node::Port>("Cartridge Slot")) { port->allocate(); port->connect(); }
  if(auto port = host.root->find<Node::Port>("Controller Port 1")) { port->allocate("Gamepad"); port->connect(); }
  if(sound) {
    // At the stream's own frequency the resampler gives every sample as it is.
    host.voices = FC::cartridge.node->find<Node::Audio::Stream>()[0];
    host.voices->setResamplerFrequency(host.voices->frequency());
  }
  host.root->power(false);
  FC::cpu.ram.fill(0);
  FC::ppu.ciram.fill(0);
  FC::ppu.oam.fill(0);
  for(auto& color : FC::ppu.cgram) color = 0;
  std::vector<u8> out;
  u32 left = FC::ppu.model->raster.outputOffset;
  auto picture = [&] {
    for(u32 y = 0; y < 240; y++) {
      for(u32 x = 0; x < 256; x++) {
        u32 color = host.picture[y * 283 + (x + left) % 283];
        out.push_back(color);
        out.push_back(color >> 8);
      }
    }
  };
  for(u32 frame = 0; frame < frames; frame++) {
    if(pads.size()) host.pad = pads[frame];
    host.root->run();
    if(pads.empty()) continue;
    while(host.pictures <= frame) usleep(20);
    picture();
  }
  while(host.pictures < frames) usleep(1000);
  if(pads.size()) {
    fwrite(out.data(), 1, out.size(), stdout);
    fflush(stdout);
    _exit(0);
  }
  if(sound) {
    for(i32 v : host.sound) for(u32 k = 0; k < 4; k++) out.push_back(v >> 8 * k);
    fwrite(out.data(), 1, out.size(), stdout);
    fflush(stdout);
    _exit(0);
  }
  picture();
  for(u32 a = 0; a < 2048; a++) out.push_back(FC::cpu.ram.read(a));
  for(u32 a = 0; a < 2048; a++) out.push_back(FC::ppu.ciram.read(a));
  host.root->save();
  for(auto& [name, size] : memories) {
    auto memory = host.gamePak->read(string{name.c_str()});
    for(u32 a = 0; a < size; a++) out.push_back(memory->read());
  }
  fwrite(out.data(), 1, out.size(), stdout);
  fflush(stdout);
  _exit(0); // ares's threads have no other end here
}
