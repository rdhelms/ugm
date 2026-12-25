// Stands in for MAME's imagedev/cdromimg.h and cdrom.h (see emu.h): a disc whose tracks the driver (test/atapi-oracle.cpp)
// gives, with whole sectors of 2,352 bytes that follow from their numbers. Track numbers are counted from 0, and 0xAA is the
// end of the disc, as MAME's drive has them. UGM's own work (MIT OR Apache-2.0).
#pragma once
#include "emu.h"
struct cdrom_file {
  enum {
    CD_TRACK_MODE1, CD_TRACK_MODE1_RAW, CD_TRACK_MODE2, CD_TRACK_MODE2_FORM1, CD_TRACK_MODE2_FORM2, CD_TRACK_MODE2_FORM_MIX,
    CD_TRACK_MODE2_RAW, CD_TRACK_AUDIO, CD_TRACK_RAW_DONTCARE
  };
  static constexpr uint32_t MAX_SECTOR_DATA = 2352;
  static uint32_t msf_to_lba(uint32_t msf) { return ((msf >> 16) & 0xff) * 4500 + ((msf >> 8) & 0xff) * 75 + (msf & 0xff); }
  struct track_info { int type; uint32_t session, pgdatasize, pregap, frames; };
  struct toc { std::vector<track_info> tracks; };
};
struct cdrom_image_device {
  std::vector<cdrom_file::track_info> tracks; // `frames` counts the gap's sectors, and `pgdatasize` is not 0 when there are any
  int sequence = 0;
  int sequence_counter() const { return sequence; }
  bool exists() const { return !tracks.empty(); }
  const char *tag() const { return "image"; }
  int get_last_track() const { return int(tracks.size()); }
  int get_last_session() const { return 1; }
  uint32_t begins(int track) const { uint32_t n = 0; for (int k = 0; k < track; k++) n += tracks[k].frames; return n; }
  uint32_t get_track_start(int track) const { return track == 0xaa || track >= int(tracks.size()) ? begins(int(tracks.size())) : begins(track) + tracks[track].pregap; }
  int get_track(uint32_t lba) const { int t = 0; while (t + 1 < int(tracks.size()) && lba >= begins(t + 1)) t++; return t; }
  int get_track_index(uint32_t lba) const { return lba < get_track_start(get_track(lba)) ? 0 : 1; }
  int get_track_type(int track) const { return tracks[track].type; }
  int get_adr_control(int track) const { return tracks[track == 0xaa ? tracks.size() - 1 : track].type == cdrom_file::CD_TRACK_AUDIO ? 0x10 : 0x14; }
  cdrom_file::toc get_toc() const { return {tracks}; }

  static uint8_t bcd(uint32_t n) { return uint8_t((n / 10) * 16 + n % 10); }
  // The sector whole; its 2,048 bytes of data when `as` is CD_TRACK_MODE1; a sector of sound with the bytes of each
  // sample turned, as MAME's disc images have them.
  bool read_data(uint32_t lba, void *buffer, uint32_t as) const {
    if (lba >= get_track_start(0xaa)) return false;
    uint8_t s[2352];
    for (uint32_t k = 0; k < 2352; k++) s[k] = uint8_t(lba * 31 + k * 7 + (k >> 3));
    const int type = get_track_type(get_track(lba));
    if (type == cdrom_file::CD_TRACK_AUDIO) {
      if (as == cdrom_file::CD_TRACK_MODE1) return false;
      for (uint32_t k = 0; k < 2352; k += 2) std::swap(s[k], s[k + 1]);
      std::memcpy(buffer, s, 2352);
      return true;
    }
    const bool mode2 = type == cdrom_file::CD_TRACK_MODE2_RAW;
    const uint32_t t = lba + 150;
    s[0] = s[11] = 0;
    std::memset(s + 1, 0xff, 10);
    s[12] = bcd(t / 4500); s[13] = bcd(t / 75 % 60); s[14] = bcd(t % 75); s[15] = mode2 ? 2 : 1;
    if (mode2) {
      std::memset(s + 16, 0, 8);
      s[18] = s[22] = lba % 4 == 3 ? 0x20 : 0x08;
    }
    if (as == cdrom_file::CD_TRACK_MODE1) std::memcpy(buffer, s + (mode2 ? 24 : 16), 2048);
    else std::memcpy(buffer, s, 2352);
    return true;
  }
};
extern const device_type_impl CDROM, DVDROM, GDROM;
