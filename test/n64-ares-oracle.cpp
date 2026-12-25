// The whole Nintendo 64 of ares (https://github.com/ares-emulator/ares, ISC; its drawing chip is paraLLEl-RDP, MIT), for the
// runs of checks/n64-ares.ts and the picture of checks/n64-test-card.ts. The tests fetch ares's sources at the check's
// revision (never stored here), compile them with this file, and run it.
//
// Arguments: the cartridge's ROM, a start-up ROM, then any number of name=value: `pal` for the console of that standard,
// `eeprom` for its bytes, `ram` or `flash` for that kind of memory in the cartridge, `pad1` to `pad4` for the buttons held
// (bits as a pad sends them), and where the program's logs are: `log`, `times`, `done`, with `logged` and `timed` words. It
// writes the words of both logs, low byte first, when the word at `done` is no longer 0. In place of the logs, `picture`
// asks for the dots of the picture that is shown when the word at `state` is that number, red, green and blue on bits 23..0
// of a word each, and `after` for those of the picture that is shown after so many frames, which begin with their width and
// height; the first pad's buttons are then those of `press` from frame `from` to before frame `until`. Only then does the drawing chip draw, by Vulkan: where no driver can run it, this ends with 3.
//
// UGM's start-up program and cartridges know nothing of the chip in a Nintendo's cartridge that answers the console's
// own start-up program, so the chip that reads the pads begins where it is after that; and the memory's chips have their
// addresses from the beginning, as in UGM's description, which leaves out how a start-up program gives them.

#include <ares/ares.hpp>
#define private public
#include <n64/n64.hpp>
#undef private
#include <ares/debug/debug.cpp>
#include <nall/gdb/server.cpp>
#include <ares/node/node.cpp>
#include <map>
using namespace ares;
namespace N64 = ares::Nintendo64;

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

static const char* BUTTONS[16] = {"C-Right", "C-Left", "C-Down", "C-Up", "R", "L", "", "", "Right", "Left", "Down", "Up", "Start", "Z", "B", "A"};

struct Host : ares::Platform {
  std::shared_ptr<vfs::directory> systemPak = std::make_shared<vfs::directory>(), gamePak = std::make_shared<vfs::directory>(), padPak = std::make_shared<vfs::directory>();
  Node::System root;
  u32 pads[4] = {};

  auto pak(Node::Object node) -> std::shared_ptr<vfs::directory> override {
    if(node == root) return systemPak;
    return node->name() == "Gamepad" ? padPak : gamePak;
  }
  atomic<u32> pictures = 0;
  std::vector<u32> shown;
  // ares calls this in the thread of its screen, which clears the picture afterwards.
  auto video(Node::Video::Screen, const u32*, u32, u32 width, u32 height) -> void override {
    auto pixels = N64::vi.screen->pixels(1);
    shown.assign(pixels.data(), pixels.data() + 640 * N64::vi.screen->viewportHeight());
    pictures++;
  }
  auto audio(Node::Audio::Stream stream) -> void override {
    f64 samples[2];
    while(stream->pending()) stream->read(samples);
  }
  auto input(Node::Input::Input node) -> void override {
    auto button = node->cast<Node::Input::Button>();
    auto device = node->parent().lock();
    auto port = device ? device->parent().lock() : nullptr;
    if(!button || !port) return;
    u32 pad = pads[port->name()[16] - '1'];
    for(u32 k = 0; k < 16; k++) if(button->name() == BUTTONS[k]) button->setValue(pad >> k & 1);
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
  if(argc < 3) { fprintf(stderr, "usage: rom start_rom [name=value...]\n"); return 2; }
  FILE* result = fdopen(dup(1), "wb");
  dup2(2, 1);
  Host host;
  ares::platform = &host;
  auto rom = bytesOf(argv[1]), start = bytesOf(argv[2]);
  std::map<std::string, u32> given;
  for(int k = 3; k < argc; k++) {
    std::string text = argv[k];
    auto equals = text.find('=');
    given[text.substr(0, equals)] = strtoul(text.c_str() + equals + 1, nullptr, 0);
  }
  for(u32 k = 0; k < 4; k++) host.pads[k] = given[std::string("pad") + char('1' + k)];
  bool pal = given["pal"];
  host.systemPak->append(pal ? "pif.pal.rom" : "pif.ntsc.rom", std::span<const u8>(start.data(), start.size()));
  host.gamePak->setAttribute("title", "UGM");
  host.gamePak->setAttribute("region", pal ? "PAL" : "NTSC");
  host.gamePak->setAttribute("cic", pal ? "CIC-NUS-7101" : "CIC-NUS-6102");
  host.gamePak->append("program.rom", std::span<const u8>(rom.data(), rom.size()));
  std::vector<u8> memory;
  for(auto [name, size, fill] : {std::tuple{"eeprom", given["eeprom"], 0xff}, {"ram", given["ram"], 0xff}, {"flash", given["flash"], 0xff}}) {
    if(!size) continue;
    memory.assign(size, fill);
    host.gamePak->append(string{"save.", name}, std::span<const u8>(memory.data(), memory.size()));
  }
  host.gamePak->setAttribute("flash/model", "MX29L1101_A");

  if(!N64::load(host.root, string{"[Nintendo] Nintendo 64 (", pal ? "PAL" : "NTSC", ")"})) { fprintf(stderr, "ares did not load its console\n"); return 1; }
  if(auto port = host.root->find<Node::Port>("Cartridge Slot")) { port->allocate(); port->connect(); }
  for(u32 k = 0; k < 4; k++) {
    auto port = host.root->find<Node::Port>(string{"Controller Port ", k + 1});
    auto pad = port->allocate("Gamepad");
    port->connect();
    if(k) continue;
    if(auto slot = pad->find<Node::Port>("Pak")) { slot->allocate("Controller Pak"); slot->connect(); }
  }
  host.root->power(false);
  N64::pif.joyInit();
  N64::pif.state = N64::PIF::Run;
  N64::rdram.mapIdentity = 1;
  u32 picture = given["picture"];
  N64::system._vulkanNeedsLoad = false;
  u32 after = given["after"];
  N64::vulkan.enable = picture > 0 || after > 0;
  N64::vulkan.load(host.root);
  // Not by a return, on which ares's console is taken down: that crashes where its Vulkan part did not load.
  if((picture || after) && !N64::vulkan.enable) { fprintf(stderr, "no Vulkan driver that can run it\n"); _exit(3); }
  if(!picture && !after) N64::rdram.hidden.data = new u8[N64::rdram.ram.size / 2](); // which the Vulkan part makes otherwise

  auto& ram = N64::rdram.ram;
  auto word = [&](u32 address) -> u32 { return *(u32*)&ram.data[address]; };
  if(after) {
    for(u32 frame = 0; frame < after; frame++) {
      host.pads[0] = frame >= given["from"] && frame < given["until"] ? given["press"] : 0;
      u32 before = host.pictures;
      host.root->run();
      for(u32 k = 0; N64::vi.active() && host.pictures == before && k < 100000; k++) usleep(10);
    }
    u32 size[2] = {640, u32(host.shown.size() / 640)};
    fwrite(size, 4, 2, result);
    fwrite(host.shown.data(), 4, host.shown.size(), result);
    fflush(result);
    _exit(0);
  }
  if(picture) {
    u32 frames = 0;
    do {
      if(frames++ == 600) { fprintf(stderr, "the picture does not come\n"); return 1; }
      u32 before = host.pictures;
      host.root->run();
      while(N64::vi.active() && host.pictures == before) usleep(10); // while the interface is off there is no picture
    } while(word(given["state"]) != picture);
    fwrite(host.shown.data(), 4, host.shown.size(), result);
    fflush(result);
    _exit(0);
  }
  for(u32 frame = 0; frame < 600 && !word(given["done"]); frame++) host.root->run();
  if(!word(given["done"])) { fprintf(stderr, "the program does not end; the processor is at %08x\n", u32(N64::cpu.ipu.pc)); return 1; }
  std::vector<u32> out;
  for(u32 k = 0; k < given["logged"]; k++) out.push_back(word(given["log"] + 4 * k));
  for(u32 k = 0; k < given["timed"]; k++) out.push_back(word(given["times"] + 4 * k));
  fwrite(out.data(), 4, out.size(), result);
  fflush(result);
  _exit(0); // ares's threads have no other end here
}
