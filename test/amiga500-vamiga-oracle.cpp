// Runs the emulator vAmiga (https://github.com/dirkwhoffmann/vAmiga, its core MPL-2.0; test/amiga500-vamiga.test.ts
// fetches and builds it, and this project never stores or distributes it) as the check checks/amiga500-vamiga.ts sets
// up its Amiga 500, without its threads: instruction after instruction until its beam has returned to the top `frames`
// times.
//
//   amiga500-vamiga-oracle <ROM file> <ADF file, or an empty string> <frames> <output file>
//
// The output is the picture that is then complete (the 716 x 285 pixels from line 26 and a quarter colour clock 124 on,
// a byte from 0 to 15 for each of red, green and blue), then the 512 KiB of the chip RAM.
//
// vAmiga's classes keep the beam's position and the finished picture private, and it offers no way to run it to an exact
// frame, so its headers are read here with every member public.

#include <algorithm>
#include <any>
#include <atomic>
#include <condition_variable>
#include <filesystem>
#include <fstream>
#include <functional>
#include <future>
#include <iostream>
#include <map>
#include <memory>
#include <mutex>
#include <optional>
#include <random>
#include <span>
#include <sstream>
#include <thread>
#include <variant>
#include <vector>
#define private public
#define protected public
#include "vaconfig.h"
#include "Emulator.h"
#include "Amiga.h"
#undef private
#undef protected

using namespace vamiga;

int main(int argc, char **argv) {
  if (argc != 5) return 2;
  try {
    auto *emulator = new Emulator();
    emulator->initialize();
    Amiga &amiga = emulator->main;
    amiga.regressionTester.apply(RegressionScheme::A500_OCS_1MB);
    amiga.set(Opt::RTC_MODEL, (i64)RTCRevision::NONE);
    emulator->set(Opt::MON_PALETTE, (i64)Palette::RGB);
    emulator->set(Opt::DENISE_CLX_SPR_SPR, 1);
    emulator->set(Opt::DENISE_CLX_SPR_PLF, 1);
    emulator->set(Opt::DENISE_CLX_PLF_PLF, 1);
    amiga.mem.loadRom(fs::path(argv[1]));
    if (argv[2][0]) amiga.df0.swapDisk(fs::path(argv[2]));
    const long frames = std::stol(argv[3]);
    amiga.powerOn();
    amiga.run();
    while (amiga.agnus.pos.frame < frames) amiga.cpu.execute();
    std::ofstream out(argv[4], std::ios::binary);
    const Texel *picture = amiga.denise.pixelEngine.stablePtr();
    for (long y = 26; y < 26 + 285; y++) for (long x = 124; x < 124 + 716; x++) {
      const u8 *pixel = (const u8 *)&picture[y * HPIXELS + x];
      for (int c = 0; c < 3; c++) out.put((char)(pixel[c] >> 4));
    }
    out.write((const char *)amiga.mem.chip, 0x80000);
    if (!out) return 1;
  } catch (std::exception &e) {
    std::cerr << e.what() << "\n";
    return 1;
  }
  _Exit(0); // without stopping the threads that its classes would have started
}
