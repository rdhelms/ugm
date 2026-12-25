// The picture's output of ares's Nintendo 64, which is paraLLEl-RDP's (MIT, in https://github.com/ares-emulator/ares,
// ares/n64/vulkan/parallel-rdp), for the cases of checks/n64-picture-ares.ts. test/n64-picture-ares.test.ts fetches ares's
// sources at the check's revision (never stored here), compiles them with this file, and runs it. It works by Vulkan, for
// which a driver that needs no graphics card is enough.
//
// Argument: a file of 32-bit numbers: the words of the main memory, how many contents it can have, and for each its
// words and their ninth bits (of a word on bits 3..0); the number of cases, and for each its content, the picture's lines,
// its halves that take turns, and the interface's 14 registers. For each case it writes its dots, 640 a line, red, green and
// blue on bits 23..0. It ends with 3 where there is no Vulkan driver that can run it.

#include "rdp_device.hpp"
#include "context.hpp"
#include "device.hpp"
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <vector>

struct Quiet : Util::LoggingInterface {
  bool log(const char*, const char*, va_list) override { return true; }
};

int main(int argc, char** argv) {
  if(argc != 2) { fprintf(stderr, "usage: file\n"); return 2; }
  std::vector<uint32_t> in;
  FILE* file = fopen(argv[1], "rb");
  if(!file) { fprintf(stderr, "cannot read %s\n", argv[1]); return 1; }
  fseek(file, 0, SEEK_END);
  in.resize(ftell(file) / 4);
  rewind(file);
  if(fread(in.data(), 4, in.size(), file) != in.size()) return 1;
  fclose(file);
  const uint32_t* p = in.data();
  uint32_t words = *p++, kinds = *p++;
  const uint32_t* contents = p;
  p += size_t(words) * 2 * kinds;

  Quiet quiet;
  Util::set_thread_logging_interface(&quiet);
  if(!Vulkan::Context::init_loader(nullptr)) { fprintf(stderr, "no Vulkan\n"); return 3; }
  Vulkan::Context context;
  Vulkan::Device device;
  if(!context.init_instance_and_device(nullptr, 0, nullptr, 0, 0)) { fprintf(stderr, "no Vulkan device\n"); return 3; }
  device.set_context(context);
  device.init_frame_contexts(3);
  auto ram = static_cast<uint32_t*>(aligned_alloc(65536, words * 4));
  auto rdp = std::make_unique<RDP::CommandProcessor>(device, ram, 0, words * 4, words * 2, RDP::COMMAND_PROCESSOR_FLAG_HOST_VISIBLE_HIDDEN_RDRAM_BIT);
  if(!rdp->device_is_supported()) { fprintf(stderr, "a Vulkan device that cannot run it\n"); return 3; }

  uint32_t held = ~0u;
  for(uint32_t cases = *p++; cases; cases--) {
    uint32_t kind = *p++, lines = *p++, halves = *p++;
    if(kind != held) {
      rdp->wait_for_timeline(rdp->signal_timeline());
      const uint32_t* content = contents + size_t(words) * 2 * kind;
      memcpy(ram, content, words * 4);
      auto hidden = static_cast<uint8_t*>(rdp->begin_read_hidden_rdram());
      for(uint32_t i = 0; i < words; i++) hidden[i * 2] = content[words + i] >> 2 & 3, hidden[i * 2 + 1] = content[words + i] & 3;
      rdp->end_write_hidden_rdram();
      held = kind;
    }
    std::vector<uint32_t> dots(640 * lines);
    for(uint32_t half = 0; half < halves; half++) {
      for(uint32_t k = 0; k < 14; k++) rdp->set_vi_register(RDP::VIRegister(k), k == 4 ? half : p[k]);
      RDP::ScanoutOptions options;
      options.upscale_deinterlacing = false;
      std::vector<RDP::RGBA> colors;
      unsigned width = 0, height = 0;
      rdp->scanout_sync(colors, width, height, options);
      if(width && (width != 640 || height != lines)) { fprintf(stderr, "a picture of %u x %u\n", width, height); return 1; }
      // In a picture of two halves, a line of the other half is black.
      for(size_t k = 0; k < colors.size(); k++) dots[k] |= colors[k].r << 16 | colors[k].g << 8 | colors[k].b;
      rdp->begin_frame_context();
    }
    p += 14;
    fwrite(dots.data(), 4, dots.size(), stdout);
  }
  fflush(stdout);
  _Exit(0);
}
