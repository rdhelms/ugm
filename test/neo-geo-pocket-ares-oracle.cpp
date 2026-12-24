// The whole Neo Geo Pocket of ares (https://github.com/ares-emulator/ares, ISC), built headless, for the runs of
// checks/neo-geo-pocket-ares.ts. test/neo-geo-pocket-ares.test.ts fetches ares's sources at the check's revision (never
// stored here), compiles them with this file, and runs it.
//
// Arguments: ares's name of the console, the console's ROM (UGM's), the cartridge, the keys held (as
// machines/neo-geo-pocket has them), and the number of frames.
//
// It runs the frames, then writes: the last picture, 160 x 152 pixels' red, green and blue; the RAM; the sound's RAM; the
// cartridge; and of the T6W28 each tone's and the noise's volumes, left and right, and output, and the noise's bits.

#include <ares/ares.hpp>
#define protected public // the driver reads the sound generator's voices
#include <ngp/ngp.hpp>
#undef protected
#include <ares/resource/resource.hpp>
// ares's own parts that its sources compile together with its front end.
#include <ares/debug/debug.cpp>
#include <nall/gdb/server.cpp>
#include <ares/node/node.cpp>
using namespace ares;
namespace NGP = ares::NeoGeoPocket;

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
  u32 held = 0;

  auto pak(Node::Object node) -> std::shared_ptr<vfs::directory> override {
    if(node == root) return systemPak;
    return gamePak;
  }
  auto input(Node::Input::Input node) -> void override {
    static const char* const names[] = {"Up", "Down", "Left", "Right", "A", "B", "Option", "Power"};
    if(auto button = node->cast<Node::Input::Button>()) {
      for(u32 n : range(8)) if(button->name() == names[n]) button->setValue(held >> n & 1);
    }
  }
  auto video(Node::Video::Screen screen, const u32*, u32, u32, u32) -> void override {
    auto pixels = screen->pixels(1);
    picture.assign(pixels.begin(), pixels.end());
    pictures++;
  }
};

static auto content(const char* name) -> std::vector<u8> {
  std::vector<u8> bytes;
  FILE* file = fopen(name, "rb");
  if(!file) { fprintf(stderr, "cannot read %s\n", name); exit(1); }
  for(int c = fgetc(file); c != EOF; c = fgetc(file)) bytes.push_back(c);
  fclose(file);
  return bytes;
}

int main(int argc, char** argv) {
  if(argc != 6) { fprintf(stderr, "usage: console bios cartridge keys frames\n"); return 2; }
  Host host;
  ares::platform = &host;
  host.held = atoi(argv[4]);
  auto bios = content(argv[2]), rom = content(argv[3]);
  u32 frames = atoi(argv[5]);
  host.systemPak = std::make_shared<vfs::directory>();
  host.gamePak = std::make_shared<vfs::directory>();
  host.systemPak->append("bios.rom", std::span<const u8>(bios.data(), bios.size()));
  host.gamePak->setAttribute("title", string{"UGM"});
  host.gamePak->append("program.flash", std::span<const u8>(rom.data(), rom.size()));

  if(!NGP::load(host.root, string{argv[1]})) { fprintf(stderr, "ares did not load its console\n"); return 1; }
  bool color = NGP::Model::NeoGeoPocketColor();
  if(auto port = host.root->find<Node::Port>("Cartridge Slot")) { port->allocate(); port->connect(); }
  host.root->power(false);
  // ares writes one byte into the console's ROM when it is powered on, for its fast start; the byte is UGM's again.
  u32 patched = color ? 0x530c : 0x4618;
  NGP::system.bios.program(patched, bios[patched]);
  for(u32 frame = 0; frame < frames; frame++) host.root->run();
  while(host.pictures < frames) usleep(1000);

  std::vector<u8> out;
  for(u32 at = 0; at < 160 * 152; at++) {
    u32 v = host.picture[at];
    if(color) {
      for(u32 shift : {0, 4, 8}) out.push_back((v >> shift & 15) * 17);
    } else {
      for(u32 k = 0; k < 3; k++) out.push_back(((7 - (v & 7)) * 510 + 7) / 14);
    }
  }
  for(u32 a = 0; a < 0x3000; a++) out.push_back(NGP::cpu.ram.read(a));
  for(u32 a = 0; a < 0x1000; a++) out.push_back(NGP::apu.ram.read(a));
  for(u32 a = 0; a < rom.size(); a++) out.push_back(NGP::cartridge.flash[a >> 21].rom.read(a & 0x1fffff));
  auto voice = [&](auto& v) { out.push_back(v.volume.left); out.push_back(v.volume.right); out.push_back(v.output); };
  voice(NGP::psg.tone0);
  voice(NGP::psg.tone1);
  voice(NGP::psg.tone2);
  voice(NGP::psg.noise);
  u32 bits = NGP::psg.noise.lfsr;
  out.push_back(bits); out.push_back(bits >> 8);
  fwrite(out.data(), 1, out.size(), stdout);
  fflush(stdout);
  _exit(0); // ares's threads have no other end here
}
