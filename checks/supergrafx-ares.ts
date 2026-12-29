// The SuperGrafx (machines/supergrafx) against the whole SuperGrafx of ares, as checks/pc-engine-ares.ts compares the PC
// Engine with ares's, with the same driver and the same kinds of cards of UGM's own. What a run compares is the last
// frame's picture, the 32 KiB of RAM, the first display controller's video memory and sprite table, the colours, the
// sound generator's registers, and the second display controller's video memory and sprite table. Each run has the SHA-256
// of those bytes as ares gives them; test/supergrafx-ares.test.ts compiles ares and requires that it gives exactly these
// hashes. The unit of the result is one run.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import {
  consoleState, FILES, FRAME, memory, palette, put, RAMP, RECORD, RESET_TICKS, scene, sequence, show, splits, sprites, START_RECORD, testCardParts, TILES_AT, times,
  timing, transfers, vdc, build, hex, type Card, type Run,
} from './pc-engine-ares.ts';

export const SUPERGRAFX_FILES = ['machines/supergrafx/supergrafx.ugm', 'machines/huc6202/huc6202.ugm', ...FILES];

// Writes to the HuC6202 (0008-000F, here at 0108-010F): its two bytes of settings, and its windows.
const vpc = (settings: [number, number], windows: [number, number] = [0, 0]): string =>
  [...settings, ...windows.flatMap((w) => [w & 0xff, w >> 8])].map((v, k) => ` lda #${v}\n sta ${hex(0x108 + k)}\n`).join('');
const order = (n: number): [number, number] => [0x33 | (n << 2) | (n << 6), 0x33 | (n << 2) | (n << 6)];
// A card that fills both video memories shows its picture from the sixth frame on.
const both = (name: string, card: Card, frames = 6): Run => show(name, card, frames);

// Two pictures of dots of which many have colour 0, with sprites on both.
const two = (seed: number, code: string, more: Partial<Card> = {}): Card => {
  const back = scene(seed + 50, 4096);
  return {
    ...scene(seed), regs: [[7, seed], [5, 0xc0]], ...more,
    second: { vram: back.vram, sprites: back.sprites, regs: [...(more.regs ?? []).filter(([r]) => r >= 9), [9, 0x50], [7, 5 * seed], [8, seed], [5, 0xc0]] },
    code,
  };
};
const FOUR: [number, number] = [0x33 | (0 << 2) | (1 << 6), 0x33 | (2 << 2) | (1 << 4)]; // a setting for each place, not all alike

// The HuC6202's registers read again, the places that nothing answers, and both controllers' status and data.
const registers: Card = two(500, `${START_RECORD}${vpc([0x5a, 0xc7], [0x3a5, 0x15b])}
${times(24, (k) => put(hex(0x108 + k)))} lda #1
 sta $010e
${vdc(0, 0x7100)} st0 #2
 st1 #$cd
 st2 #$ab
${vdc(1, 0x7100)} st0 #2
 stz $010e
${vdc(0, 0x7100)} st0 #2
 st1 #$34
 st2 #$12
${vdc(1, 0x7100)} st0 #2
${put('$0102')}${put('$0103')}${put('$0112')}${put('$0113')}
 lda #0
 sta $0110
 lda #$77
 sta $0112
 lda #$71
 sta $0113
 lda #2
 sta $0110
 lda #$66
 sta $0112
 sta $0113
${vpc([0x33, 0x33])}
 jmp forever
${RECORD}`);

// The second controller's interrupts beside the first's, its transfers, and the accesses that wait for them.
const interrupts: Card = two(520, `${START_RECORD}${vpc([0x33, 0x33])} stz $10
 lda #5
 sta $1402
 lda #1
 sta $010e
${vdc(5, 0x00cc)}${vdc(6, 100)}${vdc(0x0f, 3)} stz $010e
${vdc(5, 0x00c8)} cli
 jsr frame
 lda #1
 sta $010e
${vdc(0x10, 0x2100)}${vdc(0x11, 0x6000)}${vdc(0x12, 0x1ff)}${vdc(1, 0x6100)} stz $010e
${vdc(0x0f, 2)}${vdc(0x10, 0x3100)}${vdc(0x11, 0x6800)}${vdc(0x12, 0x2ff)}
 jsr frame
 jsr frame
 sei
 jmp forever
irq1: pha
 lda $1403
 jsr record
 lda $0100
 jsr record
 bit #$20
 beq not_blank
 inc $10
not_blank: lda $0110
 jsr record
 lda $1403
 jsr record
 pla
 rti
${RECORD}${FRAME}`);

// Times of accesses to each controller and to the HuC6202 while the first is on and the second off, and the other way.
const times2 = (on: [number, number]): Card => two(540, `${START_RECORD}${vpc([0x33, 0x33])}
 lda #$7f
 sta $0c00
 lda #1
 sta $0c01
${times(5, (k) => ` ldx #0\n ldy #6\nloop${k}: ${['lda $0100', 'lda $0110', 'lda $0108', 'st0 #5', 'lda $0118'][k]}\n dex\n bne loop${k}\n dey\n bne loop${k}\n${put('$0c00')}`)} lda #1
 sta $010e
 ldx #0
 ldy #6
last: st0 #5
 dex
 bne last
 dey
 bne last
${put('$0c00')} jmp forever
${RECORD}`, { regs: [[5, on[0]]], second: { regs: [[5, on[1]]] } });

// Each bank in turn at 4000-5FFF, and eight writes there: what lies from 6000 on is chance at power-on.
const ram: Card = {
  code: `${vpc([0x11, 0x11])}${times(4, (k) => ` lda #$${(0xf8 + k).toString(16)}\n tam #$04\n${times(8, (j) => ` lda #${(37 * k + 11 * j + 5) & 0xff}\n sta ${hex(0x4300 + 0x3a1 * j + k)}\n`)}`)} jmp forever\n`,
};

// The windows' widths and the settings, changed by the first controller's line interrupts.
const moving = (seed: number): Card => {
  const next = sequence(seed);
  const table = (name: string): string => `${name}: .byte ${Array.from({ length: 64 }, () => next(256)).join(',')}\n`;
  const card = splits(seed);
  return {
    ...two(seed, ''), regs: card.regs,
    code: card.code!.replace('irq1: pha\n', `irq1: pha\n phx\n inc $15\n lda $15\n and #$3f\n tax\n${[0, 1, 2, 4].map((r) => ` lda vpc${r},x\n sta ${hex(0x108 + r)}\n`).join('')}${[3, 5].map((r) => ` lda vpc${r - 1},x\n and #1\n sta ${hex(0x108 + r)}\n`).join('')} plx\n`) + [0, 1, 2, 4].map((r) => table(`vpc${r}`)).join(''),
  };
};

const periods2 = (seed: number): Card => {
  const next = sequence(seed);
  const some = (): [number, number][] => [[9, next(8) << 4], [0x0a, next(32) | (next(12) << 8)], [0x0b, 8 + next(50) | (next(20) << 8)], [0x0c, next(20) | (next(40) << 8)], [0x0d, 100 + next(200)], [0x0e, next(20)], [7, next(1024)], [8, next(512)], [5, 0xc0]];
  const card = two(seed, vpc([next(256) | 0x11, next(256) | 0x22], [next(1024), next(1024)]), { mode: next(3), regs: some() });
  return { ...card, second: { ...card.second, regs: some() } };
};

// UGM's test card, which Play serves: that of the PC Engine's on the first controller, whose lower part lets the second's
// ramps through, which go by.
const CLEAR = Array<number>(16).fill(0);
const cardParts = (): Card => {
  const card = testCardParts();
  const [[at, map], [tiles, shapes], ...rest] = card.vram!;
  return {
    ...card,
    vram: [[at, map.map((v, k) => (k >> 6 < 18 ? v : 0x202))], [tiles, [...shapes, ...CLEAR]], ...rest],
    second: { vram: [[0, Array.from({ length: 2048 }, (_, k) => (((k & 63) + (k >> 6)) & 7) << 12 | 0x200)], [TILES_AT, RAMP]], sprites: Array<number>(256).fill(0), regs: [[5, 0x80]] },
    code: vpc([0x33, 0x33]) + card.code!.replace(' inc $10\n', ` inc $10
 lda #1
 sta $010e
 st0 #7
 lda $10
 sta $0112
 stz $0113
 stz $010e
`),
  };
};
export const supergrafxTestCard = (): Uint8Array => build(cardParts());

export const RUNS: Run[] = [
  show('a PC Engine\'s card, which uses the first display controller alone', { ...scene(140), regs: [[5, 0xc0]] }),
  show('a PC Engine\'s card with line interrupts', splits(200), 4),
  show('a PC Engine\'s card with transfers', transfers, 14),
  show('a PC Engine\'s card that measures times', timing, 16),
  ...[0, 1, 2, 3].map((n) => both(`both pictures in order ${n}`, two(400 + 10 * n, vpc(order(n))))),
  both('the second picture alone', two(441, vpc([0x22, 0x22]))),
  both('no picture', two(442, vpc([0, 0]))),
  ...[[0x120, 0x1c0], [0x200, 0x90], [0x3f, 0x180], [0x40, 0x3ff], [0x2c0, 0x1ff]].map(([a, b], k) =>
    both(`windows of ${a} and ${b} with four settings`, two(450 + 7 * k, vpc(FOUR, [a, b]), { mode: k % 3, regs: k % 3 === 1 ? [[0x0a, 0x0302], [0x0b, 0x062a], [5, 0xc0]] : k % 3 === 2 ? [[0x0a, 0x0a02], [0x0b, 0x043f], [5, 0xc0]] : [[5, 0xc0]] }))),
  both('the registers read again', registers),
  both('the interrupts and the transfers of both display controllers', interrupts, 10),
  both('the times of accesses while the first display controller is on', times2([0xc0, 0]), 9),
  both('the times of accesses while the second display controller is on', times2([0, 0xc0]), 9),
  show('the four banks of RAM', ram, 1),
  ...[600, 610].map((seed) => both(`windows and settings changed by line interrupts, seed ${seed}`, moving(seed), 7)),
  ...[1, 2, 3, 4, 5, 6].map((k) => both(`periods of both displays from a sequence, seed ${k}`, periods2(700 + 13 * k))),
  { name: 'UGM\'s test card, with the pad held right', card: cardParts, frames: 40, buttons: 0x20 },
];

// The SHA-256 of ares's bytes for each run, in the order of RUNS.
export const ARES_SAW: string[] = [
  'b62390e3864687966448c8f65f65eec2cc768738a7f0c53560e5c2ebd50bd300',
  'abd835c3d0603476a5c4482c08150142b6fb5d665c39a63559516cab816652d2',
  '18bb8c27483b9b898b306035c38f222ff680a36ef6ae8eb49cefe5d428662205',
  'c83f7cc9615a500b48104db173d8acb505e03dff2c27c4b8f0d88af5177606e4',
  '197690330e43e7d625040db0632f947bc27385e8470cc583012fe4254108a534',
  '61bfd37006a6ad5e0b5ef61ee2637d6c80be1cdb5d41055e0b15ecd8e8c84c6b',
  'a89510c08c0e85a2a3ca9c037038a55daa5cad4cc19a238f5db02b6d2f6faa5b',
  '8cebfc62794752abf42f8e37e2ed21a4f6c5a4100cd13adb58a4e88ae3540187',
  '0add9469962b08f23c8704c21c1f3e938bc01f06af3f0c272a887603347d0896',
  'cc13d5b0efa017ae9436b2a9ff991d0e0e9cb5ddc3f4b014d2b0d99608892df0',
  'b4b39e416c5ba33b98e43431ab03ede4827fca5ab46417c136c9234a1d873ca2',
  '90924b3f266b04897c9effa84e8d3ca9a8c3bbca5e7b16d6cd38425f950d476a',
  'ea51596f134464530c481b1259197c86f169ccfb53cf312f9f86f6890954fe85',
  'bceb9a62929260765b327dc235f5ca2a85235630ea3b3923f2e708c6564072af',
  '1262f6a14c7ab999f9e2de7c6390369bddf1d150cae2c004bcca2e4d4c6e6347',
  'b97c080e0261c77fc297d67fe236ed596f890df728ee96e06758e82d12809c57',
  '93195023cc63855288dd982cf6ff43eb0d5d6f5bf0679f5e9f7557511bbbbbdd',
  '85acd8db8cae44ce8b5cde74c7f86329040fd95145f40838fda5371a7a16ba81',
  '443fa7914ff1550dd6b6dfb20b8f8729cb3c95f008ae8257ad03f5cfbb107b13',
  'a9f614b47d2836c51772480596587aada8f53536a09e5e04982c943faa025e31',
  '658593636ff681af1ee8445490fb2deae73a34eb23cd5ccd0cb7963e4ca9088f',
  'ba86bd19ce85555b6c0c5e558d032ce80ec5aab5426ed4dfb8283c4a2d055dba',
  'e8e9fab16493fe39a0bb61c08dcf6de2c08a385cb844f4ac806a04357ebe22e7',
  'a132a6a14a7dd2faa719634090fbcba67e19fbb3a0f2c0ba1e6da60e889c1f80',
  'aaf8ba3764ce40689c53110bc2097029601de85f274646acd00763c1e784a7ee',
  'afec158235d7c3131c95fdb995670fbec93ef33e56db5c564d91eafa2a14f3a6',
  '7939c9385ef3e2e61f7ab347e184b42328006e4e55ba8095510c2129aad70d12',
  '6e926483eb168620ebadeb1c4d3e71f3b3d867c98638fc902252131de37b5711',
  '7ea8746af326549ae31a50575ae2b79a5fec357b706c2d367139e69a8a93aa0d',
];

export function saw(s: Session, run: Run, file: Uint8Array): Uint8Array {
  s.load('hucard', file);
  s.setInput('pad', BigInt(run.buttons ?? 0));
  s.run(RESET_TICKS + run.frames * (run.lines ?? 262) * 1365);
  return Uint8Array.from([...consoleState(s), ...['vram', 'satb'].flatMap((m) => memory(s, `vdc_2.${m}`)).flatMap((x) => [x & 0xff, x >> 8])]);
}

export const supergrafxAres: Check = {
  id: 'supergrafx-ares',
  machine: 'supergrafx',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(SUPERGRAFX_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const design = elaborate(sources, 'supergrafx');
    const items: ItemResult[] = RUNS.map((run, k) => {
      const ok = sha256(saw(new Session(design, wasm), run, build(run.card()))) === ARES_SAW[k];
      return { id: run.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the picture or the memories differ from ares\'s'] };
    });
    return { check: this.id, unit: 'run', items };
  },
};
