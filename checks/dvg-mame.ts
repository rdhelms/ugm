// Atari's Digital Vector Generator (machines/dvg) against MAME's (src/devices/video/avgdvg.cpp, BSD-3-Clause), at revision MAME_REVISION, from which the description is derived. The corpus is UGM's own: the runs below, each with
// the SHA-256 of what MAME's code gives for it, driven by test/dvg-oracle.cpp, which says in which bytes: turn by turn the points of the lines, after how many cycles the generator halted, and all that it holds then.
// test/dvg.test.ts compiles MAME's file at that revision (fetched at test time, never stored here) and requires that it gives exactly these hashes. The unit of the result is one run.
//
// Twenty runs have STATES in the PROM and a program of random instructions, and eighty have a PROM and a memory of random bytes, so that the eight things that the generator can do come in any order.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { random } from './m68k-blanks.ts';

export const MAME_REVISION = 'mame0270';
export const FILES = ['machines/dvg/dvg.ugm'];

export type DvgRun = { name: string; prom: Uint8Array; memory: Uint8Array; turns: number };
type Random = (below: number) => number;

// A PROM of UGM's own, by which each instruction does what a program for the generator expects of it: which state follows a state, for each instruction, and none while the generator is halted.
export const STATES = Uint8Array.from({ length: 256 }, (_, at) => {
  const state = at & 15, op = 8 | ((at >> 4) & 7);
  if (at < 128) return 0;
  switch (state) {
    case 0: return 9; // to the program's start, for which `go` left the address 0
    case 13: return 12; // the first word is read, its high byte first
    case 12: return op <= 10 ? 15 : op === 11 ? 11 : op === 12 ? 8 : op === 15 ? 10 : 9;
    case 15: return 14; // and the second word
    case 14: return op === 10 ? 11 : 10;
    case 8: return 9;
    default: return 13;
  }
});

// A program of random lines and places from the word `at` on, with calls between them to eight others from the word `others` on, whose words are written as they stand in the memory: the low byte first. Its first 16 instructions
// are one word each, and the word 0 jumps to one of them.
export function program(r: Random, words: number, at = 0x400, others = 0xe00): Uint8Array {
  const out = new Uint8Array(0x2000);
  const put = (word: number, value: number): void => { out[2 * word] = value & 255; out[2 * word + 1] = value >> 8; };
  const pieces = Array.from({ length: 8 }, (_, k) => others + 32 * k);
  const fill = (from: number, to: number, calls: boolean): void => {
    let word = from;
    while (word < to - 2) {
      const what = r(12);
      if (what < 6) { put(word++, (r(10) << 12) | r(4096) & (r(3) ? 0xdff : 0xfff)); put(word++, r(65536) & (r(3) ? 0xfdff : 0xffff)); }
      else if (what < 8) { put(word++, 0xa000 | r(1024) | (r(6) ? 0 : r(4) << 10)); put(word++, (r(16) << 12) | r(1024)); }
      else if (what < 11 || !calls) put(word++, 0xf000 | r(4096));
      else put(word++, 0xc000 | pieces[r(pieces.length)]);
    }
    while (word < to) put(word++, calls ? 0xb000 : 0xd000);
  };
  for (const piece of pieces) fill(piece, piece + 2 + r(30), false);
  put(0, 0xe000 | (at + r(16)));
  fill(at, at + words, true);
  for (let k = at; k < at + 16; k++) put(k, 0xf000 | r(4096));
  return out;
}

export const RUNS: DvgRun[] = Array.from({ length: 100 }, (_, k) => {
  const r = random(500 + k);
  const bytes = (count: number): Uint8Array => Uint8Array.from({ length: count }, () => r(256));
  return k < 20 ? { name: `a program ${k + 1}`, prom: STATES, memory: program(r, 40 + r(400)), turns: 40 }
    : { name: `random states ${k - 19}`, prom: Uint8Array.from(bytes(256), (b) => (r(8) ? b | 8 : b)), memory: bytes(0x2000), turns: 15 };
});

// The SHA-256 of MAME's bytes for each run, in the order of RUNS.
export const MAME_GAVE: string[] = [
  'ee8cd75f687ba1fa1105309823740cff52744530f6cf7fbc7fd9c7c477e915d4',
  'c822d9de1e98b42dfbfbb27bee126fe749cc4a66ef9ad7af9d4503f2645d7405',
  '6c35e7922c7ebf8d9e0623258026f88f7b97aa6b221c332be08fc578accb1bf2',
  'dceb7ace45f02ca156fa8894fdfcf5db6ee6e815c8b3e6bd5185e673fe597319',
  '3a0a19bef87cec316ee3364672c36f355457ba997e2d1983dd6cea1d6b7b73eb',
  '43b7cbf2719876f83e7ea4e136534d4ce1895f48af8d96235f4d8de78488b667',
  '05d15981689264c37bba8f99e97241b5ad858510685273276d8715cce67634ff',
  '102bcebc24838b3a09fbbe9c1458560b0cb333441a1c9896d5a54639d761a30e',
  '82a09579f6183b1c433ad3ca9f220a929b0f88df87aa1b9de988582a59f07ec2',
  '81018b9c547dc16df2985024cbc4ce906f53e44ef3c560a6c3dfb89a1cf9c835',
  'e7c0b29b6c368c95263ba50674581f0af159c7dd8094017bfe90e98e9d934e7d',
  '13699dd127440b00b73c8ae16bc16df592c069952e8df38796f0a2d0ec0855bb',
  'aea01260bab7d0521e44cf336c03018f7ad82cc873964606238a3003e5e68588',
  '3fb254b3da109f39312351f876159a6605bc09ea158754e932ca81b51bb07674',
  '6e2317ee0256c41617afc275f239b00dc1969335769f2037b0350896e924c36f',
  '4c3c05153dbec5c315bfd76e4c2ca76e1e798def286fd86b35b84e6d096b053a',
  '00ff2e2aeb67d5652606cb7dddc0148d07f67dff388b9b525b144d9c412ed194',
  '4e69b17b28cbb23292a2d71ee660269788545df70254a243837db6ad289da9df',
  '0d4b21514ad9c7e6aa54d69115eddf637905b1a1a1f8e59af75d929ae1c9342d',
  '9ec08141b534d28dfa1cb43f6f3ebceeed13d7d73d0e2d9974c8fad0303c6515',
  '87cee15454d520866a7a6adc2ee7c30e5d78abd0b20c07e442d81cc553998936',
  '3c1aaa503e2d978465bb65c46dbab45aaa9621840f9626c5bc8218c8e632694c',
  'fb9f716b0635440418bafc91b7c04015498e8c48b7b48ccd0f790cdbbb1ba1ac',
  '3d08c8d86d274acc1b8d93aef90ffecf17ac0e44ea40050c0da9c1e5c8e72db3',
  'd14d710849fcd985674ee33c846ca7ae6fbba742cdd8790edc41600ee63ffe36',
  '632a98d65e8e18d63c52b0d1526c5c180a6340c06576259f8d4b42d6f5d6cf07',
  'abf193de14a24c00d52c3e05827a591771f9a1452599c02ac2dc18abed692d37',
  '470bfedd17a8430df08b768f36a561f5a1a9fd02a3cce13f5ec872d458dbc624',
  '2eb74a7dd69e1935f4848635b2a23d9277c4e5b04d2559902b82ef83b514e770',
  '2680a305aa6d27d5a54a0d6358ea9703c5c9b272f98ec993cc97827a37153847',
  '668db900e8a7ca4cf36557f9a27fd0962fee03c72843647b16b95000c97355ec',
  'a2a15309c9b75a7416bf8e8163f902709367615409297bbaff5b8c8d62ff7dc3',
  '4e7489659b2738d02ec8b43d67731d9a7f4738c98ec1edf1e730e47d7b697081',
  '20e97a63aad5cb81120792bdc244af4c5a0b6a418e3608e10a5a31243b531138',
  '6d2d489bc61e610ae63a7d6450a0ca424ce748bda70a168e85ec213532870a57',
  '06323387bbcc9a30d1553cfb579a97ca9fbb33c704fd13e5654ebdcf56c4857b',
  'f054c77bb134eb95ba10c1ef46fc708ed586f1588a4d0ceff8aee750e3410d45',
  '699a718e7fb2328d0366fc3168d6d8d3bfee8c550dccaec15865caafdf53531d',
  'a5ca245f22707ac523cf24e14ed20b817efebfb420caa43258d2cf171e54aa59',
  'ae18282d672e1617ca3bd1a07c9ecb8f5e8f355fa4cea53f50093920c4b3b6c6',
  'f8bea43c9c7b0401393340aa4cf65726f0b95f78cc2fba25d8481f636449f74e',
  'f6e0016bcf634a179e0fc130045cd8a3967599c348fae84ce72f303cce0857ad',
  'be787c4cc5cd4410b525a10008e2192f695e62e75609d024ed4cded03a04af41',
  '724eb7b4b9c3f8477023de839bab91c87db563455d51912dcc19d686423e7ee6',
  '349c0f80ffad8ab2c29e87809479beb6a31cece7f2405ecfdbc4cf357fabb59d',
  'dc8a49365e1a46e89d8752ed8919dbabb067a2fb75732d82e8369172aa47e988',
  '6d615aa59984eb4b6bae5c0899abb5a6df5ec52aa62aa9a200d58c7ada17d81d',
  'dc337cddf250a2c885ac9ec35011dcf9f2ebeb0fff62e526830ee10a0b469575',
  'dd471b150a82fa3dadd1001f13c284bf5a7c54fa4606563b2bb3849f96530240',
  '9937617e9ed334dd07330a036c87446be1ab8afa20879baed5e43142da0a5e5d',
  '057a67ef58c456683db9646f5a2b18f88e554b13c9c331d6b2f74f0aa617a28f',
  'bae14df44267bf662045bd4f2d5f90ced4b583a80318bd38e570b4fc024cc632',
  '0b4dda6ffe7e34bd3bac1794325318c69c0cc5fbdaa12e36337710cabd7515f9',
  '03dccff034c7649cd4365394865485d6dc78e333eb967663f53a10dcd389cd4d',
  '009f6a74c6787f47508f7d6f031918fdcfafa25dde6422ae5551833262297201',
  '115f402009ca2785f7d3551d8e4f82fbbf062e0fa7f4d6b0dece152afd83dc0c',
  '7f49514be3ad34bce265a107e7054b983552b59d3c1c7855e3c78641e76f3f8d',
  '3047bd03937fbaa9edf775f3865a07777e749f2a4d819908db35ec68a2370e97',
  '52369cca9555e02c1fdefa5f05afe0ef26f913a8bbeb9e5e0c30b6d060ef8e7a',
  'ad7bf44dc2cea2e9b37be443f751ee1d9d8dabc0e13d6020d8b2894338459047',
  'c93a082a924f565d6efe022d5f18d40390cdf06d3bef7183bb7236b93e41eefb',
  '57977c37e81b5d6f4f2a67900c777e0fe9468980459204777e16102df2458695',
  '271607fdc5cf2e0ebc57d443b138059c7a54534f3dd222135affca3e2a476800',
  '2caa1cb0520faab471f375a2c1a6e0bfaed10839fc3be02057234b5a13d0b1c8',
  'd4c97d259eeb6b2d44ddb35db21371b777ffc851bdf8fc3112cc4577e561b165',
  'f9ece31fb72e6f5a641a030986ebf83a0dcf10a1e013559e30676fd942c393bf',
  '8f60ce58c45a7912750f9c7d1dab19c38e5dd490b3ab46e4cfcd3e6c8d3b222b',
  '6ce3d51270aee3c52844bde7fb6620f15badb3a457a7cf545e9a12ed9641015e',
  '74371437214f176f68f307c05cd1d952a70063386a7763552cc61e3f4cde9344',
  'bcb00516d4b7b804f4a52156a183895f955ad918439eab74988b0b51dc51717b',
  'f71a83f725ff3d98ca9597864309ecbb1b5f7d5613ca7fe3e6db234436f430d6',
  '6be50f5bb5d3b839076f8fbc5fd026316afc30804c29b0e41c6945d74dd647fe',
  '6924459dc14b7de79a814165e8c6ba1a721cbc1130848612b863299e1998300e',
  'd07e1dfd927717466cda1fa152995ef9b720dc2dec755165f56f9c692f973559',
  'ea1a8d0eaad6d35331a9ff0609d6f3633e5decea16c1aebfe191aa0b54d6e5a4',
  'fd2860d5b0ff61b4a05152b8a4a093185bbee2f53525d90f89017ba12331d661',
  '5d7afcf548fdaf6682d8e31b3101084ffb043f8b295e3ad75bcbd1d9b2990be5',
  'a85829ed8b08eed972a46a576f60cf6300ee09326c818a0a5f4198382cc91cb9',
  '58a2afa74185749428098013390c0ee02c475499405fa6a59f62985461fd1308',
  '769c63cfd03b3be5a76e432bb785ef3be25d4d72c28ae4701033eae07870755b',
  'a2f51340000d0f42f5bc960c123a3a164f4a59c44a86743adb9df5d774e837d6',
  'c042c1a8acde21cd21ce003bd1a91e0875b405778b7385c02ee715ca35b2e4cb',
  '74a01c3982ece58c6e874d901b21ed0cf11a4a621074ec2fd29fe62251d4e02a',
  '4170e52c4295230a30e3bc577998659a0d922f42ae9112953fb4b3b8977bbd7f',
  '26e881f251646b9552452a791aabed663ac95211b891360508ccf82c699e21bb',
  '6e3bca2ee78239a00ece6a8a4cddb6e3ca6c60642b88e1da5339c4fcbc9f1f52',
  '086db6a921209ad0747c9dd448d87d76477d7e8ff21b7688a547413ae4520664',
  '1c71309789a23e5042e36d4f2f14daee56f05d7bb8e08c3d2bed7d787495265c',
  '49ad4f089f662504fc26749750ff349e0a9bcfcb46be8cacafdc9016cd2e8f92',
  'b4f1de668109fd568bfbf68245098d5fb045fbb2c6874f30eb9c59c21f7568e8',
  'eba0411f8b6e8c8a18960d84912124f297a52c4851a9b3922f888334bd825baf',
  '5827908c5a8c6a187eb6cfe5df8287bae6c7691dac9794ba7430f8b481c806a2',
  '9b5a4b672a242ccf51d257fcc94718586aef285af357020a0f32d950d877eea8',
  'b347dd2edc9c564feb7d0dd36ee5237b99b4f4b2b3516abd8392287ab32485d1',
  '9c35942a07a9bb224b785c52724897c1973129489e804cca2f4b7b2fc5b74b2e',
  '7ceab853ea921b88e51a92d7bf3c36c0de659577a8df8a54afca04ca6ddfea0a',
  '76550e8ad9e6a036886ccc8ef5bec59be032a25937fcce3316d262a24ae4b53b',
  '83de122ea3a323accb4fbded785d99847d003330d9e14ee4eb0334d3f2afe4d7',
  '6af581a268b73f13f256973ed69c5e76fb7af0ded8c043807750801172182558',
  '5ed33e9dd590b4a04a8beacbfa8631eaf3a2d4677eb22db5e8b6c863215cd7b9',
];

const HOLDS = ['pc', 'sp', 'dvx', 'dvy', 'state', 'scale', 'intensity', 'op', 'x', 'y'];

// What the description gives for a run, in the bytes that test/dvg-oracle.cpp writes.
export function gives(s: Session, run: DvgRun): Uint8Array {
  const m = s.machine;
  run.prom.forEach((v, i) => m.setMemValue(m.memSlot('prom'), i, BigInt(v)));
  const out: number[] = [];
  const give = (v: number): void => { out.push(v & 0xff, v >> 8); };
  const slots = Object.fromEntries(['address', 'halted', 'moves', 'lit', 'across', 'up', 'bright'].map((name) => [name, m.signalSlot(name)]));
  const of = (name: string): number => m.signalNumber(slots[name]);
  s.setInput('power', 1n);
  s.run(1);
  s.setInput('power', 0n);
  for (let turn = 0; turn < run.turns; turn++) {
    m.settle();
    const was = of('halted');
    s.setInput('go', was ? 1n : 0n);
    let ticks = 0, halted = 0xffff;
    while (ticks < 1250 || Number(m.reg('drawing'))) {
      m.settle();
      s.setInput('din', BigInt(run.memory[of('address')]));
      m.settle();
      if (of('halted') && halted === 0xffff && !(was && ticks === 0)) halted = ticks;
      if (of('moves')) { give(of('across')); give(of('up')); give(0); }
      if (of('lit')) { give(of('across')); give(of('up')); give(of('bright')); }
      s.run(1);
      s.setInput('go', 0n);
      ticks++;
    }
    give(0xffff);
    give(ticks);
    give(halted);
    for (const name of HOLDS) give(Number(m.reg(name)));
    for (let i = 0; i < 4; i++) give(Number(m.memValue(m.memSlot('stack'), i)));
  }
  return Uint8Array.from(out);
}

export const dvgMame: Check = {
  id: 'dvg-mame',
  machine: 'dvg',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'dvg');
    const items = RUNS.map((run, k): ItemResult => {
      const ok = sha256(gives(new Session(design, wasm), run)) === MAME_GAVE[k];
      return { id: run.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the bytes differ from MAME\'s'] };
    });
    return { check: 'dvg-mame', unit: 'run', items };
  },
};
