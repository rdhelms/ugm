// CDFILES.COM (checks/dos-cd-files.ts), UGM's own program that gives the CD-ROM drive its letter in DOS, beside SHSUCDX 3.09,
// the program of FreeDOS 1.4 that does the same, on the PC with the driver and the disc that Play's setup gives it: a program
// for DOS makes the same calls of INT 21h and INT 2Fh with each and writes down every answer, and the answers are the same.
// SHSUCDX is an outside implementation, taken from FreeDOS's own release at test time and pinned by SHA-256; UGM does not
// serve it, since nothing says that its first author lets others pass on a changed version of his program. What the two
// answer differently, and why, is said at each such call (DIFFER).

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate, Session } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { Asm, mem, word } from '../checks/asm86.ts';
import { dataAndMusic, discImage, filesystem, tune } from '../checks/compact-discs.ts';
import { dosPcSetups } from '../checks/dos-pc-setup.ts';
import { takeFile } from '../checks/take-file.ts';
import { ticksPerSecond } from '../checks/dos-pc-rombios.ts';
import { vgaText } from '../checks/dos-pc-freedos.ts';
import { machineDescription } from '../checks/tiers.ts';
import { readFile } from '../web/fat.ts';
import { makeStorages, rootWith } from '../web/setup.ts';
import { nodeEnv } from './corpus.ts';

const SHSUCDX_SHA256 = '9db5ccd8cb731a731b953a5ca4b04537cbc2d772d392de4a7ea173080e6d6488';

// A call: its interrupt, its registers (a string: the address of that text in the program), and the bytes of memory that it
// writes down after the call, from the buffer or from another place.
type Reg = number | string;
type Call = { what: string; int?: number; ax: Reg; bx?: Reg; cx?: Reg; dx?: Reg; si?: Reg; di?: Reg; bytes?: number; from?: Reg };
const BUFFER = 0x4000;
const FOUND = 0x95; // what a search found, in the transfer area at 80h, after what the program that answers keeps there for itself
const HANDLE = 6; // the first that a file gets, after the program's own
const ANSWER = 14; // AX, BX, CX, DX, SI, DI and the flags

// The program: it makes each of `calls` and writes to C:\ANSWERS what the registers and the memory hold then.
function prober(calls: Call[]): Uint8Array {
  const a = new Asm(0x100);
  const texts: string[] = [];
  const at = (r: Reg | undefined): void => {
    if (typeof r !== 'string') { a.dw(r ?? 0); return; }
    if (!texts.includes(r)) texts.push(r);
    a.dwLabel(`text ${texts.indexOf(r)}`);
  };
  const offset = (r: 'si' | 'dx' | 'bx', label: string): Asm => a.db(r === 'si' ? 0xBE : r === 'dx' ? 0xBA : 0xBB).dwLabel(label);
  a.cld().mov('ah', 0x3C).mov('cx', 0);
  offset('dx', 'file').int(0x21).mov('di', 'ax');
  offset('si', 'calls');
  a.label('next').cmp(word(mem('si')), 0).j('jne', 'go').mov('ah', 0x3E).mov('bx', 'di').int(0x21).mov('ax', 0x4C00).int(0x21);
  // Each call: the interrupt, AX to DI, the number of bytes and where they are.
  a.label('go').push('si').push('di').mov('al', mem('si')).db(0xA2).dwLabel('number'); // MOV [number],AL
  a.mov('ax', mem('si', 2)).mov('bx', mem('si', 4)).mov('cx', mem('si', 6)).mov('dx', mem('si', 8)).mov('di', mem('si', 12)).mov('si', mem('si', 10)).clc();
  a.db(0xCD).label('number').db(0x21);
  a.pushf().push('di').push('si').push('dx').push('cx').push('bx').push('ax').push('cs').pop('ds').push('cs').pop('es').cld();
  // The registers from the stack, where they lie in this order.
  a.mov('bp', 'sp').mov('di', mem('bp', ANSWER)).mov('dx', 'sp').mov('cx', ANSWER).mov('bx', 'di').mov('ah', 0x40).int(0x21).add('sp', ANSWER).pop('di').pop('si');
  a.mov('bx', 'di').mov('cx', mem('si', 14)).mov('dx', mem('si', 16)).add('si', 18).cmp('cx', 0).j('je', 'next').mov('ah', 0x40).int(0x21).jmp('next');
  a.label('file').db(...new TextEncoder().encode('C:\\ANSWERS\0'));
  a.label('calls');
  for (const c of calls) { a.dw(c.int ?? 0x21); for (const r of [c.ax, c.bx, c.cx, c.dx, c.si, c.di]) at(r); a.dw(c.bytes ?? 0); at(c.from ?? BUFFER); }
  a.dw(0);
  texts.forEach((t, k) => a.label(`text ${k}`).db(...[...t].map((c) => c.charCodeAt(0)), 0));
  if (a.here > BUFFER - 0x100) throw new Error('the calls do not fit below the buffer');
  return a.build();
}

const filled = (n: number, by: number): Uint8Array => Uint8Array.from({ length: n }, (_, k) => (k * by + (k >> 8)) & 255);
const FILES = new Map<string, Uint8Array>([
  ['README.TXT', new TextEncoder().encode('Hello from the disc\r\n')], ['BIG.BIN', filled(70000, 13)], ['EMPTY.DAT', new Uint8Array(0)], ['NODOT', filled(10, 3)], ['HIDDEN.SYS', filled(20, 5)],
  ['DATA/LEVEL1.DAT', filled(5000, 7)], ['DATA/DEEP/ER/LAST.TXT', filled(2048, 11)], ['lower.txt', filled(33, 17)], ['LONGERNAME.TEXT', filled(44, 19)],
  ...Array.from({ length: 90 }, (_, k): [string, Uint8Array] => [`MANY/FILE${k}.DAT`, filled(k, 23)]),
]);
const DATA = filesystem('UGM_TEST', FILES, ['HIDDEN.SYS']);
const DISC = discImage(dataAndMusic(DATA, tune([60, 64, 67, 72, 71, 67, 64, 62], [[48, 52, 55], [43, 47, 50]], 300)));

const D = 3; // the drive's number
const search = (pattern: string, attributes: number, more: number): Call[] => [
  { what: `the first of ${pattern} with attributes ${attributes}`, ax: 0x4E00, cx: attributes, dx: `${pattern}`, bytes: 22, from: FOUND },
  ...Array.from({ length: more }, (_, k) => ({ what: `number ${k + 2} of ${pattern} with attributes ${attributes}`, ax: 0x4F00, bytes: 22, from: FOUND })),
];
const open = (path: string, mode = 0): Call => ({ what: `open ${path}, mode ${mode}`, ax: 0x3D00 + mode, dx: path });
const readOn = (count: number): Call => ({ what: `read ${count} bytes`, ax: 0x3F00, bx: HANDLE, cx: count, dx: BUFFER, bytes: count });
const moveTo = (from: number, high: number, low: number): Call => ({ what: `move to ${high}:${low} from ${from}`, ax: 0x4200 + from, bx: HANDLE, cx: high, dx: low });
const close: Call = { what: 'close', ax: 0x3E00, bx: HANDLE };
const extension = (what: string, ax: number, more: Partial<Call> = {}): Call => ({ what: `MSCDEX: ${what}`, int: 0x2F, ax, cx: D, bx: BUFFER, ...more });

// A request to the driver to play the disc's music, 290 sectors of it, as the "MS-DOS CD-ROM Extensions Hardware-Dependent
// Device Driver Specification" lays it out; the answer is the status in it, 0300h: done, and the drive is playing.
const MUSIC = DATA.length / 2048;
const PLAY = String.fromCharCode(22, 0, 132, ...Array<number>(10).fill(0), 0, ...[MUSIC, 290].flatMap((n) => [n & 255, n >> 8, 0, 0]));

const CALLS: Call[] = [
  ...search('D:\\*.*', 0x16, 10), ...search('D:\\*.*', 0, 8), ...search('D:\\*.TXT', 0, 3), ...search('D:\\NO*.*', 0, 1), ...search('D:\\????', 0x10, 2), ...search('D:\\*.*', 8, 1),
  ...search('D:\\DATA\\*.*', 0x10, 4), ...search('D:\\DATA\\DEEP\\ER\\LAST.TXT', 0, 1), ...search('D:\\NONE\\*.*', 0x10, 0), ...search('D:\\MANY\\*.*', 0x10, 92),
  open('D:\\BIG.BIN'), readOn(100), readOn(2048), readOn(5000), moveTo(0, 0, 4096), readOn(10240), moveTo(1, 0, 3), readOn(7), moveTo(2, 0xFFFF, 0xFFFF - 9), readOn(50), readOn(1), moveTo(0, 0, 60000), readOn(12000),
  { what: 'the file\'s date', ax: 0x5700, bx: HANDLE }, { what: 'the file\'s device word', ax: 0x4400, bx: HANDLE }, close,
  open('D:\\EMPTY.DAT'), readOn(5), close, open('D:\\DATA\\DEEP\\ER\\LAST.TXT'), readOn(2048), readOn(1), close, open('D:\\LOWER.TXT'), readOn(33), close, open('D:\\LONGERNA.TEX'), readOn(44), close,
  open('D:\\NONE.TXT'), open('D:\\NONE\\README.TXT'), open('D:\\DATA'), open('D:\\README.TXT', 2), { what: 'write', ax: 0x4000, bx: HANDLE, cx: 5, dx: BUFFER }, close,
  ...['D:\\README.TXT', 'D:\\HIDDEN.SYS', 'D:\\DATA', 'D:\\NONE.TXT', 'D:\\NONE\\X'].map((path) => ({ what: `the attributes of ${path}`, ax: 0x4300, dx: path })),
  { what: 'make D:\\NEW.TXT', ax: 0x3C00, dx: 'D:\\NEW.TXT' }, { what: 'delete D:\\README.TXT', ax: 0x4100, dx: 'D:\\README.TXT' }, { what: 'make the directory D:\\NEW', ax: 0x3900, dx: 'D:\\NEW' },
  { what: 'remove the directory D:\\DATA', ax: 0x3A00, dx: 'D:\\DATA' }, { what: 'rename D:\\README.TXT', ax: 0x5600, dx: 'D:\\README.TXT', di: 'D:\\OTHER.TXT' }, { what: 'set the attributes of D:\\README.TXT', ax: 0x4301, dx: 'D:\\README.TXT' },
  { what: 'extended open', ax: 0x6C00, bx: 0, cx: 0, dx: 1, si: 'D:\\README.TXT' }, readOn(30), close, { what: 'extended open of none', ax: 0x6C00, bx: 0, dx: 1, si: 'D:\\NONE.TXT' },
  { what: 'the space on D', ax: 0x3600, dx: D + 1 }, { what: 'the space on D, in FAT terms', ax: 0x1C00, dx: D + 1 },
  { what: 'go to D:\\DATA\\DEEP', ax: 0x3B00, dx: 'D:\\DATA\\DEEP' }, { what: 'the directory of D', ax: 0x4700, dx: D + 1, si: BUFFER, bytes: 20 }, open('D:ER\\LAST.TXT'), readOn(9), close, open('D:..\\LEVEL1.DAT'), readOn(9), close,
  { what: 'go to D:\\NONE', ax: 0x3B00, dx: 'D:\\NONE' }, { what: 'go to D:\\README.TXT', ax: 0x3B00, dx: 'D:\\README.TXT' }, { what: 'the directory of D', ax: 0x4700, dx: D + 1, si: BUFFER, bytes: 20 }, { what: 'go to D:\\', ax: 0x3B00, dx: 'D:\\' },
  { what: 'whether D is removable', ax: 0x4408, bx: D + 1 }, { what: 'whether D is remote', ax: 0x4409, bx: D + 1 },
  extension('the number of drives', 0x1500, { bx: 0 }), extension('the drives\' device drivers', 0x1501, { bytes: 1 }), extension('the copyright file\'s name', 0x1502, { bytes: 38 }), extension('the abstract file\'s name', 0x1503, { bytes: 38 }),
  extension('the bibliographic file\'s name', 0x1504, { bytes: 38 }), extension('the volume\'s first descriptor', 0x1505, { dx: 0, bytes: 2048 }), extension('the volume\'s second descriptor', 0x1505, { dx: 1, bytes: 7 }),
  extension('sector 20', 0x1508, { dx: 1, si: 0, di: 20, bytes: 2048 }), extension('two sectors from 16', 0x1508, { dx: 2, si: 0, di: 16, bytes: 4096 }), extension('a sector of drive F', 0x1508, { cx: 5, dx: 1 }),
  extension('whether D is a CD-ROM drive', 0x150B), extension('whether C is a CD-ROM drive', 0x150B, { cx: 2 }), extension('the drives\' letters', 0x150D, { bytes: 1 }), extension('which descriptor is read', 0x150E, { bx: 0 }),
  extension('the record of \\DATA\\LEVEL1.DAT', 0x150F, { bx: '\\DATA\\LEVEL1.DAT', si: 0, di: BUFFER, bytes: 0 }),
  extension('play the disc\'s music', 0x1510, { bx: PLAY, bytes: 22, from: PLAY }),
];

// Where the two answer differently, and why.
const DIFFER: Record<string, string> = {
  ...Object.fromEntries(['open D:\\NONE\\README.TXT, mode 0', 'the attributes of D:\\NONE\\X'].map((w) => [w, 'a path through a directory that is not there is error 3, as INT 21h has it; SHSUCDX says 2, no file'])),
  ...Object.fromEntries(['write', 'make D:\\NEW.TXT', 'delete D:\\README.TXT', 'make the directory D:\\NEW', 'remove the directory D:\\DATA', 'rename D:\\README.TXT', 'set the attributes of D:\\README.TXT']
    .map((w) => [w, 'to write is error 5, access denied; SHSUCDX leaves the call to DOS, which says 1, no such function'])),
  'extended open': 'CX says 1, that the file was opened, as INT 21h, AX = 6C00h, has it; SHSUCDX leaves it',
  'MSCDEX: the number of drives': 'AX is not an answer of this call; SHSUCDX sets AL',
  ...Object.fromEntries(['copyright', 'abstract', 'bibliographic'].map((w) => [`MSCDEX: the ${w} file's name`, 'the volume\'s descriptor holds spaces there; SHSUCDX answers with an empty name and leaves the rest'])),
  'MSCDEX: which descriptor is read': 'SHSUCDX does not know the call',
};

// The answers of the program with the drive given its letter by `line` of AUTOEXEC.BAT, by the program `path`.
async function answers(line: string, path: string, bytes: Uint8Array): Promise<{ registers: number[]; carry: number; bytes: Uint8Array }[]> {
  const setups = structuredClone(await dosPcSetups(nodeEnv));
  const setup = setups.setups.find((x) => x.name === 'A DOS game')!;
  const { write } = setup.storages.drive_c;
  assert.ok(write['FREEDOS/AUTOEXEC.BAT'].includes('LH C:\\FREEDOS\\CDFILES\r\n'));
  write['FREEDOS/AUTOEXEC.BAT'] = write['FREEDOS/AUTOEXEC.BAT'].replace('LH C:\\FREEDOS\\CDFILES\r\n', `${line}\r\n`);
  const { sources } = await machineDescription(nodeEnv, 'dos-pc');
  const s = new Session(elaborate(sources, rootWith(setup, setup.roots[0], { CLOCKS: 12 })), wasm);
  const files = [{ path: 'PROBE.COM', bytes: prober(CALLS) }, { path: 'RUN.BAT', bytes: new TextEncoder().encode('@echo off\r\nPROBE\r\necho The answers are written\r\n') }, { path, bytes }];
  const made = await makeStorages(setups, setup, () => null, (id) => takeFile(nodeEnv, setups, setups.served[id].file.from, setups.served[id].file.steps), files, 'RUN', Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])), { disc: DISC });
  for (const [name, content] of Object.entries(made)) s.load(name, content);
  const second = ticksPerSecond(s);
  for (let t = 0; t < 30 && !vgaText(s).some((l) => l.startsWith('The answers are written')); t += 0.5) s.run(Math.round(second / 2));
  assert.ok(vgaText(s).some((l) => l.startsWith('The answers are written')), `the program ends:\n${vgaText(s).join('\n')}`);
  assert.equal(s.machine.reg('cd_card.drive.sounds'), 0x11n, 'the drive plays the music');
  const out = readFile(s.content('drive_c') as Uint8Array, 'ANSWERS')!;
  let at = 0;
  return CALLS.map((c) => {
    const v = new DataView(out.buffer, out.byteOffset + at, ANSWER);
    const registers = Array.from({ length: 6 }, (_, k) => v.getUint16(2 * k, true));
    const carry = v.getUint16(12, true) & 1;
    at += ANSWER + (c.bytes ?? 0);
    return { registers, carry, bytes: out.slice(at - (c.bytes ?? 0), at) };
  });
}

test('CDFILES answers each call of DOS and of MSCDEX as SHSUCDX does', async () => {
  const setups = await dosPcSetups(nodeEnv);
  const shsucdx = await takeFile(nodeEnv, setups, 'freedos_1_4_lite', [{ zip: 'FD14LITE.img' }, { fat: 'PACKAGES/BASE/SHSUCDX.ZIP' }, { zip: 'BIN/shsucdx.com' }]);
  const { sha256 } = await import('../src/index.ts');
  assert.equal(sha256(shsucdx), SHSUCDX_SHA256);
  const theirs = await answers('LH C:\\SHSUCDX /D:UGMCD001 /Q', 'SHSUCDX.COM', shsucdx);
  const ours = await answers('LH C:\\FREEDOS\\CDFILES', 'NOTHING', new Uint8Array(0));
  const shown = (x: (typeof ours)[number]): string => `${x.registers.map((r) => r.toString(16).padStart(4, '0')).join(' ')} CF ${x.carry} ${Buffer.from(x.bytes).toString('hex')}`;
  const wrong = CALLS.flatMap((c, k) => ((shown(ours[k]) === shown(theirs[k])) !== (c.what in DIFFER) ? [] : [`${c.what}\n  ours   ${shown(ours[k]).slice(0, 170)}\n  theirs ${shown(theirs[k]).slice(0, 170)}`]));
  assert.deepEqual(wrong, []);
});
