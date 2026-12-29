// The Android phone (machines/android) against Android 4.4.4 itself: programs of UGM's own (checks/android-programs) draw, measure letters
// and call Android's library, and print for each case its name and a hash of all that it gave. results.txt has what they print on
// Android, where test/android-original.ts ran them. The phone runs the same programs in the same form, Android's own (cases.dex).
// The unit of the result is one case.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { zip } from '../web/zip.ts';
import { served, upstreams } from './android-library.ts';
import { javaDesign, printedBy } from './java-programs.ts';

export const PHONE = ['fourier/fourier', 'vorbis/vorbis', 'mp3/mp3', 'png/png', 'jpeg/jpeg', 'midi-module/midi-module', 'android/android', 'android/draw', 'android/sound'];
export const FOLDER = 'checks/android-programs';
export const PROGRAMS = ['Drawings', 'Letters', 'Library'];
export const DEX = 'cases.dex';

// A program that the phone starts by the method `main` of a class, as Android's own tools do.
export const startable = (dex: Uint8Array, name: string): Uint8Array =>
  zip([{ name: 'META-INF/MANIFEST.MF', bytes: new TextEncoder().encode(`Main-Class: ${name}\n`) }, { name: 'classes.dex', bytes: dex }]);

// The class library that the site serves for the phone.
export async function classLibrary(env: Pick<CheckEnv, 'fetch' | 'text' | 'list'>): Promise<Uint8Array> {
  return served(env, await Promise.all((await upstreams(env)).map(({ url }) => env.fetch(url))));
}

// By the name of a case, its hash. A name has no two cases.
export function hashes(printed: string): Map<string, string> {
  return new Map([...printed.matchAll(/^((?:[a-z]+) .*) ([0-9a-f]{1,8})$/gm)].map(([, name, hash]) => [name, hash]));
}

export const androidRecorded: Check = {
  id: 'android-recorded',
  machine: 'android',
  async run(env: CheckEnv): Promise<CheckResult> {
    const dex = Uint8Array.from(atob(await env.text(`${FOLDER}/${DEX}.txt`)), (c) => c.charCodeAt(0));
    const design = await javaDesign(env, 'android', PHONE);
    const made = await classLibrary(env);
    const got = new Map<string, string>();
    for (const name of PROGRAMS) {
      const set = { archive: startable(dex, name), library: made, lengths: (at: string, n: bigint): ['reg', string, bigint] => ['reg', at, n] };
      for (const [k, v] of hashes(printedBy(design, set, 400_000) ?? '')) got.set(k, v);
    }
    const items: ItemResult[] = [...hashes(await env.text(`${FOLDER}/results.txt`))].map(([id, hash]) => {
      const same = got.get(id) === hash;
      return { id, passed: same ? 1 : 0, total: 1, failures: same ? [] : [got.has(id) ? 'it gave something else' : 'the program did not get there'] };
    });
    return { check: this.id, unit: 'case', items };
  },
};
