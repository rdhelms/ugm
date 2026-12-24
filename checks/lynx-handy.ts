// The Atari Lynx's two chips, Suzy (machines/suzy) and Mikey (machines/mikey), against those of the emulator Handy
// (https://github.com/libretro/libretro-handy, zlib licence), at revision HANDY_REVISION. The corpus is UGM's own: runs
// of commands, which write registers, draw lists of sprites, let time pass, and print registers, memory, sound levels
// and pictures. Each run has the SHA-256 of what it prints with Handy's chips, driven by test/lynx-handy-oracle.cpp;
// test/lynx-handy.test.ts compiles them at that revision (fetched at test time, never stored here), with one line changed
// as that test says, and requires exactly these hashes. The checks give the same commands to UGM's chips on the
// WebAssembly tier. The unit is one run.
//
// The corpus leaves out what UGM describes otherwise than Handy, after Epyx's specification (machines/suzy/suzy.ugm,
// machines/mikey/mikey.ugm):
// - A boundary-shadow sprite's pen E, which Handy does not paint.
// - The overflow of an accumulating multiplication, which Handy does not tell.
// - Signed multiplications by a number of which only the low byte is written.
// - The registers in which the sprite engine keeps its place, and the times at which it and the arithmetic are ready.
// - The borrow bits of a timer's CTLB, whose times Handy does not keep, and the count of a timer that has stopped.
// - Writes to a timer at another time than a whole multiple of 64 microseconds, from which Handy counts its source.
// - A picture that passes FFFF, and one whose pens or place change while it is drawn.
// - The ninth bit of a byte that comes back on the serial port, which Handy does not send.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

export const HANDY_REVISION = 'bc55d462f0b2d6b073ea93dc552ebd73cec60fd1';

// The commands, as test/lynx-handy-oracle.cpp reads them.
export type Command =
  | { do: 'ram'; bytes: Uint8Array }
  | { do: 'print ram' | 'draw' | 'print levels' | 'print picture' }
  | { do: 'write'; chip: 'suzy' | 'mikey'; port: number; value: number }
  | { do: 'print'; chip: 'suzy' | 'mikey'; port: number }
  | { do: 'wait'; microseconds: number };

export function forHandy(commands: readonly Command[]): Uint8Array {
  const out: number[] = [];
  for (const c of commands) {
    switch (c.do) {
      case 'ram': out.push(0x52); for (const b of c.bytes) out.push(b); break;
      case 'print ram': out.push(0x72); break;
      case 'draw': out.push(0x47); break;
      case 'print levels': out.push(0x41); break;
      case 'print picture': out.push(0x56); break;
      case 'write': out.push(c.chip === 'suzy' ? 0x53 : 0x4d, c.port, c.value); break;
      case 'print': out.push(c.chip === 'suzy' ? 0x73 : 0x6d, c.port); break;
      case 'wait': out.push(0x54, c.microseconds & 0xff, c.microseconds >> 8); break;
    }
  }
  return new Uint8Array(out);
}

type Next = (n: number) => number; // a number from 0 to n - 1

// A pseudo-random sequence (a 32-bit xorshift).
function sequence(seed: number): Next {
  let s = seed;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

const range = (count: number): number[] => Array.from({ length: count }, (_, k) => k);

// ----- Suzy -----

const suzy = (port: number, value: number): Command => ({ do: 'write', chip: 'suzy', port, value: value & 0xff });
const suzyWord = (port: number, value: number): Command[] => [suzy(port, value), suzy(port + 1, value >> 8)];

const SCREEN = 0x8000;
const COLLISIONS = 0xa000;

// Lists of sprites with controls, positions, sizes and pens from the sequence, their data too: any bits are a line.
function sprites(seed: number): Command[] {
  const next = sequence(seed);
  const near = (n: number): number => (next(2) === 0 ? next(n) : n >> 2) & 0xffff;
  const ram = new Uint8Array(65536);
  for (let k = SCREEN; k < SCREEN + 0x4000; k++) ram[k] = next(256);
  let data = 0x2000;
  let at = 0x400;
  const word = (v: number): void => { ram[at++] = v & 0xff; ram[at++] = (v >> 8) & 0xff; };
  // The screen lies where neither coordinate passes 7FFF, at which Handy's change sign.
  const place = (): number => (0x800 + next(0x7000)) ^ (next(2) * 0x8000);
  const left = place();
  const top = place();
  const count = 24;
  for (const k of range(count)) {
    const block = at;
    const kind = next(8);
    const depth = next(4);
    ram[at++] = kind | (next(4) << 4) | (next(4) << 6);
    ram[at++] = next(4) | (k > 0 && next(12) === 0 ? 4 : 0) | (k > 0 && next(4) === 0 && kind !== 2 ? 8 : 0) | (depth << 4) | (next(3) === 0 ? 0x80 : 0);
    ram[at++] = next(16) | (next(6) === 0 ? 0x20 : 0);
    const link = at;
    word(0);
    word(data);
    word(left - 30 + next(220));
    word(top - 30 + next(162));
    if (depth > 0) {
      word(0x40 + near(0x400));
      word(0x40 + near(0x400));
    }
    if (depth > 1) word(next(0x60) - 0x30);
    if (depth > 2) word(next(0x200) - 0x100);
    for (const _ of range(8)) {
      const pens = [next(16), next(16)].map((p) => (kind === 2 && p === 14 ? 13 : p));
      ram[at++] = (pens[0] << 4) | pens[1];
    }
    at = block + 32; // SCBs 32 bytes apart, the byte for the collision at 31
    const link16 = k === count - 1 ? 0 : at;
    ram[link] = link16 & 0xff;
    ram[link + 1] = link16 >> 8;
    const quarters = 1 + next(4);
    for (const q of range(quarters)) {
      for (const _ of range(next(12))) {
        const length = 2 + next(24);
        ram[data++] = length;
        for (const _2 of range(length - 1)) ram[data++] = next(4) === 0 ? next(2) * 255 : next(256);
      }
      ram[data++] = q === 3 || q < quarters - 1 ? 1 : 0;
    }
  }
  return [
    { do: 'ram', bytes: ram },
    ...suzyWord(0x04, left), ...suzyWord(0x06, top), ...suzyWord(0x08, SCREEN), ...suzyWord(0x0a, COLLISIONS),
    ...suzyWord(0x10, 0x400), ...suzyWord(0x24, 31), ...suzyWord(0x28, next(3) === 0 ? next(256) : 0x7f), ...suzyWord(0x2a, next(3) === 0 ? next(256) : 0x7f),
    suzy(0x83, 0xf3), suzy(0x92, (next(6) === 0 ? 0x20 : 0) | (next(3) === 0 ? 0x10 : 0)), suzy(0x90, 1), suzy(0x91, 1 + 4 * next(2)),
    { do: 'draw' },
    { do: 'print ram' },
  ];
}

// Multiplications and divisions, whose results are printed.
function arithmetic(seed: number): Command[] {
  const next = sequence(seed);
  const number = (): number => (next(4) === 0 ? [0, 1, 0x7fff, 0x8000, 0x8001, 0xffff, 0xff, 0x100][next(8)] : next(0x10000));
  const print = (ports: number[]): Command[] => ports.map((port) => ({ do: 'print', chip: 'suzy', port }));
  const first = [0x52, 0x54, 0x56, 0x60, 0x62, 0x6c, 0x6e].flatMap((port) => suzyWord(port, 1));
  return [...first, ...range(400).flatMap((): Command[] => {
    const mode = next(3);
    if (mode < 2) {
      const system = next(4) << 6;
      return [
        suzy(0x92, system), ...(next(3) === 0 ? [...suzyWord(0x6c, number()), ...suzyWord(0x6e, number())] : []),
        ...suzyWord(0x52, number()), ...suzyWord(0x54, number()), ...print([0x60, 0x61, 0x62, 0x63, 0x6c, 0x6d, 0x6e, 0x6f, 0x52, 0x53, 0x54, 0x55]),
      ];
    }
    return [
      suzy(0x92, 0), ...(next(2) === 0 ? suzyWord(0x56, number()) : [suzy(0x56, next(256))]), ...suzyWord(0x60, number()), ...suzyWord(0x62, number()),
      ...print([0x52, 0x53, 0x54, 0x55, 0x6c, 0x6d, 0x6e, 0x6f, 0x56, 0x57]),
    ];
  })];
}

export type Run = { name: string; commands: () => Command[] };
export const SUZY_RUNS: readonly Run[] = [
  ...range(48).map((k) => ({ name: `24 sprites, sequence ${k + 1}`, commands: () => sprites(k + 1) })),
  ...range(8).map((k) => ({ name: `400 multiplications and divisions, sequence ${k + 101}`, commands: () => arithmetic(k + 101) })),
];

const SUZY_FILES = ['machines/suzy/suzy.ugm'];

// The SHA-256 of what each run prints with Handy's Suzy.
export const HANDY_SUZY_SAW = [
  '6c30157dd49c1b5bd4e1d2a8c95eb47fcb4a8729a3ce2f01bc1aab1fed4c10c7',
  '9d1db3990c42aef39b6449ac7af10cf343eb8882d552f3acbb59f5e4103d5bfb',
  '7ef5e59357d1822a9f2a30b4f9ac8ff69197403dd262c1f2cfbe7612f4649a06',
  '6a1cc70631bdecd789516a31944b0d37453ef375ea4e7e733e89e4366d2c931d',
  '59778854f8c61be625646f7e0f741c00707292017fd3a9bf354db66a1674b18b',
  '69964b799b5d9b8203abe2362c2738d12fc872723b5ba14a9ac4bc3c9b33842e',
  '21ca2a63a330d9b5e08a0ba84ae4ae78e90488ee0f7601bd57c22a50dcf2f880',
  'e72691ff2796e694f62aaf0e8bc19da64486c6e84090f8e13c10fe93b5bd2650',
  '6afb19626747b7e6a2bbd726b10cf69cf0765c121861b1f8d33d7ad3669082c7',
  '85cfcd5f87065840c135e53f49222c1849ed19e208f8a0e36e3cbaa124c3d34d',
  'd64ff3930df13d4b6d43735067e6d9fd13a5d37a2c773cd1bbc814c1336d1e60',
  '6e1057a1c2f963e0712f7257a7ec96e33675c4651b3efeccad2448b215ebbf4d',
  'd37c4f6a756f9517107fcc3cc47bea758b4ebca14bd21ec7154ea876839210ed',
  '057e148eaed278e3d2510ee03cb4c65460116dd7a0279995a9d6c0f2c8604cfb',
  '5b33208d25ce3d5a36251be2e48a85cdd40647a6642ad6b5b58fd07f7236ed94',
  '858da3ba19338a41315da4fe6394691dd4e13e4ebcfc8488747d041358e9cb4f',
  '12ce297872a7deb6e8dd93711c16ab49417865889823b752f349644de2613efc',
  '0f07837db3d93485da324fff27f90a798247a667a2e523d9174b62b10dd92dad',
  '702e021762e3860ee81fa99297db848915d479951dcac48b293b0ff3bb2e5af0',
  'c91b0b105e3643aff6099585e82b9f6c6ff605d30168f13558c1f40307f2246e',
  'a3a51ace114aa9c8a47dd712e6dd44d8021356ce85a534b062943b577d61b490',
  '6e4b2b1bc5fdbdda10a33aeb8bf1577302cb2be9098e4e50e84d6af00afce32f',
  'a26c8b748c29a3ee72202668105c4bd7dd40c99b24fba4f38be9c24b37b5543d',
  'afbc714784ed3ba01caa30b9cda8a68e0df53257b9c7801672c780469afe093d',
  '9f413abff168b10a9703093cc4953da33d28487b84e88b0329f9f59ce636a4d6',
  'c40e9d430757abbb9a3226c0a2dc73446b3812ec687b811382d08e02b4e256bd',
  'c565a37a4b1f3ca2c79d4d34b7f6dccb26c392429e4c4eb0e3a99a91023c4f9f',
  '12ad4b37fb4aad37d81df68d3822d0493b8fd01365206c2e4c4405954b17c96d',
  '3d4871a36f31a307dd4f300d28afcc589ae5ed1332b112bbc0e841ca8c6ace15',
  '95eca2d4c9fb112082950b9ae7615c27d84078ded0fa18d75ced7567a947d527',
  '2f75bc3a9397f32130b846679027c9613935ecc312ab62943f6d312bddbd46c0',
  '315c5f610daa7d587f7fa4dd53a77b31bea85041eeabd71c66ce77f4a05ebd65',
  'ac4a1db7f5ff27eabfd8df15131672551caf8342814a528872dc91ad342bdb27',
  'dc7cb0b18b09cb3141f70f64467583f29a8fbb02cbd967e7659171cc9c0fc37b',
  '728f6106cdd5d82a11e31014e6a518b4b7e6c575bd48fb8cdaa64c3353e4bc17',
  '7ba24c6f374a3265747471d1ca78bc62d01717d31c11f19632d216035294ef88',
  '027a8998e0c600fc00120f3d9fb3d5d1438309d6f18f5ab4b1f4ceb255249db1',
  'fadc3a52cb2b0c3715f232342634f63991cc931e020a7b1ac656da7321657dde',
  '93a6d0b55a063618429116871eccf293a8ab29965346e157cc82517396d93d45',
  '656d622c0ccdc5f03e9794a3c0636476ca2ecb5477b5af6cb76be22bf01ca036',
  'd609e84ab97de6ff288c72fe40d153a1022ea493185d547f27ef01b3b75adcfa',
  'a47329a41ecf5dcb3fdd7582d277631d1fada1d577023eb310609be40d832634',
  '5fa6d465db4ac39aa5bbb44c837705624ddb76b5e5ce7422d8d3d723878b86e4',
  '62d17fd77dcb88e78097629171b49866b2d5fc77fde6af4ea852e0829316c160',
  '8cf18c4fd4f5b02d63e9445868366fe4e94e30e83cf14418d05d5e93ef5bada0',
  'c31a1c344ab6ac45da6cc9424536398ff22bb85912b8ec0d8f72f561a9ec797b',
  'c8870a6ffe443e0222b484b50cd681231d29b7a91e4c18e6d0dec43a29219d13',
  '4f32a488b81e5458b7c3f06dfad555dcaa05a3c0b94475c15ae44b5fcd27f3b7',
  'f1108c37274e4235f61b006d004ce23d44047156e380d931a86a6ead13de97ed',
  'd500e34a5eb3f49dfb98866a4dee1275dde191ed4808fcc59f3dd1b4e26fb069',
  '1b9d1e1f75fa8c62bd46dca8abe38e50fadd6a5ec19eb8480890db3ed595c25d',
  '17151d1bbc2c8b1fd48462335ed14ee58d009787ab0fd8fbb23e6ad4807ceae7',
  'fb97cdacd20d49298915388c554b1011e18dff5804b3e36ecaa8c628cf357499',
  '1613e9f34245eaff8f7d85557d8c224ba9e85c6631e6965162ad6ce983d64d8c',
  'a91afaba1588f420cd247f2e47e7f4cbceb44d38a29fcf3fcb061e8a084d1239',
  'f9a01f7f24db55f58cdce76385bc25e6a4a315eccabee17e21c6d39b45c00569',
];

// ----- Mikey -----

const mikey = (port: number, value: number): Command => ({ do: 'write', chip: 'mikey', port, value: value & 0xff });
const show = (port: number): Command => ({ do: 'print', chip: 'mikey', port });

// Commands with the time that has passed. Registers are written at whole multiples of 64 microseconds: Handy starts a
// timer's source with the write of its control register, and the chip's sources run on.
class Script {
  readonly commands: Command[] = [];
  private time = 0;

  wait(microseconds: number): this {
    this.commands.push({ do: 'wait', microseconds });
    this.time += microseconds;
    return this;
  }

  write(...list: [number, number][]): this {
    const late = this.time % 64;
    if (late !== 0) this.wait(64 - late);
    for (const [port, value] of list) this.commands.push(mikey(port, value));
    return this;
  }

  print(...ports: number[]): this {
    this.commands.push(...ports.map(show));
    return this;
  }
}

// A display that runs: lines of 159 microseconds, 105 to a frame.
const DISPLAY: [number, number][] = [[0x00, 158], [0x01, 0x18], [0x08, 104], [0x09, 0x1f], [0x92, 0x0d]];

function timers(seed: number): Command[] {
  const next = sequence(seed);
  const script = new Script();
  script.write(...DISPLAY).wait(20000);
  const linkable = new Set<number>(); // timers that run on
  const start = (k: number): [number, number][] => {
    const before = k === 1 || k === 6 ? -1 : k - 2;
    const runs = next(4) !== 0;
    const source = linkable.has(before) && next(2) === 0 ? 7 : next(7);
    if (runs) linkable.add(k); else linkable.delete(k);
    return [[4 * k, next(source === 7 ? 6 : 80)], [4 * k + 2, next(20)], [4 * k + 1, 0x48 | (next(2) << 7) | (runs ? 0x10 : 0) | source]];
  };
  for (const k of [1, 3, 5, 7, 6]) script.write(...start(k));
  for (const _ of range(150)) {
    script.wait(1 + next(next(3) === 0 ? 1000 : 60)).print(0x81, ...[...linkable].map((k) => 4 * k + 3), ...[0, 1, 2, 3, 5, 6, 7].map((k) => 4 * k + 2));
    if (next(3) === 0) script.write([0x80, next(256)]);
    if (next(8) === 0) script.write([0x81, next(256) & 0xef]);
    if (next(12) === 0) script.write(...start([7, 6][next(2)]));
  }
  return script.commands;
}

function voices(seed: number): Command[] {
  const next = sequence(seed);
  const script = new Script();
  const start = (v: number): [number, number][] => {
    const at = 0x20 + 8 * v;
    const source = v > 0 && next(4) === 0 ? 7 : next(4);
    return [
      [at + 5, 0], [at, next(256)], [at + 1, next(256)], [at + 2, next(256)], [at + 3, next(256)], [at + 7, next(16) << 4],
      [at + 4, 1 + next(source === 7 ? 4 : 60)], [at + 6, next(40)], [at + 5, 0x58 | (next(2) << 7) | (next(2) << 5) | source],
    ];
  };
  script.write([0x50, 0], [0x44, 0], ...range(4).map((v): [number, number] => [0x40 + v, next(256)]));
  for (const v of range(4)) script.write(...start(v));
  for (const _ of range(300)) {
    script.wait(1 + next(100)).print(...range(4).flatMap((v) => [2, 3, 6, 7].map((n) => 0x20 + 8 * v + n)));
    script.commands.push({ do: 'print levels' });
    if (next(10) === 0) script.write(...start(next(4)));
    if (next(20) === 0) script.write([0x40 + next(4), next(256)], [0x44, next(256)], [0x50, next(2) * next(256)]);
  }
  return script.commands;
}

// A picture in either direction, its place in the RAM and its pens from the sequence.
function display(seed: number): Command[] {
  const next = sequence(seed);
  const script = new Script();
  script.commands.push({ do: 'ram', bytes: Uint8Array.from(range(65536), () => next(256)) });
  const at = 0x2000 + next(0xc000); // no picture passes FFFF
  script.write(...DISPLAY, [0x92, 0x0d | (next(2) << 1)], [0x94, at & 0xff], [0x95, at >> 8], ...range(16).flatMap((k): [number, number][] => [[0xa0 + k, next(16)], [0xb0 + k, next(256)]]));
  script.wait(16695 * 3);
  script.commands.push({ do: 'print picture' });
  return script.commands;
}

// Bytes sent, which come back; the port's line has nothing at its other end.
function serial(seed: number): Command[] {
  const next = sequence(seed);
  const script = new Script();
  script.write([0x10, 1 + next(20)], [0x11, 0x18]);
  for (const _ of range(40)) {
    script.write([0x8c, 0x04 | (next(4) << 6) | (next(3) === 0 ? 8 : 0)], [0x80, 0xff], [0x8d, next(256)]);
    script.wait(8000).print(0x8c, 0x81, ...(next(4) === 0 ? [] : [0x8d]), 0x8c);
  }
  return script.commands;
}

export const MIKEY_RUNS: readonly Run[] = [
  ...range(24).map((k) => ({ name: `timers and their interrupts, sequence ${k + 201}`, commands: () => timers(k + 201) })),
  ...range(24).map((k) => ({ name: `four voices, sequence ${k + 301}`, commands: () => voices(k + 301) })),
  ...range(8).map((k) => ({ name: `a picture, sequence ${k + 401}`, commands: () => display(k + 401) })),
  ...range(4).map((k) => ({ name: `the serial port, sequence ${k + 501}`, commands: () => serial(k + 501) })),
];

const MIKEY_FILES = ['machines/mikey/mikey.ugm'];

// The SHA-256 of what each run prints with Handy's Mikey.
export const HANDY_MIKEY_SAW = [
  '58d29738fa834e45d2be1527d99ea1842e357371529adbb30a8d21c002fb49b2',
  '78dd80ec2bbc65a579a25aa99c3788bcdee6870d0a1cd6088e741c3120aadb58',
  'd0fd0ecf85b132f86679eb171ef04626990016ba6cff6814a82189e6d873d121',
  'cfc767cf3a776ff9226614518a2255fd8eb4751ccd27f20b87a89e5570bfec65',
  '9e1211b78f4d813869e2effaca680054d151fb7487cb9cd18cfbefabe88c7786',
  '34418d96a4e463c79523783e43f23d7113a52c411fa796edbec8553c503fc272',
  'f4734935acbdf6d547ea4c8ed1435372da67c33e4413da7acc4d92ebb172ec34',
  'b47b6fcb5fc9569b6f750bcf1f49a6456e3e3c5b5f464e3a884d434e061f1f5f',
  '87cae1b416cda9f966fea32ede191969e1d4ebac1a5eb1061bc367a6fe770e30',
  'c9b831647c8b9eb66581c5962d6c2de112d06befca10b33d5d0c270d39afcd39',
  'f83856becc67cdc2c0e4abaa2b2e1eb2047b47c0909996820eaa4e284916f39f',
  '518838f963cfb441d608cbcfc139b00c94589c6fe0367b485171a5d89eed70c0',
  '9cb86711e3ef8d776d9eb1d5c4f8d9232b12dae8baa4655ae987426e2e879e89',
  'f366c27a172fd0366339da368c5818a8a37fac6b6386d02af8be32d7a04bf669',
  '96ae726d1f20f735917ed23feac666b72595c233f43af1907fd3a7a9bb4c6867',
  '0416fb029475da18a97b12539422d8692ebb6786c6b74ee8e303541a3bb0cb80',
  '34eebaa62ef338d576d9ba69fbfce8241cc307afed20efc7cee2f6a4c1e44995',
  'e9b36fbed97551221a256b7f5a7b58166053c330e8f11aef0e638a8858117414',
  '6446ffa840bd6152780497a37be11bb5e8cea8c6fa1910e01389af341cad6fe8',
  '40b2ba3885ee01e0fb7164345803abbe08445e65ca1566f124997c0beac1d243',
  '8d2024077cc22ffd17120c923d302db18684e2dd63158046265d13808fa1b25b',
  '97d6fcdcf9b3e3b0d215a7c965fe0dbd7fddb1be9cbbafa44902d7eb8dcf06f1',
  '4574bc3cb02bdc6a7c283b600eee7d13fbfe0c237c484c8df6243cfcd55216ed',
  '9ea2852257305d91ee1a1cbb53441295b7adf8b5632aa5aaac758e06c1360edb',
  'c2ba86752049a835186957ede80051fdd27594c6d01ce3522682a05e87e9aec2',
  '1db927a01ab0f8178bf54948aab828feadb37eb7d69fd58aeaed5ad394c5adf2',
  '503583edb55647fc0fc77c36f6623fc8f6ad368a374081d97d2fb7853f157909',
  'ba17a692f395647cf703137757ff8e7da57d0cbef350f5dbb57f15109adbe001',
  'f5f27fd359352164473b0d88ab9f70fb7f9aa5053f0baadf8a0f452a821ab097',
  'baf773311317f69e4869ba62997db820cd089bd9b29e2da1d3875b1b591edc40',
  '3242a78e162c1069a59926d514a63b4e981ce448e448fe93e3074b072ac3c2f7',
  'e06ba6778210976ae536ddfa0b7a77c122e4bfda4290374c3ebfff5778daeb09',
  'c131a2b06f867d2b37a2d3da7706d4c5f9796c70013acc401abff1aa98c1b54f',
  '4e79e2e25b6a7207bf5463c99d122719b6ed268244180985b48369a28b30e7fd',
  'ea3085d670d583e12ccc95604c4b748aa456ef1659c6f6996cbbe85364cb2073',
  '769be7b43fd8fd8b5694ec62d2ebd81dc726bc73aa538e7fed9db2ca2371dddc',
  'f6a57a8fb71442f7df2a8ebe88c57b4a2af33df3096866890df6c0e4883b8689',
  '5fb4476511326d4db17f5d8f09d88bde24efc138cefca98a34c7d54ab3b457e7',
  'a3919e290ad836e8b1824b5e3f7e624b4ed26c2ac7ed5633e9fc7d91a107130e',
  'c50f285570f62214fcb7685da37bd91f14b5248d1a90acaefe8042827054ea20',
  '3d569bc5d7ae0198794665d31ddf40807e70fce2a087a3ab9b14b54c7074e8ee',
  '09c5f5da77c8d3708acac7703dc18b88ab14d963aa57a39d913be5d5dd063991',
  '2444b6d79b1b33182545660b709bbeee0524b2126746a8d5f27978a6d6511f73',
  'c1cdfa732897288e3ab141481048ddc5835c3ca097b71ad93063675d55b92221',
  '5a17f8a7077520f7589b26829633bad5be4e95fb50dee6de2ec6b9569aec55f9',
  '07a2daaca09f2115aafb441a7eef5ea51205e7913f80fc90971abc458cef2c01',
  'a3c50bfb340a02b3cdf1bc1049fb107df6f96675ebbf5eac40d5fee1ebbbf8f1',
  '5598399d438bf0a2206e6eba370965dea91eefa3a7fa870aae47706516cd67b6',
  'c322aa18ed7e4d989349b4084e20392613360cae69cec993817c03f33a1e1ab9',
  'b06d23ee9a7f9eff620491737233ab5e1b4679ffa46ad739be607ef3056469d2',
  '99895963813e299f79a291ac409256f90cba6c986106cda7bec847d82d8f0607',
  '0b3dd23f7e9ae0faaf1369c163a65f244dbe6ad39127b9f80e59d1610acba85c',
  '0040656d08a75a1d297fa1224bca4f6f2015953b51356de607f5cef59212f86a',
  '7eb8352ae03e6b99a1aa26967b28e520548854943853c306412ca405361babbb',
  '7b46d9a519cce5b6fa99182e647a2f133613cbcb8426519c8332e19379e71791',
  '2fe9bc5edb03e1a81de918cac91a164cc71c787f6340ccdd4deefaebbe6c623c',
  '9075b4e58b935354e6b9c7ac7385e65952f8bcf992a1d385ad6e9d66d58d42c1',
  '215da9b6cb1419b25ec0c9ff49c2c97b64ce988956dd0bffe1b228f2e3c0c7f2',
  'f85b0f3e7a18e7b64e2b7928498fa0c112391f54126df8ab26a911a0abf77ba5',
  '11a71fb44383dd12bb619aa4bb7ff730b015b4241f0a7ec71931844ee5274283',
];

// Gives a run's commands to UGM's chip, and returns what they print.
export class Runner {
  private readonly m: Executor;

  constructor(m: Executor) {
    this.m = m;
  }

  run(commands: readonly Command[]): Uint8Array {
    const { m } = this;
    const ram = m.memSlot('ram');
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    m.design.mems.forEach((memory, i) => m.writeMemory(i, new Uint32Array(memory.size)));
    const out: number[] = [];
    const set = (name: string, v: number): void => m.setInput(name, BigInt(v));
    const tick = (): void => { m.settle(); m.clock(); };
    for (const c of commands) {
      switch (c.do) {
        case 'ram': m.writeMemory(ram, Uint32Array.from(c.bytes)); break;
        case 'print ram': {
          const bytes = new Uint32Array(65536);
          m.copyMemory(ram, bytes);
          for (const b of bytes) out.push(b);
          break;
        }
        case 'write':
          set('port', c.port);
          set('value', c.value);
          set('writes', 1);
          tick();
          set('writes', 0);
          if (c.chip === 'mikey') m.setReg('part', 0n); // the write takes none of the script's time
          break;
        case 'print':
          set('port', c.port);
          m.settle();
          out.push(m.signalNumber(m.signalSlot('answer')));
          if (c.chip === 'mikey' && c.port === 0x8d) m.setReg('ready', 0n);
          break;
        case 'wait': for (let t = 0; t < 16 * c.microseconds; t++) tick(); break;
        case 'print levels':
          m.settle();
          for (const side of ['left', 'right']) {
            const v = (Number(m.reg(side)) << 22) >> 22;
            out.push(v & 0xff, (v >> 8) & 0xff);
          }
          break;
        case 'print picture': {
          const pixels = new Uint32Array(160 * 160);
          m.copyMemory(m.memSlot('picture'), pixels);
          for (const p of pixels.subarray(0, 160 * 102)) out.push(p >> 16, (p >> 8) & 0xff, p & 0xff);
          break;
        }
        case 'draw': {
          set('bus', 1);
          const wants = m.signalSlot('wants');
          for (m.settle(); m.signalNumber(wants) === 1; m.settle()) m.clock();
          set('bus', 0);
          break;
        }
      }
    }
    return new Uint8Array(out);
  }
}

const against = (machine: string, files: readonly string[], list: readonly Run[], saw: readonly string[]): Check => ({
  id: `${machine}-handy`,
  machine,
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(files.map(async (file) => ({ file, text: await env.text(file) })));
    const runner = new Runner(wasm(elaborate(sources, machine)));
    const items = list.map((run, k): ItemResult => {
      const ok = sha256(runner.run(run.commands())) === saw[k];
      return { id: run.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['it prints something else than with Handy\'s'] };
    });
    return { check: this.id, unit: 'run', items };
  },
});

export const suzyHandy = against('suzy', SUZY_FILES, SUZY_RUNS, HANDY_SUZY_SAW);
export const mikeyHandy = against('mikey', MIKEY_FILES, MIKEY_RUNS, HANDY_MIKEY_SAW);
