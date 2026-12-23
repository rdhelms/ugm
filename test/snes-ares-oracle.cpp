// The whole SNES of ares (https://github.com/ares-emulator/ares, ISC), built headless, for the runs of
// checks/snes-ares.ts. test/snes-ares.test.ts fetches ares's sources at the check's revision (never stored here),
// compiles them with this file, and runs it.
//
// Arguments: the sound unit's boot ROM (UGM's loader, from machines/snes), ares's board database (Super Famicom
// Boards.bml), the cartridge's file, the number of frames, the lines of the picture (224 or 239), and the buttons held
// on controller 1 (bits 0..11 up, down, left, right, B, A, Y, X, L, R, Select, Start, as machines/snes gives them).
//
// The console is ares's NTSC Super Famicom with its accurate PPU. ares's own analysis of the file (mia's
// medium/super-famicom.cpp) finds the cartridge's board and memories; a cartridge that it puts on
// the board "LOROM" (LoROM without RAM) is put here on Nintendo's board SHVC-1A0N, whose map the database gives in full
// (the ROM also at 0000-7FFF of banks 40-7D and C0-FF). After power-on, WRAM, VRAM, CGRAM, OAM, the sound unit's RAM and the
// cartridge's RAM are set to 0, as machines/snes starts them (ares fills them with patterns). It runs `frames` frames
// (to the start of line 240), then writes (the picture as ares's screen thread is given it): the picture's lines 1 to
// `lines`, 512 pixels each (two a dot), each pixel 3 bytes red, green and blue at machines/snes-ppu's levels (the
// colour's 5 bits c as c * 8 + c / 4, times (b + 1) / 16 for brightness b, or / 64 at b = 0); then WRAM (128 KiB); then
// the sound unit's RAM (64 KiB); then the cartridge's RAM, if it has any.

#include <sfc/sfc.hpp>
#include <ares/resource/resource.hpp>
// ares's own parts that its sources compile together with its front end.
#include <ares/debug/debug.cpp>
#include <nall/gdb/server.cpp>
#include <ares/node/node.cpp>
using namespace ares;
namespace SFC = ares::SuperFamicom;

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

// The light guns' crosshairs, which no run attaches.
namespace Resource::Sprite::SuperFamicom {
const unsigned char CrosshairBlue[1] = {0};
const unsigned char CrosshairGreen[1] = {0};
const unsigned char CrosshairRed[1] = {0};
}

// ares's analysis of a cartridge's file, with the parts of mia that it is written over; none of its firmware.
namespace Resource::SuperFamicom {
const unsigned char Cx4[1] = {0}, DSP1[1] = {0}, DSP1B[1] = {0}, DSP2[1] = {0}, DSP3[1] = {0}, DSP4[1] = {0};
const unsigned char SGB1[1] = {0}, SGB2[1] = {0}, ST010[1] = {0}, ST011[1] = {0}, ST018[1] = {0};
}
enum ResultEnum { successful, databaseNotFound, romNotFound, couldNotParseManifest };
struct LoadResult {
  ResultEnum result;
  LoadResult(ResultEnum r) : result(r) {}
  LoadResult(ResultEnum r, string) : result(r) {}
};
namespace mia {
struct Medium {
  virtual ~Medium() = default;
  virtual auto name() -> string { return {}; }
  virtual auto extensions() -> std::vector<string> { return {}; }
  virtual auto load(string) -> LoadResult { return successful; }
  virtual auto save(string) -> bool { return true; }
  auto name(string) const -> string { return "UGM"; }
  auto read(string) -> std::vector<u8> { return {}; }
  auto append(std::vector<u8>&, string) -> bool { return false; }
  auto load(Markup::Node, string) -> bool { return false; }
  auto save(Markup::Node, string) -> bool { return false; }
  auto loadDatabase() -> bool { return false; }
  auto manifestDatabase(string) -> string { return {}; }
  string location, manifest, sha256;
  std::shared_ptr<vfs::directory> pak;
};
struct Cartridge : Medium {};
auto operator+=(string& lhs, const string& rhs) -> string& {
  lhs.append(rhs);
  return lhs;
}
#include <mia/medium/super-famicom.cpp>
struct Analysis : SuperFamicom {
  // The manifest of the file, which loses its copier's header.
  auto of(std::vector<u8>& file) -> Markup::Node {
    rom = file;
    auto manifest = analyze(rom);
    file = rom;
    return BML::unserialize(manifest);
  }
};
}

static const char* BUTTONS[12] = {"Up", "Down", "Left", "Right", "B", "A", "Y", "X", "L", "R", "Select", "Start"};

struct Host : ares::Platform {
  std::shared_ptr<vfs::directory> systemPak, gamePak;
  Node::System root;
  u32 pad = 0;
  std::vector<u32> picture;           // the last frame's pixels as the PPU wrote them
  std::atomic<u32> pictures = 0;
  auto pak(Node::Object node) -> std::shared_ptr<vfs::directory> override {
    if(node->name() == "Super Famicom") return systemPak;
    if(node->name() == "Super Famicom Cartridge") return gamePak;
    return {};
  }
  // ares's screen thread calls this with each frame, while the PPU's pixels for it are still in its buffer.
  auto video(Node::Video::Screen screen, const u32*, u32, u32, u32) -> void override {
    auto px = screen->pixels(1);
    picture.assign(px.begin(), px.end());
    pictures++;
  }
  auto input(Node::Input::Input node) -> void override {
    if(auto button = node->cast<Node::Input::Button>()) {
      for(u32 k = 0; k < 12; k++) {
        if(button->name() == BUTTONS[k]) button->setValue(pad >> k & 1);
      }
    }
  }
};

static std::vector<u8> readFile(const char* path) {
  std::vector<u8> v;
  FILE* f = fopen(path, "rb");
  if(!f) return v;
  int c;
  while((c = fgetc(f)) != EOF) v.push_back(c);
  fclose(f);
  return v;
}

static u8 level(u32 c, u32 b) {
  u32 n = c * 8 + c / 4;
  return b == 0 ? n >> 6 : n * (b + 1) >> 4;
}

int main(int argc, char** argv) {
  if(argc != 7) { fprintf(stderr, "usage: ipl.rom boards.bml cartridge frames lines buttons\n"); return 2; }
  Host host;
  ares::platform = &host;
  auto ipl = readFile(argv[1]);
  auto boards = readFile(argv[2]);
  auto rom = readFile(argv[3]);
  host.pad = atoi(argv[6]);
  host.systemPak = std::make_shared<vfs::directory>();
  host.systemPak->append("ipl.rom", std::span<const u8>(ipl.data(), ipl.size()));
  host.systemPak->append("boards.bml", std::span<const u8>(boards.data(), boards.size()));
  host.gamePak = std::make_shared<vfs::directory>();
  auto manifest = mia::Analysis().of(rom);
  auto board = manifest["game/board"].string();
  host.gamePak->setAttribute("board", board == "LOROM" ? string{"SHVC-1A0N-01"} : board);
  if(auto node = manifest["game/board/oscillator/frequency"]) host.gamePak->setAttribute("oscillator", node.natural());
  host.gamePak->setAttribute("region", string{"NTSC"});
  host.gamePak->setAttribute("title", string{"UGM"});
  // The file's ROMs one after another, and each RAM filled with 0.
  std::span<const u8> view{rom};
  for(auto node : manifest.find("game/board/memory")) {
    string name;
    if(auto architecture = node["architecture"].string()) name.append(architecture.downcase(), ".");
    name.append(node["content"].string().downcase(), ".", node["type"].string().downcase());
    u32 size = node["size"].natural();
    if(node["type"].string() == "ROM") {
      if(view.size() < size) { fprintf(stderr, "the file lacks %s\n", (const char*)name); return 1; }
      host.gamePak->append(name, view.subspan(0, size));
      view = view.subspan(size);
    } else if(!host.gamePak->read(name)) {
      std::vector<u8> zeros(size);
      host.gamePak->append(name, std::span<const u8>(zeros.data(), zeros.size()));
    }
  }
  SFC::option("Pixel Accuracy", "true");
  SFC::option("Deterministic Entropy", "true");
  if(!SFC::load(host.root, "[Nintendo] Super Famicom (NTSC)")) { fprintf(stderr, "ares did not load the console\n"); return 1; }
  if(auto port = host.root->find<Node::Port>("Cartridge Slot")) { port->allocate(); port->connect(); }
  if(auto port = host.root->find<Node::Port>("Controller Port 1")) { port->allocate("Gamepad"); port->connect(); }
  host.root->power(false);
  for(auto& b : SFC::cpu.wram) b = 0;
  for(auto& w : SFC::ppuImpl.vram.data) w = 0;
  for(auto& c : SFC::ppuImpl.cgram) c = 0;
  for(u32 a = 0; a < 544; a++) SFC::ppuImpl.oam.write(a, 0);
  for(auto& b : SFC::dsp.apuram) b = 0;

  int frames = atoi(argv[4]);
  int lines = atoi(argv[5]);
  for(int i = 0; i < frames; i++) host.root->run();
  std::vector<u8> memories;
  for(auto b : SFC::cpu.wram) memories.push_back(b);
  for(auto b : SFC::dsp.apuram) memories.push_back(b);
  for(ares::SuperFamicom::AbstractMemory* ram : {(ares::SuperFamicom::AbstractMemory*)&SFC::cartridge.ram, (ares::SuperFamicom::AbstractMemory*)&SFC::sa1.bwram, (ares::SuperFamicom::AbstractMemory*)&SFC::superfx.ram}) {
    for(u32 a = 0; a < ram->size(); a++) memories.push_back(ram->data()[a]);
  }
  while(host.pictures < (u32)frames) usleep(1000);

  auto& px = host.picture;
  u32 offset = lines == 239 ? 0 : 8;
  std::vector<u8> out;
  for(int v = 1; v <= lines; v++) {
    const u32* row = px.data() + (v + offset) * 564 + 26;
    for(int x = 0; x < 512; x++) {
      u32 p = row[x], b = p >> 15 & 15;
      out.push_back(level(p & 31, b));
      out.push_back(level(p >> 5 & 31, b));
      out.push_back(level(p >> 10 & 31, b));
    }
  }
  out.insert(out.end(), memories.begin(), memories.end());
  fwrite(out.data(), 1, out.size(), stdout);
  fflush(stdout);
  _exit(0);
}
