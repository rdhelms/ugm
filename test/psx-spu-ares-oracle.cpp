// The sound unit of ares's PlayStation (https://github.com/ares-emulator/ares, ISC), for the runs of
// checks/psx-spu-ares.ts. test/psx-spu.test.ts fetches ares's sources at the check's revision (never stored here),
// compiles them with this file, and runs it. This file is UGM's own work (MIT OR Apache-2.0).
//
// The unit starts as after power-on, with its memory all 0. It reads commands from standard input, one per line:
// "m A B" writes the bytes B (hexadecimal digits, two a byte) to the memory from address A (hexadecimal) on; "w R D"
// writes the halfword D to register R (1F801C00h + R, both hexadecimal); "d L R" sets the sound of the disc (hexadecimal);
// "s N" makes N samples. After each sample it
// writes each voice's envelope, the voices that have reached their end (4 bytes) and the interrupt's flag (a byte). At
// the end of the input it writes the samples, left and right, but for the last, which ares's audio stream still
// holds (its first two are none of the unit's), and then the memory. Halfwords are little-endian.

#include <ares/ares.hpp>
#include <ps1/ps1.hpp>
#include <ares/resource/resource.hpp>
// ares's own parts that its sources compile together with its front end.
#include <ares/debug/debug.cpp>
#include <nall/gdb/server.cpp>
#include <ares/node/node.cpp>
#include <cmath>
using namespace ares;
namespace PS1 = ares::PlayStation;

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
  std::shared_ptr<vfs::directory> systemPak;
  std::vector<u8> sound;

  auto pak(Node::Object) -> std::shared_ptr<vfs::directory> override { return systemPak; }
  auto audio(Node::Audio::Stream stream) -> void override {
    while(stream->pending()) {
      f64 samples[2];
      stream->read(samples);
      for(f64 sample : samples) {
        s32 v = lrint(sample * 32768.0);
        sound.push_back(v);
        sound.push_back(v >> 8);
      }
    }
  }
};

int main() {
  Host host;
  ares::platform = &host;
  host.systemPak = std::make_shared<vfs::directory>();
  std::vector<u8> bios(512 * 1024);
  host.systemPak->append("bios.rom", std::span<const u8>(bios.data(), bios.size()));
  Node::System root;
  if(!PS1::load(root, "[Sony] PlayStation (NTSC-U)")) { fprintf(stderr, "ares did not load its console\n"); return 1; }
  root->power(false);
  auto& spu = PS1::spu;
  spu.stream->setResamplerFrequency(44100.0);
  for(u32 a = 0; a < spu.ram.size; a++) spu.ram.data[a] = 0;

  std::vector<u8> out;
  auto half = [&](u32 v) { out.push_back(v); out.push_back(v >> 8); };
  static char line[1 << 21], bytes[1 << 21];
  while(fgets(line, sizeof line, stdin)) {
    unsigned a, d;
    if(sscanf(line, "m %x %s", &a, bytes) == 2) {
      for(u32 i = 0; bytes[2 * i]; i++) {
        unsigned v;
        sscanf(bytes + 2 * i, "%2x", &v);
        spu.ram.data[(a + i) & 0x7ffff] = v;
      }
    } else if(sscanf(line, "w %x %x", &a, &d) == 2) {
      spu.writeHalf(0x1f801c00 + a, d);
    } else if(sscanf(line, "d %x %x", &a, &d) == 2) {
      PS1::disc.cdda.sample.left = a;
      PS1::disc.cdda.sample.right = d;
    } else if(sscanf(line, "s %u", &d) == 1) {
      for(u32 i = 0; i < d; i++) {
        spu.sample();
        for(u32 v = 0; v < 24; v++) half(spu.readHalf(0x1f801c0c + 16 * v));
        half(spu.readHalf(0x1f801d9c));
        half(spu.readHalf(0x1f801d9e));
        out.push_back(spu.irq.flag);
      }
    }
  }
  out.insert(out.end(), host.sound.begin() + 8, host.sound.end());
  for(u32 a = 0; a < spu.ram.size; a++) out.push_back(spu.ram.data[a]);
  fwrite(out.data(), 1, out.size(), stdout);
  fflush(stdout);
  _exit(0); // ares's threads have no other end here
}
