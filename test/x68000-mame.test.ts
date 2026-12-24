// The check checks/x68000-mame.ts rests on what it records and does not itself make: MAME's own driver for the Sharp
// X68000 (src/mame/sharp/x68k.cpp, BSD-3-Clause) at the check's revision, built by test/mame.ts from MAME's whole source
// tree (which is fetched at test time and never stored in this repository) and run on this host with the check's
// programs as the set's ROMs, gives for each of the check's runs exactly the hashes that the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HELD, MAME_REVISION, MAME_SEEN, MAME_SET, RUNS, hashesOf, type Picture, type Result, type Run } from '../checks/x68000-mame.ts';
import { LOG, LOGGED, program, SCENE, startUpRom } from '../checks/x68000-programs.ts';
import { MAME_REVISION as BUILT_REVISION, boardMame, runBoardMame } from './mame.ts';

function mame(exe: string, run: Run): Result {
  const out = mkdtempSync(join(tmpdir(), 'x68000-mame-'));
  const lua = `
local shown, held = 0, 0
local cpu = manager.machine.devices[':maincpu'].spaces['program']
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
  if now > 0 and held == ${HELD} then
    local pixels, width, height = screen:pixels()
    pictures:write(string.pack('<I4I4', width, height), pixels)
  end
end)
`;
  try {
    runBoardMame(exe, MAME_SET, { 'iplromco.dat': startUpRom(), 'cgrom.dat': program(run.mame ?? run.steps) }, lua, ['-bios', 'ipl12', '-seconds_to_run', '60']);
    const bytes = readFileSync(join(out, 'pictures'));
    const pictures: Picture[] = [];
    for (let at = 0; at < bytes.length;) {
      const width = bytes.readUInt32LE(at), height = bytes.readUInt32LE(at + 4);
      const rgb = new Uint8Array(width * height * 3); // from B, G, R, A
      for (let i = at + 8, j = 0; j < rgb.length; i += 4, j += 3) { rgb[j] = bytes[i + 2]!; rgb[j + 1] = bytes[i + 1]!; rgb[j + 2] = bytes[i]!; }
      pictures.push({ width, height, rgb });
      at += 8 + width * height * 4;
    }
    return hashesOf(run, pictures, new Uint16Array(Uint8Array.from(readFileSync(join(out, 'log'))).buffer));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

partsOnlyTest('MAME\'s X68000 driver gives, for each run of checks/x68000-mame.ts, the hashes that the check records', async (t) => {
  assert.equal(MAME_REVISION, BUILT_REVISION);
  const exe = await boardMame();
  if (!exe) return t.skip('this host cannot build MAME (it needs a C++ compiler and the SDL2 headers)');
  assert.deepEqual(RUNS.map((run) => mame(exe, run)), MAME_SEEN);
});
