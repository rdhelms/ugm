// Avery Lee's Acid800 1.2 and Acid5200 (2010-2022, MIT License; https://www.virtualdub.org/downloads/Acid800-1.2.7z),
// programs that test what a program can see of the Atari 8-bit computers' and the Atari 5200's hardware. Their readme
// (README.html) says that the tests "all pass on real hardware". Fetched at test time, each file pinned by SHA-256, from
// a repository that holds the published archive's files as they are (its PROVENANCE.md gives the archive's SHA-256).
//
// Each test runs alone, from power-on, on the WebAssembly tier (src/wasm.ts):
//   on a computer (machines/atari8bit)  its program file (Acid800/standalone, .xex), as the setup "A program" runs it,
//                                       from UGM's program disk (atari8bit-program-disk.ts), with AltirraOS as the
//                                       start-up ROM and, but on the 800, Altirra BASIC as the BASIC ROM
//   on the 5200 (machines/atari5200)    its cartridge (Acid5200/standalone, .rom), with Altirra's 5200 ROM as the
//                                       start-up ROM
// These ROMs are Avery Lee's too, not Atari's; they are fetched from the atari800 emulator's repository, and their
// notice permits copying and distribution in any medium. A test passes when the word that it writes on the screen after
// its name is "Pass".
//
// Left out:
//   cpu_65c816 (computers)    it tests a 65C816, and writes "Skipped" where the processor is a 6502
//   mmu_xlbanking (the 800)   it tests the XL computers' memory map, which the 800 does not have
//   gtia_vdelay (5200)        its cartridge writes to the GTIA at the computers' address, $D000, and not at the 5200's,
//                             $C000. Acid5200's own cartridge of all its tests leaves it out too

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { cArray } from '../web/setup.ts';
import { diskOf } from './atari8bit-program-disk.ts';
import { unitsOfRun } from './singlestep.ts';

const RELEASE = 'https://raw.githubusercontent.com/dbhq-uk/acid800/05971b0f002361d5704667d0d27b94129b4d986d/out/Release';
const ROMS_AT = 'https://raw.githubusercontent.com/atari800/atari800/ATARI800_5_2_0/src/roms';

const CHIPS = ['mos6502/mos6502.ugm', 'antic/antic.ugm', 'gtia/gtia.ugm', 'pokey/pokey.ugm', 'atari8bit/cartridge.ugm'];
export const COMPUTER_FILES = [...CHIPS, 'mos6520/mos6520.ugm', 'atari8bit/siodisk.ugm', 'atari8bit/atari8bit.ugm'].map((f) => `machines/${f}`);
export const CONSOLE_FILES = [...CHIPS, 'atari5200/atari5200.ugm'].map((f) => `machines/${f}`);

// The start-up ROMs and BASIC: the C source file that holds each as an array, and its SHA-256.
const ROMS = {
  altirraos_800: 'b790b75ac2d4afe1bdefd64451b17979fe86d0c8ded8da50939485b11e82b2fa',
  altirraos_xl: 'fab01ace29f9e809dff537cceda69c235b10f4de22e3ba75a7f13b83ba4fa5ff',
  altirra_basic: '896dc8f216d78497c182b4cb082a40d766b734580bf90018938ea67483725511',
  altirra_5200_os: '862bc80a63246c1467a43b892abaeef756081d78bf9ad1feeec6e37b525b0daf',
};

// The tests: each one's name, the SHA-256 of its program file and, when Acid5200 has it, that of its cartridge.
const TESTS: [string, string, string?][] = [
  ['antic_addresswrap', '18374382d66aa6a608057254f6ad00c7b32474f9db182c696e96135952ed6a9e', 'f5c405aec0ff1a6d6c0010d819fbaec9dc671de297e75027bfe05dd1330b6813'],
  ['antic_addrmirror', 'cab04637069a50c8ed890f1b05ab82783abac5a1d0e8d15bf9321c592df7f1b6', '2de3e9b0d9b6b8f35743d6675d233e55f14505ef23e1a521f999a60256e5f838'],
  ['antic_blockednmi', 'bbbedebbdef7d240b54313d1ce412a261ee5e20e284d9194ce3e404c60ac22ea', 'bddbebec0521b9cccabf745c8c29a88bec166f228bb1b02506a6ddb0c44a3652'],
  ['antic_charcontrol', '7c5e3c6d1230c0b1259433a476398ded193edd7d368f8a34033042e6fa20500b', '8b005521ec2e62ee00fe6ab25bd35e844e50bb57b1622356b820cd2e1203319c'],
  ['antic_default', 'd84577082dc185bdfb51e8ce6c3c4c6ac236829ad29b59a0a57d7c357477b064', '680ae26d2e333d30e507bed32f4afe65af03e281ea2134095d97fd54f276f011'],
  ['antic_dlistwrap', '3aaf3e2564ff68c0844407613d7a157ea908c8d40d291ce877f0c1df8dd3d731', '97dadaa633fb73f8b97b2627b0bf4b488acaeef85ea1ff66ee78919a883987e5'],
  ['antic_dlitiming', '58f2a1933f6935ede19fa3ebcc38b645ba4d099bcb254c2ae88313b029eae7cc', 'addba712b6eb9624cde4f5cd63b5eefd4c762a9bb350f1706d82f866f78d9a0e'],
  ['antic_dmapattern', '7d725c67470094dfd9de97151d2a0d5f165c4fa97b800413e75eba5ee282f806', '5df2bb1804abf7612b7352601763181a0b6e93925cc6b07a5154423a409ea2dc'],
  ['antic_hiresbug', '380e30264b28e5022997ad7c32f6bb7b1219a68351ae32a5eed52b6cc67f72f6', '1018d1f580a8847af5eb56e062b07f67f019723f12754180514fad3d26c5b3dc'],
  ['antic_hscrolbug', 'caadb21cb841b0a1fa843b8ae82e36a8777745891ac4ea2bfd309ef0a3d81753', '89843d5da8a3a24c37877c84412b6963e76271db46fbc521907abd8ae3c105b6'],
  ['antic_linebuffering', '8853225aee4f686b37b2c94cbb16f0b39e087897d414157e720528ecb82f5d82', '60f53143488b1329c935e3a2d35cb506ec7c560e1ece5d1ee05b6673418b3db9'],
  ['antic_nmist', '435f96791d4e4a233b429154a0701723ec44532cacbd1cc363b88fb2a0174f95', '85e856c51576dce80a4cb5cce4c1de89e7207364d4222f767bbe54f3d1b049c7'],
  ['antic_pfstarttiming', '0c2b78c7008d2c286bc1f65cc64017c2320e8b295bd2248b7c7a44b4c1967cc8', '139289f4864292d10701c2c41f1531ab9ceeb93eba5dd75130c03ec0df2fed4d'],
  ['antic_pfstoptiming', '2626671baa380ae04679c0d5cb779a480b25ad3aa64ff728ca5c8941aacac679', '89f3bf373aee45872e47a85cf8116e285008c925f64e3962f47ebf5eb2ddf69f'],
  ['antic_pmdma', '50e73d720378452f8034a3e48f95aed207125e8ecff5106094ebd5307bd77ec0', '181c7c226218386b8cc41bb1722a22915924f2a73c6d2a598680df6e0d4eb1d2'],
  ['antic_vcount', '567e61c97191651793f8729f7931c71c643152f09af79e0d6dc76f0ff3a1e329', '277138017fd71163900ab205ecc4e3624fb37dbd8f41bb3166030630d5690164'],
  ['antic_virtdma', 'a13fc357193683360c8c0c1fbd0eb2a016800549cd31070ca6a821b29e26354c', 'ef6df8a910d74858bfa80af52aab3e73b1d995ba12836d0f1ad3aaceaba0ced4'],
  ['antic_vscroldli', 'b90e5c4ff85e0039e2a94d0f8b934f33eb35652aba394f148a87cead23c208d9', 'a688889f8e4cab674b74fa3494fee7c1df2797fe2ace4a0cdc1e1b49fe9249f9'],
  ['antic_vscroll', 'b16aca83f914b429a8504c3282f55940308aeb4a747d430ba8a74123694a0a93', 'c2eb3c0d5fc10d7a625237059776f3118c6ae409f089ce98c47ec7a9e329628a'],
  ['antic_wsync', 'ef40b822126c72329345c5621dc2bc7c9a2837e41cf56b619a9207ab912df932', '79a80fe44d64c6f747bb6be0317df2687fa99f3685b1a9b489e17fdfa4f665b0'],
  ['cpu_65c816', '95a88917a1ae49cb9254b105d827a44e2551812beceb71ce03c52db7d741e591'],
  ['cpu_bugs', '6279dd1f5a74d7e92b6e74941831e442d1ab140ebb63b6afe41700e00979c5ec', '093334c8140c89dcde81829c39c6fe0ee49d1a48b376f1e7695ea1b658274ee9'],
  ['cpu_clisei', '875a091147eb886a640aeab37f4e807825b0a379495f15dfdb335d82ccd64e5f', '7475bec2c3eae624803f5dfc8341a6f1736a992762a0958a232f06543f9a6311'],
  ['cpu_decimal', 'a17e5288193c1ea8be1e4c8903eaa5b8c68ff452cae3db5d850c69f4b1dc26a2', '56271491b63cc210f7b7d6ee73e11dcac199f2889c3043b5ba83bf0d8676d421'],
  ['cpu_flags', '6938fc4378282f1c2684c7a8d25beb06dabeb5b92b00dea6d7af4035c4f9be1c', '6130c4cf28f09fb4c57111ec119270404ce9bc2ac810cbb7595c65d519ff6607'],
  ['cpu_illegal', '392fafc1604db0d1f738a4c9e5f76d86f93757e86cf329cafdaab25ef8bc6a55', '3f85e2722fc7a568d9742ccb765882d3f6026951c20352b491cd6068c50265a8'],
  ['cpu_illtiming', '453d4ad0bfaea73fdfd85b13e4a94a05c57fcaa313ebfd233bf80aa4e207a906'],
  ['cpu_insn', 'e22353f7117362065b70ad75c9f091ae2c71246c7f5d3859abf3d2d82fed3d87', '2be6065a48c976c10d9756cbfcc72be8ca334c473d067bb1c2f4e485a5af9c0a'],
  ['cpu_timing', '42db99d986c4b46f191e83748637e5c0fd665d4238a49247e37a241f2829cc3a', '9d9d647c4cdb025b21730716c9828f94bb41ca68a15c3d998dc8fc52c41e185e'],
  ['gtia_addrmirror', '268251153ce22a432e84c1ca8b95efab98fcee2c0267b10b80cb22f0e0106190', 'b2fd4942a502153a27446639349362d88bf76a1f07f1710e2cfa2c86e2954253'],
  ['gtia_collision', 'cf1c9d692c48298094807fd26ea6831adbf3abcb7b5486f553f9ec8ff16672e9', 'ddccc578c875557e007a009e085a09dd19ecf2a70b543066fe9f86ad83c35af6'],
  ['gtia_collision2', '1249620214e01570a608cc423bf2616c4b6bc249e38042033879205d86752185', 'b0e29db4c5e22e67a5e144c9fb5c6d11bc2e9490edfca023a21b3aba537c2e84'],
  ['gtia_consol', 'dcfaca206977ba89c34b9e1f9936fe405b007e6942a451f6331bca3e39523655', 'f98496d28f81cb5c7fe260b745d001d8db229802e25c554aec551901dbe1a045'],
  ['gtia_default', '4323246a144e01125b5add1390ffbc58d7d83fd70636505e65470c7a321274be', '9c709130fa5a47a655e5f08c8945a890bd2f01a98d6b3fcc747b4c7c2d4d7d70'],
  ['gtia_phantomdma', '9e20d36086398ecc03cd708c8dac9751db14b3f4036184893b986f96568751b2', '3a50adfeb76774c757d6f962424745aeb27780f6629b37d19fb29ea4de906899'],
  ['gtia_pmoverlap', 'bbe8c4c08034f0c625e1c357b302a3a289cb5fb9b9fd58442fa95ff86017f23e', 'a35e096dc526c6db2b73e7d54f67775ba9904a68ae99e6541a3cd4ee214d4e62'],
  ['gtia_pmresize', '1aa407b44177510b78167ab4c07fb2339b2f00f4b91ecd2e930e49109a0de0d6', '3f88b45d5bc92c3efade316937dda6072ef0025918eab75f09ab4d70ae12f6cc'],
  ['gtia_pmretrigger', 'a72e9a5e6c8471df5fc3716d0cb6cf5480f434e5e0a28ed944488276fbcc47a2', '6076e8f8637741af4ac6aadcf9e0acf08f8e8550ba9b11fa310d6fa1d16b0cb6'],
  ['gtia_psuedomodee', '36f0bb09b7b1946fe627cb6c963ecdef610f335e13f57f75ef682271ea8b30f1', 'fa82a0efefbac89ae8aa4281a9c1327e799e59e747c733436846f6ae03832096'],
  ['gtia_vdelay', 'c116dff4050b335bc66adef5e3dc982e0ff702c6a5097a9b74bd5a2f6eeaf7ba', '83d60d283b4791fe19219b9195baf910855f4295c916a87de30c3e9dfc07d00f'],
  ['mmu_xlbanking', 'a792159eee07aa2ed3c16db73b13207cfe17384303902dc4abcbb0522e7a45ca'],
  ['pia_basic', '01f21f8afc306af3bb3268dc214c7a39fe143f0368435df1a2da5d61fb930640'],
  ['pia_irq', 'd8ced59aac83296fc2fa6fddef63517d654402cd5e49f21bc4c04eb4e7fa7877'],
  ['pokey_addrmirror', '378f55e7b2db9f6150cca6fc00a21a9eb5b606b0279807885bce213fb469f679', '1c901aa7e06086d7c6d1c82170526078a2d5c7ee2604577f768d6f854767dac3'],
  ['pokey_asyncrecv', '1ffd73a922f7f24c03e793419b4096caac2ebd62f5db00214381ab99e704e3ba', 'ef2e04f5c31594019588b6258b0d0d204b660d3039c973576424e74eb6f7a4b9'],
  ['pokey_default', 'e935508338ca86cc5aeef43e452463c34a2c33b5fe8392e16b7e95d066c072a4', '04dcd8f8de9656571afea79a4e5a336c2bffc406d0d9ace5b6b0b3c0b9daa172'],
  ['pokey_inittiming', '28311db3707d72a18ceda795d15716f312c3044b8a19853afc544defac1738d6', 'bab07fa769b8b09510cd00684733a63ad244ec79397d2e1ab0c40af89b5b7880'],
  ['pokey_irqtiming', 'c25ec478aec17b1f01cf887f7f3874b8e1c3817c10d528519176c07cc4e9a992', '9111c519129eec41b783fa2202eaf21b8d946f86122d17aa40ccea40d9166559'],
  ['pokey_noise', '55bfdf2b11d902ebe58035621a8e90b1445b7cbb33e0071ba296eadba3284e5b', 'a12ddf25164a2275eb69de4ef976dc6acd682e99faf055cc75e479a86cb5b4bd'],
  ['pokey_serclock', 'a94e54706b54e277389cc6454b491b9c89a7dc591e98a0394577f32a861374f5'],
  ['pokey_serdirect', '5dc309692cbd8efe49fc50e54852444556fa79a5ef09da0a1506c0264182eb65'],
  ['pokey_seroc', '856c42150bf90ff6205e41d1ce637453d0c86fcf8dd7938c2ff5c18a2d7a1c04', '579416c3a4cb5003851d89bf922e0c3d8fa4d9f0165e5d85891073c5eb840016'],
  ['pokey_sertiming', 'ceab67da1059a72f6345de1449db1a755fec8f201f2d23f9560bcf405086c93c'],
  ['pokey_skstat', 'a636510adf70ca0346cf99a71b7344a3ca6e57a0e193780796859df8b3da6b3e'],
  ['pokey_timergranularity', '895465deff593816d63e4a97370fce05a2666b86c1554c2c9130bb2a4258e651', 'ae24b505719da0b12b95c39ee342d3a2718fabf11d52ae6894aa095fafb4377e'],
  ['pokey_timerirq', '72a1a4008e18e999bbaf10a5e456c0a91801047dd40770e508102e166e868628', '7d9a2ce394548751b318f65899e4fae9b0bd8ab8090cc897332bb4737685a066'],
  ['pokey_timertiming', '899ff8aef476b78144f6087f5ba6d1dfc38705063be5d958dce6e70c9d394bda'],
  ['pokey_twotone', 'a3614357c5e28bdc57c96ef4c82d8f3df32d9f229455e08b76090ca70ff4fe3d', 'd93bbb38ba6362db47ce2ab842e37fce431cbeb55f0c574c269a9bc1ae229106'],
];

const named = (...starts: string[]) => TESTS.map(([name]) => name).filter((name) => starts.some((s) => name.startsWith(s)));
const COMPUTER_TESTS = named('').filter((name) => name !== 'cpu_65c816');
const CONSOLE_TESTS = TESTS.filter(([name, , rom]) => rom && name !== 'gtia_vdelay').map(([name]) => name);

const XL = 'atari8bit', XL_PAL = 'atari8bit(PAL = 1)', XE = 'atari8bit(MODEL = 2)', A800 = 'atari8bit(MODEL = 0)', A5200 = 'atari5200';

const CYCLES = 25_000_000; // the most that a test may take, from power-on; the longest takes under 20 million
const STEP = 1_000_000;

async function pinned(env: CheckEnv, url: string, hash: string): Promise<Uint8Array> {
  const bytes = await env.fetch(url);
  if (sha256(bytes) !== hash) throw new Error(`${url} is not the file pinned (SHA-256 ${hash})`);
  return bytes;
}

export const atariRom = async (env: CheckEnv, name: keyof typeof ROMS): Promise<Uint8Array> => cArray(await pinned(env, `${ROMS_AT}/${name}.c`, ROMS[name]), `ROM_${name}`);

// The text on the screen: the characters of the lines of ANTIC's modes 2, 6 and 7 of the display list whose address the
// start-up ROM keeps at `pointer`, each line's trailing spaces left out.
export function screenText(s: Session, pointer: number): string[] {
  const ram = s.machine.memSlot('ram');
  const at = (a: number) => Number(s.machine.memValue(ram, a & 0xffff));
  const word = (a: number) => at(a) | (at(a + 1) << 8);
  const lines: string[] = [];
  let screen = 0;
  for (let a = word(pointer), n = 0; n < 240; n++) {
    const op = at(a++);
    if ((op & 0x0f) === 1) break;
    if ((op & 0x0f) === 0) continue;
    if (op & 0x40) { screen = word(a); a += 2; }
    const mode = op & 0x0f;
    const width = mode === 6 || mode === 7 ? 20 : 40;
    if (mode === 2 || mode === 6 || mode === 7) {
      // The codes $00-$3F are the characters from the space on, $40-$5F the control characters, $60-$7F the small letters.
      const codes = Array.from({ length: width }, (_, i) => at(screen + i) & (mode === 2 ? 0x7f : 0x3f));
      lines.push(codes.map((c) => String.fromCharCode(c < 0x40 ? c + 0x20 : c < 0x60 ? 0x20 : c)).join('').trimEnd());
    }
    screen += width;
  }
  return lines;
}

async function runTests(env: CheckEnv, units: readonly string[]): Promise<ItemResult[]> {
  const items: ItemResult[] = [];
  const designs = new Map<string, ReturnType<typeof elaborate>>();
  for (const unit of units) {
    const [name, root] = unit.split(' on ');
    const [, xex, cartridge] = TESTS.find(([n]) => n === name)!;
    const files = root === A5200 ? CONSOLE_FILES : COMPUTER_FILES;
    if (!designs.has(root)) designs.set(root, elaborate(await Promise.all(files.map(async (file) => ({ file, text: await env.text(file) }))), root));
    const s = new Session(designs.get(root)!, wasm);
    if (root === A5200) {
      s.load('os', await atariRom(env, 'altirra_5200_os'));
      s.load('cartridge', await pinned(env, `${RELEASE}/Acid5200/standalone/${name}.rom`, cartridge!));
    } else {
      s.load('os', await atariRom(env, root === A800 ? 'altirraos_800' : 'altirraos_xl'));
      if (root !== A800) s.load('basic', await atariRom(env, 'altirra_basic'));
      s.load('disk', diskOf(await pinned(env, `${RELEASE}/Acid800/standalone/${name}.xex`, xex)));
    }
    // What the test wrote after its name and "...", without spaces: a word can run on from one line to the next.
    let said = '';
    for (let ran = 0; ran < CYCLES && !/Pass|FAIL|Skipped/.test(said); ran += STEP) {
      s.run(STEP);
      const text = screenText(s, root === A5200 ? 0x05 : 0x230).join('').replace(/\s/g, '');
      said = text.includes('...') ? text.slice(text.lastIndexOf('...') + 3) : '';
    }
    const passed = said === 'Pass';
    items.push({ id: unit, passed: passed ? 1 : 0, total: 1, failures: passed ? [] : [said === '' ? `gave no result in ${CYCLES} cycles` : `wrote "${said}"`] });
  }
  return items;
}

function acidCheck(id: string, machine: string, units: readonly string[], slices: number): Check {
  return {
    id, machine,
    divide: { slices, units: async () => [...units] },
    async run(env: CheckEnv, only?: readonly string[]): Promise<CheckResult> {
      return { check: this.id, unit: 'test', items: await runTests(env, unitsOfRun(units, only)) };
    },
  };
}

const on = (roots: string[], tests: string[]) => roots.flatMap((root) => tests.map((name) => `${name} on ${root}`));
const chip = (start: string) => on([XL, XL_PAL], COMPUTER_TESTS.filter((name) => name.startsWith(start)));

export const mos6502Acid800 = acidCheck('mos6502-acid800', 'mos6502', chip('cpu_'), 1);
export const anticAcid800 = acidCheck('antic-acid800', 'antic', chip('antic_'), 2);
export const gtiaAcid800 = acidCheck('gtia-acid800', 'gtia', chip('gtia_'), 1);
export const pokeyAcid800 = acidCheck('pokey-acid800', 'pokey', chip('pokey_'), 2);
export const mos6520Acid800 = acidCheck('mos6520-acid800', 'mos6520', chip('pia_'), 1);
export const atari8bitAcid800 = acidCheck('atari8bit-acid800', 'atari8bit', [...on([XL, XL_PAL], named('mmu_')), ...on([XE], COMPUTER_TESTS), ...on([A800], COMPUTER_TESTS.filter((name) => name !== 'mmu_xlbanking'))], 6);
export const atari5200Acid5200 = acidCheck('atari5200-acid5200', 'atari5200', on([A5200], CONSOLE_TESTS), 2);
