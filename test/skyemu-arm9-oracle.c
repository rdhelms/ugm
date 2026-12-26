// Runs the cases of checks/arm946e-s-skyemu.ts on the ARM9 of SkyEmu (src/arm7.h, MIT, fetched at test time and never stored in
// this repository). This file is UGM's own work (MIT OR Apache-2.0).
//
// Input, in 32-bit little-endian words: the number of cases, the 4,096 words of the memory, and for each case its 37 words of
// state in SkyEmu's order (R15: the address of the instruction) and the instruction. Output: for each case the state after its
// instruction, and then the memory.

#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include "sb_types.h"
#include "arm7.h"

static uint32_t memory[4096];
static uint32_t read32(void* u, uint32_t a) { return memory[(a >> 2) & 4095]; }
static uint32_t read16(void* u, uint32_t a) { return (uint16_t)(memory[(a >> 2) & 4095] >> ((a & 2) * 8)); }
static uint8_t read8(void* u, uint32_t a) { return memory[(a >> 2) & 4095] >> ((a & 3) * 8); }
static uint32_t read32_seq(void* u, uint32_t a, bool s) { return read32(u, a); }
static uint32_t read16_seq(void* u, uint32_t a, bool s) { return read16(u, a); }
static void put(uint32_t a, uint32_t mask, uint32_t x) { uint32_t* w = &memory[(a >> 2) & 4095]; *w = (*w & ~mask) | (x & mask); }
static void write32(void* u, uint32_t a, uint32_t x) { put(a, 0xFFFFFFFF, x); }
static void write16(void* u, uint32_t a, uint16_t x) { put(a, 0xFFFFu << ((a & 2) * 8), x * 0x10001u); }
static void write8(void* u, uint32_t a, uint8_t x) { put(a, 0xFFu << ((a & 3) * 8), x * 0x1010101u); }

static uint32_t word(void) {
  uint32_t w;
  if (fread(&w, 4, 1, stdin) != 1) exit(1);
  return w;
}

int main(void) {
  arm7_t cpu = arm7_init(NULL);
  cpu.read32 = read32; cpu.read16 = read16; cpu.read8 = read8;
  cpu.read32_seq = read32_seq; cpu.read16_seq = read16_seq;
  cpu.write32 = write32; cpu.write16 = write16; cpu.write8 = write8;
  cpu.irq_table_address = 0xFFFF0000;
  uint32_t count = word();
  for (int k = 0; k < 4096; k++) memory[k] = word();
  while (count-- > 0) {
    for (int k = 0; k < 37; k++) cpu.registers[k] = word();
    uint32_t pc = cpu.registers[PC];
    uint32_t op = word();
    if (cpu.registers[CPSR] & 0x20) write16(NULL, pc, op); else write32(NULL, pc, op);
    cpu.phase = 0;
    cpu.phased_op_id = ARM_PHASED_FILL_PIPE;
    do arm9_exec_instruction(&cpu); while (cpu.phased_op_id != ARM_PHASED_NONE);
    do arm9_exec_instruction(&cpu); while (cpu.phased_op_id == ARM_PHASED_BLOCK_TRANSFER);
    cpu.registers[PC] &= cpu.registers[CPSR] & 0x20 ? ~1u : ~3u;
    fwrite(cpu.registers, 4, 37, stdout);
  }
  fwrite(memory, 4, 4096, stdout);
  return 0;
}
