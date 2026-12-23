// The other emulators of checks/homebrew.ts, built headless at test time: SameBoy with this project's driver
// test/homebrew-sameboy-oracle.c, and ares (test/ares.ts) with test/gba-ares-oracle.cpp and test/nes-ares-oracle.cpp. Their sources are fetched by
// git (which holds every file to the revision's hashes), and never stored in this repository.

import assert from 'node:assert/strict';
import { execFile as execFileCallback, execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { elaborate, sha256 } from '../src/index.ts';
import { ARES_REVISION, type Backup } from '../checks/gba-ares.ts';
import { FILES as GAME_BOY_FILES } from '../checks/game-boy-test-roms.ts';
import { BUTTONS, FRAMES, GAME_BOY_BUTTONS, NES_BUTTONS, SAMEBOY_REVISION, backupOf, type Console } from '../checks/homebrew.ts';
import { aresFolder, aresOracle, type AresConsole } from './ares.ts';
import { root } from './load.ts';
import { NES } from './nes-ares.ts';
import { ntscColor } from './nes-palette.ts';

const execFile = promisify(execFileCallback);
const has = (tool: string) => spawnSync(tool, ['--version']).status === 0;

export const GBA: AresConsole = {
  name: 'gba',
  revision: ARES_REVISION,
  folders: ['ares/gba', 'ares/component/processor/arm7tdmi', 'ares/component/rtc'],
  units: [
    ...['memory', 'system', 'cartridge', 'player', 'cpu', 'display', 'ppu', 'apu'].map((d) => `ares/gba/${d}/${d}.cpp`),
    'ares/component/processor/arm7tdmi/arm7tdmi.cpp', 'ares/component/rtc/s3511a/s3511a.cpp',
  ],
  apart: true,
  resource: 'namespace Resource {}\n',
};

const folder = join(root, '.cache', 'sameboy', SAMEBOY_REVISION);
const UNITS = ['apu', 'camera', 'display', 'gb', 'joypad', 'mbc', 'memory', 'printer', 'random', 'rumble', 'save_state', 'sgb', 'sm83_cpu', 'timing', 'workboy'];

function sameboyOracle(): string | null {
  if (!has('git') || !has('cc')) return null;
  const driver = join(root, 'test', 'homebrew-sameboy-oracle.c');
  const exe = join(folder, `oracle-${sha256(readFileSync(driver)).slice(0, 16)}`);
  if (existsSync(exe)) return exe;
  const src = join(folder, 'src');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: src, stdio: 'pipe', encoding: 'utf8' });
  rmSync(src, { recursive: true, force: true });
  mkdirSync(src, { recursive: true });
  git('init', '-q');
  git('remote', 'add', 'origin', 'https://github.com/LIJI32/SameBoy.git');
  git('sparse-checkout', 'set', '--cone', 'Core');
  git('fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', SAMEBOY_REVISION);
  git('checkout', '-q', 'FETCH_HEAD');
  assert.equal(git('rev-parse', 'HEAD').trim(), SAMEBOY_REVISION, "SameBoy's sources are at the revision the check was written for");
  const without = ['TIMEKEEPING', 'REWIND', 'DEBUGGER', 'CHEATS', 'CHEAT_SEARCH'].map((d) => `-DGB_DISABLE_${d}`);
  execFileSync('cc', ['-O2', '-w', '-std=gnu11', '-D_GNU_SOURCE', '-DGB_INTERNAL', '-DGB_VERSION="0"', '-DGB_COPYRIGHT_YEAR="0"', ...without, `-I${src}`, '-o', exe, driver, ...UNITS.map((u) => join(src, 'Core', `${u}.c`)), '-lm']);
  return exe;
}

// UGM's own boot program of the CGB, from the description that holds it.
function bootProgram(): Uint8Array {
  const design = elaborate(GAME_BOY_FILES.map((file) => ({ file, text: readFileSync(join(root, file), 'utf8') })), 'cgb');
  const boot = design.tables.find((t) => t.name.endsWith('.BOOT'))!;
  return Uint8Array.from(boot.values, Number);
}

// The NES's games on ares, whose front end finds a game's board in a database of the published cartridges: here it is the
// board that the mapper in the header stands for. Every picture's dots become red, green and blue as machines/nes has them.
async function nesOracle(): Promise<((rom: Uint8Array) => Promise<Uint8Array>) | null> {
  const exe = await aresOracle(NES);
  if (!exe) return null;
  const dir = join(aresFolder(NES), 'runs', 'homebrew');
  mkdirSync(dir, { recursive: true });
  const pad = join(dir, 'pad');
  writeFileSync(pad, Uint8Array.from(NES_BUTTONS));
  const BOARDS: Record<number, [board: string, chip?: string]> = { 0: ['HVC-NROM-256'], 1: ['HVC-SXROM', 'MMC1B2'], 4: ['HVC-TLROM', 'MMC3B'] };
  const colors = Array.from({ length: 512 }, (_, v) => ntscColor(v));
  return async (rom) => {
    const [board, chip] = BOARDS[(rom[6] >> 4) | (rom[7] & 0xf0)];
    const nes2 = (rom[7] & 0x0c) === 8;
    const size = (field: number) => (field ? 64 << field : 0);
    const prgAt = 16 + (rom[6] & 4 ? 512 : 0), chrAt = prgAt + rom[4] * 16384;
    const ram = nes2 ? Math.max(size(rom[10] & 15), size(rom[10] >> 4)) : 0;
    const chrRam = nes2 ? size(rom[11] & 15) : (rom[5] ? 0 : 8192);
    const file = join(dir, sha256(rom));
    writeFileSync(`${file}.prg`, rom.subarray(prgAt, chrAt));
    writeFileSync(`${file}.chr`, rom.subarray(chrAt, chrAt + rom[5] * 8192));
    const { stdout } = await execFile(exe, [
      `${file}.prg`, `${file}.chr`, String(FRAMES), '0', 'program=program.rom', `attribute.board=${board}`, `attribute.mirror=${rom[6] & 1 ? 'vertical' : 'horizontal'}`,
      ...(chip ? [`attribute.chip=${chip}`] : []), ...(ram ? [`memory.save.ram=${ram}`] : []), ...(chrRam ? [`memory.character.ram=${chrRam}`] : []), `pad=${pad}`,
    ], { encoding: 'buffer', maxBuffer: 1 << 28 });
    rmSync(`${file}.prg`);
    rmSync(`${file}.chr`);
    const rgb = new Uint8Array((stdout.length / 2) * 3);
    for (let k = 0; k < stdout.length / 2; k++) {
      const c = colors[stdout[2 * k] | (stdout[2 * k + 1] << 8)];
      rgb[3 * k] = c >> 16;
      rgb[3 * k + 1] = c >> 8;
      rgb[3 * k + 2] = c;
    }
    return rgb;
  };
}

// A function that gives the pictures that the other emulator shows of a cartridge; null when the host lacks git or a
// compiler.
export async function oracle(on: Console, bios: Uint8Array): Promise<((rom: Uint8Array) => Promise<Uint8Array>) | null> {
  if (on === 'nes') return nesOracle();
  const exe = on === 'gba' ? await aresOracle(GBA) : sameboyOracle();
  if (!exe) return null;
  const dir = join(on === 'gba' ? aresFolder(GBA) : folder, 'runs', on);
  mkdirSync(dir, { recursive: true });
  const [firmware, buttons] = [join(dir, 'firmware.rom'), join(dir, 'buttons')];
  writeFileSync(firmware, on === 'gba' ? bios : bootProgram());
  writeFileSync(buttons, on === 'gba' ? new Uint8Array(Uint16Array.from(BUTTONS).buffer) : Uint8Array.from(GAME_BOY_BUTTONS));
  return async (rom) => {
    const file = join(dir, `${sha256(rom)}.rom`);
    writeFileSync(file, rom);
    const backup: Backup = backupOf(rom);
    const args = on === 'gba' ? [firmware, file, String(FRAMES), backup, `buttons=${buttons}`] : [on, firmware, file, buttons];
    const { stdout } = await execFile(exe, args, { encoding: 'buffer', maxBuffer: 1 << 28 });
    rmSync(file);
    return stdout;
  };
}
