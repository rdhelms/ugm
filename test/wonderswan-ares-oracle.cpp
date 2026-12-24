// The whole WonderSwan of ares (https://github.com/ares-emulator/ares, ISC), built headless, for the runs of
// checks/wonderswan-ares.ts. test/wonderswan-ares.test.ts fetches ares's sources at the check's revision (never stored
// here), compiles them with this file, and runs it.
//
// Arguments: ares's name of the console, the start-up ROM (UGM's), the cartridge's ROM, its data lines (8 or 16), the
// length of its RAM and of its EEPROM (0: none), whether it has a clock (0 or 1), the keys held (as machines/wonderswan has them), and the number of frames.
//
// It runs the frames, then writes: the last picture, 224 x 144 pixels' red, green and blue; the RAM; the cartridge's
// RAM or EEPROM; the console's EEPROM; and of the sound generator the sums of the left and the right, the voices' last
// levels, and the noise's bits, two bytes each.

#include <ares/ares.hpp>
#define private public // the driver reads the console's EEPROM
#include <ws/ws.hpp>
#undef private
#include <ares/resource/resource.hpp>
// ares's own parts that its sources compile together with its front end.
#include <ares/debug/debug.cpp>
#include <nall/gdb/server.cpp>
#include <ares/node/node.cpp>
using namespace ares;
namespace WS = ares::WonderSwan;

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
    static const char* const names[] = {"X1", "X2", "X3", "X4", "Y1", "Y2", "Y3", "Y4", "A", "B", "Start"};
    if(auto button = node->cast<Node::Input::Button>()) {
      for(u32 n : range(11)) if(button->name() == names[n]) button->setValue(held >> n & 1);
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
  if(argc != 10) { fprintf(stderr, "usage: console boot rom lines ram eeprom clock keys frames\n"); return 2; }
  Host host;
  ares::platform = &host;
  host.held = atoi(argv[8]);
  auto boot = content(argv[2]), rom = content(argv[3]);
  u32 ram = atoi(argv[5]), eeprom = atoi(argv[6]), frames = atoi(argv[9]);
  host.systemPak = std::make_shared<vfs::directory>();
  host.gamePak = std::make_shared<vfs::directory>();
  host.systemPak->append("boot.rom", std::span<const u8>(boot.data(), boot.size()));
  host.gamePak->setAttribute("title", string{"UGM"});
  host.gamePak->setAttribute("orientation", string{"horizontal"});
  host.gamePak->setAttribute("board", string{"2003"});
  host.gamePak->setAttribute("width", string{argv[4]});
  host.gamePak->append("program.rom", std::span<const u8>(rom.data(), rom.size()));
  std::vector<u8> zeros(1 << 19), blank(1 << 19, 0xff);
  if(ram) host.gamePak->append("save.ram", std::span<const u8>(zeros.data(), ram));
  if(eeprom) host.gamePak->append("save.eeprom", std::span<const u8>(blank.data(), eeprom));
  if(atoi(argv[7])) host.gamePak->append("time.rtc", std::span<const u8>(zeros.data(), 18));

  WS::option("Pixel Accuracy", "true");
  if(!WS::load(host.root, string{argv[1]})) { fprintf(stderr, "ares did not load its console\n"); return 1; }
  if(auto port = host.root->find<Node::Port>("Cartridge Slot")) { port->allocate(); port->connect(); }
  host.root->power(false);
  WS::system.controls.poll(); // else the first frame has no keys
  for(u32 frame = 0; frame < frames; frame++) host.root->run();
  while(host.pictures < frames) usleep(1000);

  std::vector<u8> out;
  auto half = [&](u32 v) { out.push_back(v); out.push_back(v >> 8); };
  u32 width = host.picture.size() == 224 * 157 ? 224 : 237;
  for(u32 y = 0; y < 144; y++) {
    for(u32 x = 0; x < 224; x++) {
      u32 color = host.picture[y * width + x];
      for(u32 shift : {8, 4, 0}) out.push_back((color >> shift & 15) * 17);
    }
  }
  for(u32 a = 0; a < WS::iram.size; a++) out.push_back(WS::iram.memory[a]);
  for(u32 a = 0; a < ram; a++) out.push_back(WS::cartridge.ram.read(a));
  for(u32 a = 0; a < eeprom; a++) out.push_back(WS::cartridge.eeprom.data[a]);
  for(u32 a = 0; a < WS::system.eeprom.size; a++) out.push_back(WS::system.eeprom.data[a]);
  half(WS::apu.io.output.left);
  half(WS::apu.io.output.right);
  half(WS::apu.channel5.output.left);
  half(WS::apu.channel5.output.right);
  half(WS::apu.channel4.state.noiseLFSR);
  fwrite(out.data(), 1, out.size(), stdout);
  fflush(stdout);
  _exit(0); // ares's threads have no other end here
}
