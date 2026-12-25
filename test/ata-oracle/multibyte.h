// Stands in for MAME's multibyte.h (see emu.h): the byte orders that MAME's drives use. UGM's own work (MIT OR
// Apache-2.0).
#pragma once
#include <cstdint>
inline void put_u16le(uint8_t *p, uint16_t v) { p[0] = uint8_t(v); p[1] = uint8_t(v >> 8); }
inline void put_u32be(uint8_t *p, uint32_t v) { p[0] = uint8_t(v >> 24); p[1] = uint8_t(v >> 16); p[2] = uint8_t(v >> 8); p[3] = uint8_t(v); }
inline uint16_t get_u16le(const uint8_t *p) { return uint16_t(p[0] | (p[1] << 8)); }
inline void put_u16be(uint8_t *p, uint16_t v) { p[0] = uint8_t(v >> 8); p[1] = uint8_t(v); }
inline void put_u24be(uint8_t *p, uint32_t v) { p[0] = uint8_t(v >> 16); p[1] = uint8_t(v >> 8); p[2] = uint8_t(v); }
inline uint16_t get_u16be(const uint8_t *p) { return uint16_t((p[0] << 8) | p[1]); }
inline uint32_t get_u24be(const uint8_t *p) { return (uint32_t(p[0]) << 16) | (p[1] << 8) | p[2]; }
inline uint32_t get_u32be(const uint8_t *p) { return (uint32_t(p[0]) << 24) | get_u24be(p + 1); }
