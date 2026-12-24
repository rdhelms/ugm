// Drives the Atari Lynx emulator Handy (https://github.com/libretro/libretro-handy, zlib licence), for
// test/lynx-handy.test.ts, which compiles this file with the sources of Handy's that it names. It obeys the commands of
// its input, and prints what they ask for:
//   B <512 bytes> <n> <n bytes>   makes a whole console, with a start-up ROM and a cartridge's file; n has 32 bits, the
//                      low byte first
//   K <keys> <pause>   holds keys down: the bits of JOYSTICK and of SWITCHES
//   U <n>              lets the console run for n microseconds, a number of 32 bits
// and, for Suzy and Mikey on their own,
//   R <65536 bytes>    the RAM's contents              r                 prints them
//   S <port> <value>   writes to FC00 + port           s <port>          reads there, and prints what it gives
//   G                  draws the sprites
//   M <port> <value>   writes to FD00 + port           m <port>          reads there, and prints what it gives
//   T <n>              lets n microseconds pass, a number of 16 bits, low byte first; Mikey sees each of them
//   A                  prints the level of the left side and of the right, 16 bits each
//   V                  prints the picture, 160 x 102 pixels, or 102 x 160, each red, green, blue

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
#include <file/file_path.h>
#include <streams/file_stream.h>

#define private public
#include "system.h"
#include "handy.h"
#undef private

static UBYTE boot[ROM_SIZE];

// What Handy takes from its other files. Here the start-up ROM is the one that the input gives, no cartridge has an
// EEPROM, no file is opened, and nothing is deciphered.
CRom::CRom(const char*, bool) { mWriteEnable = false; mValid = true; memcpy(mRomData, boot, ROM_SIZE); }
void CRom::Reset() {}
bool CRom::ContextLoad(LSS_FILE*) { return false; }
CEEPROM::CEEPROM() { type = 0; }
CEEPROM::~CEEPROM() {}
void CEEPROM::Reset() {}
void CEEPROM::Load() {}
void CEEPROM::Save() {}
void CEEPROM::SetEEPROMType(UBYTE) {}
bool CEEPROM::ContextSave(LSS_FILE*) { return false; }
bool CEEPROM::ContextLoad(LSS_FILE*) { return false; }
void CEEPROM::ProcessEepromIO(UBYTE, UBYTE) {}
void CEEPROM::ProcessEepromCounter(UWORD) {}
void CEEPROM::ProcessEepromBusy() {}
void lynx_decrypt(unsigned char*, const unsigned char*, int) { exit(3); }
void handy_log(enum retro_log_level, const char*, ...) {}
RFILE* filestream_open(const char*, unsigned, unsigned) { return nullptr; }
int64_t filestream_seek(RFILE*, int64_t, int) { return -1; }
int64_t filestream_tell(RFILE*) { return -1; }
int64_t filestream_read(RFILE*, void*, int64_t) { return -1; }
int filestream_close(RFILE*) { return -1; }
void fill_pathname_resolve_relative(char*, const char*, const char*, size_t) {}
bool path_is_valid(const char*) { return false; }
extern "C" size_t strlcpy_retro__(char*, const char*, size_t) { return 0; }

static uint32_t picture[160 * 102];
static UBYTE* screen(ULONG) { return (UBYTE*)picture; }

static int next() {
  int c = getchar();
  if (c < 0) exit(1);
  return c;
}

static uint32_t word() {
  uint32_t n = next();
  n |= next() << 8;
  n |= next() << 16;
  return n | (uint32_t)next() << 24;
}

static CSystem* system_of(const std::vector<UBYTE>& file) {
  CSystem* system = new CSystem("", file.data(), file.size(), "", false, "");
  int turn = system->CartGetRotate();
  system->mMikie->DisplaySetAttributes(turn == CART_ROTATE_LEFT ? MIKIE_ROTATE_L : turn == CART_ROTATE_RIGHT ? MIKIE_ROTATE_R : MIKIE_NO_ROTATE,
    MIKIE_PIXEL_FORMAT_32BPP, (turn ? 102 : 160) * 4, screen, 0);
  gAudioEnabled = TRUE;
  return system;
}

int main() {
  // For the chips on their own, a cartridge that says nothing.
  std::vector<UBYTE> file(64 + 65536, 0xFF);
  const UBYTE header[64] = {'L', 'Y', 'N', 'X', 0, 1};
  memcpy(file.data(), header, sizeof header);
  CSystem* system = system_of(file);
  UBYTE* ram = system->mRam->GetRamPointer();
  int command;
  while ((command = getchar()) >= 0) {
    if (command == 'B') {
      for (UBYTE& b : boot) b = next();
      file.resize(word());
      for (UBYTE& b : file) b = next();
      system = system_of(file);
      ram = system->mRam->GetRamPointer();
    } else if (command == 'K') {
      int keys = next();
      system->SetButtonData(keys | next() << 8);
    } else if (command == 'U') {
      ULONG end = gSystemCycleCount + word() * 16;
      while ((int)(end - gSystemCycleCount) > 0) system->Update();
    } else if (command == 'R') {
      for (int k = 0; k < 65536; k++) ram[k] = next();
    } else if (command == 'r') {
      fwrite(ram, 1, 65536, stdout);
    } else if (command == 'S') {
      int port = next();
      system->mSusie->Poke(0xFC00 + port, next());
    } else if (command == 's') {
      putchar(system->mSusie->Peek(0xFC00 + next()));
    } else if (command == 'G') {
      system->mSusie->PaintSprites();
    } else if (command == 'M') {
      int port = next();
      system->mMikie->Poke(0xFD00 + port, next());
    } else if (command == 'm') {
      putchar(system->mMikie->Peek(0xFD00 + next()));
    } else if (command == 'T') {
      int n = next();
      n |= next() << 8;
      while (n--) {
        gSystemCycleCount += 16;
        ULONG now = gSystemCycleCount;
        system->mMikie->Update();
        gSystemCycleCount = now; // without the clocks that Handy adds for the display's accesses
      }
    } else if (command == 'A') {
      for (Level& side : system->mMikie->mikbuf.sides) {
        putchar(side.value & 0xFF);
        putchar(side.value >> 8 & 0xFF);
      }
    } else if (command == 'V') {
      for (uint32_t pixel : picture) {
        putchar(pixel >> 16);
        putchar(pixel >> 8);
        putchar(pixel);
      }
    } else {
      exit(2);
    }
  }
}
