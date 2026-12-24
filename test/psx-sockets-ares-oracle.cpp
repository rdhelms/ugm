// The controller ports of ares's PlayStation (https://github.com/ares-emulator/ares, ISC), for the runs of
// checks/playstation-sockets-ares.ts. test/psx-sockets.test.ts fetches ares's sources at the check's revision (never stored
// here), compiles them with this file, and runs it. This file is UGM's own work (MIT OR Apache-2.0).
//
// It has a DualShock and a memory card in each socket. It reads a run's steps from standard input, one a line, and writes a
// line for each "say", as SocketsAlone in the check does. Its argument is the clocks of one step.

#include <ares/ares.hpp>
#include <ps1/ps1.hpp>
#include <ares/resource/resource.hpp>
// ares's own parts that its sources compile together with its front end.
#include <ares/debug/debug.cpp>
#include <nall/gdb/server.cpp>
#include <ares/node/node.cpp>
#include <sstream>
#include <unistd.h>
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
  std::shared_ptr<vfs::directory> systemPak, cardPak;
  auto pak(Node::Object node) -> std::shared_ptr<vfs::directory> override { return node->name() == "Memory Card" ? cardPak : systemPak; }
};

const int PATIENCE = 40000;
int clocks;
void step(int n) { for(int i = 0; i < n; i += clocks) PS1::peripheral.step(clocks); }
void write(int address, int value) { PS1::peripheral.writeHalf(0x1f801040 + address, value); }

int main(int argc, char** argv) {
  // ares writes notes of its own to the standard output.
  FILE* out = fdopen(dup(1), "w");
  freopen("/dev/null", "w", stdout);
  clocks = atoi(argv[1]);
  Host host;
  ares::platform = &host;
  host.systemPak = std::make_shared<vfs::directory>();
  host.cardPak = std::make_shared<vfs::directory>();
  std::vector<u8> bios(512 * 1024);
  host.systemPak->append("bios.rom", std::span<const u8>(bios.data(), bios.size()));
  Node::System root;
  if(!PS1::load(root, "[Sony] PlayStation (NTSC-U)")) { fprintf(stderr, "ares did not load its console\n"); return 1; }
  PS1::PeripheralPort* pads[] = {&PS1::controllerPort1, &PS1::controllerPort2};
  PS1::PeripheralPort* cards[] = {&PS1::memoryCardPort1, &PS1::memoryCardPort2};
  for(int k = 0; k < 2; k++) {
    pads[k]->port->allocate("DualShock");
    pads[k]->port->connect();
    // ares describes the time after which the pad starts anew, and at this revision never lets it pass: its one constructor
    // that names the counter is not the one that makes the pad.
    auto pad = (PS1::DualShock*)pads[k]->device.get();
    pad->timer = &pad->watchdogRemaining;
    cards[k]->port->allocate("Memory Card");
    cards[k]->port->connect();
  }
  root->power(false);
  write(0x8, 0x0d);
  write(0xe, 0x88);

  static char line[4096];
  while(fgets(line, sizeof line, stdin)) {
    std::istringstream in(line);
    std::string kind;
    in >> kind;
    std::vector<int> n;
    for(int v; in >> v;) n.push_back(v);
    if(kind == "say") {
      write(0xa, 0x1003 | n[0] << 13);
      for(size_t i = 1; i < n.size(); i++) {
        write(0x0, n[i]);
        for(int c = 0; c < PATIENCE && !(PS1::peripheral.readHalf(0x1f801044) & 2); c += clocks) step(clocks);
        fprintf(out, "%s%02x", i > 1 ? " " : "", (int)PS1::peripheral.readHalf(0x1f801040) & 0xff);
        int passed = 0;
        while(passed < PATIENCE && !(PS1::peripheral.readHalf(0x1f801044) & 0x80)) { step(clocks); passed += clocks; }
        if(passed < PATIENCE) clocks == 1 ? fprintf(out, "+%d", passed) : fprintf(out, "+");
        step(100);
      }
      fprintf(out, "\n");
    } else if(kind == "off") {
      write(0xa, 0);
    } else if(kind == "wait") {
      step(n[0]);
    } else if(kind == "hold") {
      auto pad = (PS1::DualShock*)pads[n[0]]->device.get();
      Node::Input::Button buttons[] = {pad->select, pad->l3, pad->r3, pad->start, pad->up, pad->right, pad->down, pad->left,
        pad->l2, pad->r2, pad->l1, pad->r1, pad->triangle, pad->circle, pad->cross, pad->square, pad->mode};
      for(int b = 0; b < 17; b++) buttons[b]->setValue(n[1] >> b & 1);
      Node::Input::Axis axes[] = {pad->lx, pad->ly, pad->rx, pad->ry};
      for(int a = 0; a < 4; a++) axes[a]->setValue(n[2 + a] * 32767);
    }
  }
  fflush(out);
  _exit(0); // ares's threads have no other end here
}
