// A driver for FluidSynth (https://github.com/FluidSynth/fluidsynth, LGPL-2.1-or-later), which test/sound-bank.test.ts
// compiles at test time with FluidSynth's own library, built then from sources that are never stored in this repository, to
// compare machines/sound-bank with it. This file is UGM's own work (MIT OR Apache-2.0).
//
// Its argument is a sound bank. It reads commands from standard input, one per line: "n" begins a note (a new synthesizer),
// "m S A B" gives a MIDI message, "s N" makes N blocks of 64 samples. For each sample it writes left and right (32-bit
// little-endian floating point, 1 the loudest) to standard output.

#include <cstdio>
#include <fluidsynth.h>

int main(int, char **argv) {
  fluid_settings_t *settings = nullptr;
  fluid_synth_t *synth = nullptr;
  char line[64];
  while (fgets(line, sizeof line, stdin)) {
    int s, a, b;
    if (line[0] == 'n') {
      if (synth) { delete_fluid_synth(synth); delete_fluid_settings(settings); }
      settings = new_fluid_settings();
      fluid_settings_setnum(settings, "synth.sample-rate", 44100);
      fluid_settings_setnum(settings, "synth.gain", 0.2);
      fluid_settings_setint(settings, "synth.reverb.active", 0);
      fluid_settings_setint(settings, "synth.chorus.active", 0);
      synth = new_fluid_synth(settings);
      if (fluid_synth_sfload(synth, argv[1], 1) < 0) return 1;
    } else if (sscanf(line, "m %i %i %i", &s, &a, &b) == 3) {
      int c = s & 15;
      switch (s >> 4) {
        case 0x8: fluid_synth_noteoff(synth, c, a); break;
        case 0x9: if (b) fluid_synth_noteon(synth, c, a, b); else fluid_synth_noteoff(synth, c, a); break;
        case 0xB: fluid_synth_cc(synth, c, a, b); break;
        case 0xC: fluid_synth_program_change(synth, c, a); break;
        case 0xD: fluid_synth_channel_pressure(synth, c, a); break;
        default: return 1;
      }
    } else if (sscanf(line, "s %i", &a) == 1) {
      float block[128];
      while (a--) {
        fluid_synth_write_float(synth, 64, block, 0, 2, block, 1, 2);
        fwrite(block, sizeof block, 1, stdout);
      }
    }
  }
  return 0;
}
