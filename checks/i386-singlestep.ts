// Reruns the SingleStepTests 80386 corpus (https://github.com/SingleStepTests/80386, MIT licence; its data public
// domain), real mode (v1_ex_real_mode), against machines/i386 on the WebAssembly tier. The publisher recorded every
// case from an Intel 80386EX: the processor runs the instruction from a jump to its first byte, then a HLT, and its
// registers are read after the HLT. Each corpus file (checks/moo.ts reads its format) holds the cases of one opcode
// with one combination of the operand size and address size prefixes, or of one operation (the reg field of the
// ModR/M byte) of a group opcode; a case gives the registers and memory before the instruction, the bus in every
// cycle, the exception it took if any, and the registers and memory that the instruction and the HLT changed.
//
// Compared here, after the HLT: EAX ECX EDX EBX ESP EBP ESI EDI, the six segment registers, EIP, bits 0 to 17 of
// EFLAGS (every bit that the 80386 has) with the bits that the file's own mask of undefined flags (its "RM32"
// chunk) marks undefined left out, and every memory byte that the case lists, except that the two bytes of the
// flags that an exception pushed (at the address the case gives) are compared under that same mask, as the publisher
// says to do. Bits 18 to 31 of EFLAGS, which the 80386 holds at 0, are 1 in every state that the corpus records:
// the check requires that of every case, and does not compare them. The corpus records CR0, CR3, DR6 and DR7, which
// this description does not have: the check requires of every case that the instruction leave them unchanged. A case
// whose hash the publisher's revocation list names is left out of its file's cases. The unit of the result is the
// corpus file: it passes when all of its cases pass.
//
// The same run gives three more results. The data cycles (i386-singlesteptests-bus): each memory and I/O cycle's
// kind, address, byte enables, T2 clocks and written bytes, in order. The clocks (i386-singlesteptests-clocks): the
// corpus records every clock of a case, each a T1, a T2 or an idle clock (Ti), from the first code fetch's T1 to the
// T1 of the halt cycle that the HLT after the instruction makes, the last clock it records; a case passes when the
// description halts (its EU's state HALTED, machines/x86) in the clock in which the corpus records the halt cycle's
// T1, counted from the clock of the first code fetch's T1. That count holds every clock of the instruction, of the
// HLT, and of the queue's filling after the jump that begins each case: the corpus has no queue status, and its
// README gives the halt cycle as the only mark of where an instruction ends. The cycle clocks (i386-singlesteptests-cycle-clocks): the case halts in that clock, and each of
// its data cycles begins in the clock in which the corpus records its T1. Code fetches' clocks are not compared.
//
// Each case starts with the queue empty at CS:EIP, so the instruction's bytes are fetched from memory (which the case
// holds), and ends when the processor has halted.

import { elaborate } from '../src/elaborate.ts';
import type { Executor, Tier } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { CaseRunner, runOnce, unitsOfRun, type Cell } from './singlestep.ts';
import { readMoo, type MooCase, type MooRegs } from './moo.ts';
import { gunzip } from './i8088-singlestep.ts';

export const CORPUS_REVISION = '96d4dca7dca4111928391204e0bec7b15ebae757';
export const FILES = ['machines/x86/x86.ugm', 'machines/i386/i386.ugm', 'machines/i386/bench.ugm'];
const BASE = `https://raw.githubusercontent.com/SingleStepTests/80386/${CORPUS_REVISION}`;
const MAX_TICKS = 200000;
const HALTED = 6n; // the EU state of a halted processor (machines/x86/x86.ugm, HALTED)
const RAM_BYTES = 0x200000; // the bench's memory (machines/i386/bench.ugm)
const EFLAGS_BITS = 0x3ffff;
const RECORDED_ONES = 0xfffc0000; // EFLAGS' bits 18 to 31, as every state of the corpus records them

// The corpus files of v1_ex_real_mode at CORPUS_REVISION, in the publisher's order, each named as its file is
// without ".MOO.gz".
export const CORPUS_FILES: string[] = (
  '00 01 02 03 04 05 06 07 08 09 0A 0B 0C 0D 0E 0F06 0F80 0F81 0F82 0F83 0F84 0F85 0F86 0F87 0F88 0F89 0F8A ' +
  '0F8B 0F8C 0F8D 0F8E 0F8F 0F90 0F91 0F92 0F93 0F94 0F95 0F96 0F97 0F98 0F99 0F9A 0F9B 0F9C 0F9D 0F9E 0F9F ' +
  '0FA0 0FA1 0FA3 0FA4 0FA5 0FA8 0FA9 0FAB 0FAC 0FAD 0FAF 0FB2 0FB3 0FB4 0FB5 0FB6 0FB7 0FBA.4 0FBA.5 ' +
  '0FBA.6 0FBA.7 0FBB 0FBC 0FBD 0FBE 0FBF 10 11 12 13 14 15 16 17 18 19 1A 1B 1C 1D 1E 1F 20 21 22 23 24 25 ' +
  '27 28 29 2A 2B 2C 2D 2F 30 31 32 33 34 35 37 38 39 3A 3B 3C 3D 3F 40 41 42 43 44 45 46 47 48 49 4A 4B 4C ' +
  '4D 4E 4F 50 51 52 53 54 55 56 57 58 59 5A 5B 5C 5D 5E 5F 60 61 62 6601 6603 6605 6606 6607 6609 660B ' +
  '660D 660E 660F80 660F81 660F82 660F83 660F84 660F85 660F86 660F87 660F88 660F89 660F8A 660F8B 660F8C ' +
  '660F8D 660F8E 660F8F 660FA0 660FA1 660FA3 660FA4 660FA5 660FA8 660FA9 660FAB 660FAC 660FAD 660FAF 660FB2 ' +
  '660FB3 660FB4 660FB5 660FB6 660FB7 660FBA.4 660FBA.5 660FBA.6 660FBA.7 660FBB 660FBC 660FBD 660FBE ' +
  '660FBF 6611 6613 6615 6616 6617 6619 661B 661D 661E 661F 6621 6623 6625 6629 662B 662D 6631 6633 6635 ' +
  '6639 663B 663D 6640 6641 6642 6643 6644 6645 6646 6647 6648 6649 664A 664B 664C 664D 664E 664F 6650 6651 ' +
  '6652 6653 6654 6655 6656 6657 6658 6659 665A 665B 665C 665D 665E 665F 6660 6661 6662 6668 6669 666A 666B ' +
  '666D 666F 6670 6671 6672 6673 6674 6675 6676 6677 6678 6679 667A 667B 667C 667D 667E 667F 6681.0 6681.1 ' +
  '6681.2 6681.3 6681.4 6681.5 6681.6 6681.7 6683.0 6683.1 6683.2 6683.3 6683.4 6683.5 6683.6 6683.7 6685 ' +
  '6687 6689 668B 668C 668D 668E 668F 6690 6691 6692 6693 6694 6695 6696 6697 6698 6699 669A 669C 669D 66A1 ' +
  '66A3 66A5 66A7 66AB 66AD 66AF 66B8 66B9 66BA 66BB 66BC 66BD 66BE 66BF 66C1.0 66C1.1 66C1.2 66C1.3 66C1.4 ' +
  '66C1.5 66C1.6 66C1.7 66C2 66C3 66C4 66C5 66C7 66C8 66C9 66CA 66CB 66CF 66D1.0 66D1.1 66D1.2 66D1.3 ' +
  '66D1.4 66D1.5 66D1.6 66D1.7 66D3.0 66D3.1 66D3.2 66D3.3 66D3.4 66D3.5 66D3.6 66D3.7 66E0 66E1 66E2 66E3 ' +
  '66E5 66E7 66E8 66E9 66EA 66EB 66ED 66EF 66F7.0 66F7.1 66F7.2 66F7.3 66F7.4 66F7.5 66F7.6 66F7.7 6700 ' +
  '6701 6702 6703 6708 6709 670A 670B 670F90 670F91 670F92 670F93 670F94 670F95 670F96 670F97 670F98 670F99 ' +
  '670F9A 670F9B 670F9C 670F9D 670F9E 670F9F 670FA3 670FA4 670FA5 670FAB 670FAC 670FAD 670FAF 670FB2 670FB3 ' +
  '670FB4 670FB5 670FB6 670FB7 670FBA.4 670FBA.5 670FBA.6 670FBA.7 670FBB 670FBC 670FBD 670FBE 670FBF 6710 ' +
  '6711 6712 6713 6718 6719 671A 671B 6720 6721 6722 6723 6728 6729 672A 672B 6730 6731 6732 6733 6738 6739 ' +
  '673A 673B 6762 676601 676603 676609 67660B 67660FA3 67660FA4 67660FA5 67660FAB 67660FAC 67660FAD ' +
  '67660FAF 67660FB2 67660FB3 67660FB4 67660FB5 67660FB6 67660FB7 67660FBA.4 67660FBA.5 67660FBA.6 ' +
  '67660FBA.7 67660FBB 67660FBC 67660FBD 67660FBE 67660FBF 676611 676613 676619 67661B 676621 676623 676629 ' +
  '67662B 676631 676633 676639 67663B 676662 676669 67666B 67666D 67666F 676681.0 676681.1 676681.2 ' +
  '676681.3 676681.4 676681.5 676681.6 676681.7 676683.0 676683.1 676683.2 676683.3 676683.4 676683.5 ' +
  '676683.6 676683.7 676685 676687 676689 67668B 67668C 67668D 67668E 67668F 6766A1 6766A3 6766A5 6766A7 ' +
  '6766AB 6766AD 6766AF 6766C1.0 6766C1.1 6766C1.2 6766C1.3 6766C1.4 6766C1.5 6766C1.6 6766C1.7 6766C4 ' +
  '6766C5 6766C7 6766D1.0 6766D1.1 6766D1.2 6766D1.3 6766D1.4 6766D1.5 6766D1.6 6766D1.7 6766D3.0 6766D3.1 ' +
  '6766D3.2 6766D3.3 6766D3.4 6766D3.5 6766D3.6 6766D3.7 6766E0 6766E1 6766E2 6766E3 6766F7.0 6766F7.1 ' +
  '6766F7.2 6766F7.3 6766F7.4 6766F7.5 6766F7.6 6766F7.7 6769 676B 676C 676D 676E 676F 6780.0 6780.1 6780.2 ' +
  '6780.3 6780.4 6780.5 6780.6 6780.7 6781.0 6781.1 6781.2 6781.3 6781.4 6781.5 6781.6 6781.7 6782.0 6782.1 ' +
  '6782.2 6782.3 6782.4 6782.5 6782.6 6782.7 6783.0 6783.1 6783.2 6783.3 6783.4 6783.5 6783.6 6783.7 6784 ' +
  '6785 6786 6787 6788 6789 678A 678B 678C 678D 678E 678F 67A0 67A1 67A2 67A3 67A4 67A5 67A6 67A7 67AA 67AB ' +
  '67AC 67AD 67AE 67AF 67C0.0 67C0.1 67C0.2 67C0.3 67C0.4 67C0.5 67C0.6 67C0.7 67C1.0 67C1.1 67C1.2 67C1.3 ' +
  '67C1.4 67C1.5 67C1.6 67C1.7 67C4 67C5 67C6 67C7 67D0.0 67D0.1 67D0.2 67D0.3 67D0.4 67D0.5 67D0.6 67D0.7 ' +
  '67D1.0 67D1.1 67D1.2 67D1.3 67D1.4 67D1.5 67D1.6 67D1.7 67D2.0 67D2.1 67D2.2 67D2.3 67D2.4 67D2.5 67D2.6 ' +
  '67D2.7 67D3.0 67D3.1 67D3.2 67D3.3 67D3.4 67D3.5 67D3.6 67D3.7 67D7 67E0 67E1 67E2 67E3 67F6.0 67F6.1 ' +
  '67F6.2 67F6.3 67F6.4 67F6.5 67F6.6 67F6.7 67F7.0 67F7.1 67F7.2 67F7.3 67F7.4 67F7.5 67F7.6 67F7.7 68 69 ' +
  '6A 6B 6C 6D 6E 6F 70 71 72 73 74 75 76 77 78 79 7A 7B 7C 7D 7E 7F 80.0 80.1 80.2 80.3 80.4 80.5 80.6 ' +
  '80.7 81.0 81.1 81.2 81.3 81.4 81.5 81.6 81.7 82.0 82.1 82.2 82.3 82.4 82.5 82.6 82.7 83.0 83.1 83.2 83.3 ' +
  '83.4 83.5 83.6 83.7 84 85 86 87 88 89 8A 8B 8C 8D 8E 8F 90 91 92 93 94 95 96 97 98 99 9A 9B 9C 9D 9E 9F ' +
  'A0 A1 A2 A3 A4 A5 A6 A7 A8 A9 AA AB AC AD AE AF B0 B1 B2 B3 B4 B5 B6 B7 B8 B9 BA BB BC BD BE BF C0.0 ' +
  'C0.1 C0.2 C0.3 C0.4 C0.5 C0.6 C0.7 C1.0 C1.1 C1.2 C1.3 C1.4 C1.5 C1.6 C1.7 C2 C3 C4 C5 C6 C7 C8 C9 CA CB ' +
  'CC CD CE CF D0.0 D0.1 D0.2 D0.3 D0.4 D0.5 D0.6 D0.7 D1.0 D1.1 D1.2 D1.3 D1.4 D1.5 D1.6 D1.7 D2.0 D2.1 ' +
  'D2.2 D2.3 D2.4 D2.5 D2.6 D2.7 D3.0 D3.1 D3.2 D3.3 D3.4 D3.5 D3.6 D3.7 D4 D5 D6 D7 E0 E1 E2 E3 E4 E5 E6 ' +
  'E7 E8 E9 EA EB EC ED EE EF F4 F5 F6.0 F6.1 F6.2 F6.3 F6.4 F6.5 F6.6 F6.7 F7.0 F7.1 F7.2 F7.3 F7.4 F7.5 ' +
  'F7.6 F7.7 F8 F9 FA FB FC FD FE.0 FE.1 FF.0 FF.1 FF.2 FF.3 FF.4 FF.5 FF.6 '
).trim().split(' ');

// The general registers and segment registers, as the description numbers them.
const GENERAL = ['eax', 'ecx', 'edx', 'ebx', 'esp', 'ebp', 'esi', 'edi'];
const SEGMENT = ['es', 'cs', 'ss', 'ds', 'fs', 'gs'];
const UNDESCRIBED = ['cr0', 'cr3', 'dr6', 'dr7'];

function registerCells(r: MooRegs): Cell[] {
  return [
    ...GENERAL.map((k, index) => ({ mem: 'cpu.r', index, value: BigInt(r[k] >>> 0) })),
    ...SEGMENT.map((k, index) => ({ mem: 'cpu.sr', index, value: BigInt(r[k]) })),
  ];
}

// Before the instruction, each segment register's descriptor cache holds what real mode loads into it with the
// selector: a base of 16 times the selector (the limit and attributes are the description's at reset: FFFFh, of 16
// bits).
function cacheCells(r: MooRegs): Cell[] {
  return SEGMENT.map((k, index) => ({ mem: 'cpu.sbase', index, value: BigInt(r[k]) << 4n }));
}

const hex = (n: number | bigint): string => n.toString(16);

// A bus cycle that moves data (not a code fetch, an interrupt acknowledge or a halt): its kind, the address of its
// 16-bit bus's low lane (A23-A1, with A0 0), its byte enables (bit 0 BLE#, bit 1 BHE#, each 1 when asserted), and for
// a write the bytes of its enabled lanes (the others 0), and its clocks of T2 (more than 1 with wait states).
type DataCycle = { kind: 'MEMR' | 'MEMW' | 'IOR' | 'IOW'; addr: number; be: number; data: number; t2: number };
const showCycle = (y: DataCycle): string => `${y.kind} ${hex(y.addr)} be ${y.be}${y.kind.endsWith('W') ? ` ${hex(y.data)}` : ''} T2 x${y.t2}`;
const laneBits = (be: number): number => ((be & 1) ? 0xff : 0) | ((be & 2) ? 0xff00 : 0);

// The data cycles that the corpus records for a case: each cycle's T1 gives its kind and address, and its last T2
// the data. The 80386EX has no A0: the recorder's address bit 0 is set when BLE# is not asserted, and BHE# is
// pin_bitfield0's bit 1 (MOO format 1.2).
const KINDS = ['INTA', 'PASV', 'IOR', 'IOW', 'CODE', 'HALT', 'MEMR', 'MEMW'];
function recordedCycles(c: MooCase): DataCycle[] {
  const out: DataCycle[] = [];
  const cycles = c.cycles ?? [];
  for (let k = 0; k < cycles.length; k++) {
    const y = cycles[k];
    const kind = KINDS[y.status];
    if (y.tState !== 1 || !(kind === 'MEMR' || kind === 'MEMW' || kind === 'IOR' || kind === 'IOW')) continue;
    let last = k;
    while (last + 1 < cycles.length && cycles[last + 1].tState === 2) last++;
    const be = ((y.address & 1) === 0 ? 1 : 0) | (((y.pins0 >> 1) & 1) === 0 ? 2 : 0);
    out.push({ kind, addr: (y.address & 0xfffffe) >>> 0, be, data: kind.endsWith('W') ? cycles[last].data & laneBits(be) : 0, t2: last - k });
  }
  return out;
}

// Each clock that the corpus records for a case, from its first to the last before its halt cycle's T1: "T1", the
// cycle's kind and the address of its low lane; "T2"; or "Ti", idle. The halt cycle's T1 is the clock in which the
// processor halts after the instruction and the HLT that follows it.
const OUR_KINDS = ['CODE', 'MEMR', 'MEMW', 'IOR', 'IOW', 'INTA']; // the description's kinds of cycle, by number
function recordedClocks(c: MooCase): string[] {
  const out: string[] = [];
  for (const y of c.cycles ?? []) {
    const kind = KINDS[y.status];
    if (kind === 'HALT' && y.tState === 1) break;
    out.push(y.tState === 1 ? `T1 ${kind} ${hex(y.address & 0xfffffe)}` : y.tState === 2 ? 'T2' : 'Ti');
  }
  return out;
}

class Bench {
  private readonly runner: CaseRunner<Executor>;
  private readonly flags: number;
  private readonly es: number;
  private readonly rd: number;
  private readonly wr: number;
  private readonly io: number;
  private readonly code: number;
  private readonly addr: number;
  private readonly be: number;
  private readonly data: number;
  private readonly bt: number;
  private readonly bk: number;
  // The data cycles of the case last run.
  cycles: DataCycle[] = [];
  // The clocks of the case last run, from its first to the last before the one in which it halted, each as
  // recordedClocks shows the corpus's.
  clocks: string[] = [];

  constructor(runner: CaseRunner<Executor>) {
    this.runner = runner;
    const m = runner.machine;
    this.flags = m.regSlot('cpu.flags');
    this.es = m.regSlot('cpu.es');
    this.rd = m.signalSlot('cpu.rd');
    this.wr = m.signalSlot('cpu.wr');
    this.io = m.signalSlot('cpu.io');
    this.code = m.signalSlot('cpu.code_fetch');
    this.addr = m.signalSlot('cpu.addr');
    this.be = m.signalSlot('cpu.be');
    this.data = m.signalSlot('cpu.data');
    this.bt = m.regSlot('cpu.bt');
    this.bk = m.regSlot('cpu.bk');
  }

  // Whether the case last run halted in the clock that the corpus records (counted from the first clock of its first
  // code fetch), and whether, besides, each of its data cycles began in the clock that the corpus records; with a
  // description of the first clock that differs.
  clockDiff(c: MooCase): { halt: boolean; data: boolean; why: string } {
    const want = recordedClocks(c);
    const got = this.clocks;
    const halt = want.length === got.length;
    const dataOf = (l: string[]): string => l.map((x, k) => (/^T1 (MEM|IO)/.test(x) ? `${k}:${x}` : '')).filter((x) => x).join(',');
    const data = halt && dataOf(want) === dataOf(got);
    let k = 0;
    while (k < Math.max(want.length, got.length) && want[k] === got[k]) k++;
    return { halt, data, why: `${c.name} (${c.hash}): halts in clock ${got.length}, recorded ${want.length}; clock ${k} is ${got[k] ?? 'the halt'}, recorded ${want[k] ?? 'the halt'}` };
  }

  // Where the case's data cycles first differ from those the corpus records, or null. The two bytes of the flags that
  // an exception pushed (at the address the case gives) are compared under `mask`, as the registers check compares
  // them.
  busDiff(c: MooCase, mask: number): string | null {
    const pushed = c.exception ? c.exception.flagAddress : -2;
    const masked = (y: DataCycle): DataCycle => {
      if (y.kind !== 'MEMW') return y;
      let data = y.data;
      for (const lane of [0, 1]) {
        const at = y.addr + lane;
        const m = at === pushed ? mask & 0xff : at === pushed + 1 ? (mask >>> 8) & 0xff : 0xff;
        data &= ~((~m & 0xff) << (8 * lane));
      }
      return { ...y, data };
    };
    const want = recordedCycles(c).map(masked);
    const got = this.cycles.map(masked);
    for (let k = 0; k < Math.max(want.length, got.length); k++) {
      const w = want[k] ? showCycle(want[k]) : 'none';
      const g = got[k] ? showCycle(got[k]) : 'none';
      if (w !== g) return `${c.name} (${c.hash}): data cycle ${k} is ${g}, recorded ${w}`;
    }
    return null;
  }

  // `mask`: the file's mask of the EFLAGS bits that are defined.
  run(c: MooCase, mask: number): string | null {
    const before = c.initial.regs;
    const after: MooRegs = { ...before, ...c.final.regs };
    const wrong: string[] = [];
    if ((before.eflags & RECORDED_ONES) >>> 0 !== RECORDED_ONES || (after.eflags & RECORDED_ONES) >>> 0 !== RECORDED_ONES) {
      wrong.push(`EFLAGS' bits 18 to 31 are not all 1 (${hex(before.eflags >>> 0)}, ${hex(after.eflags >>> 0)})`);
    }
    for (const k of UNDESCRIBED) if (k in c.final.regs) wrong.push(`the instruction changes ${k}, which is not described`);
    for (const [a] of [...c.initial.ram, ...c.final.ram]) if (a >= RAM_BYTES) wrong.push(`the case uses address ${hex(a)}, past the bench's memory`);
    if (wrong.length > 0) return `${c.name}: ${wrong.join('; ')}`;
    // The flags that an exception pushed are compared under the mask.
    const pushed = c.exception ? c.exception.flagAddress : -1;
    const ramAfter = c.final.ram.filter(([a]) => a !== pushed && a !== pushed + 1);
    this.cycles = [];
    this.clocks = [];
    const diffs = this.runner.run({
      name: c.name,
      regs: [['cpu.ip', BigInt(before.eip >>> 0)], ['cpu.pf', BigInt(before.eip >>> 0)], ['cpu.flags', BigInt(before.eflags & EFLAGS_BITS)]],
      cells: [...registerCells(before), ...cacheCells(before), ...c.initial.ram.map(([index, v]) => ({ mem: 'ram', index, value: BigInt(v) }))],
      ticks: MAX_TICKS,
      // The bench gives READY in every T2, so a cycle's T2 is one clock, the one in which its rd or wr is 1.
      signals: (m, t) => {
        // The state after t ticks shows clock t - 1.
        if (t > 0) {
          const bt = m.regValue(this.bt);
          this.clocks.push(bt === 1n ? `T1 ${OUR_KINDS[Number(m.regValue(this.bk))]} ${hex(Number(m.signalValue(this.addr)) & 0xfffffe)}` : bt === 2n ? 'T2' : 'Ti');
        }
        const rd = m.signalValue(this.rd) === 1n;
        const wr = m.signalValue(this.wr) === 1n;
        if (!(rd || wr) || m.signalValue(this.code) === 1n) return null;
        const io = m.signalValue(this.io) === 1n;
        const addr = Number(m.signalValue(this.addr));
        const be = Number(m.signalValue(this.be));
        if (wr && !io) for (const lane of [0, 1]) if (be & (1 << lane)) this.runner.touch('ram', (addr + lane) % RAM_BYTES);
        const kind = io ? (wr ? 'IOW' : 'IOR') : (wr ? 'MEMW' : 'MEMR');
        this.cycles.push({ kind, addr: addr & 0xfffffe, be, data: wr ? Number(m.signalValue(this.data)) & laneBits(be) : 0, t2: 1 });
        return null;
      },
      // The clock in which the processor halts is its halt cycle's T1, which `clocks` does not hold.
      until: (m) => {
        if (m.regValue(this.es) !== HALTED) return false;
        this.clocks.pop();
        return true;
      },
      expectRegs: [['cpu.ip', BigInt(after.eip >>> 0)]],
      expectCells: [...registerCells(after), ...ramAfter.map(([index, v]) => ({ mem: 'ram', index, value: BigInt(v) }))],
    });
    const m = this.runner.machine;
    const got = Number(m.regValue(this.flags));
    const defined = mask & EFLAGS_BITS;
    if ((got & defined) !== (after.eflags & defined)) diffs.push(`eflags is ${hex(got)}, expected ${hex(after.eflags & EFLAGS_BITS)} (compared under mask ${hex(defined)})`);
    if (c.exception) {
      const ram = m.memSlot('ram');
      const want = new Map(c.final.ram);
      for (const [k, at] of [[0, pushed], [1, pushed + 1]]) {
        const byteMask = (mask >>> (8 * k)) & 0xff;
        const expected = want.get(at) ?? new Map(c.initial.ram).get(at);
        const value = Number(m.memValue(ram, at));
        if (expected === undefined || (value & byteMask) !== (expected & byteMask)) {
          diffs.push(`the pushed flags' byte at ${hex(at)} is ${hex(value)}, expected ${expected === undefined ? 'a byte the case lists' : hex(expected)} (under mask ${hex(byteMask)})`);
        }
      }
    }
    return diffs.length === 0 ? null : `${c.name} (${c.hash}): ${diffs.slice(0, 4).join('; ')}`;
  }
}

const TIERS: [string, Tier][] = [['wasm', wasm]];
const corpusRun = runOnce((env, units) => runCorpus(env, units));

// The run over the whole corpus is much longer than any other test, so it is divided into shares (Check.divide); its
// units are the corpus files.
const divide = { slices: 20, units: async () => CORPUS_FILES };

const revoked = async (env: CheckEnv): Promise<Set<string>> =>
  new Set(new TextDecoder().decode(await env.fetch(`${BASE}/revocation_list.txt`)).split('\n').map((l) => l.trim().toLowerCase()).filter((l) => /^[0-9a-f]{40}$/.test(l)));

// With `only`, the corpus files it names, in corpus order; it fails when it names a file that the corpus does not have.
export async function runCorpus(env: CheckEnv, only?: readonly string[], tiers: [string, Tier][] = TIERS): Promise<Map<string, ItemResult[]>> {
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'i386_bench');
  const files = unitsOfRun(CORPUS_FILES, only);
  const left = await revoked(env);
  const benches = tiers.map(([name, tier]) => ({ name, bench: new Bench(new CaseRunner<Executor>(design, tier)), items: [] as ItemResult[], bus: [] as ItemResult[], halt: [] as ItemResult[], data: [] as ItemResult[] }));
  const url = (f: string): string => `${BASE}/v1_ex_real_mode/${f}.MOO.gz`;
  // Fetch up to four files ahead of the one being run, and read and run one file at a time.
  const fetching: Promise<Uint8Array>[] = [];
  for (let k = 0; k < files.length; k++) {
    while (fetching.length < Math.min(k + 4, files.length)) fetching.push(env.fetch(url(files[fetching.length])));
    const moo = readMoo(await gunzip(await fetching[k]), { cycles: true });
    delete fetching[k];
    const mask = moo.masks?.eflags ?? 0xffffffff;
    const cases = moo.cases.filter((c) => !left.has(c.hash));
    for (const b of benches) {
      const item: ItemResult = { id: files[k], passed: 0, total: cases.length, failures: [] };
      const bus: ItemResult = { id: files[k], passed: 0, total: cases.length, failures: [] };
      const halt: ItemResult = { id: files[k], passed: 0, total: cases.length, failures: [] };
      const data: ItemResult = { id: files[k], passed: 0, total: cases.length, failures: [] };
      for (const c of cases) {
        const f = b.bench.run(c, c.final.masks?.eflags ?? mask);
        if (f === null) item.passed++;
        else if (item.failures.length < 3) item.failures.push(f);
        const g = b.bench.busDiff(c, c.final.masks?.eflags ?? mask);
        if (g === null) bus.passed++;
        else if (bus.failures.length < 3) bus.failures.push(g);
        const h = b.bench.clockDiff(c);
        if (h.halt) halt.passed++;
        else if (halt.failures.length < 3) halt.failures.push(h.why);
        if (h.data) data.passed++;
        else if (data.failures.length < 3) data.failures.push(h.why);
      }
      b.items.push(item);
      b.bus.push(bus);
      b.halt.push(halt);
      b.data.push(data);
    }
  }
  return new Map(benches.flatMap((b) => [[b.name, b.items], [`${b.name} bus`, b.bus], [`${b.name} halt`, b.halt], [`${b.name} data`, b.data]]));
}

// The corpus's data cycles on the WebAssembly tier: the evidence that the description's 16-bit bus moves each
// access as the 80386EX moved it.
export const i386SingleStepBus: Check = {
  id: 'i386-singlesteptests-bus',
  machine: 'i386',
  sharedRun: 'i386-singlesteptests',
  divide,
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    return { check: this.id, unit: 'file', items: (await corpusRun(env, units)).get('wasm bus')! };
  },
};

// The clock in which each case halts, on the WebAssembly tier: the evidence for the clocks of generation 3's
// instructions.
export const i386SingleStepClocks: Check = {
  id: 'i386-singlesteptests-clocks',
  machine: 'i386',
  sharedRun: 'i386-singlesteptests',
  divide,
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    return { check: this.id, unit: 'file', items: (await corpusRun(env, units)).get('wasm halt')! };
  },
};

// The clock in which each case halts and in which each of its data cycles begins: the evidence for how generation
// 3's execution overlaps its bus cycles.
export const i386SingleStepCycleClocks: Check = {
  id: 'i386-singlesteptests-cycle-clocks',
  machine: 'i386',
  sharedRun: 'i386-singlesteptests',
  divide,
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    return { check: this.id, unit: 'file', items: (await corpusRun(env, units)).get('wasm data')! };
  },
};

// The corpus on the WebAssembly tier: the evidence that the description matches the original.
export const i386SingleStep: Check = {
  id: 'i386-singlesteptests',
  machine: 'i386',
  sharedRun: 'i386-singlesteptests',
  divide,
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    return { check: this.id, unit: 'file', items: (await corpusRun(env, units)).get('wasm')! };
  },
};
