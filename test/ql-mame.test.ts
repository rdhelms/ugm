// The check checks/ql-mame.ts rests on what it records and does not itself make: MAME's own driver for the Sinclair QL
// (src/mame/sinclair/ql.cpp, BSD-3-Clause) at the check's revision, built by test/mame.ts from MAME's whole source tree
// (which is fetched at test time and never stored in this repository) and run on this host with the check's programs as the
// set's start-up ROM, gives for each of the check's runs exactly the hashes that the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HELD, MAME_REVISION, MAME_SEEN, RUNS, hashesOf, type Result, type Run } from '../checks/ql-mame.ts';
import { LOG, LOGGED, rom, SCENE } from '../checks/ql-programs.ts';
import { MAME_REVISION as BUILT_REVISION, boardMame, runBoardMame } from './mame.ts';

function mame(exe: string, run: Run): Result {
  const out = mkdtempSync(join(tmpdir(), 'ql-mame-'));
  const lua = `
local shown, held = 0, 0
local cpu = manager.machine.devices[':ic18'].spaces['program']
local screen = manager.machine.screens[':screen']
local pictures = io.open(${JSON.stringify(join(out, 'pictures'))}, 'wb')
emu.register_frame_done(function()
  local now = cpu:read_u16(${SCENE})
  if now == 0xffff then
    local log = io.open(${JSON.stringify(join(out, 'log'))}, 'wb')
    for at = ${LOG}, cpu:read_u32(${LOGGED}) - 2, 2 do log:write(string.pack('<I2', cpu:read_u16(at))) end
    log:close()
    pictures:close()
    manager.machine:exit()
    return
  end
  if now ~= shown then shown = now; held = 0 else held = held + 1 end
  if now > 0 and (held == ${HELD} or ${run.flashes === true} and held > ${HELD}) then pictures:write((screen:pixels())) end
end)
`;
  const args = ['-seconds_to_run', '60'];
  if (run.cartridge) {
    // MAME takes a byte's place in the file from 15 bits of the address, so that address C000 is place 4000 of its file.
    writeFileSync(join(out, 'cartridge.rom'), Uint8Array.from([...run.cartridge, ...run.cartridge]));
    args.push('-cart', join(out, 'cartridge.rom'));
  }
  const bytes = rom(run.steps);
  try {
    runBoardMame(exe, 'ql', { 'ql.js 0000.ic33': bytes.slice(0, 0x8000), 'ql.js 8000.ic34': bytes.slice(0x8000) }, lua, args);
    const pixels = readFileSync(join(out, 'pictures')); // B, G, R, A
    const size = 512 * 256;
    const pictures = Array.from({ length: pixels.length / (4 * size) }, (_, k) => new Uint8Array(size).map((_, i) => {
      const at = 4 * (k * size + i);
      return (pixels[at]! & 1) | (pixels[at + 1]! & 4) | (pixels[at + 2]! & 2);
    }));
    return hashesOf(run, pictures, new Uint16Array(Uint8Array.from(readFileSync(join(out, 'log'))).buffer));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

partsOnlyTest('MAME\'s Sinclair QL driver gives, for each run of checks/ql-mame.ts, the hashes that the check records', async (t) => {
  assert.equal(MAME_REVISION, BUILT_REVISION);
  const exe = await boardMame();
  if (!exe) return t.skip('this host cannot build MAME (it needs a C++ compiler and the SDL2 headers)');
  assert.deepEqual(RUNS.map((run) => mame(exe, run)), MAME_SEEN);
});
