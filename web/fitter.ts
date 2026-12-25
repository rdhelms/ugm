// The worker that fits a machine's WebAssembly module to what the machine does (src/tally.ts), while the machine runs on
// in the runner (runner.ts): it runs a copy of the machine in a module that counts its tests, makes the module again from
// the counts, and runs the copy in it until the browser has compiled it at its fastest, which a browser does for every
// worker that has the module. It answers one message, and the runner then ends it.

import { elaborate, type Design, type Source } from '../src/index.ts';
import { together, type Tally } from '../src/tally.ts';
import { tallyOf, WasmMachine, wasmProgramFor, type Held, type Layout } from '../src/wasm.ts';

// `module`: the one that the machine runs; `older`: the tally that it was made for, if any. `ticks`: how many to count.
export type ToFitter = { sources: Source[]; root: string; module: WebAssembly.Module; held: Held; ticks: number; older: Tally | null };
// null: the module made is no faster in this browser than the one that the machine runs.
export type FromFitter = { module: WebAssembly.Module; tally: Tally } | null;

const LOOK_MS = 200; // how long a copy runs between two looks at its speed
const LOOKS_MOST = 20;
const LOOKS_SAME = 3; // after so many looks without FASTER, the browser is taken to be done with the module
const FASTER = 1.03;

const scope = self as unknown as { postMessage(message: FromFitter): void; onmessage: ((e: MessageEvent<ToFitter>) => void) | null };

// (An error in the handler of a message that waits for nothing reaches the runner; that of one that waits does not.)
scope.onmessage = (e) => void fit(e.data).catch((err) => reportError(err));

async function fit({ sources, root, module, held, ticks, older }: ToFitter): Promise<void> {
  const design = elaborate(sources, root);
  const counted = tallyOf(design, held, ticks);
  const tally = older ? together(older, counted) : counted;
  const { bytes, layout } = wasmProgramFor(design, tally);
  const made = await WebAssembly.compile(bytes as BufferSource);
  const before = speedOf(design, module, layout, held);
  scope.postMessage(speedOf(design, made, layout, held) > before ? { module: made, tally } : null);
}

// The ticks in a millisecond that a copy of the machine runs in a module, once the browser has compiled it at its fastest.
function speedOf(design: Design, module: WebAssembly.Module, layout: Layout, held: Held): number {
  const m = new WasmMachine(design, module, layout);
  m.hold(held);
  let slice = 256;
  let best = 0;
  for (let looks = 0, same = 0; looks < LOOKS_MOST && same < LOOKS_SAME; looks++) {
    const start = performance.now();
    let ran = 0;
    let now = start;
    while (now - start < LOOK_MS) {
      m.run(slice, [], () => false);
      ran += slice;
      const t = performance.now();
      if (t - now < 5) slice *= 2;
      now = t;
    }
    const speed = ran / (now - start);
    same = speed > best * FASTER ? 0 : same + 1;
    best = Math.max(best, speed);
  }
  return best;
}
