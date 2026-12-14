// MAME's real-time clock interface, as far as MAME's mc146818.cpp (BSD-3-Clause) uses it, for
// test/mc146818-oracle.cpp: the clock is never set from the host's time. This file is UGM's own work (MIT OR
// Apache-2.0).
#pragma once
#include "emu.h"

class device_rtc_interface {
public:
  device_rtc_interface(const machine_config &, device_t &) {}
  virtual ~device_rtc_interface() {}
  virtual bool rtc_feature_y2k() const { return false; }
  virtual bool rtc_feature_leap_year() const { return false; }
  virtual void rtc_clock_updated(int, int, int, int, int, int, int) = 0;
  // The days of a month (1 to 12) of a year of the Gregorian calendar.
  static int gregorian_days_in_month(int month, int year) {
    static const int days[12] = {31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
    const bool leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0;
    return month == 2 && leap ? 29 : days[(month - 1) % 12];
  }
};
