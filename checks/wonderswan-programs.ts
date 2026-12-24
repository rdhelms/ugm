// Runs three test programs that FluBBa wrote for the console on the WonderSwan and the WonderSwan Color
// (machines/wonderswan, roots wonderswan and wonderswan(COLOR = 1)), on the WebAssembly tier, started by UGM's own
// start-up ROM: WSTimingTest (how long each opcode takes), WSCpuTest (what each instruction gives) and WSHWTest (the
// interrupts, timers, ports and sound). Their publisher states no licence, so they are never stored here and never
// served: each is assembled by NASM (checks/i386-test386.ts, NASM_DEB) from its publisher's sources at the revision in
// PROGRAMS, on the host that runs the check, and read as a person's own files are, named by its SHA-256. CI builds them
// (.github/workflows/ci.yml).
//
// The programs write what they find on the screen, whose tile numbers are ASCII, and the checks read it from the
// screen's map in RAM. The units:
// - wonderswan-timing-test: each of WSTimingTest's PAGES pages on the Color. A row has the number of the display's lines
//   that a loop with one opcode took on the publisher's WonderSwan Color, and the number that it took here. It passes
//   when they differ by at most 1, as the README says that they do on the console itself.
// - wonderswan-cpu-test: each entry of WSCpuTest's menu in CPU_GROUPS on the Color, and its multiplications on the
//   WonderSwan, whose zero flag after them is another. The program stops at a result that it does not expect and says
//   "Failed!". An entry passes when it ends without that. Three entries end with a test of all 16,777,216 pairs of a
//   word and a byte, which takes the console 20 to 36 minutes: that test is a unit of its own, which passes when it has
//   gone on for PAIRS_SECONDS seconds of the console's time without "Failed!".
// - wonderswan-hw-test: each entry of WSHWTest's menu in HW_GROUPS on each console, which passes when it ends without
//   "Failed!". Its other entries show a picture or play a sound for a person to judge, or turn the console off.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult, OwnFile } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { FILES, bootRom } from './wonderswan-ares.ts';

// repository: https://github.com/FluBBaOfWard/<repository>; source: the file of it that NASM assembles.
type Program = OwnFile & { repository: string; revision: string; source: string };
const program = (repository: string, revision: string, source: string, bytes: number, sha256: string): Program =>
  ({ name: `${source} of ${repository} at ${revision.slice(0, 8)}, assembled`, bytes, sha256, repository, revision, source });
export const PROGRAMS: Record<'timing' | 'cpu' | 'hw', Program> = {
  timing: program('WSTimingTest', '025e606fc3b6615160ffdae485d992ffcad0c024', 'timingtest.asm', 65536, 'bdb52cd00df45fbd3fb158598ed3c9b9778e24609dfed42c83cff2f591f8daa2'),
  cpu: program('WSCpuTest', '33e0d3b50b244659c423d64858ea7cf15a089d93', 'WSCpuTest.asm', 65536, 'ac6eafcc74afdec19d913e403f24a3fe7253cf16fffc3b05b0bc0709d19cffc3'),
  hw: program('WSHWTest', '34e33d5bfaaabb8b09fa5a557e409efe9fbfd979', 'WSHWTest.asm', 786432, '46992d0f079d87882493f3d0f9c19dd146e1db775afc8b7e5a9f58d18ba37069'),
};

const PAGES = 29;
const ROWS = 407;
// An entry's place in the menu, and the title of the test of all pairs that it ends with.
const CPU_GROUPS: { name: string; entry: number; pairs?: string }[] = [
  { name: 'logic', entry: 1 }, { name: 'arithmetic', entry: 2 }, { name: 'rotations and shifts', entry: 3 },
  { name: 'stack jumps traps decimal undefined', entry: 4 },
  { name: 'multiplications', entry: 5, pairs: 'AAD/CVTDB' }, { name: 'unsigned divisions', entry: 6, pairs: 'Unsigned Division 16/8' },
  { name: 'signed divisions', entry: 7, pairs: 'Signed Division 16/8' },
];
const HW_GROUPS = [{ name: 'interrupts', entry: 2 }, { name: 'timers', entry: 3 }, { name: 'ports', entry: 4 }, { name: 'noise', entry: 5 }, { name: 'sweep', entry: 6 }];

const FRAME = 159 * 256; // clocks
const FRAMES_A_SECOND = 3072000 / FRAME;
const PAIRS_SECONDS = 20;
const LIMIT = 150 * FRAMES_A_SECOND; // frames within which an entry must end
const LOOK = 5; // frames between two looks at the screen: a few lines of it are written in that time, of the 32 that it has
const [RIGHT, DOWN, A] = [1n << 1n, 1n << 2n, 1n << 8n]; // the keys X2, X3 and A

type Console = 'WonderSwan' | 'WonderSwan Color';
type Player = { session: Session; screen(): string[]; press(key: bigint): void };

// The console with a program, powered on for half a second. map: where the screen's map is, a word of RAM.
async function power(env: CheckEnv, file: OwnFile, on: Console, map: number): Promise<Player> {
  const rom = await env.own(file);
  if (rom === null) throw new Error(`no copy of ${file.name}`);
  const sources = await Promise.all(FILES.map(async (path) => ({ file: path, text: await env.text(path) })));
  const color = on === 'WonderSwan Color';
  const session = new Session(elaborate(sources, color ? 'wonderswan(COLOR = 1)' : 'wonderswan'), wasm);
  session.load('boot', bootRom(color));
  session.load('cartridge', rom);
  session.run(30 * FRAME);
  const ram = session.machine.memSlot('board.ram');
  const cells = new Uint32Array(session.design.mems[ram].size);
  const letter = (cell: number): string => ((cell & 0x1ff) >= 0x20 && (cell & 0x1ff) < 0x7f ? String.fromCharCode(cell & 0x1ff) : ' ');
  return {
    session,
    screen() {
      session.machine.copyMemory(ram, cells);
      return Array.from({ length: 32 }, (_, y) => Array.from(cells.subarray(map + 32 * y, map + 32 * y + 32), letter).join('').trimEnd());
    },
    press(key) {
      for (const keys of [key, 0n]) {
        session.setInput('keys', keys);
        session.run(4 * FRAME);
      }
    },
  };
}

const item = (id: string, failures: string[], passed = failures.length === 0 ? 1 : 0, total = 1): ItemResult => ({ id, passed, total, failures });

// ----- WSTimingTest -----

export const wonderswanTimingTest: Check = {
  id: 'wonderswan-timing-test',
  machine: 'wonderswan',
  own: [PROGRAMS.timing],
  async run(env: CheckEnv): Promise<CheckResult> {
    const { session, screen } = await power(env, PROGRAMS.timing, 'WonderSwan Color', 0xc00);
    const items: ItemResult[] = [];
    let before = '';
    let rows = 0;
    for (let page = 1; page <= PAGES; page++) {
      // The page is whole when it is another than the one before and no row has come for 60 frames.
      let text = screen();
      for (let still = 0, k = 0; still < 6 && k < 200; k++) {
        session.run(10 * FRAME);
        const now = screen();
        still = now.join('\n') === text.join('\n') && now.join('\n') !== before ? still + 1 : 0;
        text = now;
      }
      before = text.join('\n');
      const failures: string[] = [];
      let total = 0;
      for (const row of text.slice(1, 18) /* the lines in the picture, but for the heading */.filter((line) => line !== '')) {
        total++;
        const [, name, measured, here] = /^(.*?) *: *(\d+) +(\d+)/.exec(row) ?? [undefined, row, 'NaN', 'NaN'];
        if (!(Math.abs(Number(measured) - Number(here)) <= 1)) failures.push(`${name}: ${here} lines, ${measured} on the console`);
      }
      rows += total;
      if (total === 0) failures.push('the page has no row');
      if (page === PAGES && rows !== ROWS) failures.push(`the pages have ${rows} rows, not ${ROWS}`);
      items.push(item(`page ${page}`, failures, Math.max(0, total - failures.length), Math.max(1, total)));
      // The program looks at the keys now and then, so the key is held until the page goes.
      session.setInput('keys', RIGHT);
      for (let k = 0; k < 60 && screen().join('\n') === before; k++) session.run(FRAME);
      session.setInput('keys', 0n);
    }
    return { check: this.id, unit: 'page', items };
  },
};

// ----- WSCpuTest and WSHWTest -----

// Runs a menu's entry until `ended` says that it has ended, given the screen, for how many frames it has not changed, and
// how many frames have passed.
// The first screen with "Failed!", or the last one when the entry does not end within `limit` frames, is the failure.
function runUntil(p: Player, limit: number, ended: (screen: string[], still: number, frames: number) => boolean): string[] {
  let before = '';
  for (let frames = LOOK, still = 0; frames <= limit; frames += LOOK) {
    p.session.run(LOOK * FRAME);
    const screen = p.screen();
    const now = screen.filter((line) => line !== '').join(' | ');
    if (/failed/i.test(now)) return [now];
    still = now === before ? still + LOOK : 0;
    before = now;
    if (ended(screen, still, frames)) return [];
  }
  return [`not ended after ${Math.round(limit / FRAMES_A_SECOND)} seconds: ${before}`];
}

// Both programs end an entry by waiting for a key, with the last test's "Ok!" or a "Done." as the last line.
const atEnd = (screen: string[], still: number): boolean => still >= 60 && /^(.*Ok!|Done\.)$/.test(screen.filter((line) => line !== '').at(-1) ?? '');

async function choose(env: CheckEnv, file: OwnFile, on: Console, entry: number): Promise<Player> {
  const p = await power(env, file, on, 0x800);
  for (let k = 0; k < entry; k++) p.press(DOWN);
  p.press(A);
  return p;
}

export const wonderswanCpuTest: Check = {
  id: 'wonderswan-cpu-test',
  machine: 'wonderswan',
  own: [PROGRAMS.cpu],
  async run(env: CheckEnv): Promise<CheckResult> {
    const items: ItemResult[] = [];
    const runs = [...CPU_GROUPS.map((g) => ({ ...g, on: 'WonderSwan Color' as Console })), { ...CPU_GROUPS[4], on: 'WonderSwan' as Console }];
    for (const { name, entry, pairs, on } of runs) {
      const p = await choose(env, PROGRAMS.cpu, on, entry);
      const failures = runUntil(p, LIMIT, (screen, still) => (pairs
        ? screen.some((line) => line.startsWith(pairs))
        : atEnd(screen, still)));
      items.push(item(`${on}: ${name}`, failures));
      if (!pairs) continue;
      items.push(item(`${on}: ${PAIRS_SECONDS} s of ${pairs}`, failures.length > 0 ? ['the tests before it did not end']
        : runUntil(p, 2 * PAIRS_SECONDS * FRAMES_A_SECOND, (_, still, frames) => still < 60 && frames >= PAIRS_SECONDS * FRAMES_A_SECOND)));
    }
    return { check: this.id, unit: 'part', items };
  },
};

export const wonderswanHwTest: Check = {
  id: 'wonderswan-hw-test',
  machine: 'wonderswan',
  own: [PROGRAMS.hw],
  async run(env: CheckEnv): Promise<CheckResult> {
    const items: ItemResult[] = [];
    for (const on of ['WonderSwan', 'WonderSwan Color'] as const) {
      for (const { name, entry } of HW_GROUPS) {
        const p = await choose(env, PROGRAMS.hw, on, entry);
        items.push(item(`${on}: ${name}`, runUntil(p, LIMIT, atEnd)));
      }
    }
    return { check: this.id, unit: 'part', items };
  },
};
