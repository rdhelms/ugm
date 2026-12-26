// zepto8 (https://github.com/samhocevar/zepto8, WTFPL 2) without its windows, for test/pico8-original.ts.
//   cartridge FILE HELD OUT   HELD: for each frame a byte for each of two gamepads. OUT: after each frame memory and the picture, in RGB.
//   sound MEMORY EVENTS OUT   EVENTS: 6 numbers of 32 bits each: a sample, 1 for sfx, 2 for music, 3 for a byte in memory or 0 at the end,
//                             and four arguments. OUT: the samples, each of 16 bits.
//   lua PROGRAM               What the program prints, with its error's message if one ends it.
#include <any>
#include <cstdio>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <functional>
#include <iterator>
#include <map>
#include <optional>
#include <regex>
#include <sstream>
#include <string>
#include <unordered_map>
#include <variant>
#include <vector>
#include <lol/vector>
#define private public
#define protected public
#include "3rdparty/z8lua/lauxlib.h"
#include "pico8/vm.h"
#undef private
#undef protected

template <typename T> static std::vector<T> read(char const *path) {
  std::ifstream f(path, std::ios::binary);
  std::string s((std::istreambuf_iterator<char>(f)), {});
  std::vector<T> v(s.size() / sizeof(T));
  memcpy(v.data(), s.data(), v.size() * sizeof(T));
  return v;
}

static int print(lua_State *l) {
  size_t n;
  lua_settop(l, 1);
  lua_getglobal(l, "tostr");
  lua_insert(l, 1);
  lua_call(l, 1, 1);
  char const *s = lua_tolstring(l, -1, &n);
  fwrite(s, 1, n, stdout);
  putchar('\n');
  return 0;
}

int main(int argc, char **argv) {
  static z8::pico8::vm vm;
  std::string const what = argv[1];
  uint8_t *memory = (uint8_t *)&vm.m_ram;
  vm.m_max_instructions = 2000000000;
  if (what == "lua") {
    auto const program = read<char>(argv[2]);
    lua_State *l = vm.m_lua;
    lua_pushcfunction(l, print);
    lua_setglobal(l, "printh");
    if (luaL_loadbuffer(l, program.data(), program.size(), "=program") || lua_pcall(l, 0, 0, 0)) printf("ERROR %s\n", lua_tostring(l, -1));
  } else if (what == "cartridge") {
    FILE *out = fopen(argv[4], "wb");
    std::vector<uint8_t> screen(128 * 128 * 4);
    vm.load(argv[2]);
    vm.run();
    int frame = 0;
    auto const held = read<uint8_t>(argv[3]);
    for (size_t at = 0; at < held.size(); at += 2) {
      for (int i = 0; i < 16; i++) if ((held[at + i / 8] >> (i % 8)) & 1) vm.button(i / 8, i % 8, 1);
      vm.m_time = frame++ / 60.0;
      vm.step(1 / 60.f);
      fwrite(memory, 1, 65536, out);
      vm.render((lol::u8vec4 *)screen.data());
      for (int i = 0; i < 128 * 128; i++) fwrite(&screen[i * 4], 1, 3, out);
    }
    fclose(out);
  } else {
    FILE *out = fopen(argv[4], "wb");
    auto const image = read<uint8_t>(argv[2]);
    memcpy(memory, image.data(), image.size());
    auto const events = read<int32_t>(argv[3]);
    int32_t at = 0;
    for (int32_t const *e = events.data(); e < events.data() + events.size(); e += 6) {
      for (; at < e[0]; at++) {
        int16_t sample;
        vm.get_audio(&sample, 2);
        fwrite(&sample, 2, 1, out);
      }
      if (e[1] == 1) vm.api_sfx(e[2], e[3] == -1 ? z8::pico8::opt<int16_t>() : z8::pico8::opt<int16_t>(e[3]), e[4], e[5]);
      if (e[1] == 2) vm.api_music(e[2], e[3], e[4]);
      if (e[1] == 3) memory[e[2]] = e[3];
    }
    fclose(out);
  }
  fflush(stdout);
  _exit(0);
}
