// Checks of the PowerVR2 (machines/powervr2) that the evidence check checks/powervr2-refsw.ts rests on and does not itself
// make: the reference renderer of Reicast, whose sources at the check's revision are fetched at test time and never stored in this
// repository, gives for each of the check's scenes exactly the picture whose SHA-256 begins as the check records.
//
// CHANGES lists where its sources are changed first: what it leaves out, by its own notes or by a fault that shows in the sources.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFile as execFileCallback, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { sha256 } from '../src/index.ts';
import { REFSW_REVISION, SAW, SCENE_NAMES, digest, sceneOf, written } from '../checks/powervr2-refsw.ts';
import { root } from './load.ts';
import { sourcesAt } from './repository.ts';

const execFile = promisify(execFileCallback);
const DIR = join(root, '.cache', 'refsw', REFSW_REVISION);
const DRIVER = join(root, 'test', 'powervr2-oracle.cpp');

type Change = [file: string, why: string, from: string | RegExp, to: string];
const FULL = '16-bit colours, but for those of textures in rows, fill the lowest bits of each part with its highest';
const CHANGES: Change[] = [
  ['refsw_lists.cpp', 'the finished tile goes to the driver with all bits of its colours, not to the video memory as 565', /\/\/ Copy to vram[\s\S]*?delete\[\] copy;\s*\}/, 'tile_done(rect.left, rect.top, backend->GetColorOutputBuffer());'],
  ['refsw_lists.cpp', 'the word of a triangle has no bits that nothing has set', 'ISP_BACKGND_T_type rv;', 'ISP_BACKGND_T_type rv = {};'],
  ['refsw_lists.cpp', 'no PNG file is written', /#if defined\(REFSW_OFFLINE\)\s*char sname[\s\S]*?#elif HOST_OS == OS_WINDOWS/, '#if HOST_OS == OS_WINDOWS'],
  ['refsw_lists.cpp', 'no PNG file is written', '#include <png.h>', 'void tile_done(int left, int top, const u8* colours);'],
  ['refsw_tile.cpp', 'the buffers begin with zeros', 'bool Init() {', 'bool Init() { memset(render_buffer, 0, sizeof render_buffer);'],
  ['refsw_tile.cpp', "the fourth edge's start is taken from the tile's corner as the others are", 'DY41 * (X4 + area->left) - DX41 * (Y4 + area->top)', 'DY41 * (X4 - area->left) - DX41 * (Y4 - area->top)'],
  ['refsw_tile.cpp', 'the end of a volume leaves nothing of it behind for the next volume', 'stencil[i] |= (stencil[i] >>1);', 'stencil[i] = (stencil[i] | (stencil[i] >>1)) & 1;'],
  ['refsw_tile.cpp', 'the end of a volume leaves nothing of it behind for the next volume', 'stencil[i] &= (stencil[i] >>1);', 'stencil[i] = (stencil[i] & (stencil[i] >>1)) & 1;'],
  ['refsw_tile.h', 'a polygon of one colour has exactly that colour', 'float ddx, ddy;', 'float ddx, ddy; float fixed = -1;'],
  ['refsw_tile.h', 'a polygon of one colour has exactly that colour', 'return Ip(x, y) * W;', 'return fixed >= 0 ? fixed : Ip(x, y) * W;'],
  ['refsw_tile.h', 'a polygon of one colour has exactly that colour', 'v3.spc[i] * v1.z, v3.spc[i] * v2.z, v3.spc[i] * v3.z);', 'v3.spc[i] * v1.z, v3.spc[i] * v2.z, v3.spc[i] * v3.z);\n for (int i = 0; i < 4; i++) { Col[i].fixed = v3.col[i]; Ofs[i].fixed = v3.spc[i]; }'],
  ...[0, 1, 2, 3].flatMap((i): Change[] => (i === 3 ? ['Col'] : ['Col', 'Ofs']).map((of) =>
    ['refsw_pixel.cpp', 'a colour that leaves 0 to 255 between the dots stops there, and is a whole number before a volume darkens it', `${of}[${i}].Ip(x, y, W) * mult / 256`, `held(${of}[${i}].Ip(x, y, W)) * mult / 256`])),
  ['refsw_pixel.cpp', 'a colour that leaves 0 to 255 between the dots stops there, and is a whole number before a volume darkens it', 'Ofs[3].Ip(x, y, W)', 'held(Ofs[3].Ip(x, y, W))'],
  ['refsw_pixel.cpp', 'a colour that leaves 0 to 255 between the dots stops there, and is a whole number before a volume darkens it', 'union mem128i {', 'static float held(float v) { return v > 0 ? floorf(min(v, 255.0f)) : 0; }\nunion mem128i {'],
  ['refsw_tile.cpp', 'only a polygon that the program marks is darkened in a volume', 'auto Entry = GetFpuEntry(&rect, rm, t);', 'if (!t.shadow) rb[STENCIL_BUFFER_PIXEL_OFFSET] = 0;\nauto Entry = GetFpuEntry(&rect, rm, t);'],
  ['refsw_pixel.cpp', "a punched polygon's dot is seen only when its alpha passes, which its notes leave to do", '//if (AlphaTest_tsp(backend, x, y, pb, invW, tag))', 'if (backend->Passes(tag, x, y, invW, pb))'],
  ['refsw_tile.h', 'the same', 'int PixelsDrawn;', 'int PixelsDrawn;\nvirtual bool Passes(parameter_tag_t tag, float x, float y, float invW, u8* pb) = 0;'],
  ['refsw_tile.cpp', 'the same', 'const int stride_bytes', 'now = area;\nconst int stride_bytes'],
  ['refsw_tile.cpp', 'the same', 'void ClearFpuEntries() {', `taRECT* now;
    bool Passes(parameter_tag_t tag, float x, float y, float invW, u8* pb) {
      ISP_BACKGND_T_type t;
      t.full = tag;
      FpuEntry entry = GetFpuEntry(now, RM_PUNCHTHROUGH, t);
      u32* dot = (u32*)pb;
      u32 before[6];
      for (int i = 0; i < 6; i++) before[i] = dot[i * MAX_RENDER_PIXELS];
      dot[STENCIL_BUFFER_PIXEL_OFFSET] = 0;
      float half = HALF_OFFSET.tsp_pixel_half_offset ? 0.5f : 0;
      bool passes = entry.tsp(&entry, floorf(x) + half, floorf(y) + half, 1 / invW, pb);
      for (int i = 0; i < 6; i++) dot[i * MAX_RENDER_PIXELS] = before[i];
      return passes;
    }
    void ClearFpuEntries() {`],
  ['refsw_pixel.cpp', "the second use of the mist's table gives a dot the mist's alpha, as Sega's description has it", 'col.a = col_ram.a;', 'col.a = fog_alpha;'],
  ['TexConv.h', 'red and blue of a picture of brightness and two colours are not exchanged', 'return (R << 0) | (G << 8) | (B << 16) | 0xFF000000;', 'return (B << 0) | (G << 8) | (R << 16) | 0xFF000000;'],
  // KallistiOS's example 2ndmix enlarges letters so, and would show a row of the letters above them.
  ['refsw_pixel.cpp', "the half dot by which a texture's place is moved is for mixing its dots, and not for taking the one in which the place lies", 'HALF_OFFSET.texure_pixel_half_offset ? -127', 'HALF_OFFSET.texure_pixel_half_offset && pp_FilterMode != 0 ? -127'],
  // As MAME's description of the chip has it.
  ['TexConv.h', FULL, /prel\((\d),(\d),ARGB(1555|565|4444)_32/g, 'prel($1,$2,FULL$3'],
  ['TexCache.cpp', FULL, /ARGB(1555|565|4444)_32\(PAL/g, 'FULL$1(PAL'],
  ['TexConv.h', FULL, '// Unpack to 32-bit word', `static u32 repeated(u32 c, int n) { u32 v = 0; for (int i = 0; i < 32; i += 8) { u32 b = c >> i & 255; v |= (b | b >> n) << i; } return v; }
#define FULL1555(c) repeated(ARGB1555_32(c), 5)
#define FULL4444(c) repeated(ARGB4444_32(c), 4)
#define FULL565(c) ((repeated(ARGB565_32(c), 5) & 0xFFFF00FF) | (repeated(ARGB565_32(c), 6) & 0xFF00))`],
  ['TexCacheEntry.cpp', 'a texture in rows longer than its width has room for them', 'pb32.init(w, h);', 'pb32.init(stride, h);'],
  ['TexCacheEntry.cpp', 'a texture in rows longer than its width has room for them', 'memcpy(pData, tex_data, w * h * 4);', 'for (u32 y = 0; y < h; y++) memcpy((u32*)pData + y * w, tex_data + y * stride, w * 4);'],
];

// The renderer with the driver, built into .cache once for each revision, driver and set of changes; null when the host lacks a tool.
async function renderer(): Promise<string | null> {
  if (['git', 'c++'].some((tool) => spawnSync(tool, ['--version']).status !== 0)) return null;
  const exe = join(DIR, `oracle-${sha256(new TextEncoder().encode(readFileSync(DRIVER, 'utf8') + CHANGES.map(String).join() + String(renderer))).slice(0, 16)}`);
  if (existsSync(exe)) return exe;
  const src = sourcesAt('https://github.com/skmp/refsw-offline.git', REFSW_REVISION, ['src'], join(DIR, 'src'));
  const at = mkdtempSync(join(DIR, 'build-'));
  cpSync(join(src, 'src'), at, { recursive: true });
  for (const [file, why, from, to] of CHANGES) {
    const text = readFileSync(join(at, file), 'utf8').replaceAll('\r\n', '\n');
    if (typeof from === 'string') assert.equal(text.split(from).length, 2, `${file} has the place to change once: ${why}`);
    const changed = typeof from === 'string' ? text.split(from).join(to) : text.replace(from, to);
    assert.notEqual(changed, text, `${file} is changed: ${why}`);
    writeFileSync(join(at, file), changed);
  }
  const files = ['refsw_lists', 'refsw_tile', 'refsw_pixel', 'pvr_regs', 'pvr_mem', 'TexCache', 'TexCacheEntry'].map((f) => join(at, `${f}.cpp`));
  await execFile('c++', ['-std=c++20', '-O1', '-fno-strict-aliasing', '-ffp-contract=off', '-w', '-DTARGET_LINUX_x64', '-DREFSW_OFFLINE', '-DFEAT_HAS_SOFTREND', '-DFEAT_TA=0x60000002',
    `-I${at}`, '-o', join(at, 'oracle'), DRIVER, ...files], { maxBuffer: 1 << 26 });
  renameSync(join(at, 'oracle'), exe);
  rmSync(at, { recursive: true, force: true });
  return exe;
}

export async function pictureOf(exe: string, unit: number): Promise<Uint8Array> {
  const at = mkdtempSync(join(DIR, 'run-'));
  try {
    const scene = sceneOf(unit);
    const video = written(scene);
    writeFileSync(join(at, 'scene'), Buffer.concat([video, new Uint8Array(scene.registers.buffer)]));
    await execFile(exe, [join(at, 'scene'), join(at, 'picture')]);
    return new Uint8Array(readFileSync(join(at, 'picture')));
  } finally {
    rmSync(at, { recursive: true, force: true });
  }
}
export { renderer };

test("Reicast's reference renderer gives, for each scene of checks/powervr2-refsw.ts, the picture whose SHA-256 the check records", async (t) => {
  const exe = await renderer();
  if (!exe) return t.skip('this host has no git or C++ compiler');
  const units = SCENE_NAMES.map((_, unit) => unit);
  const saw: string[] = [];
  await Promise.all(Array.from({ length: availableParallelism() }, async () => {
    for (let unit = units.shift(); unit !== undefined; unit = units.shift()) saw[unit] = digest(await pictureOf(exe, unit));
  }));
  assert.deepEqual(saw, SAW);
});
