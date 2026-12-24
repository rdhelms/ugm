// Irem's M62 boards (machines/irem-m62) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs
// of UGM's own for the Z80 and the MC6803, with pictures, colours and heights of sprites from random bytes. The sound itself is not
// compared, because MAME's comes out of a model of the board's transistors; its chips have checks of their own.

import { assemble6800 } from './asm6800.ts';
import { assembleZ80 } from './z80asm.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import type { GameSet, Sets } from '../web/sets.ts';

const boardOf = (set: GameSet): number => Number(/BOARD = (\d+)/.exec(set.root)?.[1] ?? 0);

// Where each board has its tiles and characters, with their lengths, its registers (a port below 0x100), and its ROM's banks: the register,
// the place and length of the window, and the numbers it can have.
type Places = { tiles: [number, number]; characters?: [number, number]; registers: number[]; bank?: [register: number, at: number, bytes: number, numbers: number] };
const PLACES: Places[] = [
  { tiles: [0xd000, 0x1000], registers: [0xa000, 0xb000] },
  { tiles: [0xd000, 0x1000], characters: [0xc800, 0x800], registers: [0x80, 0x81, 0x82], bank: [0x83, 0xa000, 0x2000, 5] },
  { tiles: [0xd000, 0x1000], registers: [] },
  { tiles: [0xd000, 0x1000], registers: [0x82, 0x83], bank: [0xc800, 0x8000, 0x4000, 2] },
  { tiles: [0xd000, 0x1000], characters: [0xa000, 0x1000], registers: [] },
  { tiles: [0xa000, 0x1000], characters: [0xd000, 0x1000], registers: [0x80, 0x81, 0x82, 0x83, 0x84], bank: [0x85, 0x8000, 0x2000, 16] },
  { tiles: [0xa000, 0x2000], characters: [0xc800, 0x800], registers: [0xd000, 0xd001, 0xd002, 0xd003, 0xd005], bank: [0xd004, 0x8000, 0x2000, 4] },
  { tiles: [0xa000, 0x2000], characters: [0xc800, 0x800], registers: [0xd000, 0xd001, 0xd002], bank: [0xd003, 0x8000, 0x2000, 256] },
  { tiles: [0xd000, 0x800], characters: [0xc800, 0x800], registers: [0x80, 0x81], bank: [0x83, 0x8000, 0x4000, 2] },
  { tiles: [0xd000, 0x1000], registers: [] },
  { tiles: [0xd000, 0x1000], registers: [], bank: [0x80, 0x8000, 0x2000, 32] },
  { tiles: [0xd000, 0x1000], registers: [0x80, 0x81] },
  { tiles: [0xd000, 0x1000], registers: [0x80, 0x81] },
];
const write = (to: number): string => (to < 0x100 ? `        out (${to}), a\n` : `        ld (${to}), a\n`);

const z80 = (source: string): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory;
function sounds(source: string): Uint8Array {
  const rom = new Uint8Array(0x10000);
  for (const [a, b] of assemble6800(source)) rom[a] = b;
  return rom;
}
export const SILENT = sounds(`
        .org $f000
start:  BRA start
back:   RTI
        .org $fff8
        .word back, back, back, start
`);

const bytes = (r: (below: number) => number, count: number, below = 256): Uint8Array => Uint8Array.from({ length: count }, () => r(below));

// The PROMs: any colours, but one white, since MAME turns a game's brightest colour up to 255; and any heights.
function promsOf(board: number, r: (below: number) => number): Uint8Array {
  const proms = bytes(r, 0xa20, board === 7 ? 256 : 16);
  for (const at of board === 7 ? [5, 0x205] : [5, 0x105, 0x205]) proms[at] = 0xff;
  if (board === 1) proms.set(bytes(r, 0x20), 0x700);
  if (board !== 7) for (let i = 0; i < 0x300; i++) proms[i] &= 15;
  for (let i = 0; i < 0x300; i++) proms[0x400 + i] &= 15;
  proms.set(bytes(r, 0x20, 3), 0xa00);
  return proms;
}

// The picture: in each vertical blank the program writes the scroll registers, whether the picture is upside down, 8 sprites, 64 bytes
// of tiles and 32 of characters. All from random bytes.
function pictureRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const set = setOf(all, name);
  const board = boardOf(set);
  const places = PLACES[board];
  const r = random(seed);
  const [tiles, tileBytes] = places.tiles;
  const move = (to: number, length: number, count: number): string => `
        ld a, (hl)
        inc hl
        and ${(length - 1) >> 8}
        add a, ${to >> 8}
        ld d, a
        ld a, (hl)
        inc hl
        and ${0x100 - count}
        ld e, a
        ld bc, ${count}
        ldir
`;
  const maincpu = bytes(r, 0x8000);
  // Bits of a character's attribute that no game of the board sets, and that MAME says so of.
  const mask = board === 1 ? 0x57 : board === 6 || board === 7 ? 0x1f : 0xff;
  for (let i = 0x7001; i < 0x8000; i += 2) maincpu[i] &= mask;
  const code = z80(`
        org 0
        di
        im 1
        ld sp, 0xf000
        jp start
        org 0x38
        ex af, af'
        ld a, 1
        ld (0xe000), a
        ex af, af'
        ei
        ret
start   ld a, 1
        out (1), a
${places.registers.map((to) => `        xor a\n${write(to)}`).join('')}
        ld hl, 0x1000
        ld (0xe002), hl
        xor a
        ld (0xe000), a
        ei
wait    ld a, (0xe000)
        or a
        jr z, wait
        xor a
        ld (0xe000), a
        ld hl, (0xe002)
${places.registers.map((to) => `        ld a, (hl)\n        inc hl\n${write(to)}`).join('')}
        ld a, (hl)
        inc hl
        rrca
        rrca
        and 1
        out (1), a
${move(0xc000, board === 9 ? 0x200 : 0x100, 64)}${move(tiles, tileBytes, 64)}
${board === 9 ? '        ld de, 0xc800\n        ld bc, 64\n        ldir\n' : ''}
        ld (0xe002), hl
${places.characters ? `        ld a, (hl)\n        and 15\n        or 0x70\n        ld d, a\n        inc hl\n        ld a, (hl)\n        and 0xe0\n        ld e, a\n        inc hl\n        ex de, hl\n        push hl\n        ld a, (de)\n        and ${(places.characters[1] - 1) >> 8}\n        add a, ${places.characters[0] >> 8}\n        ld d, a\n        ld a, l\n        xor 0x60\n        ld e, a\n        pop hl\n        ld bc, 32\n        ldir\n` : ''}
        jr wait
`);
  maincpu.set(code.slice(0, 0x400), 0);
  if (0x1000 + frames * 210 > 0x7000) throw new Error(`${name}: not so many frames`);
  return {
    name: `pictures, ${name}`, set: name, frames, held: [],
    storages: { maincpu, soundcpu: SILENT, tiles: bytes(r, 0x18000), sprites: bytes(r, 0x30000), characters: bytes(r, 0xc000), proms: promsOf(board, r) },
  };
}

// The sound board's program: it keeps each order that it is given, and counts, until the 55th order and in eights, the MSM5205's
// interrupts and its own timer's; every eighth order sets the MSM5205's sample rate, and the program writes registers of both
// AY-3-8910s and reads them again. A write to `ends` ends an order's interrupt. Its routine `put` writes B to the register A.
export function soundBoardProgram(ends: number): Uint8Array {
  return sounds(`
        .org $f000
start:  SEI
        LDS #$00ff
        LDX #$0080
clear:  CLR 0,X
        INX
        CPX #$0100
        BNE clear
        LDAA #$ff
        STAA $00
        STAA $01
        CLR $0003
        LDAA #$18
        STAA <$80
        LDAA #7
        LDAB #$80
        BSR put
        LDAA #15
        LDAB #$10
        BSR put
        LDAA #$90
        STAA <$82
        LDAA #$08
        STAA $08
        LDAA $08
        LDAA #$20
        STAA $0B
        CLRA
        STAA $0C
        CLI
wait:   LDAA <$87
        BEQ wait
        CLR $0087
        LDAA <$84
        INCA
        ANDA #$0f
        STAA <$84
        CMPA #7
        BEQ wait
        CMPA #14
        BCC wait
        SEI
        LDAB <$85
        ADDB #$35
        STAB <$85
        BSR put
        BSR get
        ADDB <$86
        ROLB
        STAB <$86
        CLI
        BRA wait
put:    STAA $02
        LDAA <$80
        ORAA #5
        STAA $03
        ANDA #$fe
        STAA $03
        STAB $02
        ANDA #$18
        ORAA #1
        STAA $03
        ANDA #$fe
        STAA $03
        RTS
get:    CLR $0000
        LDAB #8
        STAB $03
        LDAB $02
        LDAA #$ff
        STAA $00
        RTS
nmi:    LDAA <$8B
        CMPA #55
        BCC late
        INC $00E0
        BNE same
        INC $0089
same:   LDAA <$E0
        STAA $0801
        STAA $0802
        RTI
late:   LDAA <$E0
        ADDA #4
        ANDA #$f8
        STAA <$88
        RTI
timer:  INC $008A
        LDAA $08
        LDAA $0B
        ADDA #$1f
        STAA $0B
        RTI
irq:    INC $008B
        LDAA #14
        STAA $02
        LDAA #$0d
        STAA $03
        LDAA #$0c
        STAA $03
        CLR $0000
        LDAA #$08
        STAA $03
        LDX <$81
        LDAA $02
        STAA 0,X
seven:  LDAA $02
        BPL seven
        ADDA 0,X
        STAA 0,X
        LDAA #$ff
        STAA $00
        STAA $${ends.toString(16).padStart(4, '0')}
        STAA <$87
        INX
        CPX #$00d0
        BNE more
        LDX #$0090
more:   STX <$81
        LDAA <$82
        ANDA #7
        BNE done
        LDX <$81
        LDAA #15
        LDAB <$8F
        ADDB #4
        CMPB #$0c
        BNE rate
        CLRB
rate:   STAB <$8F
        ORAB #$10
        JSR put
done:   RTI
        .org $fff4
        .word timer, start, irq, start, nmi, start
`);
}

// The bus: in each vertical blank the program reads the five input ports, writes a bank's number and reads four bytes of the bank, and
// gives the sound board an order, first with bit 7 = 0 and then with 1. It keeps all that it reads.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const set = setOf(all, name);
  const { bank } = PLACES[boardOf(set)];
  const r = random(seed);
  const keep = '        ld (de), a\n        inc de\n';
  const maincpu = bytes(r, extent(set, 'maincpu'));
  const code = z80(`
        org 0
        di
        im 1
        ld sp, 0xf000
        jp start
        org 0x38
        push af
        ld a, 1
        ld (0xe000), a
        pop af
        ei
        ret
start   ld a, 0x80
        out (0), a
        ld hl, 0x1000
        ld de, 0xe100
        xor a
        ld (0xe000), a
        ei
wait    ld a, (0xe000)
        or a
        jr z, wait
        xor a
        ld (0xe000), a
${[0, 1, 2, 3, 4].map((p) => `        in a, (${p})\n${keep}`).join('')}
${bank ? `        ld a, (hl)
        inc hl
${bank[3] === 5 ? '        and 3\n' : bank[3] === 256 ? '' : `        and ${bank[3] - 1}\n`}${write(bank[0])}
${`        ld b, (hl)
        inc hl
        ld a, (hl)
        inc hl
        push hl
        and ${(bank[2] - 1) >> 8}
        or ${bank[1] >> 8}
        ld h, a
        ld l, b
        ld a, (hl)
        pop hl
${keep}`.repeat(4)}` : ''}
${name === 'ldrun2' ? `        ld a, 1
        out (0x80), a
        ld a, (hl)
        and 1
        add a, 12
        out (0x81), a
${`        in a, (0x80)
${keep}        ld a, (0x9234)
${keep}`.repeat(3)}` : ''}
${/^ldrun3/.test(name) ? [0xc800, 0xcc00, 0xcfff].map((at) => `        ld a, (${at})
${keep}`).join('') : ''}
        ld a, (hl)
        and 0x7f
        out (0), a
        ld b, 200
later   djnz later
        ld a, (hl)
        or 0x80
        out (0), a
        inc hl
        jp wait
`);
  maincpu.set(code.slice(0, 0x400), 0);
  const soundcpu = soundBoardProgram(0x800);
  const held = Array.from({ length: frames }, (_, k) => [0, 1].map(() => (k === 0 ? 0 : r(65536) & 0xbfff))); // MAME stretches the service button's signal
  return { name: `the bus, ${name}`, set: name, storages: { maincpu, soundcpu, proms: promsOf(boardOf(set), r) }, frames, held };
}

const NAMES = ['kungfum', 'battroad', 'ldrun', 'ldrun4', 'lotlot', 'kidniki', 'spelunkr', 'spelunk2', 'youjyudn', 'horizon'];
const CHECKED = ['ldrun2', 'ldrun3', 'ldrun3j']; // the boards with a circuit that the game checks

export const IREM_M62: BoardCheck = {
  id: 'irem-m62-mame',
  machine: 'irem-m62',
  files: ['irem-m62/irem-m62', 'irem-m62/irem-sound', 'z80/z80', 'm6800/m6800', 'm6800/m6803', 'ay38910/ay38910', 'msm5205/msm5205', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: ['SYSTEM', 'P1', 'P2', 'DSW1', 'DSW2'].map((tag) => ({ tag, bits: 8 })),
  frameTicks: (root) => 284 * (/BOARD = ([2-7]|1\d)/.test(root) ? 256 : /BOARD = 9/.test(root) ? 250 : 192),
  memory: () => [{ storage: 'ram', bytes: 1, cpu: ':maincpu', from: 0xe000, to: 0xefef }, { storage: 'sounds.cpu.ram', bytes: 1, cpu: ':irem_audio:iremsound', from: 0x80, to: 0xdf }],
  runs: (all) => [...NAMES.map((name, k) => pictureRun(all, name, 81 + k, 110)), ...NAMES.map((name, k) => busRun(all, name, 91 + k, 60)), ...CHECKED.map((name, k) => pictureRun(all, name, 101 + k, 110)), ...CHECKED.map((name, k) => busRun(all, name, 111 + k, 60))],
  seen: [
    { pictures: '2e88675957373a29e7bd217e6dbc86828425028d1da283be09b29b9b39c8b1e7', memory: '979695ca8aed8b63fec8bfdfc70eed297f6602031ea6d5d0165fcc27e67f147d' },
    { pictures: '722f4b8a47509c552e80fd4476cee05fbc9e457e93568d9bbab2f7a61e0890cf', memory: 'fd05e5f896cb8ae4fe2ab2037f05de9411d4689f1700b092c25fd225cb732bc3' },
    { pictures: '2b94bed46f9e581af6ea1f272f18992502bef4984a679c48dd4d548f2076fc3a', memory: '340030ee8fd6a86c963ed1284f9b5d0f2342338b27ccbf8a161a60785b5287d9' },
    { pictures: '9dec1df82b8b729fd5c9e48f0a532b997e2a77614615497c05a5042450bfd148', memory: '979695ca8aed8b63fec8bfdfc70eed297f6602031ea6d5d0165fcc27e67f147d' },
    { pictures: 'a7b5d1e48f06af4ce4206e21b6bde32310b78f9c7e10d16775f9c4ff3ba38b1b', memory: '340030ee8fd6a86c963ed1284f9b5d0f2342338b27ccbf8a161a60785b5287d9' },
    { pictures: 'dab3ed1ca87766823a85736c6f0489b8722ad8e8703d08cba086b0a7488f4998', memory: 'b06cd769da3748d60c2e9f62a3e30f1f6f88e949b5738b57e5219ebef8bcb58d' },
    { pictures: '18b14054813826d03e3e0af7952fb4e2cbd4c7d33c952a16b279ef0ff2eea14d', memory: 'b06cd769da3748d60c2e9f62a3e30f1f6f88e949b5738b57e5219ebef8bcb58d' },
    { pictures: 'ffa531604704bee104588e48c45beebab2185c780958e2d0430aadf6f67355e4', memory: 'fd05e5f896cb8ae4fe2ab2037f05de9411d4689f1700b092c25fd225cb732bc3' },
    { pictures: 'c905983e6ee4ef21a22d3170c935f5d2ae46fb94e14e7fa670eac55723a44712', memory: '979695ca8aed8b63fec8bfdfc70eed297f6602031ea6d5d0165fcc27e67f147d' },
    { pictures: '64165328a890d5f65b4123da9b17f7cee030e8950c23694c21e4f7748c9f2a00', memory: '9f5b95614e94367af04cc04074cc11e832b808055796a6c2fb8855713815600e' },
    { pictures: '85c2b723c703311eb030e50064359e38d88f9d5dd5be7e67f45daa618e6c4430', memory: '998f2bd94b5d3b38e87b972fc6d43136c50c2970f893a5980f2e1d4eb1866907' },
    { pictures: '2f3ba9165d79c5b76d7133d869144b5b49a0072d46e800fcd30648f7e4612f82', memory: '1ef1c1e3cc0c4e23418fc6762c27e383697b4538b9b1c8dcab146938781e9205' },
    { pictures: 'e03572f00f0aa7660515b74343dbca400cd4ac82f0e7e7013303ac96c7dc5c05', memory: '01f10ad7c2ccbc4c4c41cac5930181092a23930d7d9bbf3d5ea7f52786659e19' },
    { pictures: '69c6f092821df3823e934cb3f18ba38f390f594bcf9b104eedab3e8779a122d0', memory: 'dd7414f823d7f2acf8b38d4824143d5ae71dd011905cfe779fd15a1109a3d134' },
    { pictures: '7bc468c5e9e7551daeb6ed192c84df0c3a1cbf6d0aa6cdb17c308fac22a6f21f', memory: '137a5bbe75ae7e8bb692ca0f682ae306228b919bc2030b5b439d80fd4e9d1b8a' },
    { pictures: '4ecd3aecba828ef444af0c1d0122133b0ab7a0cf7d5b3d0a7249c03d04597e3d', memory: '5cb60a341a60224830adc378da4464c5caea2f1dc2c69ca80b2c6b09ccf765c0' },
    { pictures: '8b7503e0cfff1c5eebb546cfb734776e426490fce04aa6108e9b44b4be84981c', memory: '84a2bbf4fe06ae023fd36ac1c1e3432dc04f2129a6b5447c349fb0ae5ffe4087' },
    { pictures: 'd1d2b436d5ff097d9e2ec9f0c82ee9162797b76ba0d56f554e72c2dc2405ec47', memory: '186392cc082bc830e8e019f989683d82d5397bba6fee3f90fea048aba24aaa21' },
    { pictures: '160217b59d4919901fcc8a70d4ab1aaee67e67841697ff6e7a45efa92fbe255a', memory: 'babd597832fca175ddda0eb266b06f4b16854c7b46208c25f1ee5d8d9f906637' },
    { pictures: '36ffddf1ede90a553e840fe59b14fb257ddac2fe6ca58a43063615f6cf33916b', memory: 'b44f5412d9ba6cee4e570eb21afbbe1a862128bb4ce744e2ca3e2ca49824124c' },
    { pictures: 'e8c799c61113ec328b013bea63c48789ce1331bb6e867bfa6ab245b53a0cf7c0', memory: '340030ee8fd6a86c963ed1284f9b5d0f2342338b27ccbf8a161a60785b5287d9' },
    { pictures: 'f57bcc09d809cd8ed9465d37c7fd39881bcc5212eb862ed96c9ba88f06a7fe7d', memory: '979695ca8aed8b63fec8bfdfc70eed297f6602031ea6d5d0165fcc27e67f147d' },
    { pictures: '69f42eafa8b9225247ff20b28854c9de9b269f18cc076f865cf67de2b6a7d2e7', memory: '979695ca8aed8b63fec8bfdfc70eed297f6602031ea6d5d0165fcc27e67f147d' },
    { pictures: 'e5e78570629c52ed493f3e7b081a35641af3f47b67f10dfb5b56c16ffd5a7411', memory: '101c9b6da06744a4f220cd4e675f16049cb682c230dd0dff8e56ecbe1f97fc22' },
    { pictures: '93e5e3a15b720ad401f71c73ba9058ab7f19f6d2e05dbc237716de00de01205e', memory: '2bbdadd09f22d2f9da4c11f3d42e40df2d66011f5e26108bee33854c6e53f98d' },
    { pictures: '4ec1e3f791a5eea7c29f5ced38e156e50876897901e168a2a0608a0cb77db6a1', memory: '5c675f4f309adbbc1a4e71aa48dd90077cfdbc1e5a60e85d594e184127398b91' },
  ],
};

export const iremM62Mame = checkOf(IREM_M62);
