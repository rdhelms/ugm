// The whole Mega Drive of ares (https://github.com/ares-emulator/ares, ISC), built headless, for the runs of
// checks/genesis-ares.ts and the games of checks/genesis-homebrew.ts. The tests fetch ares's sources at the check's revision
// (never stored here), compile them with this file, and run it.
//
// Arguments: the cartridge's ROM, the number of frames, then any number of name=value: `region` for ares's name of the
// console's region (NTSC-U unless given), `pads` for ares's name of what is at both controller ports (Control Pad unless
// given), `pad1` and `pad2` for the buttons held there (bits as BUTTONS lists them), `ram` or `eeprom` for the length of
// the cartridge's memory that keeps its content, and `attribute.x` for what ares's front end says of that memory (mode,
// address, enable, rsda, wsda, wscl), or `cartridge.x` of the cartridge (board, jcart). `pad=file` asks for the SHA-256
// of every picture in place of all else, with the first port's buttons in each frame from the file, a byte for each; a
// picture of one colour alone counts as the three bytes of that colour.
//
// The console is ares's Mega Drive without its TMSS, and with every memory 0 at power-on, as machines/genesis starts it.
// A picture is ares's own, before its front end stretches it: two bytes for its columns and two for its rows (low byte
// first), then each pixel's red, green and blue. In interlace a picture has the lines of both fields. After the last
// frame it writes: the last picture, the 68000's RAM, the Z80's RAM, the video memory, the colours, the vertical scrolls,
// and the cartridge's memory.

#include <ares/ares.hpp>
#define private public // the driver reads the video chip's memories
#include <md/md.hpp>
#undef private
#include <nall/hash/sha256.hpp>
#include <ares/resource/resource.hpp>
// ares's own parts that its sources compile together with its front end.
#include <ares/debug/debug.cpp>
#include <nall/gdb/server.cpp>
#include <ares/node/node.cpp>
using namespace ares;
namespace MD = ares::MegaDrive;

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

static const char* BUTTONS[12] = {"Up", "Down", "Left", "Right", "B", "C", "A", "Start", "Z", "Y", "X", "Mode"};

struct Host : ares::Platform {
  auto take() -> void;
  std::shared_ptr<vfs::directory> systemPak, gamePak;
  Node::System root;
  u32 pads[2] = {0, 0};
  std::vector<u8> shown; // the last picture, as `take` writes it
  atomic<u32> pictures = 0;

  auto pak(Node::Object node) -> std::shared_ptr<vfs::directory> override {
    if(node == root) return systemPak;
    return gamePak;
  }
  // ares calls this in the thread of its screen, which clears the picture afterwards.
  auto video(Node::Video::Screen node, const u32* data, u32 pitch, u32 width, u32 height) -> void override {
    take();
    pictures++;
  }
  auto input(Node::Input::Input node) -> void override {
    auto button = node->cast<Node::Input::Button>();
    auto device = node->parent().lock();
    auto port = device ? device->parent().lock() : nullptr;
    if(!button || !port) return;
    u32 pad = pads[port->name() == "Controller Port 2"];
    for(u32 k = 0; k < 12; k++) if(button->name() == BUTTONS[k]) button->setValue(pad >> k & 1);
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

// Takes the picture just ended. In interlace it has the lines of one field, and the others keep those of the field before.
auto Host::take() -> void {
  auto& vdp = MD::vdp;
  u32 columns = vdp.latch.displayWidth ? 320 : 256;
  u32 fields = vdp.latch.interlace ? 2 : 1;
  u32 rows = (vdp.latch.overscan ? 240 : 224) * fields;
  u32 top = (MD::Region::PAL() ? (vdp.latch.overscan ? 30 : 38) : 11) * fields;
  shown.resize(4 + columns * rows * 3);
  shown[0] = columns, shown[1] = columns >> 8, shown[2] = rows, shown[3] = rows >> 8;
  auto pixels = vdp.screen->pixels(1);
  for(u32 y = fields == 2 ? vdp.field() : 0; y < rows; y += fields) {
    u8* to = &shown[4 + y * columns * 3];
    for(u32 x = 0; x < columns; x++) {
      u64 color = vdp.color(pixels[(top + y) * 1495 + 105 + x * 1280 / columns]);
      for(u32 shift : {40, 24, 8}) *to++ = color >> shift;
    }
  }
}

int main(int argc, char** argv) {
  if(argc < 3) { fprintf(stderr, "usage: rom frames [name=value...]\n"); return 2; }
  // ares writes messages of its own to the standard output: they go to the standard error.
  FILE* result = fdopen(dup(1), "wb");
  dup2(2, 1);
  Host host;
  ares::platform = &host;
  auto rom = bytesOf(argv[1]);
  u32 frames = atoi(argv[2]);
  host.systemPak = std::make_shared<vfs::directory>();
  host.gamePak = std::make_shared<vfs::directory>();
  host.gamePak->setAttribute("title", string{"UGM"});
  host.gamePak->setAttribute("bootable", true);
  host.gamePak->append("program.rom", std::span<const u8>(rom.data(), rom.size()));
  std::string region = "NTSC-U", device = "Control Pad", memory;
  u32 size = 0;
  std::vector<std::pair<std::string, std::string>> attributes;
  std::vector<u8> scripted;
  for(int k = 3; k < argc; k++) {
    std::string text = argv[k];
    auto equals = text.find('=');
    auto name = text.substr(0, equals), value = text.substr(equals + 1);
    if(name == "region") region = value;
    else if(name == "pads") device = value;
    else if(name == "pad1") host.pads[0] = atoi(value.c_str());
    else if(name == "pad2") host.pads[1] = atoi(value.c_str());
    else if(name == "pad") scripted = bytesOf(value.c_str());
    else if(name == "ram" || name == "eeprom") memory = "save." + name, size = atoi(value.c_str());
    else if(name.rfind("attribute.", 0) == 0) attributes.push_back({name.substr(10), value});
    else if(name.rfind("cartridge.", 0) == 0) host.gamePak->setAttribute(string{name.substr(10).c_str()}, string{value.c_str()});
    else { fprintf(stderr, "unknown argument %s\n", argv[k]); return 2; }
  }
  if(size) {
    std::vector<u8> blank(size);
    host.gamePak->append(string{memory.c_str()}, std::span<const u8>(blank.data(), blank.size()));
    auto file = host.gamePak->read(string{memory.c_str()});
    for(auto& [name, value] : attributes) file->setAttribute(string{name.c_str()}, string{value.c_str()});
  }

  MD::option("TMSS", "false");
  if(!MD::load(host.root, string{"[Sega] Mega Drive (", region.c_str(), ")"})) { fprintf(stderr, "ares did not load its console\n"); return 1; }
  if(auto port = host.root->find<Node::Port>("Cartridge Slot")) { port->allocate(); port->connect(); }
  for(auto name : {"Controller Port 1", "Controller Port 2"}) {
    if(auto port = host.root->find<Node::Port>(name)) { port->allocate(string{device.c_str()}); port->connect(); }
  }
  host.root->power(false);
  for(auto& word : MD::cpu.ram) word = 0;
  for(auto& byte : MD::apu.ram) byte = 0;

  std::vector<u8> out;
  for(u32 frame = 0; frame < frames; frame++) {
    if(scripted.size()) host.pads[0] = scripted[frame];
    host.root->run();
    while(host.pictures <= frame) usleep(10);
    if(scripted.size()) {
      auto picture = std::span<const u8>(host.shown);
      auto pixels = picture.subspan(4);
      if(std::equal(pixels.begin() + 3, pixels.end(), pixels.begin())) picture = pixels.first(3);
      for(u8 byte : nall::Hash::SHA256(picture).output()) out.push_back(byte);
    }
  }
  if(scripted.empty()) {
    out = host.shown;
    auto half = [&](u32 v) { out.push_back(v >> 8); out.push_back(v); };
    for(u32 a = 0; a < 32768; a++) half(MD::cpu.ram[a]);
    for(u32 a = 0; a < 8192; a++) out.push_back(MD::apu.ram[a]);
    for(u32 a = 0; a < 32768; a++) half(MD::vdp.vram.memory[a]);
    for(u32 a = 0; a < 64; a++) half(MD::vdp.cram.memory[a]);
    for(u32 a = 0; a < 40; a++) half(MD::vdp.vsram.memory[a]);
    if(size) {
      host.root->save();
      auto file = host.gamePak->read(string{memory.c_str()});
      for(u32 a = 0; a < size; a++) out.push_back(file->read());
    }
  }
  fwrite(out.data(), 1, out.size(), result);
  fflush(result);
  _exit(0); // ares's threads have no other end here
}
