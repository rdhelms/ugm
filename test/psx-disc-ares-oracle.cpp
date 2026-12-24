// The disc drive of ares's PlayStation (https://github.com/ares-emulator/ares, ISC), for the runs of
// checks/playstation-drive-ares.ts. test/psx-disc.test.ts fetches ares's sources at the check's revision (never stored
// here), compiles them with this file, and runs it. This file is UGM's own work (MIT OR Apache-2.0).
//
// Its argument is the disc's cue sheet. It reads a run's steps from standard input, one a line, and writes a line for each
// answer of the drive and each span of sound, as DriveAlone in the check does. The drive runs alone, 8 clocks at a time.

#include <ares/ares.hpp>
#include <ps1/ps1.hpp>
#include <ares/resource/resource.hpp>
// ares's own parts that its sources compile together with its front end.
#include <ares/debug/debug.cpp>
#include <nall/gdb/server.cpp>
#include <ares/node/node.cpp>
#include <nall/vfs/cdrom.hpp>
#include <sstream>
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
  std::shared_ptr<vfs::directory> systemPak, discPak;
  auto pak(Node::Object node) -> std::shared_ptr<vfs::directory> override { return node->name() == "PlayStation Disc" ? discPak : systemPak; }
};

int phase = 0;
bool silent = true;
s16 left, right;

// The time of a sample, and the sample that the sound unit takes then.
void samples(unsigned n) {
  auto& disc = PS1::disc;
  while(n--) {
    for(unsigned i = 0; i < 96; i++) {
      bool none = disc.cdxa.samples.empty();
      disc.step(8);
      // ares's filter turns through the silence before a sound; UGM's starts with the sound. So that both begin at the same
      // of its 6 places, ares's, which holds only silence then, is set to its start when a sound begins.
      if(none && !disc.cdxa.samples.empty() && silent) {
        disc.cdxa.resampler = {};
        disc.cdxa.resampler.phase = 6;
        silent = false;
      }
    }
    disc.cdxa.pullSample();
    left = disc.cdda.sample.left + disc.cdxa.sample.left;
    right = disc.cdda.sample.right + disc.cdxa.sample.right;
  }
}

int flag() { return PS1::disc.readByte(0x1f801803) & 7; }
void write(int address, int value) { PS1::disc.writeByte(0x1f801800 + address, value); }

void answer(int bytes) {
  auto& disc = PS1::disc;
  write(0, 1);
  for(int i = 0; i < 6 * 44100 && !flag(); i++) samples(1);
  int kind = flag();
  if(!kind) { write(0, 0); printf("i none\n"); return; }
  printf("i %d ", kind);
  for(u32 i = 0, n = disc.fifo.responseLength; i < n; i++) printf("%02x", (int)disc.readByte(0x1f801801));
  write(0, 0);
  if(bytes) {
    write(3, 0x80);
    printf(" ");
    for(int i = 0; i < bytes; i++) printf("%02x", (int)disc.readByte(0x1f801802));
    write(3, 0);
  }
  printf("\n");
  write(0, 1);
  write(3, 0x1f);
  write(0, 0);
}

int main(int argc, char** argv) {
  Host host;
  ares::platform = &host;
  host.systemPak = std::make_shared<vfs::directory>();
  host.discPak = std::make_shared<vfs::directory>();
  std::vector<u8> bios(512 * 1024);
  host.systemPak->append("bios.rom", std::span<const u8>(bios.data(), bios.size()));
  auto image = vfs::cdrom::open(argv[1]);
  if(!image) { fprintf(stderr, "ares did not read the disc\n"); return 1; }
  host.discPak->append("cd.rom", image);
  Node::System root;
  if(!PS1::load(root, "[Sony] PlayStation (NTSC-U)")) { fprintf(stderr, "ares did not load its console\n"); return 1; }
  PS1::disc.tray->allocate();
  PS1::disc.tray->connect();
  root->power(false);
  samples(10);

  static char line[4096];
  while(fgets(line, sizeof line, stdin)) {
    std::istringstream in(line);
    char kind;
    in >> kind;
    std::vector<int> n;
    for(int v; in >> v;) n.push_back(v);
    if(kind == 'c') {
      for(size_t i = 1; i < n.size(); i++) write(2, n[i]);
      write(1, n[0]);
      answer(0);
      // ares plays what is left of the last sector after a seek, before the first new one; here that is silence.
      if(n[0] == 3 && PS1::disc.drive.seeking) {
        memory::fill(PS1::disc.drive.sector.data, sizeof PS1::disc.drive.sector.data);
        PS1::disc.drive.sector.offset = 0;
      }
    } else if(kind == 'i' || kind == 'd') {
      for(int i = 0; i < n[0]; i++) answer(kind == 'd' ? n[1] : 0);
    } else if(kind == 'r') {
      write(0, n[0]);
      write(n[1], n[2]);
      write(0, 0);
    } else if(kind == 'w') {
      samples(n[0]);
    } else if(kind == 's') {
      std::vector<s16> out;
      for(int i = 0; i < 6 * 44100 && (int)out.size() < 2 * n[0]; i++) {
        samples(1);
        if(out.empty() && !left && !right) continue;
        out.push_back(left);
        out.push_back(right);
      }
      printf("s %d ", (int)out.size() / 2);
      out.resize(2 * n[0]);
      for(s16 v : out) printf("%02x%02x", v & 0xff, v >> 8 & 0xff);
      printf("\n");
    }
  }
  fflush(stdout);
  _exit(0); // ares's threads have no other end here
}
