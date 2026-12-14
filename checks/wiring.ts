// A wiring program: a short Z80 program, assembled here (z80asm.ts), that a machine's processor runs from power-on on
// the WebAssembly tier (src/wasm.ts) to read and write the machine's memory and ports. It records what it reads, one
// byte after another, into the machine's RAM from an address `record`, and writes DONE at record - 1 when it has
// finished. Each item names a part of the wiring and states the bytes that the machine's memory map and ports, as
// its sources state them, give there: a range of the record, or of a memory or register of the machine that the
// program wrote to. An item passes when every one of its bytes is the one stated.
//
// The programs share ROUTINES: `rec` records A; `sum` records the 16-bit sum (low byte first) of the BC bytes from HL.
//
// The program's stage is the byte of `ram` at index `stage`, which the program writes (0 when the wiring names no
// stage). The run takes its ticks in spans of at most `frame` ticks, and reads the stage between spans.
//
// A wiring may change the root's inputs during the run (`changes`): each change sets the inputs it names, once,
// between spans, at the first point at which the stage is `stage`, so within `frame` ticks after the program writes
// that stage. A program that waits at least that long after writing a stage meets the change before it goes on. The
// inputs that `inputs` names are set before the first tick.
//
// A wiring may also name an interrupt input of the processor (`rises`): the run notes the tick of each rise of that
// signal, with the stage of the program then. Each of its parts passes when the first `count` rises noted in its stage
// (0 when it names none) are each `period` ticks after the one before.
//
// The interrupt routines (interruptRoutines) and the frame interrupt's program (frameInterrupts) serve a machine whose
// VDP's interrupt output drives INT, and whose VDP reads its status at its control port, which clears the frame
// interrupt. They keep their variables from `vars`: the INTs taken, the NMIs taken, the INT handler's mode, the status
// that the INT handler read last, and the program's stage.

import { Session } from '../src/host.ts';
import type { Design } from '../src/ir.ts';
import { wasm } from '../src/wasm.ts';
import type { ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';

export const DONE = 0xa5;

// IX points at the next byte of the record.
export const ROUTINES = `
rec     ld (ix+0), a
        inc ix
        ret
sum     ld de, 0
sum_next ld a, (hl)
        add a, e
        ld e, a
        ld a, d
        adc a, 0
        ld d, a
        inc hl
        dec bc
        ld a, b
        or c
        jr nz, sum_next
        ld a, e
        call rec
        ld a, d
        jp rec
`;

// The 16-bit sum of some bytes, as `sum` records it.
export function sum16(bytes: ArrayLike<number>): [number, number] {
  let s = 0;
  for (let i = 0; i < bytes.length; i++) s = (s + bytes[i]) & 0xffff;
  return [s & 0xff, s >> 8];
}

// An item: the bytes stated, and where they are read: `at` bytes into the record, or from the machine (`read`).
export type Expected = { id: string; bytes: number[]; at?: number; read?: (m: Executor) => number[] };

// A change of the root's inputs, at a stage of the program.
export type Change = { stage: number; inputs: [string, bigint][] };

export type Wiring = {
  media: [string, Uint8Array][]; // loaded before the first tick
  inputs?: [string, bigint][]; // the root's inputs, set before the first tick
  changes?: Change[]; // the root's inputs, changed during the run
  ram: string; // the memory that holds the record
  record: number; // the record's index in it
  stage?: number; // the stage's index in it
  frames: number; // the most frames the program may take
  frame: number; // ticks in a frame
  rises?: { signal: string; parts: { id: string; stage?: number; count: number; period: number }[] };
};

export function runWiring(design: Design, w: Wiring, expected: readonly Expected[]): ItemResult[] {
  const s = new Session(design, wasm);
  for (const [name, bytes] of w.media) s.load(name, bytes);
  for (const [name, value] of w.inputs ?? []) s.setInput(name, value);
  const m = s.machine;
  const ram = m.memSlot(w.ram);
  const signal = w.rises && m.signalSlot(w.rises.signal);
  const rises: { tick: number; stage: number }[] = [];
  const stage = (): number => (w.stage === undefined ? 0 : Number(m.memValue(ram, w.stage)));
  const pending = [...(w.changes ?? [])];
  const limit = w.frames * w.frame;
  let tick = 0;
  let high = false; // the signal is 1 in the next tick
  let done = false;
  while (tick < limit && !done) {
    for (let k = 0; k < pending.length; k++) {
      const c = pending[k];
      if (c.stage !== stage()) continue;
      for (const [name, value] of c.inputs) s.setInput(name, value);
      pending.splice(k--, 1);
    }
    const span = Math.min(w.frame, limit - tick);
    if (signal === undefined) {
      tick += s.run(span).ticks;
    } else if (!high) {
      let rose = false;
      tick += m.run(span, [signal], () => (rose = true), [signal]);
      if (rose) rises.push({ tick: tick - 1, stage: stage() });
      high = rose;
    } else {
      m.step();
      tick++;
      m.settle();
      high = m.signalNumber(signal) === 1;
    }
    done = Number(m.memValue(ram, w.record - 1)) === DONE;
  }
  const items = expected.map((e): ItemResult => {
    if (!done) return { id: e.id, passed: 0, total: 1, failures: [`the program did not finish within ${w.frames} frames`] };
    const got = e.read ? e.read(m) : e.bytes.map((_, k) => Number(m.memValue(ram, w.record + e.at! + k)));
    const same = got.length === e.bytes.length && got.every((b, k) => b === e.bytes[k]);
    const hex = (b: number[]) => b.map((x) => x.toString(16).padStart(2, '0')).join(' ');
    return { id: e.id, passed: same ? 1 : 0, total: 1, failures: same ? [] : [`read ${hex(got)}, not ${hex(e.bytes)}`] };
  });
  for (const { id, stage = 0, count, period } of w.rises?.parts ?? []) {
    const ticks = rises.filter((r) => r.stage === stage).slice(0, count).map((r) => r.tick);
    const gaps = ticks.slice(1).map((t, k) => t - ticks[k]);
    const steady = ticks.length === count && gaps.every((g) => g === period);
    items.push({ id, passed: steady ? 1 : 0, total: 1, failures: steady ? [] : [`the first ${ticks.length} rises of ${w.rises!.signal} in stage ${stage} are ${gaps.join(', ')} ticks apart, not ${count} rises ${period} apart`] });
  }
  return items;
}

// A machine's VDP, as the interrupt routines meet it: its control port (`control`), the values of its register 1 with
// the frame interrupt enabled and disabled, the processor's clocks in its frame, and the port of its V counter
// (`counter`), which the INT handler then records first when its mode's bit 1 is 1.
export type Vdp = { vars: number; control: number; enable: number; disable: number; frame: number; counter?: number };

export const interruptVars = (vars: number) => ({ ints: vars, nmis: vars + 1, mode: vars + 2, status: vars + 3, stage: vars + 4 });

// `int_handler` counts the INTs taken; when its mode's bit 0 is 1 it reads the VDP's status, so lowering a raised
// interrupt, and enables INT again. `nmi_handler` counts the NMIs taken. `delay` takes at least 3 frames, 26 clocks
// an iteration.
export function interruptRoutines(v: Vdp): string {
  const x = interruptVars(v.vars);
  const counter = v.counter === undefined ? '' : `
        bit 1, a
        jr z, int_count
        in a, (${v.counter})
        call rec
        ld a, (${x.mode})`;
  return `
int_handler push af
        ld a, (${x.mode})${counter}
int_count push hl
        ld hl, ${x.ints}
        inc (hl)
        pop hl
        rra
        jr nc, int_held
        in a, (${v.control})
        ld (${x.status}), a
        pop af
        ei
        reti
int_held pop af
        reti
nmi_handler push hl
        ld hl, ${x.nmis}
        inc (hl)
        pop hl
        retn
delay   ld bc, ${Math.ceil((3 * v.frame) / 26)}
delay_next dec bc
        ld a, b
        or c
        jr nz, delay_next
        ret
`;
}

// The frame interrupt's program, in stage 1, from the variables cleared, interrupt mode 1 and INT disabled. It records
// 9 bytes (frameInterruptParts).
export function frameInterrupts(v: Vdp): string {
  const x = interruptVars(v.vars);
  const reg1 = (value: number) => `
        ld a, ${value}
        out (${v.control}), a
        ld a, 0x81
        out (${v.control}), a`;
  return `
        ld a, 1
        ld (${x.stage}), a
        ld (${x.mode}), a
        in a, (${v.control})
        ei${reg1(v.enable)}
fi_wait halt
        ld a, (${x.ints})
        cp 6
        jr c, fi_wait
        call rec
        ld a, (${x.status})
        and 0x80
        call rec
        di
        xor a
        ld (${x.mode}), a
        ld (${x.ints}), a
        ei
        call delay
        di
        ld a, (${x.ints})
        call rec
        ei
        nop
        di
        ld a, (${x.ints})
        call rec
        in a, (${v.control})
        and 0x80
        call rec
        ei
        nop
        di
        ld a, (${x.ints})
        call rec${reg1(v.disable)}
        in a, (${v.control})
        xor a
        ld (${x.ints}), a
        ei
        call delay
        di
        ld a, (${x.ints})
        call rec
        in a, (${v.control})
        and 0x80
        call rec
        ld a, (${x.nmis})
        call rec
`;
}

// The parts of the frame interrupt's record, from `at`; `nmi` names the part that no NMI was taken.
export function frameInterruptParts(at: number, nmi: string): Expected[] {
  return [
    { id: 'the VDP\'s frame interrupt taken through INT in interrupt mode 1, which reads its status', at, bytes: [6, 0x80] },
    { id: 'INT taken whenever enabled while the VDP\'s interrupt output is 1, and not after its status is read', at: at + 2, bytes: [1, 2, 0x80, 2] },
    { id: 'no INT while the VDP\'s frame interrupt is disabled', at: at + 6, bytes: [0, 0x80] },
    { id: nmi, at: at + 8, bytes: [0] },
  ];
}

// The inputs' program, for a wiring that changes its inputs at stages (Change): in each stage of `stages`, from INT
// disabled, it writes the stage, waits (`delay`, at least 3 frames, more than the frame within which a change at
// that stage is made), then records each of `ports` and the NMIs taken in the stage. It records
// stages.length * (ports.length + 1) bytes.
export function inputStages(v: Vdp, stages: readonly number[], ports: readonly number[]): string {
  const x = interruptVars(v.vars);
  return stages.map((stage) => `
        xor a
        ld (${x.nmis}), a
        ld a, ${stage}
        ld (${x.stage}), a
        call delay${ports.map((p) => `
        in a, (${p})
        call rec`).join('')}
        ld a, (${x.nmis})
        call rec`).join('');
}
