// The Z80 assembler of the checks (checks/z80asm.ts): its encodings against the opcode tables of the Zilog Z80 CPU
// User Manual (UM0080), and the source syntax that it takes.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { assembleZ80 } from '../checks/z80asm.ts';

const bytes = (src: string): number[] => {
  const a = assembleZ80(new Map([['t.asm', src]]), 't.asm');
  return [...a.memory.subarray(a.start, a.end)];
};

test('the Z80 assembler encodes each form of instruction as UM0080 gives it', () => {
  const cases: [string, number[]][] = [
    ['ld a, b', [0x78]], ['ld (hl), e', [0x73]], ['ld c, (ix+5)', [0xdd, 0x4e, 0x05]], ['ld (iy-2), a', [0xfd, 0x77, 0xfe]],
    ['ld ixh, b', [0xdd, 0x60]], ['ld b, 0x12', [0x06, 0x12]], ['ld (ix+1), 0x34', [0xdd, 0x36, 0x01, 0x34]],
    ['ld a, (bc)', [0x0a]], ['ld (de), a', [0x12]], ['ld a, (0x1234)', [0x3a, 0x34, 0x12]], ['ld (0x1234), a', [0x32, 0x34, 0x12]],
    ['ld a, i', [0xed, 0x57]], ['ld r, a', [0xed, 0x4f]], ['ld sp, 0x1234', [0x31, 0x34, 0x12]], ['ld iy, 0x1234', [0xfd, 0x21, 0x34, 0x12]],
    ['ld hl, (0x1234)', [0x2a, 0x34, 0x12]], ['ld de, (0x1234)', [0xed, 0x5b, 0x34, 0x12]], ['ld (0x1234), bc', [0xed, 0x43, 0x34, 0x12]],
    ['ld (0x1234), ix', [0xdd, 0x22, 0x34, 0x12]], ['ld sp, hl', [0xf9]], ['ld sp, iy', [0xfd, 0xf9]],
    ['push af', [0xf5]], ['pop ix', [0xdd, 0xe1]], ['ex de, hl', [0xeb]], ["ex af, af'", [0x08]], ['ex (sp), ix', [0xdd, 0xe3]],
    ['add a, c', [0x81]], ['adc a, 0x10', [0xce, 0x10]], ['sub (hl)', [0x96]], ['sbc a, (ix+3)', [0xdd, 0x9e, 0x03]], ['and 0xf8', [0xe6, 0xf8]],
    ['xor a', [0xaf]], ['or iyl', [0xfd, 0xb5]], ['cp d', [0xba]], ['add hl, sp', [0x39]], ['add ix, ix', [0xdd, 0x29]],
    ['adc hl, de', [0xed, 0x5a]], ['sbc hl, bc', [0xed, 0x42]], ['inc (hl)', [0x34]], ['dec (iy+0)', [0xfd, 0x35, 0x00]],
    ['inc sp', [0x33]], ['dec ix', [0xdd, 0x2b]], ['rlc b', [0xcb, 0x00]], ['srl (hl)', [0xcb, 0x3e]], ['sll a', [0xcb, 0x37]],
    ['rr (ix+7)', [0xdd, 0xcb, 0x07, 0x1e]], ['bit 5, (ix+0x44)', [0xdd, 0xcb, 0x44, 0x6e]], ['set 7, a', [0xcb, 0xff]],
    ['res 0, (hl)', [0xcb, 0x86]], ['jp 0x1234', [0xc3, 0x34, 0x12]], ['jp pe, 0x1234', [0xea, 0x34, 0x12]], ['jp (hl)', [0xe9]],
    ['jp (iy)', [0xfd, 0xe9]], ['call nz, 0x1234', [0xc4, 0x34, 0x12]], ['ret m', [0xf8]], ['rst 0x38', [0xff]], ['im 2', [0xed, 0x5e]],
    ['in a, (0xfe)', [0xdb, 0xfe]], ['in e, (c)', [0xed, 0x58]], ['in (c)', [0xed, 0x70]], ['out (c), a', [0xed, 0x79]],
    ['out (c), 0', [0xed, 0x71]], ['out (0xfe), a', [0xd3, 0xfe]], ['outi', [0xed, 0xa3]], ['ldir', [0xed, 0xb0]], ['neg', [0xed, 0x44]],
    ['halt', [0x76]], ['retn', [0xed, 0x45]],
  ];
  for (const [src, want] of cases) assert.deepEqual(bytes(`  org 0x8000\n  ${src}\n`), want, src);
});

test('the Z80 assembler takes Pasmo\'s syntax: labels, local labels in PROC, EQU, expressions, DEFB, DEFW and END', () => {
  const src = [
    'base equ 0x40 * 0x100 + 1',
    '  org 0x8000',
    'first',
    'PROC',
    '_loop djnz _loop',
    '  jr nz, _loop',
    '  ld hl, base',
    'ENDP',
    'second:',
    'PROC',
    '_loop jp _loop',
    'ENDP',
    "  defb 'Hi', 0x0d, 'a'-10, 0 ; a comment",
    '  defw second, $',
    'END first',
  ].join('\n');
  const a = assembleZ80(new Map([['t.asm', src]]), 't.asm');
  assert.deepEqual([...a.memory.subarray(a.start, a.end)], [
    0x10, 0xfe, 0x20, 0xfc, 0x21, 0x01, 0x40, // first: djnz to itself, jr nz back to it, ld hl, 0x4001
    0xc3, 0x07, 0x80, // second: jp to its own _loop
    0x48, 0x69, 0x0d, 0x57, 0x00, 0x07, 0x80, 0x0f, 0x80, // $ is the address of the DEFW
  ]);
  assert.equal(a.entry, 0x8000);
  assert.equal(a.symbols.get('base'), 0x4001);
  assert.equal(a.symbols.get('second'), 0x8007);
  assert.throws(() => assembleZ80(new Map([['t.asm', '  jr far\n  org 0x9000\nfar nop\n']]), 't.asm'), /bytes away/);
  assert.throws(() => assembleZ80(new Map([['t.asm', '  ld (hl), (hl)\n']]), 't.asm'), /not an instruction/);
});
