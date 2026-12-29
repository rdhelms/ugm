// Runs a script on the Saturn of Ymir (https://github.com/StrikerX3/Ymir), as a program of its own, and writes what the script asks for.
//
//   saturn-ymir-oracle SCRIPT OUTPUT [ROM [DISC]]
//
// SCRIPT is a row of 32-bit numbers of this host: orders, each followed by what it needs.
//   1 ADDRESS COUNT, then COUNT numbers    writes 16 bits of each, at ADDRESS and every second address after it
//   2 COUNT                                runs COUNT pictures
//   3                                      writes out the last picture: its width, its height, its dots
//   4 ADDRESS COUNT                        writes out COUNT numbers of 16 bits read from ADDRESS on, each as 32 bits
//   5                                      writes out the picture that the VDP1 is drawing: 131,072 numbers
//   6                                      writes out every sample of the sound since the last such order: their number, then each
//   7 ADDRESS COUNT, then COUNT numbers    as 1, with 32 bits each, at every fourth address
//   8 PAD BITS                             which buttons of the pad 0 or 1 are held from now on: bits 12..0 are right, left, down, up, Start, A, C, B, R, X, Y, Z, L
//   10 ADDRESS COUNT                       reads ADDRESS COUNT times, 32 bits each, and writes them out
// ROM is a start-up ROM of 512 KiB; without it, the Saturn's processor stands still. DISC is a disc's image.

#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iterator>
#include <memory>
#include <vector>

#include <ymir/media/loader/loader.hpp>
#include <ymir/sys/saturn.hpp>

static std::vector<uint32_t> picture, sound;
static uint32_t width, height;
static uint32_t held[2];

int main(int argc, char** argv) {
  std::ifstream in(argv[1], std::ios::binary);
  std::vector<char> bytes((std::istreambuf_iterator<char>(in)), {});
  const uint32_t* order = reinterpret_cast<const uint32_t*>(bytes.data());
  const uint32_t* end = order + bytes.size() / 4;
  std::ofstream out(argv[2], std::ios::binary);
  const auto put = [&](uint32_t v) { out.write(reinterpret_cast<const char*>(&v), 4); };

  auto saturn = std::make_unique<ymir::Saturn>();
  saturn->configuration.swRenderer.threadedVDP1 = false;
  saturn->configuration.swRenderer.threadedVDP2 = false;
  saturn->configuration.swRenderer.threadedDeinterlacer = false;
  saturn->EnableSH2CacheEmulation(true);
  saturn->VDP.SetSoftwareRenderCallback({nullptr, [](uint32_t* dots, uint32_t w, uint32_t h, void*) {
    width = w;
    height = h;
    picture.assign(dots, dots + w * h);
  }});
  saturn->SCSP.SetSampleCallback({nullptr, [](int16_t left, int16_t right, void*) {
    sound.push_back(uint32_t(uint16_t(left)) << 16 | uint16_t(right));
  }});
  const auto plug = [&](auto& port, auto callback) {
    port.ConnectControlPad();
    port.SetPeripheralReportCallback({nullptr, callback});
  };
  plug(saturn->SMPC.GetPeripheralPort1(), [](ymir::peripheral::PeripheralReport& report, void*) { report.report.controlPad.buttons = static_cast<ymir::peripheral::Button>(uint16_t(~(held[0] << 3) & 0xFFF8)); });
  plug(saturn->SMPC.GetPeripheralPort2(), [](ymir::peripheral::PeripheralReport& report, void*) { report.report.controlPad.buttons = static_cast<ymir::peripheral::Button>(uint16_t(~(held[1] << 3) & 0xFFF8)); });
  if (argc > 3) {
    static std::array<uint8_t, ymir::sys::kIPLSize> rom{};
    std::ifstream file(argv[3], std::ios::binary);
    file.read(reinterpret_cast<char*>(rom.data()), rom.size());
    saturn->LoadIPL(std::span<uint8_t, ymir::sys::kIPLSize>(rom));
  }
  if (argc > 4) {
    ymir::media::Disc disc;
    if (!ymir::media::LoadDisc(argv[4], disc, false, [](auto, auto text) { std::fprintf(stderr, "%s\n", std::string(text).c_str()); })) {
      std::fprintf(stderr, "the disc cannot be read\n");
      return 1;
    }
    saturn->LoadDisc(std::move(disc));
  }
  saturn->Reset(true);

  while (order < end) {
    switch (*order++) {
      case 1: {
        const uint32_t at = *order++, count = *order++;
        for (uint32_t i = 0; i < count; i++) saturn->mainBus.Write<uint16_t>(at + 2 * i, uint16_t(*order++));
        break;
      }
      case 7: {
        const uint32_t at = *order++, count = *order++;
        for (uint32_t i = 0; i < count; i++) saturn->mainBus.Write<uint32_t>(at + 4 * i, *order++);
        break;
      }
      case 2:
        for (uint32_t n = *order++; n > 0; n--) saturn->RunFrame();
        break;
      case 3:
        put(width);
        put(height);
        out.write(reinterpret_cast<const char*>(picture.data()), 4 * picture.size());
        break;
      case 4: {
        const uint32_t at = *order++, count = *order++;
        for (uint32_t i = 0; i < count; i++) put(saturn->mainBus.Read<uint16_t>(at + 2 * i));
        break;
      }
      case 10: {
        const uint32_t at = *order++, count = *order++;
        for (uint32_t i = 0; i < count; i++) put(saturn->mainBus.Read<uint32_t>(at));
        break;
      }
      case 5: {
        const auto dots = saturn->VDP.VDP1GetDrawFramebuffer();
        for (size_t i = 0; i + 1 < dots.size(); i += 2) put(uint32_t(dots[i]) << 8 | dots[i + 1]);
        break;
      }
      case 6:
        put(uint32_t(sound.size()));
        out.write(reinterpret_cast<const char*>(sound.data()), 4 * sound.size());
        sound.clear();
        break;
      case 8: {
        const uint32_t pad = *order++;
        held[pad & 1] = *order++;
        break;
      }
      default: std::fprintf(stderr, "an order that is not one\n"); return 1;
    }
  }
  return 0;
}
