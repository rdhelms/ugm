// In the place of the sound library that Handy's Mikey hands its output to: it keeps the level of each side, which
// test/lynx-handy-oracle.cpp prints.
#pragma once

typedef short blip_sample_t;
const int blip_good_quality = 0;

struct Level {
  int value = 0;
};

template <int quality, int range> struct Blip_Synth {
  void volume(double) {}
  void treble_eq(int) {}
  void offset_inline(long, int change, Level* level) { level->value += change; }
};

struct Stereo_Buffer {
  Level sides[2];
  void set_sample_rate(long, int) {}
  void clock_rate(long) {}
  void bass_freq(int) {}
  void clear() {}
  void end_frame(long) {}
  long read_samples(blip_sample_t*, long) { return 0; }
  Level* left() { return &sides[0]; }
  Level* right() { return &sides[1]; }
};
