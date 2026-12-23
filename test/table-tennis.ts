// 8-Bit Table Tennis (https://github.com/mike42/8bit-table-tennis, MIT licence) played on the NES by generated players,
// for tests of tools on a published game. Its ROM is fetched at the release that checks/tabletennis.ts pins, and never
// committed. The places of its variables are those that machines/tabletennis/link.ugm maps, which
// checks/tabletennis.ts derives from the game's source.

import assert from 'node:assert/strict';
import { Session, sha256, type Design, type Executor } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { players, ROM, ROM_SHA256 } from '../checks/tabletennis.ts';
import { nodeEnv } from './corpus.ts';

const PLACES: Record<string, number> = { player1_y: 0x0d, player2_y: 0x10, ball_y: 0x13, ball_state: 0x16 };
const FRAME = 341 * 262; // dots in a frame

export async function tableTennisRom(): Promise<Uint8Array> {
  const rom = await nodeEnv.fetch(ROM);
  assert.equal(sha256(rom), ROM_SHA256);
  return rom;
}

// Plays the game on an NES for a number of frames, and calls `seen` after each.
export function playTableTennis(nes: Design, rom: Uint8Array, frames: number, seen: (s: Session, frame: number) => void = () => {}): Session {
  const s = new Session(nes, wasm);
  s.load('cartridge', rom);
  const ram = s.machine.memSlot('ram');
  const game = { reg: (name: string) => s.machine.memValue(ram, PLACES[name]) } as Executor;
  const controls = players(0);
  for (let frame = 0; frame < frames; frame++) {
    s.run(2 * FRAME, { untilFrame: true });
    const [p1, p2] = controls(game);
    // The program has reached its title loop by the tenth frame; Start is pressed now and then, to begin each game.
    if (frame > 10) {
      s.setInput('pad1', BigInt(frame % 60 === 0 ? p1 | 0x08 : p1));
      s.setInput('pad2', BigInt(p2));
    }
    seen(s, frame);
  }
  return s;
}
