// Drives Suzy and Mikey of the Atari Lynx emulator Handy (https://github.com/libretro/libretro-handy, zlib licence), for
// test/lynx-handy.test.ts, which compiles this file with Handy's susie.cpp and mikie.cpp. It obeys the commands of its
// input, and prints what they ask for:
//   R <65536 bytes>    the RAM's contents              r                 prints them
//   S <port> <value>   writes to FC00 + port           s <port>          reads there, and prints what it gives
//   G                  draws the sprites
//   M <port> <value>   writes to FD00 + port           m <port>          reads there, and prints what it gives
//   T <n>              lets n microseconds pass, a number of 16 bits, low byte first; Mikey sees each of them
//   A                  prints the level of the left side and of the right, 16 bits each
//   V                  prints the picture, 160 x 102 pixels, each red, green, blue

#include <cstdio>
#include <cstdlib>
#include <cstring>

#define SYSTEM_CPP
#define private public
#include "system.h"
#include "handy.h"
#undef private

// What the two files take from the rest of Handy: here it does nothing, but for the RAM.
int lss_read(void*, int, int, LSS_FILE*) { return 0; }
int lss_write(void*, int, int, LSS_FILE*) { return 0; }
int lss_printf(LSS_FILE*, const char*) { return 0; }
void handy_log(enum retro_log_level, const char*, ...) {}
CSystem::CSystem(const char*, const UBYTE*, ULONG, const char*, bool, const char*) {}
CSystem::~CSystem() {}
void CSystem::HLE_BIOS_FE00() {}
void CSystem::HLE_BIOS_FE19() {}
void CSystem::HLE_BIOS_FE4A() {}
void CSystem::HLE_BIOS_FF80() {}
void CSystem::Reset() {}
bool CSystem::ContextSave(LSS_FILE*) { return false; }
bool CSystem::ContextLoad(LSS_FILE*) { return false; }
CRam::CRam(const UBYTE*, ULONG) {}
CRam::~CRam() {}
void CRam::Reset() {}
bool CRam::ContextSave(LSS_FILE*) { return false; }
bool CRam::ContextLoad(LSS_FILE*) { return false; }
CCart::CCart(const UBYTE*, ULONG) { mAudinFlag = false; }
CCart::~CCart() {}
void CCart::Reset() {}
bool CCart::ContextSave(LSS_FILE*) { return false; }
bool CCart::ContextLoad(LSS_FILE*) { return false; }
void CCart::Poke(ULONG, UBYTE) {}
UBYTE CCart::Peek(ULONG) { return 0; }
void CCart::Poke0(UBYTE) {}
void CCart::Poke1(UBYTE) {}
void CCart::Poke0A(UBYTE) {}
void CCart::Poke1A(UBYTE) {}
UBYTE CCart::Peek0() { return 0; }
UBYTE CCart::Peek1() { return 0; }
UBYTE CCart::Peek0A() { return 0; }
UBYTE CCart::Peek1A() { return 0; }
void CCart::CartAddressStrobe(bool) {}
void CCart::CartAddressData(bool) {}
CEEPROM::CEEPROM() { type = 0; }
CEEPROM::~CEEPROM() {}
void CEEPROM::Reset() {}
bool CEEPROM::ContextSave(LSS_FILE*) { return false; }
bool CEEPROM::ContextLoad(LSS_FILE*) { return false; }
void CEEPROM::ProcessEepromIO(UBYTE, UBYTE) {}
void CEEPROM::ProcessEepromCounter(UWORD) {}
void CEEPROM::ProcessEepromBusy() {}

static uint32_t picture[160 * 102];
static UBYTE* screen(ULONG) { return (UBYTE*)picture; }

static int next() {
  int c = getchar();
  if (c < 0) exit(1);
  return c;
}

int main() {
  CSystem* system = new CSystem("", nullptr, 0, "", false, "");
  system->mRam = new CRam(nullptr, 0);
  system->mCart = new CCart(nullptr, 0);
  system->mEEPROM = new CEEPROM();
  UBYTE* ram = system->mRam->GetRamPointer();
  system->mSusie = new CSusie(*system);
  system->mMikie = new CMikie(*system);
  system->mMikie->DisplaySetAttributes(MIKIE_NO_ROTATE, MIKIE_PIXEL_FORMAT_32BPP, 160 * 4, screen, 0);
  gAudioEnabled = TRUE;
  int command;
  while ((command = getchar()) >= 0) {
    if (command == 'R') {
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
