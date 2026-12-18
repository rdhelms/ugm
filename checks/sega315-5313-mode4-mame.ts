// The mode 4 of the Sega 315-5313 (machines/sega315-5313, its instance m4: machines/tms9918 with REVISION = 3, over the
// 315-5313's VRAM, registers and screen) against MAME's sega315_5313_mode4_device (src/devices/video/315_5124.cpp,
// BSD-3-Clause, at revision MAME_REVISION, made with the line timing of MAME's 315_5313.cpp), whose behaviour the
// description follows. The corpus is that of checks/sega315-5124-mame.ts (UGM's own), run through the 315-5313's ports
// for a Z80 (io_addr, io_rd, io_wr, io_din, io_dout) with its clock (psg_clock) 1 in every tick, from power-on, when
// register 1 bit 2 is 0 and the VDP is in mode 4. Each run has the SHA-256 of what MAME's code gives for it, driven by
// test/sega315-5124-oracle.cpp with the argument "5313": each byte read, and each picture as 192 lines of 256 pixels of
// 3 bytes (red, green, blue). test/sega315-5124.test.ts compiles MAME's file at that revision (fetched at test time,
// never stored here) and requires that it gives exactly these hashes. The check runs each run on the WebAssembly tier,
// the fastest tier on it as measured (the other tiers agree with it by the machine's tier agreement check,
// checks/tiers.ts). The unit of the result is one run.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult } from '../src/evidence.ts';
import { RUNS, seen } from './sega315-5124-mame.ts';
import { FILES } from './sega315-5313-mame.ts';

export { MAME_REVISION, RUNS } from './sega315-5124-mame.ts';

// The SHA-256 of MAME's bytes for each run, in the order of RUNS.
export const MAME_SEEN: string[] = [
  "054e1c2a1e8d151f003c66e16b3ee091daf9804903fff622943644dca00398a9",
  "a2267a162cb3855844328aefd67809f8123f5f0046c2f782f5a1606deb44ee15",
  "dd2d15a4098edd9cb7f02e9233526d9c799dce9188051f5ece35687fddebccb4",
  "91b35ef8bdd7022d68eb8a013fd9d8f93127f72a50cd97156e846c4154418578",
  "555b6a5c668a89369ed1742fca14fe026f845d6d5f36d3521fa1a54c3e3bf018",
  "9c4c81d75f38bd1a0cc30dee953216b397a9117f07298310188a10d5967749f0",
  "334892651aa119128f3f6d70c7a6947fdfe57bbfc9ada9022555528e393f7e88",
  "2e8870a8dda1f07fe07362c785196f0ab5e3cb3dc9ce4ce809ee2821fe080727",
  "a9e2022caa7b032a25678607609ae4ed7f3ce3da3b6da639399d5e2767db7f17",
  "2d5d89081a5a788e1105e4aae7dfb4f490f2de1d1ce6bf4db3352137d3ef6729"
];

export const sega315_5313Mode4Mame: Check = {
  id: 'sega315-5313-mode4-mame',
  machine: 'sega315-5313',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'sega315_5313');
    const items = RUNS.map(([name, commands], k) => {
      const s = new Session(design, wasm);
      s.setInput('psg_clock', 1n);
      const ok = sha256(seen(s, commands, { addr: 'io_addr', rd: 'io_rd', wr: 'io_wr', din: 'io_din', dout: 'io_dout', screen: 'screen' })) === MAME_SEEN[k];
      return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the bytes differ from MAME\'s'] };
    });
    return { check: 'sega315-5313-mode4-mame', unit: 'run', items };
  },
};
