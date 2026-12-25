// The 052001 (machines/k052001, root k052001_bench) against MAME's (src/devices/cpu/m6809/konami.cpp, BSD-3-Clause) at MAME_REVISION. The corpus is UGM's own
// and is made as that of checks/m6809-mame.ts is, with the same runner: a case is an instruction with registers, condition codes and, now and then, changes of
// the interrupt lines, in a memory whose other bytes are instructions too, and is followed by pushes of every register. Both processors run CYCLES cycles from
// it, and every cycle's address, direction and byte is compared, and after the last what SETLINE has written. The unit of the result is the opcode; the
// postbyte, with a load, a store or LEAX; and `reset`. Each has the SHA-256 of the bytes of its cases as MAME gives them, driven by test/m6809-oracle.cpp;
// test/k052001.test.ts compiles MAME's at that revision (fetched at test time, never stored here) and requires that it gives exactly these hashes. The check
// runs the cases on the WebAssembly tier.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { wasm } from '../src/wasm.ts';
import { Runner, digest, joined, sequence, type Case } from './m6809-mame.ts';

export const FILES = ['machines/k052001/bench.ugm', 'machines/k052001/k052001.ugm'];
const CASES = 64; // of each unit

const hex = (v: number): string => v.toString(16).toUpperCase().padStart(2, '0');
const BYTES = Array.from({ length: 256 }, (_, k) => k);
export const UNITS: readonly string[] = [...BYTES.map(hex), ...BYTES.map((b) => `postbyte ${hex(b)}`), 'reset'];

const PUSH_ALL = [0x0c, 0xff];
const COPIES = [0xb6, 0xcf, 0xd0]; // as often as U says

export function memory(): Uint8Array {
  const next = sequence(0x52001);
  return Uint8Array.from({ length: 0x10000 }, () => next(256));
}

const EDGES = [0, 1, 0x7f, 0x80, 0xff, 0x7fff, 0x8000, 0xffff];

export function cases(unit: string): Case[] {
  const k = UNITS.indexOf(unit);
  const next = sequence(k * 0x9e3779b1 + 1);
  const word = (): number => (next(4) === 0 ? EDGES[next(8)] : next(0x10000));
  return Array.from({ length: CASES }, (): Case => {
    const opcode = k < 256 ? [k] : k < 512 ? [[0x12, 0x58, 0x08][next(3)], k - 256] : [0xae];
    const [d, x, y, s] = [word(), word(), word(), word()];
    const u = COPIES.includes(opcode[0]) && next(4) ? next(5) : word();
    // How often the shifts from B8 on shift: a byte, or A.
    const times = opcode[0] >= 0xb8 && opcode[0] <= 0xc1;
    const code = [...opcode, times && next(4) ? 1 + next(18) : next(256), next(256), ...(next(2) ? [next(256)] : [])];
    for (let n = 0; n < 4; n++) code.push(...PUSH_ALL);
    const lines = Array.from({ length: next(3) === 0 ? 1 + next(3) : 0 }, (): [number, number] => [next(24), next(8)]);
    lines.sort((l, r) => l[0] - r[0]);
    return {
      a: times && next(4) ? 1 + next(18) : d >> 8, b: d & 0xff, x, y, u, s, pc: next(0x10000), dp: next(0x100), cc: next(0x100), armed: next(4) ? 1 : 0,
      reset: unit === 'reset' ? 1 : 0, code, lines: lines.filter(([c], j) => lines.findIndex(([o]) => o === c) === j),
    };
  });
}

// What MAME gives for each unit of UNITS: the SHA-256 of its cases' cycles, its first 8 bytes in hexadecimal digits.
export const MAME_SAW: readonly string[] = [
  '0a05695e94758d8d', '06eff8bc79f36d85', '3c13ec6f959d542f', 'bc3d84b9eff8167f', '247f75ab15f94ff5', '1cf1883dec7a4afd',
  'f090afa865a7995b', '2202938f98f51034', '42359c43e282cc95', '103185f2eb31000b', '4c612cf361d72706', 'b770d0575a87dfbd',
  '918b107acb34f535', '55bb2c7259c384bd', 'b625e94f102df10c', '8543f8c6d13fcb6a', 'c2171102afebecc5', 'cd66edf71fb217e2',
  'a0538b3b0aa6e9f4', 'a81f1d617b69a5e1', 'bd0a61be05942d21', 'd292ed1fe96a1f86', 'e494870b88e58354', 'dd49b27323b0c65c',
  'df9dd739021cb305', '02f7a7a7803f3174', '4e9d2a2a17190c9e', '16c05d87ea0514b8', '5844bf1299fe27a1', 'f6ef19fc6fc87d43',
  '96a92788b06c67a5', '4033cc0e7cbd533d', 'e17f83fdf59faf8d', '2a67362b073d399a', '58aa052def47557c', '4b0c38c51f6d808c',
  'fba5ff1d838f3932', 'a7ace303736a32e0', '286f060ec685a3ac', '8c00b043223364bf', '8c78a1b4abad5d52', '6c1a0e2edbd74c73',
  '9229d183ffa9fa34', '2cbd7ec5b5dd345b', '1a8b6a50936dbf5b', 'e7810be0181fd667', 'd0648eb720caa490', 'efcd419b50cfa8b1',
  '7134ab5bd2267d20', '33dd44fa8880046b', '05f9f7b8307bf826', 'dbbe630b67a4c448', 'c41e6addf82b8069', '46a775f50eee9c96',
  'a142bcd1f7ee7589', '86ae75cbec72df96', '6ab05e6fc77d93fa', '670e9b353aa97618', '51f0fdcd9f808993', '8c083199617cbe08',
  '17462a6294565e8e', '0b5e73576d043146', 'fa986d210e67d42d', 'b90642f350191126', 'a1ee556ce362bb9e', '877968838716c450',
  'd2de478908f63432', 'e1d08e0ea2ec61ba', '8b882c33bc446e21', '49b147bdfe0c0021', 'a603d6416c624084', '0c66b369eaa63438',
  '9a641d7fa9ab8427', '8776362ba81b47c3', 'b3b22ef11fdcc624', '22cfc0ffb42c4719', '2476ce4da6b9a575', '465c947c97b914f6',
  'ebc02f63a9b1bf5b', 'b44572ddbaa0a2eb', '5458760768a660f2', 'd7442bec2fc8fb1a', '8c23dc40be33cb29', 'da8557c19bf37215',
  'bf554adc34bb7cd1', '92108c518db97232', '745c09cc0e3bd9e7', '825b5bc4c89ca055', 'd50ff21f07349328', 'ad6be6ee9cda8122',
  '2702394ae685b7e2', '45462de15217d68e', '1b841e69aa86ee72', '2475b8c4dcc7406d', '40103f9da642886b', '87e4d9548c5c767b',
  'bc088b553bc33029', '50cadd1a4e7fc1f9', '51be45df3bd69ec0', '04aaac12987dad29', 'db2231e542a621ec', 'a33bf9fa19ef8467',
  '02ecf7e988a28c42', 'f7c6a3299696d9c3', 'c4a014ee54634054', 'aa2d22fbe0e98ac0', '7941efacdd4c3674', 'ab911571d6320061',
  '82b6046237fe5f3b', 'e34fd59f78b86771', '7badb9dfdc14e298', 'b1de4d37e7f1de60', '6a6a3030e0456a22', '5708a92d8391f3ed',
  '5b3aaafe3f44cb19', '83e0e8a2957654fe', '0e119585c2b45bc6', 'bbf8f8c073f7f419', '46d942864392eb54', 'bd75aa8507b48844',
  '4b2354cacb14bf7b', '802f5b442df3a54e', 'ca7fe9e3f6b53aeb', '7f8d650f3085991f', 'f9356a7dd3474f71', '73508d3eff9403da',
  'cbb4e58654e25c57', 'f96175a75988b70b', '6d9839d1da5da951', 'a9db20c4c835388b', '38946dcc7f868ae2', '0c2d419909852f88',
  '97eb9676d8ddfdf6', '9a79d89690add11c', 'ebe195040f35f7c3', '6a039da5252b5d73', '51424de7c3c35381', '4aebe5a9aae94eff',
  '1de19623c13fc94c', 'ccf1a8311af25f0f', '1e6ceac76a5b185a', '2d486f5d549e154e', 'c6696eb737afe7d6', '581ce8dd63219399',
  '1779462d90c2ffbb', '9efe16324a698dd1', 'f3894c90f08eb69b', '05bd989813c0764b', 'b7bff2e8b0191dc5', '4f7e369dab87b995',
  '7e1ed25a1199c422', 'cecb029e18c9b472', 'd8eac2e9dbe905f5', '37f93054e41fef1d', 'a06495ca1f614b98', 'd156c829d14038f4',
  'b20e3d4a0c818589', 'a44a4676ec59372a', '5d51ad8b22ab48f7', '27682096fa4959a7', '4f3ebc9de361e028', '0e37a1e73729e665',
  'e9614ad8f785d15e', '1d5bd60576bd23e9', 'd790728688872f8f', '8896d2ed630d583c', 'e57c684c53123a82', 'b230898711526afa',
  'e6dd57527d321310', 'cef6ddceb989c515', 'b44a1ec99bfc8915', '446f11c147619a6f', 'c62dd7babf05dcc8', 'f883acf3a9c89bb4',
  '4b69df74ca1abc3c', '6bede293ab1aede4', '017701ffd1a762c1', '26819254358419de', '7a9df5a493b7f19a', '4b4e199bf62e15dc',
  '4c77d13cf5ad5009', '0b8eeeef4217cf80', '23f9a31b2aac36d1', 'a090246879e3e2d4', '56b0237e63c6e242', '5a588de0b6f0666d',
  '7e837784bfca098f', 'a5b3c9a2f2298e51', 'd85a5ff681e8f5ba', '9e4dfc3d8632ee01', 'fec441f0b5bab3a0', '70f61cf77d6207ac',
  'caf8e1ddcad317d2', '24c2e4a5eeecec9a', '2e4405108b55ea85', '917009050c345045', 'b84283f64eda8a74', '1c6be6e8035b0e9d',
  'ed28f114355571ab', 'd94241e141a2a13c', '9b1d8ae9c66d66ef', 'd60eb3b3a081bf35', '977d917f7e9e78df', 'f4ae9bea89d9a599',
  '74806842724eb529', '249a77c4a8dad518', 'c52de8df5b98d157', '1d6b8807f6908ae3', 'e0f6f079d59eda8a', '9abc4ce68ab9eaac',
  '0560cf0b56a6a7f4', '4914ae84049e162d', '43b106680253923b', 'af9fed857562ed5d', '9a6eab06cb15aad8', 'e3f0f78eda3c2f0c',
  '4d4486eec2e82af9', 'c1b236e1787909a7', '2d4d5eec3f2d4d96', '53197648a00e9077', 'bf613e8551634170', 'f90baefaf464cc0c',
  '67388c2abb45cc82', 'b19925305af7aef5', '235a9fd34ea0d3f6', '8b179cc6216ccb93', 'b231c446cce423bf', '9ba75bbd87db9103',
  'cc0ef9e4bce5256b', 'ce4ec3df57216795', '3f91f8d240e9b100', '01d625672d969e02', '92d407c54fa4b255', 'b467ffdcd584f2df',
  'db1fc34773af933a', '533f4a3030b0c419', '19b4986a76af721a', '6c8939ece9710533', '831a86e49fba2e55', '2553b5079911c55c',
  'd9ca10e8ab290f08', '37b6b8e1d8f56b4e', '89b70e2308fa6dbf', '0c0e1110f7aeb3c5', '3968bd0037781eb4', 'ec673845619a8cac',
  '46380bef4dd60c59', 'd51c2916f3192b89', '7aec9b9102351030', '9f4e4e823ac1bdd0', 'fa764d5769190e02', '4eec4e5febd7bf64',
  'fe145d610fb7945c', '7f7f6f0bd02c7510', '9cc2c4a0be9f1eb2', '6fa3c7a656e29ccd', '8e22efceace34867', '75b009a363b5e39d',
  '33eadf25e3ee68c6', '01c4244a647bd8f0', 'ae9034df7bb0132c', '2f5e11121050617e', '0426acb48e649b37', 'c76f9892625c661a',
  '5b9098a330a1b6fc', '29207a1474fbcf46', 'ab7b2aa977b2cb66', 'bf80fb64dfe440c8', '5f9f4b361ee319ac', 'd86fe254877caae5',
  '2a1b196e6dcf891b', '39b02a8bb6734e37', '8bc539ebd11bff95', '4cd3f26da172d0cf', '6b19a8b7e423bea3', '3333d8f09a4b8afb',
  'adec863bf95298d6', '82b88c87388f2b84', '95c6fddd5c001611', 'bb61208588481cb5', '6b039af5f6faee5b', '1552bf5c1b94ce9c',
  '903c0920634a6003', 'deb30c2c5792fe56', 'f06bf4d0ed30b62a', 'fe5f7b722993bd8c', 'c1bb35194b41ad1b', '6c9c56740da97a9c',
  '5eb0bdb5e5413635', 'f8e32fc399b2eed5', '051ac839ee982728', 'e27a7ad2c96b5918', 'a3821b181298e6ff', '8d36272855ef87a0',
  'e706958e9c88be41', '6eb35411bd4c50c1', '90ace822651b5cb0', 'd08a9c1bd91cb2d5', 'd487a04a4e2ffab2', '56369055804e31da',
  '0bb780a33903bbed', '47532780bad2b2e8', 'a9131b762db064b2', '0d87cd1c0ba2c6fb', 'f6c3afb0b03d154c', '56f6a62c11f4cf70',
  '7950bb591db29d6d', '5c53063b9083e550', '5e05eb03d3e0deeb', '67c765a130b98e4b', '059fd9b8bc0c5e4e', 'ce3da3180cf190e7',
  'd3ec5a7cb05fd8be', 'c1427c1c698dd500', '1bff07b7fea53ce2', '72f81a003560ed53', 'c9354b4108ac8419', '90b07ced20d7bd63',
  'd25e28b45024c4b8', 'cfb19f29c2b74078', '1871c62712986fa0', '5efd012afdf3eca0', '6a50e55b06fa7929', 'fde0a13d819acd14',
  '4a3c9f578bc2414a', '8093ecf4ddb37968', '4f04a0c0f9b7eb37', '894491d7a50fd423', '54130f030d9ad08e', '34f4b78481e517c0',
  'ac4f9f0240f242f8', '47d5026257492012', 'd6f73fafd77c7fc4', 'f209099fcd6ad323', '0fc01205edfd33a1', '52a261a977f366c8',
  '40a9385aa94b2def', '50ca698af296c7d0', 'd4c03430b4ae7504', '4251ef89c7346d6a', '2d04f7715ecc7d4b', '85209c856df4aa37',
  'b11d93b2defd6cbc', '24ab323591e84b7a', '2eff0e76a1f4e235', '423ad7496d3eb869', '777f7ad70ea90da8', '4484f92fdc86ffde',
  '1b61567f0e596b6b', '9e99239e49778119', '75cc50cd461d1fc7', '814f0b50496e7a6d', '1ff9ffc9063c945b', 'daa2b082b9252bf2',
  '8f1655c661be4b85', 'ff8d5a06195420b6', '5dc1786482cbc6be', '03a1e511eb1d382b', '4c850f4246eefd75', 'f506a020d4557469',
  '930ad35f3c5b40f7', '6c34d234f2464737', '9f845e6928d8bb78', '86ba1f45dfdf1f83', '66ea8437606ea737', '30cba89c764e46a8',
  'bf88525c19af11c2', '287cddaadf036da1', '3a599e330b0842f2', '498fb9782f1e3b27', '740f11ea4b92ddad', 'af417819823452b6',
  '1665936de62a65d2', '1d5a02b6c68b11ac', 'dc248fe4248e24f8', 'ed76394b6d47a92e', '7af39e2e05df44e2', '74e2042c447fc755',
  '0593afe7ec3434c4', 'f9b129419a8b45c1', '71dbf2433cf81da4', '010975752f20cc62', '5929f956cfd1e2e0', 'f05c7aebb2ec6497',
  '06983743aeade0a8', '500878ae96742aaf', 'b931dd03de1d9111', '67f852cb24c6f87c', '3001e94887b2dfba', '4b66ebdfedeacf3b',
  '0b447fcd3c0837d7', '562222533a54c4bc', '9d65b44e22a52f58', 'fbf911d4b6590986', '25bc780f8c3a029b', 'ffc96a276c5048d5',
  '2f516ad331f4aafb', 'b3ad2f4c320ecae5', '3802b8e5625577d4', 'e04404cd2355f54c', 'b4263b13391abb1d', '771e82d45b4e782a',
  'b045b2bce7a1c1bf', '33dfa97e21415046', '38d70960d6dd205b', '6e84f5e24b72781b', 'b40f059565dd0e52', 'c68a0bacdca488cb',
  '69ff1c5fb12b3a57', '2741749d011f89b2', 'b647075e4bd1f6a1', 'ee246e41691a6724', '8cc23f653db57641', '8223581878b88f13',
  '159ee19d6a9d62e6', '10dbb9130ae635dc', '17f96e685ed665f8', 'c213a6d454c5fdec', 'acd20883345e9f82', '4d93d17ad677d610',
  'a501308075bb8a9a', 'f89f6255164ac77e', 'bcecd2cf74cbc3c9', '8d785475c79a61d6', 'b5dd886f4631d855', '6fd5633a48582da5',
  '05bb9e94001a6f40', 'd4c25301892cbe57', '8c7a1a38e2a4f607', '4b82642b0355ea6f', '47ae987889baf814', 'db727c95cf300f4b',
  '469e0bab0193e979', '8cb5aea95d0eb0a2', '2d3f603e9bae644c', 'fbc3d6d02329803d', '7247dc0da29e9b31', 'ce6edb46303aaf95',
  'a40f61bc5e1c588e', 'b42da0f2d75d9624', '56d9923db70d4da3', '08a43a73bfc0c2e8', 'd47a5f4bc538641b', '32b7f61d8a7792f7',
  'a36779305ea59144', 'd227779613be23b1', 'b9bd228b987862e6', '509c8f52a32de8b8', 'c27df62a02df977b', '8e9030eca6eda231',
  'e2e7d3810e9b7e98', 'b2aece4ae4303aed', '74e8c1fc1fcb20ad', '1cf286dab600f85a', 'f138d23eef6b3e45', 'ef708187ffd9c581',
  'a9c120add0f7d98e', 'd34c57dc6daba852', 'ea7b581244e6a54e', 'fbf0650c9342b729', 'a517a5d3ee23d7c1', '28aecf643bb2ce91',
  'ae4aaeb67e31f55d', '37b79583a2aba0f6', '461fb06829e12473', 'c9cae71954302f16', '9e7fb05dbe9d3f0e', '3a691d80aa1c0735',
  'ec4dfb9ad3174e84', 'dcedc9bfd0be381f', '4f680f6161dbfb70', 'f2a5031784fbcde5', 'f67235b527674cc3', 'c621d40be2ba5026',
  '6fd726576baef620', '459c1a7473c9920b', '0c681d6d899a3931', '43ae4f9267d15848', '3e1a25f2a802a9ad', 'e2c30f517b0e92ac',
  '1a6a0f5c8013ba5e', '5fb9d1a8822c500e', '080c8e595dfbfa73', '93d8002c8639b9d2', '6347e28ad5fd91c3', 'caf5bf348a4a8ac8',
  '57090b3e91cdc479', 'c2520aacb5e25447', '3cd8b1fdf2eb266a', '9360adb54447a806', '532d21c271cbc2a2', 'a6a79c03f79f3c20',
  '383b30c9965d3fb2', '650c200960f0aaec', 'c886601b815ef20d', 'b1fe2223dbb7af47', '671e166fcee44748', '5d40979e9c95ed66',
  'daa4689c75074527', '76cc45024729f6fa', 'f4e76ed1ca8b7bd3', '02415525fe3bf454', '637fe1a1160105cf', '4a51ea12c4c9a46d',
  '8a108f5f4f38a7e1', '696863bb81b29fa0', 'defd8507c5c759e5', '24119b484ce5e6dc', 'd165c074b3e4e457', 'dc3b093f07a068d1',
  'f21a09cfbadd77f1', '3e80d9ecb6310c63', 'c2d5027b234c7616',
];

export const runner = async (env: CheckEnv): Promise<Runner> => {
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  return new Runner(wasm(elaborate(sources, 'k052001_bench')), memory(), 'cpu.lines');
};

export const k052001Mame: Check = {
  id: 'k052001-mame',
  machine: 'k052001',
  async run(env: CheckEnv): Promise<CheckResult> {
    const on = await runner(env);
    const items = UNITS.map((unit, k): ItemResult => {
      const ok = digest(joined(cases(unit).map((c) => on.run(c)))) === MAME_SAW[k];
      return { id: unit, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['its cycles differ from those of MAME\'s'] };
    });
    return { check: 'k052001-mame', unit: 'opcode or postbyte', items };
  },
};
