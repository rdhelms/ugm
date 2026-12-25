// Runs a libretro core on a file and writes what checks/amiga1200-puae.ts compares: its memory and some of its pictures.
//
//   amiga1200-puae-oracle CORE DIRECTORY CONTENT OUTPUT FIRST EVERY COUNT [OPTION=VALUE ...]
//
// DIRECTORY is where the core looks for its start-up ROM. OUTPUT.pictures receives COUNT pictures, FIRST and each
// EVERY-th after it, one after the other: the width and the height as 32-bit numbers of this host, then the pixels, a
// byte each for red, green and blue. FIRST counts from 0, or, written as +N, from the first picture that is white in its
// middle. OUTPUT.ram receives the core's system memory after the last of them. Compiled with the core's own libretro.h.

#include <cstdarg>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <map>
#include <string>
#include <vector>
#include <dlfcn.h>
#include "libretro.h"

static std::map<std::string, std::string> options;
static std::string directory;
static std::vector<uint8_t> picture;
static uint32_t width, height;

static void log_line(retro_log_level level, const char* text, ...) {
  if (level < RETRO_LOG_ERROR) return;
  va_list args;
  va_start(args, text);
  vfprintf(stderr, text, args);
  va_end(args);
}

static bool environment(unsigned command, void* data) {
  switch (command) {
    case RETRO_ENVIRONMENT_GET_SYSTEM_DIRECTORY:
    case RETRO_ENVIRONMENT_GET_SAVE_DIRECTORY:
    case RETRO_ENVIRONMENT_GET_CORE_ASSETS_DIRECTORY:
      *static_cast<const char**>(data) = directory.c_str();
      return true;
    case RETRO_ENVIRONMENT_SET_PIXEL_FORMAT:
      return *static_cast<retro_pixel_format*>(data) == RETRO_PIXEL_FORMAT_XRGB8888;
    case RETRO_ENVIRONMENT_GET_LOG_INTERFACE:
      static_cast<retro_log_callback*>(data)->log = log_line;
      return true;
    case RETRO_ENVIRONMENT_GET_CORE_OPTIONS_VERSION:
      *static_cast<unsigned*>(data) = 0;
      return true;
    case RETRO_ENVIRONMENT_SET_VARIABLES:
      // Each is "description; first|second|...": the first is the option's value unless one was given.
      for (auto v = static_cast<retro_variable*>(data); v->key; v++) {
        const std::string all = v->value ? v->value : "";
        const size_t from = all.find("; ");
        if (from != std::string::npos) options.insert({v->key, all.substr(from + 2, all.find('|', from) - from - 2)});
      }
      return true;
    case RETRO_ENVIRONMENT_GET_VARIABLE: {
      auto v = static_cast<retro_variable*>(data);
      const auto found = options.find(v->key);
      v->value = found == options.end() ? nullptr : found->second.c_str();
      return found != options.end();
    }
    case RETRO_ENVIRONMENT_GET_VARIABLE_UPDATE:
      *static_cast<bool*>(data) = false;
      return true;
    default:
      return false;
  }
}

static void video(const void* data, unsigned w, unsigned h, size_t pitch) {
  if (!data) return;
  width = w;
  height = h;
  picture.resize(size_t(w) * h * 3);
  uint8_t* to = picture.data();
  for (unsigned y = 0; y < h; y++) {
    auto line = reinterpret_cast<const uint32_t*>(static_cast<const uint8_t*>(data) + y * pitch);
    for (unsigned x = 0; x < w; x++) *to++ = line[x] >> 16, *to++ = line[x] >> 8, *to++ = line[x];
  }
}
static void sample(int16_t, int16_t) {}
static size_t samples(const int16_t*, size_t n) { return n; }
static void poll() {}
static int16_t input(unsigned, unsigned, unsigned, unsigned) { return 0; }

static FILE* create(const std::string& name) {
  FILE* f = fopen(name.c_str(), "wb");
  if (!f) { perror(name.c_str()); exit(1); }
  return f;
}

static bool white() {
  if (picture.empty()) return false;
  const uint8_t* middle = &picture[(size_t(height / 2) * width + width / 2) * 3];
  return middle[0] == 255 && middle[1] == 255 && middle[2] == 255;
}

int main(int argc, char** argv) {
  if (argc < 8) return 2;
  directory = argv[2];
  const std::string output = argv[4];
  const bool after_white = argv[5][0] == '+';
  const int first = atoi(argv[5]), every = atoi(argv[6]), count = atoi(argv[7]);
  for (int k = 8; k < argc; k++) {
    const std::string pair = argv[k];
    const size_t at = pair.find('=');
    options[pair.substr(0, at)] = pair.substr(at + 1);
  }
  void* core = dlopen(argv[1], RTLD_NOW);
  if (!core) { fprintf(stderr, "%s\n", dlerror()); return 1; }
#define CALL(name) reinterpret_cast<decltype(&name)>(dlsym(core, #name))
  CALL(retro_set_environment)(environment);
  CALL(retro_set_video_refresh)(video);
  CALL(retro_set_audio_sample)(sample);
  CALL(retro_set_audio_sample_batch)(samples);
  CALL(retro_set_input_poll)(poll);
  CALL(retro_set_input_state)(input);
  CALL(retro_init)();
  retro_game_info game = {argv[3], nullptr, 0, nullptr};
  if (!CALL(retro_load_game)(&game)) { fprintf(stderr, "the core refuses %s\n", argv[3]); return 1; }
  FILE* pictures = create(output + ".pictures");
  int from = after_white ? -1 : 0;
  for (int k = 0, taken = 0; taken < count; k++) {
    if (from < 0 && k == 1000) { fprintf(stderr, "no picture is white\n"); return 1; }
    CALL(retro_run)();
    if (from < 0 && white()) from = k;
    if (from < 0 || k < from + first || (k - from - first) % every != 0) continue;
    fwrite(&width, 4, 1, pictures);
    fwrite(&height, 4, 1, pictures);
    fwrite(picture.data(), 1, picture.size(), pictures);
    taken++;
  }
  fclose(pictures);
  FILE* ram = create(output + ".ram");
  fwrite(CALL(retro_get_memory_data)(RETRO_MEMORY_SYSTEM_RAM), 1, CALL(retro_get_memory_size)(RETRO_MEMORY_SYSTEM_RAM), ram);
  fclose(ram);
  fflush(nullptr);
  _Exit(0); // the core's own end may wait for its threads
}
