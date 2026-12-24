// What the oracles of checks/v30mz-ares.ts and checks/wonderswan-ares.ts change in ares's V30MZ before they compile it:
// its clocks, which become those that machines/v30mz describes from a real console's (checks/wonderswan-programs.ts), so
// that both processors reach each access in the same clock and everything else can be compared to the clock.

import type { Change } from './ares.ts';

const folder = 'component/processor/v30mz';
const change = (file: string, from: string, to: string, count?: number): Change => ({ file: `${folder}/${file}`, from, to, count });

// A string instruction's clocks before its first access: `extra` more for each element that a prefix repeats.
const string = (name: string, clocks: number, extra: number): Change =>
  change('instructions-string.cpp', `instruction${name}String() -> void {\n  wait(${clocks});`, `instruction${name}String() -> void {\n  waitString(${clocks}, ${extra});`);

export const V30MZ_CHANGES: Change[] = [
  change('v30mz.hpp', '  auto flush() -> void;', `  auto flush() -> void;
  u32 begun = 0, elapsed = 0;
  bool going = false;
  u16 was[4] = {}, old[4] = {};
  auto waitOpcode() -> void {
    while(PF.size() < 1) prefetch();
    if(begun == 2 && elapsed == 2) wait(1);
    if(begun == 0) elapsed = 0;
    if(begun != 3) begun++;
  }
  auto waitString(u32 clocks, u32 extra) -> void {
    if(!prefix.repeat) return wait(clocks);
    wait((going ? 0 : 5) + (CW ? clocks + extra : 0));
  }
  auto waitChanged(u32 which, u16 now) -> void {
    if(!lightAddress() && now != was[which]) wait(1);
  }
  auto lightAddress() -> bool { return opcode == 0x8d || opcode == 0xc4 || opcode == 0xc5 || opcode == 0x8f; }`),
  // The queue, jumps, and the third instruction after a jump.
  change('prefetch.cpp', '  PC++;\n  while(PF.size() < 2) prefetch();', '  PC++;\n  while(PF.size() < 1) prefetch();'),
  change('prefetch.cpp', '  PFW = 0;', '  PFW = 0;\n  begun = 0;\n  wait(1 + (PC & 1));'),
  change('prefetch.cpp', '  pf.write(opcode);', '  pf.write(opcode);\n  going = true;'),
  change('prefetch.cpp', '  step(1);', '  step(1);\n  if(elapsed != 3) elapsed++;'),
  change('memory.cpp', '  step(', '  elapsed = 3;\n  step(', 9),
  change('v30mz.cpp', '  flush();\n}', '  PF.flush();\n  PFP = PC;\n  PFW = 0;\n}'),
  change('instruction.cpp', '  prefix.segment = 0;', '  prefix.segment = 0;\n  going = false;'),
  change('instruction.cpp', '  state.poll = 1;\n  state.prefix = 0;\n  if(state.halt) return wait(1);', `  state.poll = 1;
  bool prefixed = state.prefix;
  state.prefix = 0;
  if(state.halt) return wait(1);
  if(!prefixed) {
    u16 now[4] = {IX, IY, BP, BW};
    for(u32 n : range(4)) was[n] = old[n], old[n] = now[n];
  }
  waitOpcode();`),
  // Addresses.
  change('modrm.cpp', 'wait(1); break;', 'wait(lightAddress() ? 1 : 2); break;', 4),
  change('modrm.cpp', '    modrm.useAddress = true;\n    wait(1);', '    modrm.useAddress = true;'),
  change('modrm.cpp', 'modrm.address = IX; break;', 'modrm.address = IX; waitChanged(0, IX); break;'),
  change('modrm.cpp', 'modrm.address = IY; break;', 'modrm.address = IY; waitChanged(1, IY); break;'),
  change('modrm.cpp', 'modrm.address = BP; break;', 'modrm.address = BP; waitChanged(2, BP); break;'),
  change('modrm.cpp', 'modrm.address = BW; break;', 'modrm.address = BW; waitChanged(3, BW); break;'),
  // Repeated instructions.
  change('instructions-misc.cpp', '  prefix.count++;\n  wait(4);', '  prefix.count++;'),
  string('In', 3, 1), string('Out', 3, 1), string('Move', 3, 2), string('Compare', 4, 4), string('Store', 2, 3), string('Load', 2, 3), string('Scan', 3, 5),
  // Interrupts and the end of a halt.
  change('instruction.cpp', '  else wait(25);', '  else wait(source == InterruptSource::CPU ? 26 : 25);'),
  change('instruction.cpp', '  state.halt = false;', '  if(state.halt) wait(3);\n  state.halt = false;'),
  change('instructions-misc.cpp', '  wait(12);\n  modRM();', '  wait(12);\n  modRM(true);'),
  change('instructions-misc.cpp', 'if(reg < lo || reg > hi) interrupt', 'if(reg < lo || reg > hi) wait(7), interrupt'),
  // Single instructions.
  change('instructions-misc.cpp', '  wait(4);\n  setAccumulator<size>(in<size>(DW));', '  wait(3);\n  setAccumulator<size>(in<size>(DW));'),
  change('instructions-misc.cpp', '  wait(5);\n  out<size>(DW', '  wait(4);\n  out<size>(DW'),
  change('instructions-exec.cpp', 'instructionCallNear() -> void {\n  wait(2);', 'instructionCallNear() -> void {\n  wait(3);'),
  change('instructions-exec.cpp', '  push(PS);\n  push(PC);\n  PS = ps;\n  PC = pc;\n  flush();', '  push(PS);\n  push(PC);\n  PS = ps;\n  PC = pc;\n  flush();\n  wait(1);'),
  change('instructions-exec.cpp', '  wait(1);\n  modRM();\n  auto data = pop();', '  modRM();\n  if(modrm.mod != 3) wait(1);\n  auto data = pop();'),
  change('instructions-group.cpp', '    wait(7);\n    push(PS);\n    push(PC);\n    PC = getMemory<Word>(0);\n    PS = getMemory<Word>(2);\n    flush();', '    wait(6);\n    push(PS);\n    push(PC);\n    PC = getMemory<Word>(0);\n    PS = getMemory<Word>(2);\n    flush();\n    wait(1);'),
  change('instructions-group.cpp', '    wait(9);', '    wait(7);'),
  // Divisions, whose quotient is told before the clocks pass.
  change('v30mz.hpp', '  auto loop() -> void;', `  auto loop() -> void;
  // The clocks of a division of x by y with quotients of \`bits\` bits: those of its size, or those before interrupt 0.
  auto waitDivision(u32 bits, bool isSigned, u32 x, u32 y) -> void {
    s64 size = isSigned ? llabs(bits == 8 ? (s16)x : (s32)x) : (s64)(bits == 8 ? (u16)x : x);
    s64 by = isSigned ? llabs(bits == 8 ? (s8)y : (s16)y) : (s64)(bits == 8 ? (u8)y : (u16)y);
    bool least = isSigned && by == 0 && size == (bits == 8 ? 0x8000ll : 0x80000000ll);
    if(!least && (by == 0 || size / by > (1ll << (bits - isSigned)) - 1)) return wait(isSigned ? 19 : 16);
    wait(bits == 8 ? (isSigned ? 17 : 15) : (isSigned ? 24 : 23));
  }`),
  change('instructions-group.cpp', 'case 6: wait(size == Byte ? 15 : 23);', 'case 6: waitDivision(size * 8, false, getAccumulator<size * 2>(), mem);'),
  change('instructions-group.cpp', 'case 7: wait(size == Byte ? 17 : 24);', 'case 7: waitDivision(size * 8, true, getAccumulator<size * 2>(), mem);'),
];
