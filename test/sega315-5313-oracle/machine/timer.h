// A stand-in for MAME's machine/timer.h, for test/sega315-5313-oracle.cpp: a timer device whose time since it last
// fired the driver sets. UGM's own work (MIT OR Apache-2.0).
#pragma once
#include "emu.h"
struct timer_device {
  attotime since;
  attotime elapsed() const { return since; }
  void adjust(attotime, s32 = 0, attotime = attotime()) {}
  void reset() {}
};
#define TIMER_DEVICE_CALLBACK_MEMBER(name) void name(timer_device &timer, s32 param)
