// The whole Nintendo DS (machines/nds, root nds) with a cartridge, as the checks of it play one: on the WebAssembly
// tier, started by UGM's own programs in place of Nintendo's start-up ROMs.

import { elaborate } from '../src/elaborate.ts';
import type { CheckEnv } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import type { Design } from '../src/ir.ts';
import { wasm } from '../src/wasm.ts';
import { nineFunctions, sevenFunctions } from './nds-functions.ts';
import { startRom } from './nds-start-rom.ts';

const FILES = Object.entries({
  arm7tdmi: ['arm7tdmi', 'thumb', 'multiplier'],
  'arm946e-s': ['arm946e-s'],
  nds: ['nds', 'system', 'cartridge', 'serial', 'plane', 'geometry', 'surface', 'sound', 'bench'],
}).flatMap(([machine, files]) => files.map((f) => `machines/${machine}/${f}.ugm`));
export const FRAME = 213 * 263; // ticks from picture to picture
const MAIN_MEMORY = 0x400000;

export async function design(env: CheckEnv, root = 'nds'): Promise<Design> {
  return elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), root);
}

export function powerOn(of: Design, rom: Uint8Array): Session {
  const s = new Session(of, wasm);
  s.load('start_rom', startRom());
  s.load('arm9_rom', nineFunctions());
  s.load('arm7_rom', sevenFunctions());
  s.load('cartridge', rom);
  return s;
}

// `count` words of the main memory from an address on.
export function words(s: Session, address: number, count: number): number[] {
  const slot = s.machine.memSlot('ram');
  return Array.from({ length: count }, (_, k) => Number(s.machine.memValue(slot, ((address % MAIN_MEMORY) >> 2) + k)));
}
