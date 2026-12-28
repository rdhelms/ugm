// FreeType 2.13.2 (https://freetype.org, FreeType License), for the test that compares UGM's letters with its: its source is fetched at
// test time, never stored in this repository, and compiled by the host's C compiler with a program that tells what it gives.

import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHARACTERS, fontFiles, PAIRS, resultOf, SIZES, WAYS } from '../checks/truetype-letters.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const SOURCE = 'https://codeload.github.com/freetype/freetype/tar.gz/920c5502cc3ddda88f6c7d85ee834ac611bb11cc';
const SOURCE_SHA256 = 'da541ec0fc99514a8aea8ccc8ec4f955c19d17556e1888374fc564cb31e1c437';
const PARTS = ['base/ftsystem', 'base/ftinit', 'base/ftdebug', 'base/ftbase', 'base/ftglyph', 'base/ftbitmap', 'base/ftmm', 'gzip/ftgzip', 'truetype/truetype', 'sfnt/sfnt', 'smooth/smooth', 'psnames/psnames'];
const MODULES = ['tt_driver_class, FT_Driver_ClassRec', 'sfnt_module_class, FT_Module_Class', 'psnames_module_class, FT_Module_Class', 'ft_smooth_renderer_class, FT_Renderer_Class'];
const PROGRAM = String.raw`
#include <ft2build.h>
#include FT_FREETYPE_H
#include FT_GLYPH_H
#include <stdio.h>
#include <stdlib.h>
static const int characters[] = {${CHARACTERS.join(', ')}}, pairs[][2] = {${PAIRS.map((p) => `{${p.join(', ')}}`).join(', ')}};
int main(int n, char **arg) {
  FT_Library library; FT_Face face; int plain, size;
  if (FT_Init_FreeType(&library) || FT_New_Face(library, arg[1], 0, &face)) return 1;
  size = atoi(arg[2]); plain = atoi(arg[3]);
  FT_Set_Pixel_Sizes(face, size, size);
  FT_Size_Metrics m = face->size->metrics;
  printf("%d %d %d %d\n", (int)(m.max_advance >> 6), (int)(m.ascender >> 6), (int)(m.descender >> 6), (int)(m.height >> 6));
  for (unsigned i = 0; i < sizeof characters / sizeof *characters; i++) {
    FT_UInt letter = FT_Get_Char_Index(face, characters[i]); FT_Glyph glyph;
    if (FT_Load_Glyph(face, letter, plain ? FT_LOAD_NO_HINTING : FT_LOAD_TARGET_NORMAL) || FT_Get_Glyph(face->glyph, &glyph)) return 1;
    if (FT_Glyph_To_Bitmap(&glyph, FT_RENDER_MODE_NORMAL, 0, 1)) return 1;
    FT_BitmapGlyph b = (FT_BitmapGlyph)glyph;
    printf("%d %d %d", characters[i], letter != 0, (int)(glyph->advance.x >> 16));
    if (b->bitmap.rows && b->bitmap.width) printf(" %d %d %d %d ", b->left, b->top, b->bitmap.width, b->bitmap.rows);
    for (unsigned y = 0; y < b->bitmap.rows; y++) for (unsigned x = 0; x < b->bitmap.width; x++) printf("%02x", b->bitmap.buffer[y * b->bitmap.pitch + x]);
    puts("");
    FT_Done_Glyph(glyph);
  }
  for (unsigned i = 0; i < sizeof pairs / sizeof *pairs; i++) {
    FT_Vector v;
    FT_Get_Kerning(face, FT_Get_Char_Index(face, pairs[i][0]), FT_Get_Char_Index(face, pairs[i][1]), FT_KERNING_DEFAULT, &v);
    printf("%d %d %d\n", pairs[i][0], pairs[i][1], (int)(v.x >> 6));
  }
  return 0;
}
`;

// What FreeType gives for each unit of checks/truetype-letters.ts, or null when this host cannot build it.
export async function freetype(): Promise<Record<string, string> | null> {
  if (['cc', 'tar'].some((tool) => spawnSync(tool, ['--version']).status !== 0)) return null;
  const folder = join(root, '.cache', 'freetype', '2.13.2');
  const exe = join(folder, `letters-${createHash('sha256').update(PROGRAM).digest('hex').slice(0, 12)}`);
  if (!existsSync(exe)) {
    const archive = await nodeEnv.fetch(SOURCE);
    if (createHash('sha256').update(archive).digest('hex') !== SOURCE_SHA256) throw new Error('the archive is not the one that this test was made with');
    mkdirSync(folder, { recursive: true });
    execFileSync('tar', ['xz', '--strip-components=1'], { cwd: folder, input: archive });
    writeFileSync(join(folder, 'letters.c'), PROGRAM);
    writeFileSync(join(folder, 'letters-modules.h'), MODULES.map((m) => `FT_USE_MODULE( ${m.split(', ')[1]}, ${m.split(', ')[0]} )\n`).join(''));
    const partial = `${exe}.${process.pid}`;
    execFileSync('cc', ['-O1', '-w', '-DFT2_BUILD_LIBRARY', '-DFT_CONFIG_MODULES_H=<letters-modules.h>', '-I.', '-Iinclude', '-o', partial, 'letters.c', ...PARTS.map((p) => `src/${p}.c`)], { cwd: folder });
    renameSync(partial, exe);
  }
  const found: Record<string, string> = {};
  for (const [name, bytes] of await fontFiles(nodeEnv)) {
    if (!name.endsWith('.ttf')) continue;
    const file = join(folder, name);
    writeFileSync(file, bytes);
    for (const way of WAYS) for (const size of SIZES) {
      const said = execFileSync(exe, [file, String(size), way === 'plain' ? '1' : '0'], { encoding: 'latin1', maxBuffer: 1 << 28 });
      found[`${name.replace('.ttf', '')} ${size} ${way}`] = resultOf(said.trimEnd().split('\n').map((l) => l.trimEnd()));
    }
  }
  return found;
}
