// The check checks/mac-mame.ts rests on what it records and does not itself make: MAME's own driver for the first
// Macintoshes (src/mame/apple/mac128.cpp, BSD-3-Clause) at the check's revision, built by test/mame.ts from MAME's whole
// source tree (which is fetched at test time and never stored in this repository) and run on this host with the check's
// programs as the set's ROM, gives for each of the check's runs exactly the hashes that the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HELD, MAME_REVISION, MAME_SEEN, MAME_SETS, MOVE_FRAMES, RUNS, hashesOf, type Result, type Run } from '../checks/mac-mame.ts';
import { LOG, LOGGED, rom, SCENE } from '../checks/mac-programs.ts';
import { MAME_REVISION as BUILT_REVISION, boardMame, runBoardMame } from './mame.ts';

function mame(exe: string, run: Run): Result {
  const out = mkdtempSync(join(tmpdir(), 'mac-mame-'));
  const lua = `
local shown, held = 0, 0
local cpu = manager.machine.devices[':maincpu'].spaces['program']
local screen = manager.machine.screens[':screen']
local moves = {${(run.moves ?? []).map((m) => `{${m.join(',')}}`).join(',')}}
local x, y = 0, 0
local pictures = io.open(${JSON.stringify(join(out, 'pictures'))}, 'wb')
local function set(tag, value)
  for _, field in pairs(manager.machine.ioport.ports[tag].fields) do field:set_value(value & 255) end
end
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
  if now > 0 and held == ${HELD} then pictures:write((screen:pixels())) end
  if now == 1 and held >= 9 and (held - 9) % ${MOVE_FRAMES} == 0 then
    local move = moves[(held - 9) // ${MOVE_FRAMES} + 1]
    if move then
      x = x + move[1]
      y = y + move[2]
      set(':MOUSE1', x)
      set(':MOUSE2', y)
    end
  end
end)
`;
  const plus = run.model.startsWith('mac_plus');
  const args = ['-kbd', '', '-seconds_to_run', '60', ...(plus ? ['-ramsize', '1M', '-scsi:6', ''] : [])];
  const file = (name: string, bytes: Uint8Array): string => { writeFileSync(join(out, name), bytes); return join(out, name); };
  if (run.disk) args.push('-flop1', file('disk.dsk', run.disk));
  if (run.hard) args.push('-scsi:0', 'harddisk', '-hard', file('hard.hd', run.hard));
  // The ROM is two chips, of the high bytes and of the low ones, which the set calls by names that end with their places on the board.
  const bytes = rom(run.steps);
  const chip = (low: number): Uint8Array => new Uint8Array(plus ? 65536 : 32768).map((_, i) => bytes[2 * i + low]!);
  const set = MAME_SETS[run.model];
  const names = [...execFileSync(exe, ['-listxml', set], { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] }).toString('latin1').matchAll(/<rom name="([^"]*\.u([68])d)"/g)];
  try {
    runBoardMame(exe, set, Object.fromEntries(names.map(([, name, place]) => [name!, chip(place === '6' ? 0 : 1)])), lua, args);
    const pixels = readFileSync(join(out, 'pictures')); // B, G, R, A
    const size = 512 * 342;
    const pictures = Array.from({ length: pixels.length / (4 * size) }, (_, k) => new Uint8Array(size).map((_, i) => (pixels[4 * (k * size + i)] === 0 ? 1 : 0)));
    return hashesOf(run, pictures, new Uint16Array(Uint8Array.from(readFileSync(join(out, 'log'))).buffer));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

partsOnlyTest('MAME\'s Macintosh driver gives, for each run of checks/mac-mame.ts, the hashes that the check records', async (t) => {
  assert.equal(MAME_REVISION, BUILT_REVISION);
  const exe = await boardMame();
  if (!exe) return t.skip('this host cannot build MAME (it needs a C++ compiler and the SDL2 headers)');
  assert.deepEqual(RUNS.map((run) => mame(exe, run)), MAME_SEEN);
});
