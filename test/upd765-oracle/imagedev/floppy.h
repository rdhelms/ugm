// Stands in for MAME's imagedev/floppy.h (see ../emu.h): a double-density drive of 80 cylinders and 2 heads,
// turning at 300 revolutions a minute, with the members of MAME's floppy_image_device that MAME's upd765.cpp,
// fdc_pll.cpp and pc_fdc.cpp call, and their meanings in MAME's floppy.cpp: motor on, step, direction and side
// select are active low as there; the head steps as the step line rises from 0 (on its fall in MAME's terms, where 0
// is asserted: MAME's stp_w steps when its argument becomes 0); the index line is high for the first 2 ms of each
// revolution, the revolution starting when the motor is turned on. This file is UGM's own work (MIT OR Apache-2.0).
//
// Each track holds the flux transitions of a disk formatted as the IBM PC formats a 720 KiB disk: 9 sectors of 512
// bytes, recorded in MFM with 2 us cells (250 000 bits a second) in the IBM System/34 layout (gap 4a, index mark,
// gap 1, then for each sector its ID field, gap 2, its data field and gap 3, and gap 4b to the end of the
// revolution). A track's transitions are kept as positions in nanoseconds from the index (a revolution is
// 200 000 000 ns), as MAME keeps 200 000 000 positions a revolution; writing replaces the transitions between the
// start and the end of the write with those written.
#pragma once
#include "../emu.h"
#include <array>

class floppy_image_device : public device_t {
public:
  typedef delegate<void(floppy_image_device *, int)> index_pulse_cb;

  static constexpr int CYLINDERS = 80, HEADS = 2, SECTORS = 9, SECTOR_BYTES = 512;
  static constexpr int64_t REVOLUTION_NS = 200000000, INDEX_NS = 2000000, CELL_NS = 2000;
  static constexpr int64_t NS = 1000000000LL; // attoseconds in a nanosecond

  floppy_image_device(const machine_config &config, const char *tag, std::vector<u8> image)
    : device_t(config, dummy_type(), tag, nullptr, 0), m_image(std::move(image)) {
    m_index_timer = scheduler_instance().timer_alloc(timer_expired_delegate(&floppy_image_device::index_edge, this));
  }

  void setup_index_pulse_cb(index_pulse_cb cb) { m_cb = cb; }
  int get_cyl() const { return m_cyl; }
  void mon_w(int state) {
    if (m_mon == state) return;
    m_mon = state;
    if (!m_mon) {
      m_start = machine().time();
      m_idx = 1;
      if (!m_cb.isnull()) m_cb(this, 1);
      m_index_timer->adjust(attotime{INDEX_NS * NS});
    } else {
      m_start = attotime::never;
      m_index_timer->adjust(attotime::never);
      if (m_idx) { m_idx = 0; if (!m_cb.isnull()) m_cb(this, 0); }
    }
  }
  int mon_r() { return m_mon; }
  bool ready_r() { return m_mon; } // 0 (ready) while the disk turns
  bool wpt_r() { return false; }
  int dskchg_r() { return 1; }
  bool trk00_r() { return m_cyl != 0; }
  bool twosid_r() { return false; } // 0: two-sided
  void stp_w(int state) {
    if (m_stp == state) return;
    m_stp = state;
    if (m_stp == 0) {
      if (m_dir) { if (m_cyl) m_cyl--; }
      else if (m_cyl < CYLINDERS - 1) m_cyl++;
    }
  }
  void dir_w(int state) { m_dir = state; }
  void ss_w(int state) { m_ss = state; }
  void ds_w(int) {}
  attotime time_next_index() { return m_start.is_never() ? attotime::never : m_start + attotime{revolutions() * REVOLUTION_NS * NS + REVOLUTION_NS * NS}; }

  // The first transition after `from_when`, or never while the motor is off.
  attotime get_next_transition(const attotime &from_when) {
    if (m_mon || m_start.is_never()) return attotime::never;
    const std::vector<uint32_t> &t = track();
    if (t.empty()) return attotime::never;
    const int64_t d = (from_when - m_start).as;
    const int64_t rev = d / (REVOLUTION_NS * NS);
    const int64_t within = d - rev * REVOLUTION_NS * NS;
    // The first position p with p * NS > within.
    auto it = std::upper_bound(t.begin(), t.end(), within, [](int64_t w, uint32_t p) { return w < int64_t(p) * NS; });
    if (it == t.end()) return m_start + attotime{(rev + 1) * REVOLUTION_NS * NS + int64_t(t.front()) * NS};
    return m_start + attotime{rev * REVOLUTION_NS * NS + int64_t(*it) * NS};
  }

  void write_flux(const attotime &start, const attotime &end, int transition_count, const attotime *transitions) {
    if (m_mon || m_start.is_never()) return;
    std::vector<uint32_t> &t = track();
    const uint32_t s = position(start), e = position(end);
    auto inside = [&](uint32_t p) { return s <= e ? p >= s && p < e : p >= s || p < e; };
    std::vector<uint32_t> kept;
    for (uint32_t p : t) if (!inside(p)) kept.push_back(p);
    for (int i = 0; i < transition_count; i++) kept.push_back(position(transitions[i]));
    std::sort(kept.begin(), kept.end());
    kept.erase(std::unique(kept.begin(), kept.end()), kept.end());
    t = kept;
  }

private:
  static const device_type_impl &dummy_type() { static device_type_impl t; return t; }

  int64_t revolutions() const { return (machine().time() - m_start).as / (REVOLUTION_NS * NS); }
  uint32_t position(const attotime &when) const {
    const int64_t d = (when - m_start).as;
    const int64_t r = d % (REVOLUTION_NS * NS);
    return uint32_t(((r < 0 ? r + REVOLUTION_NS * NS : r) + NS / 2) / NS) % REVOLUTION_NS;
  }

  void index_edge(int) {
    if (m_start.is_never()) return;
    m_idx = !m_idx;
    if (!m_cb.isnull()) m_cb(this, m_idx);
    // The next edge: the end of this pulse, or the start of the next revolution.
    const int64_t d = (machine().time() - m_start).as;
    const int64_t rev = d / (REVOLUTION_NS * NS);
    const int64_t next = m_idx ? rev * REVOLUTION_NS + INDEX_NS : (rev + 1) * REVOLUTION_NS;
    m_index_timer->adjust(m_start + attotime{next * NS} - machine().time());
  }

  std::vector<uint32_t> &track() {
    const int k = m_cyl * HEADS + m_ss_head();
    if (!m_built[k]) { m_tracks[k] = build(m_cyl, m_ss_head()); m_built[k] = true; }
    return m_tracks[k];
  }
  int m_ss_head() const { return m_ss ? 1 : 0; }

  // The track's transitions, from the image's sectors.
  std::vector<uint32_t> build(int c, int h) const {
    std::vector<uint32_t> out;
    int64_t cell = 0;
    int last = 0;
    auto raw = [&](uint16_t cells) {
      for (int i = 15; i >= 0; i--, cell++) if ((cells >> i) & 1) out.push_back(uint32_t(cell * CELL_NS + CELL_NS / 2));
    };
    auto byte = [&](u8 b) {
      uint16_t cells = 0;
      for (int i = 7; i >= 0; i--) {
        const int d = (b >> i) & 1;
        const int clock = !last && !d;
        cells = uint16_t((cells << 2) | (clock << 1) | d);
        last = d;
      }
      raw(cells);
    };
    auto mark = [&](uint16_t cells, u8 b) { raw(cells); last = b & 1; }; // a byte with a clock left out
    uint16_t crc = 0xffff;
    auto crcbyte = [&](u8 b) {
      crc ^= uint16_t(b << 8);
      for (int i = 0; i < 8; i++) crc = uint16_t(crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1);
    };
    auto fill = [&](int n, u8 b) { for (int i = 0; i < n; i++) byte(b); };
    fill(80, 0x4e);
    fill(12, 0x00);
    for (int i = 0; i < 3; i++) mark(0x5224, 0xc2);
    byte(0xfc);
    fill(50, 0x4e);
    for (int s = 1; s <= SECTORS; s++) {
      fill(12, 0x00);
      crc = 0xffff;
      for (int i = 0; i < 3; i++) { mark(0x4489, 0xa1); crcbyte(0xa1); }
      for (u8 b : {u8(0xfe), u8(c), u8(h), u8(s), u8(2)}) { byte(b); crcbyte(b); }
      byte(u8(crc >> 8)); byte(u8(crc));
      fill(22, 0x4e);
      fill(12, 0x00);
      crc = 0xffff;
      for (int i = 0; i < 3; i++) { mark(0x4489, 0xa1); crcbyte(0xa1); }
      byte(0xfb); crcbyte(0xfb);
      const size_t at = size_t(((c * HEADS + h) * SECTORS + s - 1) * SECTOR_BYTES);
      for (int i = 0; i < SECTOR_BYTES; i++) { byte(m_image[at + i]); crcbyte(m_image[at + i]); }
      byte(u8(crc >> 8)); byte(u8(crc));
      fill(80, 0x4e);
    }
    while ((cell + 16) * CELL_NS <= REVOLUTION_NS) byte(0x4e);
    return out;
  }

  std::vector<u8> m_image;
  std::array<std::vector<uint32_t>, CYLINDERS * HEADS> m_tracks;
  std::array<bool, CYLINDERS * HEADS> m_built{};
  index_pulse_cb m_cb;
  emu_timer *m_index_timer;
  attotime m_start = attotime::never;
  int m_cyl = 0, m_mon = 1, m_stp = 1, m_dir = 0, m_ss = 0, m_idx = 0;
};

// MAME's connector of a drive to a controller: the driver connects the drives itself, so there is none.
class floppy_connector : public device_t {
public:
  floppy_image_device *get_device() { return nullptr; }
};
