// Replays a recording (src/host.ts, Recording) on this computer: it finds the recording's description by the SHA-256 of
// its sources among the descriptions that it is given and those of machines/, runs it from its power-on state through the host boundary,
// making each input and each load of the recording at its tick, and says whether it ends in the state the recording
// ended in. Each load takes the bytes of the given file whose SHA-256 the recording names; the files are the person's
// own, and nothing here keeps or sends them.
// A description is given as the page opens one that is not in machines/: a game's archive (.zip), as the page exports a
// work, whose .ugm files are the sources in the archive's order (and whose other files can be loaded too); or .ugm
// files, the sources in the order given, each named by its file's name.
// Usage: node web/replay.ts <recording.json> [file ...] [--tier reference|compiled|closure|wasm]
// It exits with 0 when the replay ends in the recording's end state, and with 1 when it does not or cannot run.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { descriptionOf, elaborate, eventsOf, interpreter, replay, sha256, type Recording, type Source, type Tier } from '../src/index.ts';
import { sourcesFor } from '../src/sources.ts';
import { unzip } from './zip.ts';
import { compiled } from '../src/compile.ts';
import { closures } from '../src/closure.ts';
import { prepareWasm, wasm } from '../src/wasm.ts';

const root = fileURLToPath(new URL('..', import.meta.url));

// The sources of each directory of machines/, as the site's build gives them to the page (web/build.ts).
export function repositorySources(): Source[][] {
  const dir = join(root, 'machines');
  const directories = readdirSync(dir)
    .filter((d) => statSync(join(dir, d)).isDirectory())
    .sort()
    .map((d) => ({
      name: d,
      sources: readdirSync(join(dir, d))
        .filter((f) => f.endsWith('.ugm'))
        .sort()
        .map((f) => ({ file: `machines/${d}/${f}`, text: readFileSync(join(dir, d, f), 'utf8') })),
    }))
    .filter((d) => d.sources.length > 0);
  return directories.map((d) => sourcesFor(directories, d.name));
}

// The descriptions and the files that the command line gives, from each file's path and bytes, in the order given.
export async function given(paths: { path: string; bytes: Uint8Array }[]): Promise<{ descriptions: Source[][]; files: Uint8Array[] }> {
  const descriptions: Source[][] = [];
  const files: Uint8Array[] = [];
  const loose: Source[] = [];
  const text = (bytes: Uint8Array) => new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  for (const p of paths) {
    if (p.path.endsWith('.ugm')) {
      loose.push({ file: basename(p.path), text: text(p.bytes) });
    } else if (p.path.endsWith('.zip')) {
      const archive = await unzip(p.bytes);
      const sources = archive.files.filter((f) => f.name.endsWith('.ugm')).map((f) => ({ file: f.name, text: text(f.bytes) }));
      if (sources.length > 0) descriptions.push(sources);
      files.push(...archive.files.map((f) => f.bytes));
    } else {
      files.push(p.bytes);
    }
  }
  if (loose.length > 0) descriptions.push(loose);
  return { descriptions, files };
}

export type Replayed = { tick: number; hash: string; same: boolean };

// Replays `r` from its description's power-on state with the given files, on `tier`.
export async function replayRecording(r: Recording, files: Uint8Array[], tier: 'reference' | 'compiled' | 'closure' | 'wasm' = 'reference', candidates: Source[][] = repositorySources()): Promise<Replayed> {
  if (!r.description) throw new Error("the recording does not name its description");
  const sources = candidates.find((s) => descriptionOf(s, r.description.root).sources === r.description.sources);
  if (!sources) throw new Error(`no description given or in machines/ has the sources whose SHA-256 is ${r.description.sources}`);
  const design = elaborate(sources, r.description.root);
  const byHash = new Map(files.map((f) => [sha256(f), f]));
  const events = eventsOf(r, (sha) => byHash.get(sha) ?? null);
  const tiers: Record<string, Tier> = { reference: interpreter, compiled, closure: closures, wasm };
  if (tier === 'wasm') await prepareWasm(design);
  const powerOn = replay(design, [], 0, tiers[tier]).hash();
  if (r.start.hash !== powerOn) throw new Error(`the recording starts from a state other than the power-on state of ${r.description.root}`);
  const s = replay(design, events, r.end.tick - r.start.tick, tiers[tier]);
  const hash = s.hash();
  return { tick: r.start.tick + s.tick, hash, same: hash === r.end.hash };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--tier');
  const tier = at >= 0 ? args.splice(at, 2)[1] : 'reference';
  const [recordingFile, ...fileNames] = args;
  try {
    if (!recordingFile) throw new Error('usage: node web/replay.ts <recording.json> [file ...] [--tier reference|compiled|closure|wasm]');
    if (!['reference', 'compiled', 'closure', 'wasm'].includes(tier)) throw new Error(`no tier named "${tier}"`);
    const r = JSON.parse(readFileSync(recordingFile, 'utf8')) as Recording;
    const g = await given(fileNames.map((f) => ({ path: f, bytes: new Uint8Array(readFileSync(f)) })));
    const out = await replayRecording(r, g.files, tier as 'reference', [...g.descriptions, ...repositorySources()]);
    console.log(out.same ? `the replay ends at tick ${out.tick} in the recording's end state, ${out.hash}` : `the replay ends at tick ${out.tick} in ${out.hash}, not in the recording's end state, ${r.end.hash}`);
    process.exitCode = out.same ? 0 : 1;
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
