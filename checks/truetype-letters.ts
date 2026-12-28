// Letters of the Liberation fonts (https://github.com/liberationfonts, OFL-1.1, fetched when the check runs), on machines/truetype and on
// FreeType 2.13.2: how large each letter's picture is, where it stands, how far the next one is, how much of each dot is covered, how much
// nearer some pairs stand to each other, and how high the font's lines are. RESULTS has the first 64 bits of the SHA-256 of what FreeType
// says of a font at a size; test/truetype.test.ts builds FreeType and requires exactly these. The unit of the result is one font at one
// size, with its programs (hinted) or without (plain).

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { elaborate } from '../src/index.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { untar } from './lua.ts';
import { unitsOfRun } from './singlestep.ts';
import { RESULTS } from './truetype-results.ts';

const FONTS_AT = 'https://src.fedoraproject.org/repo/pkgs/liberation-fonts/liberation-fonts-ttf-2.1.5.tar.gz/sha512/b9f178fae43c9214ba6de36c6da613fcf59bd98084058afaaa9151d00f2406942bc360430be0a8f35ea6b5529146eef371c7cf75bdd7910403d449254f943fed/liberation-fonts-ttf-2.1.5.tar.gz';
const FONTS_SHA256 = '7191c669bf38899f73a2094ed00f7b800553364f90e2637010a69c0e268f25d0';
export const fontFiles = async (env: Pick<CheckEnv, 'fetch'>): Promise<Map<string, Uint8Array>> => untar(await env.fetch(FONTS_AT), FONTS_SHA256);

const FONTS = ['Mono', 'Sans', 'Serif'].flatMap((f) => ['Regular', 'Bold', 'Italic', 'BoldItalic'].map((s) => `Liberation${f}-${s}`));
export const SIZES = [8, 11, 12, 13, 16, 21, 24, 37, 72];
export const WAYS = ['hinted', 'plain'] as const;
export const UNITS = FONTS.flatMap((f) => WAYS.flatMap((w) => SIZES.map((s) => `${f} ${s} ${w}`)));
// The characters: those of Latin-1 and Latin Extended-A, one that no font has, and pairs of letters.
export const CHARACTERS = [...Array(95).keys()].map((i) => i + 32).concat([...Array(224).keys()].map((i) => i + 160), 0xE123);
export const PAIRS = [...Array(20).keys()].flatMap((i) => [...Array(29).keys()].map((j) => [65 + i * 3, 65 + j * 2]));
export const resultOf = (lines: string[]): string => sha256(new TextEncoder().encode(lines.join('\n'))).slice(0, 16);

export const truetypeLetters: Check = {
  id: 'truetype-letters',
  machine: 'truetype',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const files = await fontFiles(env);
    const text = await Promise.all(['truetype', 'hinting'].map(async (f) => ({ file: `machines/truetype/${f}.ugm`, text: await env.text(`machines/truetype/${f}.ugm`) })));
    const m = wasm(elaborate(text, 'truetype(FROM = 1048576, TO = 65536)'));
    const [source, target] = [m.memSlot('source'), m.memSlot('target')];
    const answer = (name: string): number => Number(BigInt.asIntN(32, m.reg(name)));
    const ask = (task: number): void => { m.setReg('task', BigInt(task)); m.run(1, [], () => false); };
    m.setReg('limit', 65536n);
    const items: ItemResult[] = [];
    let there = '';
    for (const unit of unitsOfRun(UNITS, units)) {
      const [font, size, way] = unit.split(' ');
      if (font !== there) {
        // Another font at the same place: what was read of the one before is forgotten.
        m.writeMemory(source, Uint32Array.from(files.get(`${font}.ttf`)!));
        m.setReg('is_read', 0n);
        there = font;
      }
      m.setReg('plain', way === 'plain' ? 1n : 0n);
      m.setReg('size', BigInt(size));
      ask(1);
      const lines = [['widest', 'rise', 'fall', 'line'].map(answer).join(' ')];
      for (const c of CHARACTERS) {
        m.setReg('code', BigInt(c));
        ask(2);
        const [w, h] = [answer('wide'), answer('high')];
        let dots = '';
        for (let y = 1; y <= h; y++) for (let x = 1; x <= w; x++) dots += Number(m.memValue(target, y * (w + 2) + x) >> 24n).toString(16).padStart(2, '0');
        lines.push([c, answer('known'), answer('advance'), ...(dots ? [answer('left'), answer('top'), w, h, dots] : [])].join(' '));
      }
      for (const [a, b] of PAIRS) {
        m.setReg('code', BigInt(a));
        m.setReg('code2', BigInt(b));
        ask(3);
        lines.push([a, b, answer('advance')].join(' '));
      }
      const passed = resultOf(lines) === RESULTS[unit];
      items.push({ id: unit, passed: passed ? 1 : 0, total: 1, failures: passed ? [] : ['its letters are not all as FreeType gives them'] });
    }
    return { check: this.id, unit: 'font at a size', items };
  },
};
