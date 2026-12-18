// Whether two machines use one component, by the SHA-256 of its source: the source file that gives the component to
// each machine's description, found from the directories of machines/ as src/sources.ts finds every description's
// sources, and the SHA-256 of that file's text. A machine whose claims rest on another machine's run of some evidence
// over a component (one exerciser of a processor, say) proves with this that the evidence ran on that very source.

import { parse } from '../src/syntax.ts';
import { sha256 } from '../src/sha256.ts';
import { sourcesFor } from '../src/sources.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

// The file among the sources of machines/<machine> that declares `component` at its top level, and the SHA-256 of its
// text; null when none does.
export async function componentSource(env: CheckEnv, machine: string, component: string): Promise<{ file: string; sha256: string } | null> {
  const dirs = [];
  for (const name of await env.list('machines')) {
    const files = (await env.list(`machines/${name}`).catch(() => [])).filter((f) => f.endsWith('.ugm'));
    dirs.push({ name, sources: await Promise.all(files.map(async (f) => ({ file: `machines/${name}/${f}`, text: await env.text(`machines/${name}/${f}`) }))) });
  }
  for (const s of sourcesFor(dirs, machine)) {
    if (parse(s.text, s.file).some((d) => d.k === 'component' && d.name === component)) {
      return { file: s.file, sha256: sha256(new TextEncoder().encode(s.text)) };
    }
  }
  return null;
}

// The item "<component> of machines/<reference>": it passes when the description of machines/<machine> takes
// `component` from a source whose SHA-256 is that of the source the description of machines/<reference> takes it from.
export async function sameComponent(env: CheckEnv, machine: string, reference: string, component: string): Promise<ItemResult> {
  const id = `${component} of machines/${reference}`;
  const mine = await componentSource(env, machine, component);
  const theirs = await componentSource(env, reference, component);
  if (!mine || !theirs) return { id, passed: 0, total: 1, failures: [`${!mine ? machine : reference} declares no component ${component}`] };
  if (mine.sha256 !== theirs.sha256) return { id, passed: 0, total: 1, failures: [`${mine.file} has SHA-256 ${mine.sha256}; ${reference} takes ${component} from ${theirs.file}, of SHA-256 ${theirs.sha256}`] };
  return { id, passed: 1, total: 1, failures: [] };
}

// A check whose one item is sameComponent(machine, reference, component): that machines/<machine> runs the evidence of
// machines/<reference>'s claims about `component`, because it takes `component` from that very source.
export function sharedComponentCheck(id: string, machine: string, reference: string, component: string): Check {
  return {
    id, machine,
    async run(env: CheckEnv): Promise<CheckResult> {
      return { check: id, unit: 'component', items: [await sameComponent(env, machine, reference, component)] };
    },
  };
}
