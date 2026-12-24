// The cartridge of ares's Neo Geo for test/neo-geo-ares-oracle.cpp, in place of ares's own file of this name, whose
// cartridges' boards that decrypt games UGM neither needs nor builds: ROMs, and the bank of a program of more than 1 MiB
// (as ares's board Rom has them). ROMs repeat to the next power of two.
struct Cartridge {
  Node::Peripheral node;
  std::vector<u8> program, fixed, sound, sampleA, sampleB, sprites;
  u32 bank = 0;

  auto title() const -> string { return "UGM"; }
  auto save() -> void {}
  auto power() -> void { bank = 0; }
  auto serialize(serializer&) -> void {}
  auto fixBankType() -> u32 { return 0; }

  static auto at(const std::vector<u8>& rom, u32 address) -> u8 {
    if(rom.empty()) return 0xff;
    u32 size = 1;
    while(size < rom.size()) size *= 2;
    address &= size - 1;
    return address < rom.size() ? rom[address] : 0xff;
  }
  auto word(u32 address) -> n16 { return at(program, address & ~1) << 0 | at(program, address | 1) << 8; }
  auto readP(n1, n1, n24 address, n16 data) -> n16 {
    if(address <= 0x0fffff) return word(address);
    if(address >= 0x200000 && address <= 0x2fffff) return word((bank + 1) * 0x100000 | n20(address));
    return data;
  }
  auto writeP(n1, n1 lower, n24 address, n16 data) -> void {
    if(lower && address >= 0x2ffff0 && address <= 0x2fffff && program.size() > 0x100000) {
      bank = data.bit(0, 2);
      if((bank + 1) * 0x100000 >= program.size()) bank = 0;
    }
  }
  auto readM(n32 address) -> n8 { return at(sound, address); }
  auto readC(n32 address) -> n8 { return at(sprites, address); }
  auto readS(n32 address) -> n8 { return at(fixed, address); }
  auto readVA(n32 address) -> n8 { return at(sampleA, address); }
  auto readVB(n32 address) -> n8 { return at(sampleB.empty() ? sampleA : sampleB, address); }
};

struct CartridgeSlot {
  Cartridge cartridge;
  auto load(Node::Object) -> void {}
  auto unload() -> void {}
};
extern CartridgeSlot cartridgeSlot;
extern Cartridge& cartridge;
