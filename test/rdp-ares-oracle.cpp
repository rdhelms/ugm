// The drawing chip of ares's Nintendo 64, which is paraLLEl-RDP (MIT, in https://github.com/ares-emulator/ares,
// ares/n64/vulkan/parallel-rdp), for the cases of checks/rdp-ares.ts. test/rdp-ares.test.ts fetches ares's sources at the
// check's revision (never stored here), compiles them with this file, and runs it. It draws by Vulkan, for which a driver
// that needs no graphics card is enough.
//
// Argument: a file of 64-bit numbers: the number of cases, and for each the number of what the main memory holds, the
// number of commands' words, and those words. For each case it writes a digest of the main memory, one of its ninth
// bits, and one of the texture memory. It ends with 3 where there is no Vulkan driver that can run it.

#include "rdp_device.hpp"
#include "context.hpp"
#include "device.hpp"
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <vector>

static constexpr uint32_t WORDS = 32768;

struct Digest {
  uint32_t a = 1, b = 2;
  void put(uint32_t v) {
    a = (a ^ v) * 0x01000193;
    b = (b ^ a >> 15) * 0x85ebca6b;
  }
  uint64_t value() const { return uint64_t(a) << 32 | b; }
};

static uint32_t wordAt(uint32_t i, uint32_t fill) {
  uint32_t x = ((i * 8 + fill) ^ 0x5bd1e995) * 0x9e3779b1;
  x = (x ^ x >> 15) * 0x85ebca6b;
  return x ^ x >> 13;
}

// The 64-bit words of each command.
static uint32_t lengthOf(uint32_t op) {
  static const uint32_t triangle[8] = {4, 6, 12, 14, 12, 14, 20, 22};
  return op >= 8 && op < 16 ? triangle[op - 8] : op == 0x24 || op == 0x25 ? 2 : 1;
}

struct Quiet : Util::LoggingInterface {
  bool log(const char*, const char*, va_list) override { return true; }
};

int main(int argc, char** argv) {
  if(argc != 2) { fprintf(stderr, "usage: file\n"); return 2; }
  std::vector<uint64_t> in, out;
  FILE* file = fopen(argv[1], "rb");
  if(!file) { fprintf(stderr, "cannot read %s\n", argv[1]); return 1; }
  for(uint64_t v; fread(&v, 8, 1, file) == 1;) in.push_back(v);
  fclose(file);

  // One program for every state, in place of one that is compiled for each.
  setenv("PARALLEL_RDP_UBERSHADER", "1", 1);
  Quiet quiet;
  Util::set_thread_logging_interface(&quiet);
  if(!Vulkan::Context::init_loader(nullptr)) { fprintf(stderr, "no Vulkan\n"); return 3; }
  Vulkan::Context context;
  Vulkan::Device device;
  if(!context.init_instance_and_device(nullptr, 0, nullptr, 0, 0)) { fprintf(stderr, "no Vulkan device\n"); return 3; }
  device.set_context(context);
  device.init_frame_contexts(3);
  auto ram = static_cast<uint32_t*>(aligned_alloc(65536, WORDS * 4));
  auto rdp = std::make_unique<RDP::CommandProcessor>(device, ram, 0, WORDS * 4, WORDS * 2,
    RDP::COMMAND_PROCESSOR_FLAG_HOST_VISIBLE_HIDDEN_RDRAM_BIT | RDP::COMMAND_PROCESSOR_FLAG_HOST_VISIBLE_TMEM_BIT);
  if(!rdp->device_is_supported()) { fprintf(stderr, "a Vulkan device that cannot run it\n"); return 3; }

  size_t at = 1;
  for(uint64_t k = 0; k < in[0]; k++) {
    uint32_t fill = in[at++];
    uint32_t count = in[at++];
    rdp->wait_for_timeline(rdp->signal_timeline());
    for(uint32_t i = 0; i < WORDS; i++) ram[i] = wordAt(i, fill);
    auto hidden = static_cast<uint8_t*>(rdp->begin_read_hidden_rdram());
    memset(hidden, 0, WORDS * 2);
    rdp->end_write_hidden_rdram();
    memset(rdp->get_tmem(), 0, 4096);
    for(uint32_t i = 0; i < count;) {
      uint32_t length = lengthOf(in[at + i] >> 56 & 63);
      std::vector<uint32_t> words;
      for(uint32_t j = 0; j < length; j++) {
        words.push_back(in[at + i + j] >> 32);
        words.push_back(in[at + i + j]);
      }
      if((in[at + i] >> 56 & 63) >= 8) rdp->enqueue_command(length * 2, words.data());
      i += length;
    }
    at += count;
    rdp->wait_for_timeline(rdp->signal_timeline());
    Digest memory, ninth, texture;
    for(uint32_t i = 0; i < WORDS; i++) memory.put(ram[i]);
    hidden = static_cast<uint8_t*>(rdp->begin_read_hidden_rdram());
    for(uint32_t i = 0; i < WORDS; i++) {
      uint32_t bits = (hidden[i * 2] & 3) << 2 | (hidden[i * 2 + 1] & 3);
      if(bits) ninth.put(bits << 24 | i);
    }
    auto tmem = static_cast<uint32_t*>(rdp->get_tmem());
    for(uint32_t i = 0; i < 1024; i++) texture.put(tmem[i]);
    out.push_back(memory.value());
    out.push_back(ninth.value());
    out.push_back(texture.value());
    if(k % 16 == 15) rdp->begin_frame_context();
  }
  fwrite(out.data(), 8, out.size(), stdout);
  fflush(stdout);
  _Exit(0);
}
