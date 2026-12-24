// The whole Mega Drive of ares (https://github.com/ares-emulator/ares, ISC), built headless, for the runs of
// checks/genesis-ares.ts, checks/sega-cd-ares.ts and checks/sega-32x-ares.ts and the games of checks/genesis-homebrew.ts. The tests fetch ares's sources at the check's revision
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
// `start_rom` is a file with the start-up ROM of a Sega CD that the console stands on, and `disc` the sheet of the disc in it:
// the console then has no cartridge, whatever the first argument is, and after the last frame the driver writes only the
// second processor's RAM, the memory that is handed over, the battery's RAM, the RAM of the LC8951 and of the RF5C164, the
// subcode, the 68000's RAM and the video memory, and then `heard` samples of the RF5C164's sound and of the disc's, each from
// the first that is not 0 on.
//
// `vectors`, `master` and `slave` are files with the three start-up ROMs of a 32X: the cartridge then stands in one, and after
// the last frame the driver writes the last picture, the 68000's RAM, and the 32X's RAM, frame buffers, colours and eight
// words of communication.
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
  std::shared_ptr<vfs::directory> systemPak, gamePak, discPak;
  Node::System root;
  u32 pads[2] = {0, 0};
  std::vector<u8> shown; // the last picture, as `take` writes it
  atomic<u32> pictures = 0;

  auto pak(Node::Object node) -> std::shared_ptr<vfs::directory> override {
    if(node == root) return systemPak;
    if(node->name() == "Mega CD Disc") return discPak;
    return gamePak;
  }
  std::vector<u8> sounds[2]; // the RF5C164's and the disc's
  auto audio(Node::Audio::Stream stream) -> void override {
    u32 which = stream->name() == "PCM" ? 0 : stream->name() == "CD-DA" ? 1 : 2;
    while(stream->pending()) {
      f64 samples[2];
      stream->read(samples);
      if(which == 2) continue;
      auto& sound = sounds[which];
      s32 left = lround(samples[0] * 32768.0), right = lround(samples[1] * 32768.0);
      if(sound.empty() && left == 0 && right == 0) continue;
      for(s32 v : {left, right}) { sound.push_back(v); sound.push_back(v >> 8); }
    }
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
  std::string region = "NTSC-U", device = "Control Pad", memory, disc;
  std::vector<u8> startRom, starts[3];
  u32 size = 0, heard = 0;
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
    else if(name == "start_rom") startRom = bytesOf(value.c_str());
    else if(name == "disc") disc = value;
    else if(name == "vectors") starts[0] = bytesOf(value.c_str());
    else if(name == "master") starts[1] = bytesOf(value.c_str());
    else if(name == "slave") starts[2] = bytesOf(value.c_str());
    else if(name == "heard") heard = atoi(value.c_str());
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

  bool cd = startRom.size();
  if(cd) {
    host.systemPak->append("bios.rom", std::span<const u8>(startRom.data(), startRom.size()));
    std::vector<u8> kept(8192, 0xff);
    static const u8 formatted[65] = "___________\0\0\0\0\x40\0\x7d\0\x7d\0\x7d\0\x7d\0\0\0\0\0\0\0\0SEGA_CD_ROM\0\1\0\0\0RAM_CARTRIDGE___";
    std::copy(formatted, formatted + 64, kept.end() - 64);
    host.systemPak->append("backup.ram", std::span<const u8>(kept.data(), kept.size()));
  }
  bool mars = starts[0].size();
  if(mars) {
    const char* names[3] = {"vector.rom", "sh2.boot.mrom", "sh2.boot.srom"};
    for(u32 k = 0; k < 3; k++) host.systemPak->append(names[k], std::span<const u8>(starts[k].data(), starts[k].size()));
    host.gamePak->setAttribute("mega32x", true);
  }
  MD::option("TMSS", "false");
  if(!MD::load(host.root, string{"[Sega] Mega ", cd ? "CD" : mars ? "32X" : "Drive", " (", region.c_str(), ")"})) { fprintf(stderr, "ares did not load its console\n"); return 1; }
  if(cd) {
    host.discPak = std::make_shared<vfs::directory>();
    auto image = vfs::cdrom::open(string{disc.c_str()});
    if(!image) { fprintf(stderr, "ares did not read the disc\n"); return 1; }
    host.discPak->append("cd.rom", image);
    MD::mcd.tray->allocate();
    MD::mcd.tray->connect();
    for(auto& stream : {MD::mcd.pcm.stream, MD::mcd.cdd.dac.stream}) stream->setResamplerFrequency(stream->frequency()); // each sample as it is
  } else if(auto port = host.root->find<Node::Port>("Cartridge Slot")) { port->allocate(); port->connect(); }
  for(auto name : {"Controller Port 1", "Controller Port 2"}) {
    if(auto port = host.root->find<Node::Port>(name)) { port->allocate(string{device.c_str()}); port->connect(); }
  }
  host.root->power(false);
  for(auto& word : MD::cpu.ram) word = 0;
  for(auto& byte : MD::apu.ram) byte = 0;
  if(cd) {
    for(auto& word : MD::mcd.pram) word = 0;
    for(auto& word : MD::mcd.wram) word = 0;
  }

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
  auto half = [&](u32 v) { out.push_back(v >> 8); out.push_back(v); };
  if(cd) {
    auto& mcd = MD::mcd;
    for(u32 a = 0; a < 0x40000; a++) half(mcd.pram[a]);
    for(u32 a = 0; a < 0x20000; a++) half(mcd.wram[a]);
    for(u32 a = 0; a < 0x2000; a++) out.push_back(mcd.bram[a]);
    for(u32 a = 0; a < 0x2000; a++) half(mcd.cdc.ram[a]);
    for(u32 a = 0; a < 0x10000; a++) out.push_back(mcd.pcm.ram[a]);
    for(u32 a = 0; a < 64; a++) half(mcd.cdd.subcode[a]);
    for(u32 a = 0; a < 32768; a++) half(MD::cpu.ram[a]);
    for(u32 a = 0; a < 32768; a++) half(MD::vdp.vram.memory[a]);
    for(auto& sound : host.sounds) { sound.resize(4 * heard); out.insert(out.end(), sound.begin(), sound.end()); }
  } else if(mars) {
    auto& m32x = MD::m32x;
    out = host.shown;
    for(u32 a = 0; a < 32768; a++) half(MD::cpu.ram[a]);
    for(u32 a = 0; a < 0x20000; a++) half(m32x.sdram[a]);
    for(u32 a = 0; a < 0x20000; a++) half(m32x.vdp.dram[a]);
    for(u32 a = 0; a < 256; a++) half(m32x.vdp.cram[a]);
    for(u32 a = 0; a < 8; a++) half(m32x.communication[a]);
  } else if(scripted.empty()) {
    out = host.shown;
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
