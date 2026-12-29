// Runs a program on the Dreamcast of Flycast (https://github.com/flyinghead/flycast), as a program of its own, through the interface
// that its library offers to any program (libretro.h, MIT), and writes what the script asks for. Nothing is drawn: what Flycast
// asks of a graphics card goes nowhere, and only the console's memory is read.
//
//   dreamcast-flycast-oracle LIBRARY SCRIPT OUTPUT PROGRAM FOLDER
//
// SCRIPT is a row of 32-bit numbers of this host: orders, each followed by what it needs.
//   2 COUNT            runs COUNT pictures
//   4 ADDRESS COUNT    writes out COUNT numbers of 32 bits from ADDRESS in the main memory on
//   8 BITS             which buttons of the first pad are held from now on, by the numbers of machines/dreamcast's
// PROGRAM is an ELF file or a disc's list of tracks; FOLDER is an empty folder that Flycast may write to.

#include <cstdint>
#include <cstdarg>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iterator>
#include <map>
#include <string>
#include <vector>
#include <dlfcn.h>

#include <libretro.h>

static uint32_t held;
static std::string folder;
static std::map<std::string, std::string> settings;
static retro_hw_render_callback hardware;

static intptr_t nothing() { return 0; }
static const char* text(unsigned name) { return name == 0x8B8C ? "4.60" : name == 0x1F02 ? "4.6.0" : name == 0x1F03 ? "" : "none"; }
static void whole(unsigned name, int* v) { *v = name == 0x821B ? 4 : name == 0x821C ? 6 : name == 0x0D33 || name == 0x84E8 ? 16384 : name == 0x821D ? 0 : name == 0x87FE ? 1 : 16; }
static void real(unsigned, float* v) { *v = 1; }
static void names(int count, unsigned* v) { static unsigned last; for (int i = 0; i < count; i++) v[i] = ++last; }
static unsigned a_name() { static unsigned last = 1000; return ++last; }
static unsigned well(unsigned) { return 0x8CD5; }
static void yes(unsigned, unsigned, int* v) { *v = 1; }
static void* mapped(unsigned, intptr_t, intptr_t, unsigned) { static std::vector<char> v(64 << 20); return v.data(); }
static void* mapped_whole(unsigned, unsigned) { return mapped(0, 0, 0, 0); }

static retro_proc_address_t graphics(const char* name) {
  static const std::map<std::string, void*> known = {
    {"glGetString", (void*)text}, {"glGetIntegerv", (void*)whole}, {"glGetFloatv", (void*)real}, {"glCreateShader", (void*)a_name}, {"glCreateProgram", (void*)a_name},
    {"glCheckFramebufferStatus", (void*)well}, {"glGetShaderiv", (void*)yes}, {"glGetProgramiv", (void*)yes}, {"glMapBufferRange", (void*)mapped}, {"glMapBuffer", (void*)mapped_whole},
    {"glGenTextures", (void*)names}, {"glGenBuffers", (void*)names}, {"glGenFramebuffers", (void*)names}, {"glGenRenderbuffers", (void*)names}, {"glGenVertexArrays", (void*)names}, {"glGenSamplers", (void*)names}, {"glGenQueries", (void*)names},
  };
  const auto it = known.find(name);
  return reinterpret_cast<retro_proc_address_t>(it == known.end() ? (void*)nothing : it->second);
}
static uintptr_t frame_buffer() { return 0; }
static void said(retro_log_level level, const char* form, ...) {
  if (level < RETRO_LOG_ERROR) return;
  va_list v;
  va_start(v, form);
  std::vfprintf(stderr, form, v);
  va_end(v);
}

static bool changed = true; // the settings have not been read since the pads were plugged in

static bool environment(unsigned what, void* data) {
  switch (what) {
    case RETRO_ENVIRONMENT_GET_SYSTEM_DIRECTORY:
    case RETRO_ENVIRONMENT_GET_SAVE_DIRECTORY: *static_cast<const char**>(data) = folder.c_str(); return true;
    case RETRO_ENVIRONMENT_GET_LOG_INTERFACE: static_cast<retro_log_callback*>(data)->log = said; return true;
    case RETRO_ENVIRONMENT_SET_PIXEL_FORMAT: return true;
    case RETRO_ENVIRONMENT_GET_VARIABLE: {
      auto v = static_cast<retro_variable*>(data);
      const auto it = settings.find(v->key);
      v->value = it == settings.end() ? nullptr : it->second.c_str();
      return v->value != nullptr;
    }
    case RETRO_ENVIRONMENT_GET_VARIABLE_UPDATE: *static_cast<bool*>(data) = hardware.context_reset && changed; if (hardware.context_reset) changed = false; return true;
    case RETRO_ENVIRONMENT_SET_HW_RENDER: {
      auto c = static_cast<retro_hw_render_callback*>(data);
      c->get_proc_address = graphics;
      c->get_current_framebuffer = frame_buffer;
      hardware = *c;
      return c->context_type == RETRO_HW_CONTEXT_OPENGL || c->context_type == RETRO_HW_CONTEXT_OPENGL_CORE;
    }
    default: return false;
  }
}

int main(int argc, char** argv) {
  if (argc < 6) return 2;
  void* library = dlopen(argv[1], RTLD_NOW);
  if (!library) { std::fprintf(stderr, "%s\n", dlerror()); return 1; }
#define FROM(name) const auto name = reinterpret_cast<decltype(&::name)>(dlsym(library, #name))
  FROM(retro_set_environment); FROM(retro_set_video_refresh); FROM(retro_set_audio_sample); FROM(retro_set_audio_sample_batch); FROM(retro_set_input_poll);
  FROM(retro_set_input_state); FROM(retro_init); FROM(retro_load_game); FROM(retro_run); FROM(retro_get_memory_data); FROM(retro_get_memory_size); FROM(retro_set_controller_port_device);
  std::ifstream in(argv[2], std::ios::binary);
  std::vector<char> bytes((std::istreambuf_iterator<char>(in)), {});
  const uint32_t* order = reinterpret_cast<const uint32_t*>(bytes.data());
  const uint32_t* end = order + bytes.size() / 4;
  std::ofstream out(argv[3], std::ios::binary);
  const auto put = [&](uint32_t v) { out.write(reinterpret_cast<const char*>(&v), 4); };
  folder = argv[5];
  for (const std::string of : {"reicast_", "flycast_"}) {
    settings[of + "threaded_rendering"] = "disabled";
    settings[of + "hle_bios"] = "enabled";
    settings[of + "cable_type"] = "VGA (RGB)";
    settings[of + "region"] = "USA";
    settings[of + "broadcast"] = "NTSC";
    settings[of + "language"] = "English";
    settings[of + "device_port1_slot1"] = "VMU";
    for (const char* slot : {"1_slot2", "2_slot1", "2_slot2"}) settings[of + "device_port" + slot] = "None";
    settings[of + "enable_dsp"] = "enabled";
    settings[of + "gdrom_fast_loading"] = "disabled";
    settings[of + "delay_frame_swapping"] = "disabled";
  }
  retro_set_environment(environment);
  retro_set_video_refresh([](const void*, unsigned, unsigned, size_t) {});
  retro_set_audio_sample([](int16_t, int16_t) {});
  retro_set_audio_sample_batch([](const int16_t*, size_t count) -> size_t { return count; });
  retro_set_input_poll([] {});
  retro_set_input_state([](unsigned port, unsigned device, unsigned, unsigned id) -> int16_t {
    // The library's buttons 0.. are B, Y, Select, Start, up, down, left, right, A, X.
    static const int bits[] = {1, 8, -1, 2, 3, 4, 5, 6, 0, 7};
    if (port != 0 || (device & RETRO_DEVICE_MASK) != RETRO_DEVICE_JOYPAD) return 0;
    if (id == RETRO_DEVICE_ID_JOYPAD_MASK) { int16_t all = 0; for (int i = 0; i < 10; i++) if (bits[i] >= 0 && (held >> bits[i] & 1)) all |= 1 << i; return all; }
    return id < 10 && bits[id] >= 0 && (held >> bits[id] & 1);
  });
  retro_init();
  retro_game_info game{argv[4], nullptr, 0, nullptr};
  if (!retro_load_game(&game)) { std::fprintf(stderr, "the program cannot be read\n"); return 1; }
  if (hardware.context_reset) hardware.context_reset();
  for (unsigned port = 0; port < 4; port++) retro_set_controller_port_device(port, port < 2 ? RETRO_DEVICE_JOYPAD : RETRO_DEVICE_NONE);
  while (order < end) {
    switch (*order++) {
      case 2: for (uint32_t n = *order++; n > 0; n--) retro_run(); break;
      case 4: {
        const uint32_t at = *order++ & 0xFFFFFF, count = *order++;
        const auto memory = static_cast<const uint8_t*>(retro_get_memory_data(RETRO_MEMORY_SYSTEM_RAM));
        for (uint32_t i = 0; i < count; i++) { uint32_t v; std::memcpy(&v, memory + at + 4 * i, 4); put(v); }
        break;
      }
      case 8: held = *order++; break;
      default: std::fprintf(stderr, "no such order\n"); return 1;
    }
  }
  out.flush();
  std::_Exit(0);
}
