// The picture's output of ares's Nintendo 64, built at test time (ares.ts, n64-picture-ares-oracle.cpp), on the cases of
// checks/n64-picture-ares.ts.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ARES_REVISION, WORDS, cases, linesOf, memory } from '../checks/n64-picture-ares.ts';
import { aresFolder } from './ares.ts';
import { aresDrawing } from './rdp-ares.ts';

export const PICTURE = aresDrawing('n64-picture', ARES_REVISION);
const KINDS = 3;

// The pictures of ares's in a unit; null where this host has no Vulkan driver that can run it.
export function aresPictures(exe: string, unit: number): Uint32Array[] | null {
  const dir = join(aresFolder(PICTURE), 'runs');
  mkdirSync(dir, { recursive: true });
  const list = cases(unit);
  const words = new Uint32Array(2 + 2 * WORDS * KINDS + 1 + 17 * list.length);
  let at = 0;
  const put = (...v: number[]): void => { words.set(v, at); at += v.length; };
  put(WORDS, KINDS);
  for (let k = 0; k < KINDS; k++) {
    const m = memory(k);
    for (const part of [m.words, m.ninth]) { words.set(part, at); at += WORDS; }
  }
  put(list.length);
  for (const c of list) put(c.memory, linesOf(c), c.halves, ...c.registers);
  const file = join(dir, `unit${unit}`);
  writeFileSync(file, new Uint8Array(words.buffer));
  const { status, stdout, stderr } = spawnSync(exe, [file], { maxBuffer: 1 << 28 });
  if (status === 3) return null;
  assert.equal(status, 0, String(stderr));
  const dots = new Uint32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length));
  let from = 0;
  const pictures = list.map((c) => dots.slice(from, from += 640 * linesOf(c)));
  assert.equal(from, dots.length);
  return pictures;
}
