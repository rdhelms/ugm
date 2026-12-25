// Checks of the modules that the WebAssembly tier makes for a tally of a machine's tests (src/tally.ts): a machine that
// goes on in one, from where it is, runs as it would have run without. That a module made for any tally at all computes
// what the reference interpreter does is checked on the generated descriptions (checks/tiers.ts).

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate, Session, type InputEvent } from '../src/index.ts';
import { describe, lockstep } from '../src/lockstep.ts';
import { together } from '../src/tally.ts';
import { tallyOf, wasm, WasmMachine, wasmProgram, wasmProgramFor, wasmSupport, wasmWithPaths } from '../src/wasm.ts';
import { CONSOLES } from './consoles.ts';
import { inline, machineDesign } from './load.ts';
import { randomDescription } from './random.ts';

const compiled = (bytes: Uint8Array): WebAssembly.Module => new WebAssembly.Module(bytes as BufferSource);

test('a tally tells how often each test was made and how often it found 0', () => {
  const d = inline(`
component c {
  reg n: u8;
  reg fours: u8;
  tick {
    n = n + 1;
    if n[1:0] == 3 { fours = fours + 1; }
  }
}`, 'c');
  const m = wasm(d) as WasmMachine;
  const t = tallyOf(d, m.held(), 100);
  assert.ok([...t.made].some((made, i) => made === 100 && t.zero[i] === 75), 'the if is made in each of 100 ticks, and is 0 in 75');
  assert.equal(m.reg('n'), 0n, 'the machine that the tally was made from has not run');
  const more = together(t, t);
  assert.deepEqual([...more.made], [...t.made].map((x) => 1.5 * x));
});

test('a machine that runs the steps of a program goes on in a module made for its tally as the reference interpreter does, with the paths it has made', () => {
  let kept = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const g = randomDescription(seed, false, false, true);
    const d = elaborate([{ file: 'random.ugm', text: g.text }], g.root);
    if (wasmSupport(d) !== null) continue;
    // The machine changes its module before its fifth call of run, and again before its ninth.
    const changing = () => {
      const m = wasmWithPaths(2)(d);
      const run = m.run.bind(m);
      let calls = 0;
      m.run = (...args) => {
        calls++;
        if (calls === 5 || calls === 9) {
          const paths = m.pathsMade;
          m.adopt(compiled(wasmProgramFor(d, tallyOf(d, m.held(), 20)).bytes));
          assert.equal(m.pathsMade, paths);
          if (paths > 0) kept++;
        }
        return run(...args);
      };
      return m;
    };
    const r = lockstep(d, changing, g.log as readonly InputEvent[], g.ticks);
    assert.equal(r, null, r === null ? '' : `seed ${seed}: ${describe(r)}\n${g.text}`);
  }
  assert.ok(kept >= 50, `${kept} changes of a machine that had made paths`);
});

for (const c of CONSOLES.filter((x) => ['nes', 'cgb', 'genesis', 'pc_engine', 'lynx'].includes(x.root))) {
  test(`${c.root} goes on in a module made for its tally as it does without, and the module has the branch hints`, () => {
    const d = machineDesign(c.root, c.dir);
    const [same, changing] = [0, 1].map(() => {
      const s = new Session(d, wasm);
      s.load(c.storage ?? 'cartridge', c.program());
      s.run(2 * c.frame + 1000);
      return s;
    });
    const m = changing.machine as WasmMachine;
    const mark = m.mark();
    same.machine.mark!();
    const p = wasmProgramFor(d, tallyOf(d, m.held(), c.frame));
    assert.equal(p.layout.bytes, wasmProgram(d).layout.bytes);
    assert.ok(Buffer.from(p.bytes).includes('metadata.code.branch_hint'));
    m.adopt(compiled(p.bytes));
    assert.equal(changing.hash(), same.hash());
    const [a, b] = [same, changing].map((s) => {
      const out = s.run(2 * c.frame);
      return { ticks: out.ticks, frames: out.frames.map((f) => [f.tick, Buffer.from(f.rgba).toString('base64')]), audio: out.audio.map((x) => x.channels.map((y) => [...y])), hash: s.hash() };
    });
    assert.deepEqual(b, a);
    d.mems.forEach((x, i) => assert.deepEqual(m.writtenSince(i, mark), same.machine.writtenSince!(i, mark), x.path));
  });
}
