// Takes the files that a machine's setups pin out of what their publishers publish, for the checks that need them.

import type { CheckEnv } from '../src/evidence.ts';
import { readFile } from '../web/fat.ts';
import { optionRom, type Setups, type Step } from '../web/setup.ts';
import { ungzipped } from '../web/zip.ts';
import { tarFile, unzip } from './formats.ts';

// The bytes of an upstream file, taken out by a pinned file's steps (web/setup.ts, Step).
export async function takeFile(env: CheckEnv, setups: Setups, from: string, steps: readonly Step[]): Promise<Uint8Array> {
  let bytes = await env.fetch(setups.upstream[from].url);
  for (const st of steps) {
    let next: Uint8Array | null | undefined;
    if ('zip' in st) next = (await unzip(bytes)).get(st.zip);
    else if ('gzip' in st) next = (await ungzipped({ name: 'file', bytes })).bytes as Uint8Array;
    else if ('tar' in st) next = tarFile(bytes, st.tar);
    else if ('append' in st) next = Uint8Array.from([...bytes, ...(await takeFile(env, setups, st.append, st.steps ?? []))]);
    else if ('fat' in st) next = readFile(bytes, st.fat);
    else if ('range' in st) next = bytes.length >= st.range[0] + st.range[1] ? bytes.slice(st.range[0], st.range[0] + st.range[1]) : null;
    else if ('option_rom' in st) next = optionRom(bytes, st.option_rom);
    else throw new Error(`no check takes a file by the step ${JSON.stringify(st)}`);
    if (!next) throw new Error(`${setups.upstream[from].url}: no file for the step ${JSON.stringify(st)}`);
    bytes = next;
  }
  return bytes;
}
