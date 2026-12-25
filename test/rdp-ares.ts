// The drawing chip of ares's Nintendo 64, which is paraLLEl-RDP, built at test time (ares.ts, rdp-ares-oracle.cpp), on
// the cases of checks/rdp-ares.ts.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ARES_REVISION, RESULT, UNITS, cases } from '../checks/rdp-ares.ts';
import { aresFolder, type AresConsole } from './ares.ts';

const AT = 'ares/n64/vulkan/parallel-rdp';
const units = (folder: string, names: string): string[] => names.split(' ').map((n) => `${AT}/${folder}/${n}.cpp`);
export const DRAWING_UNITS = [
  ...units('parallel-rdp', 'command_ring rdp_device rdp_dump_write rdp_renderer video_interface'),
  ...units('util', 'aligned_alloc arena_allocator environment logging thread_id thread_name timeline_trace_file timer'),
  ...units('vulkan', 'buffer buffer_pool command_buffer command_pool context cookie descriptor_set device event_manager fence fence_manager image indirect_layout memory_allocator'
    + ' pipeline_event query_pool render_pass sampler semaphore semaphore_manager shader texture/texture_format'),
  `${AT}/volk/volk.c`,
];
export const DRAWING_HEADERS = ['parallel-rdp', 'volk', 'vulkan', 'vulkan-headers/include', 'util'].map((d) => `${AT}/${d}`);

// That chip and its picture's output, for the driver test/<name>-ares-oracle.cpp.
export const aresDrawing = (name: string, revision: string): AresConsole => ({
  name,
  revision,
  folders: ['ares/n64'],
  units: DRAWING_UNITS,
  include: DRAWING_HEADERS,
  apart: false,
  resource: '',
});
export const RDP = aresDrawing('rdp', ARES_REVISION);

// What ares gives for each unit; null where this host has no Vulkan driver that can run it.
export function aresGives(exe: string): BigUint64Array[] | null {
  const dir = join(aresFolder(RDP), 'runs');
  mkdirSync(dir, { recursive: true });
  const all = UNITS.map((_, k) => cases(k));
  const words: bigint[] = [BigInt(all.flat().length)];
  for (const c of all.flat()) words.push(BigInt(c.fill), BigInt(c.words.length), ...c.words);
  const file = join(dir, 'cases');
  writeFileSync(file, new Uint8Array(BigUint64Array.from(words).buffer));
  const { status, stdout } = spawnSync(exe, [file], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
  if (status === 3) return null;
  assert.equal(status, 0);
  const out = new BigUint64Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length));
  let at = 0;
  const got = all.map((list) => out.slice(at, at += list.length * RESULT));
  assert.equal(at, out.length);
  return got;
}
