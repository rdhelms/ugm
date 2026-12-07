// Draws every picture of a game on Sierra's own interpreter, running on the IBM PC XT with an EGA (machines/ibmpc, root
// ibm_pc_xt_ega, with UGM's EGA BIOS) as the setup "A DOS game in 16 colours" starts a game from a folder, and on AGI
// (machines/agi, root agi_v2), and compares the two pictures pixel by pixel. The game's files are read from a person's
// own copy and never stored anywhere; the BIOS and DOS that the setup names are fetched from their publishers, pinned
// by SHA-256.
//
// Both machines are given the game's files with one change, made in memory: logic 0 is this check's own, appended to
// VOL.0, and LOGDIR points to it, so that each machine draws pictures and nothing else of the game runs. On the PC,
// logic 0 sets the picture area to start in text row 1 (configure.screen 1 22 0), maps F1 to controller 1 (set.key),
// and draws and shows the next of the game's pictures each time controller 1 fires, so that no other key moves it on.
// The check presses Esc at each of ESC_AT seconds (some interpreters show a title until Esc is pressed), then requires
// the picture area to be black and still for SETTLE seconds, and fails otherwise. It then presses F1 once for each
// picture, and takes the picture when the screen has changed and then held still for half a second (or after MAX_WAIT
// seconds, when the picture is the one shown before). On AGI, a logic 0 for each picture draws and shows it. A picture
// is each entry of PICDIR whose volume holds a resource there.
//
// The unit is a picture (such as "picture 12"); it passes when each of its 160 x 168 pixels has the same colour on
// both machines. AGI's pixel (x, y) is the screen's (4x to 4x+3, y+8) on the PC (640 dots across) and (2x, y+8) on AGI.
// Each picture's checkpoint is the SHA-256 of Sierra's interpreter's picture, its pixels as 0xRRGGBB, three bytes each.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { compiled } from '../src/compile.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult, OwnFile } from '../src/evidence.ts';
import { makeStorages, optionRom, parseSetups, type FolderFile } from '../web/setup.ts';
import { unzip } from './formats.ts';
import { egaBios, vgaBios } from './egabios.ts';
import { ibmpcSources } from './ibmpc-glabios.ts';

export type AgiGame = { id: string; title: string; command: string; files: OwnFile[] };

// Each game as the King's Quest Collection and the Space Quest Collection (Steam) have it: the files that Sierra's
// interpreter reads, and the command that starts it.
export const AGI_GAMES: AgiGame[] = [
  { id: 'kq1', title: 'King’s Quest I', command: 'KQ1', files: [
    { name: 'AGI', bytes: 39424, sha256: '5ab189ebd9822739962767afe0113853e23797ef16dd4784d2dc93423934fb74' },
    { name: 'AGIDATA.OVL', bytes: 8192, sha256: 'f7ca256c1c0ab12509d695baabdd44a3c5e72a570b08118d3ead995a47f4c383' },
    { name: 'CGA_GRAF.OVL', bytes: 1024, sha256: '59f0fa637f68cb5fecbd5d0d507a911a9ead32d083f785acba8d9b5a93bdf984' },
    { name: 'EGA_GRAF.OVL', bytes: 1024, sha256: 'c0f6cf0352e66710ae04132a32cead417233dbccf2244c87f3021ba6e1ad2404' },
    { name: 'HGC_FONT', bytes: 3072, sha256: 'd670b9ad81492f6894481553a0b71d4ffb16c60dfb8868a47ae8ab5207fb06fa' },
    { name: 'HGC_GRAF.OVL', bytes: 1536, sha256: '20d1f56b2ffe573570804c7ad5c27c909302677944a9c9ec69b6b01c406ab192' },
    { name: 'HGC_OBJS.OVL', bytes: 1024, sha256: '9e95f7772e04820ecd2cdddc6b5759008e1dc1b8b96a4119e894128cf7f545b8' },
    { name: 'IBM_OBJS.OVL', bytes: 512, sha256: '4f6c7d5d67f6c86a784f7b9c55eb7992b598efd8ec625955c5efe759a0aa0525' },
    { name: 'JR_GRAF.OVL', bytes: 512, sha256: 'fb41e85e936ddef31a706f87a5097b65a676846e19c8a796b06296725ab7b05d' },
    { name: 'KQ1.COM', bytes: 3121, sha256: '1a5fef60e521d1e30498c6883c89e3cc6d72c5591117eafd8c94d9669f9bdf86' },
    { name: 'LOGDIR', bytes: 315, sha256: '18d53ac02a5457494f03352c36a4a4c2eb8251df70fff8dae6dc3d5b41d55b38' },
    { name: 'OBJECT', bytes: 331, sha256: '2d1b7a75bb443b4a340cb8d9a2842ff5c834d7d597ea2a1365b6a7a2dfb57985' },
    { name: 'PICDIR', bytes: 255, sha256: '7a2181429c473c5983547f115869c1a948249d986d0176f5fa30b605510cc3c9' },
    { name: 'SNDDIR', bytes: 144, sha256: 'fd5d50fd0eac57168e3cd070b7cf0d7040a26d303415f5318142a0695959563d' },
    { name: 'VG_GRAF.OVL', bytes: 512, sha256: 'c93b02bc3dc3f19615232103ee818a9ba6c15fa47c6f2533be8938b729dfd9d3' },
    { name: 'VIEWDIR', bytes: 432, sha256: '1b36ab1ccaa118870ee7d6d651359912e79f35f3acc71858e4b668e3b34e2a04' },
    { name: 'VOL.0', bytes: 48472, sha256: '7f10c63737b4da8cf1633ba7c317ffc84a4bbc4eca10b39d2e349b18636bb5e2' },
    { name: 'VOL.1', bytes: 200630, sha256: '7c3a0c86c8ad1b028dc3d56cafb30a925690f243d70f2e7b2ac6f0dc802b00d0' },
    { name: 'VOL.2', bytes: 90891, sha256: 'b6e321821a0d90809d985f57b279c2f155a6972482c4811c4a737987042a53cf' },
    { name: 'WORDS.TOK', bytes: 3144, sha256: '41d863172326c712c0aebadf12fc63b049ff5d892743f4ee990004c344eb3780' },
  ] },
  { id: 'kq2', title: 'King’s Quest II', command: 'SIERRA', files: [
    { name: 'AGI', bytes: 38400, sha256: 'e9b0994f7e2b9e111d25fa40583a54b45bbea4cc430fc9d784fd84cc70bb9fe4' },
    { name: 'AGIDATA.OVL', bytes: 7680, sha256: '1201f66b68f7f6e4ec24abadee5e6fe2d4390315cc56605d8b0b1e7828c96631' },
    { name: 'CGA_GRAF.OVL', bytes: 1024, sha256: '0f35b6b2c331b53920ebb526340e236f2d36858050ab29829bd3a3a92fcff299' },
    { name: 'EGA_GRAF.OVL', bytes: 1024, sha256: 'a8d0d2c9c4709cf7ad130d549f49f33616171b6179cf75ff51f544b95d3ec191' },
    { name: 'HGC_FONT', bytes: 3072, sha256: 'd670b9ad81492f6894481553a0b71d4ffb16c60dfb8868a47ae8ab5207fb06fa' },
    { name: 'HGC_GRAF.OVL', bytes: 1536, sha256: '8cd347efc7f5bd85b91c624ed3aeef728a192982f55f11f4cf82ee0c0dab810f' },
    { name: 'HGC_OBJS.OVL', bytes: 1024, sha256: 'd26bfbb447028147629aab79d472873623b23fcc792fcf0ff431a683cf1dd2c1' },
    { name: 'IBM_OBJS.OVL', bytes: 512, sha256: '087e977e892155f2934834758e37428969e9d4fffddb00ccede67a16e236f4d0' },
    { name: 'JR_GRAF.OVL', bytes: 512, sha256: 'a831dad1956fd4590090f446a48842ae15518efab0f0eb84de29a0fc15b70705' },
    { name: 'LOGDIR', bytes: 543, sha256: '571504c97e38092e3be50741fa456c01d1db1afb5e2d0d7b8b7c0866907d24ab' },
    { name: 'OBJECT', bytes: 601, sha256: '14c85b6720fafd5e045416f65246e695bf4966c0ca52bf5f5e678b5c14a56e2a' },
    { name: 'PICDIR', bytes: 354, sha256: 'efa80b63edd45e38044ecb118e10ac1cb20a56ce5b38f709559918bfbde8f25d' },
    { name: 'SIERRA.COM', bytes: 2928, sha256: 'b488847890161a7337f84a4feeca078e00fdaa6fab17366c9f7714c6e75cd7ef' },
    { name: 'SNDDIR', bytes: 135, sha256: 'dbbd524e1e308c1ea39d11554f2bdac1220421b55cc8d59bd7e09c23dbfec803' },
    { name: 'VIEWDIR', bytes: 705, sha256: 'd0e9a7b31579986114e218f992cd8d69d848275ea85c8954f2a38d1d5d23c172' },
    { name: 'VOL.0', bytes: 47769, sha256: 'b78b34c35854cea814ff028fd7aa2d559b6331106b0c180a0245fe982dc0e149' },
    { name: 'VOL.1', bytes: 190481, sha256: '09e8781abc79843e93e7e30051fd059ea944a9ccc62e557779d5c36ddde819a5' },
    { name: 'VOL.2', bytes: 247952, sha256: 'f39f5eab34c15131d40df827d6f2deae3c2caa40bb48c8522b9b4db635ac1a58' },
    { name: 'WORDS.TOK', bytes: 3516, sha256: 'd404578e135a58dafd390b722e9f7bef57e30a693cf08608c824fc6315c73d93' },
  ] },
  { id: 'kq3', title: 'King’s Quest III', command: 'SIERRA', files: [
    { name: 'AGI', bytes: 39424, sha256: 'a46b303d6773cae5c37d5d6bd14b611ba0f8f37be035b4ce62f693a0655444b5' },
    { name: 'AGIDATA.OVL', bytes: 8192, sha256: 'b145061a2385d65060d944ad3a2e39a421037d11970f0dcddff4049909c04bf9' },
    { name: 'CGA_GRAF.OVL', bytes: 1024, sha256: '15d34e22ec347684d687f52126d1fa841c9890e2dca0979a44280ea60d59d7d1' },
    { name: 'EGA_GRAF.OVL', bytes: 1024, sha256: '1fdf25c213c081023605147b16e41e5859ed9d929b87bebd89af62c61b8e650f' },
    { name: 'HGC_FONT', bytes: 3072, sha256: 'd670b9ad81492f6894481553a0b71d4ffb16c60dfb8868a47ae8ab5207fb06fa' },
    { name: 'HGC_GRAF.OVL', bytes: 1536, sha256: 'fac72c92f45341dd6859d64fea923169550a1d39b66f3b36a0cdfc93d8618288' },
    { name: 'HGC_OBJS.OVL', bytes: 1024, sha256: '3747b13b930b43a28eb9251ce06d01494ae8c52138018c0863e44b8b15814015' },
    { name: 'IBM_OBJS.OVL', bytes: 512, sha256: '44f738f0896e1ef69ad2329d19a9378651277c72d32dd26e3e2a28bb4fcca7f5' },
    { name: 'JR_GRAF.OVL', bytes: 512, sha256: '3df3460f286212fc6d7c790bc848ea95917dab8361c330d2da315a239409e284' },
    { name: 'LOGDIR', bytes: 390, sha256: 'abf65a85bfac4f7de80bfa99c7d538e729406c5232f6f83e91803125cf0828e3' },
    { name: 'OBJECT', bytes: 778, sha256: 'c6bd058fea81017391dc7d61ad20817b678c1c2702ff2d43df22992922233712' },
    { name: 'PICDIR', bytes: 531, sha256: 'c719395f872946997ca0e1fa042ded600cdefb3b81ab848af02d537f7ee0cae3' },
    { name: 'SIERRA.COM', bytes: 3121, sha256: '878ea010a24a1252389a56842ebaebe5b8b1e2875b1c2c63b0d6529fb8cf94a6' },
    { name: 'SNDDIR', bytes: 120, sha256: '8b59060429a5499b957bfdee98fa9ded41c6b400bd26c2d2c4dc2638ad9c548b' },
    { name: 'VG_GRAF.OVL', bytes: 512, sha256: 'd11ac7bcfbef054f4875dc976d5b0c021394da080bebceabaad58492388ecf41' },
    { name: 'VIEWDIR', bytes: 756, sha256: 'ff5a45611f26a5ead36cd52ec2cf4b0d51b2764c986e6b24cf5706c188dee8fa' },
    { name: 'VOL.0', bytes: 78782, sha256: 'c79b280b2557aef8f471eccf19c207071634666fc301bbb0c54dbeb74d9a29f3' },
    { name: 'VOL.1', bytes: 365256, sha256: 'd056266dbd8ddc61c8d25f47ce17803df9b11c0f1ffed3ee5184472b1bbaaf91' },
    { name: 'VOL.2', bytes: 206032, sha256: '9fffd6a34a0cc4aae05ee3c6f157ade1a3263bbcf066e8965183f4c14e33e0b5' },
    { name: 'VOL.3', bytes: 13, sha256: '66156e5c988e6fd0de2124d4b218122bb85a9b2de36f0b4ba2459be657fbf469' },
    { name: 'WORDS.TOK', bytes: 5670, sha256: '3119d49660710ab1efcbf11e5d37d299bb8415ba0af19d731a4b8cd5cc12ae54' },
  ] },
  { id: 'sq1', title: 'Space Quest I', command: 'SQ', files: [
    { name: 'AGI', bytes: 39424, sha256: 'd21ccfcdf9020734e5357d4723fb11e0f20bf368b23eb62aa16a5d5540ef3fc2' },
    { name: 'AGIDATA.OVL', bytes: 8192, sha256: 'f7ca256c1c0ab12509d695baabdd44a3c5e72a570b08118d3ead995a47f4c383' },
    { name: 'CGA_GRAF.OVL', bytes: 1024, sha256: '59f0fa637f68cb5fecbd5d0d507a911a9ead32d083f785acba8d9b5a93bdf984' },
    { name: 'EGA_GRAF.OVL', bytes: 1024, sha256: 'c0f6cf0352e66710ae04132a32cead417233dbccf2244c87f3021ba6e1ad2404' },
    { name: 'HGC_FONT', bytes: 3072, sha256: 'd670b9ad81492f6894481553a0b71d4ffb16c60dfb8868a47ae8ab5207fb06fa' },
    { name: 'HGC_GRAF.OVL', bytes: 1536, sha256: '20d1f56b2ffe573570804c7ad5c27c909302677944a9c9ec69b6b01c406ab192' },
    { name: 'HGC_OBJS.OVL', bytes: 1024, sha256: '9e95f7772e04820ecd2cdddc6b5759008e1dc1b8b96a4119e894128cf7f545b8' },
    { name: 'IBM_OBJS.OVL', bytes: 512, sha256: '4f6c7d5d67f6c86a784f7b9c55eb7992b598efd8ec625955c5efe759a0aa0525' },
    { name: 'JR_GRAF.OVL', bytes: 512, sha256: 'fb41e85e936ddef31a706f87a5097b65a676846e19c8a796b06296725ab7b05d' },
    { name: 'LOGDIR', bytes: 372, sha256: '1aeef7bd675ac6c3907181b619df3c53f14f42bc64ea2965e6b3ab7f81f8a1fd' },
    { name: 'OBJECT', bytes: 331, sha256: '058d2fcfef8df6667e764b889a1c22d6b8746eac8c25321f707a64e4d712464c' },
    { name: 'PICDIR', bytes: 315, sha256: 'c6e6bf86845841bd4e07c43f52a0656cf10affc08a399c88ed89b58584f98e02' },
    { name: 'SNDDIR', bytes: 198, sha256: '8d001a67050a7f466b51696299db71a9673d8773c18c773ff102f44c7162a273' },
    { name: 'SQ.COM', bytes: 3121, sha256: '9f801e8c3e9fca8bc1ef21f9698a75787958eb12876e20a7f570159ac52db3e3' },
    { name: 'VG_GRAF.OVL', bytes: 512, sha256: 'c93b02bc3dc3f19615232103ee818a9ba6c15fa47c6f2533be8938b729dfd9d3' },
    { name: 'VIEWDIR', bytes: 762, sha256: 'e72e45451b0b48ee2ea61bfb68858dcf6e63187e21a217bcc58e7e1f3d4a5aa1' },
    { name: 'VOL.0', bytes: 40622, sha256: '63f4d3906bf9ddfd7545a9cea80b9d0f7aedb79a0c757310fed1c2876505c70a' },
    { name: 'VOL.1', bytes: 222807, sha256: '3b63425d27b981e16a5570ff068d1663d714776192183ea7dfde03cf61fc9aed' },
    { name: 'VOL.2', bytes: 264177, sha256: '6fa6608a30ee3345976fc630efb290859e87ec67aa34bb1c79691fb0267caf1b' },
    { name: 'WORDS.TOK', bytes: 4793, sha256: '7538e02617e9d8afd8c8de8cb1c2290ca24291d5b1af1e329486c2f84571803e' },
  ] },
  { id: 'sq2', title: 'Space Quest II', command: 'SIERRA', files: [
    { name: 'AGI', bytes: 39424, sha256: '2d4c5389e6665570f83f024cdbe9b369d048b864183d2921ca45e7f6758021cc' },
    { name: 'AGIDATA.OVL', bytes: 8192, sha256: 'b145061a2385d65060d944ad3a2e39a421037d11970f0dcddff4049909c04bf9' },
    { name: 'CGA_GRAF.OVL', bytes: 1024, sha256: '15d34e22ec347684d687f52126d1fa841c9890e2dca0979a44280ea60d59d7d1' },
    { name: 'EGA_GRAF.OVL', bytes: 1024, sha256: '1fdf25c213c081023605147b16e41e5859ed9d929b87bebd89af62c61b8e650f' },
    { name: 'HGC_FONT', bytes: 3072, sha256: 'd670b9ad81492f6894481553a0b71d4ffb16c60dfb8868a47ae8ab5207fb06fa' },
    { name: 'HGC_GRAF.OVL', bytes: 1536, sha256: 'fac72c92f45341dd6859d64fea923169550a1d39b66f3b36a0cdfc93d8618288' },
    { name: 'HGC_OBJS.OVL', bytes: 1024, sha256: '3747b13b930b43a28eb9251ce06d01494ae8c52138018c0863e44b8b15814015' },
    { name: 'IBM_OBJS.OVL', bytes: 512, sha256: '44f738f0896e1ef69ad2329d19a9378651277c72d32dd26e3e2a28bb4fcca7f5' },
    { name: 'JR_GRAF.OVL', bytes: 512, sha256: '3df3460f286212fc6d7c790bc848ea95917dab8361c330d2da315a239409e284' },
    { name: 'LOGDIR', bytes: 426, sha256: '6955d9116b24da3ac92289e10b8d9f38cf305a48b7e3fc8565c289746598db01' },
    { name: 'OBJECT', bytes: 331, sha256: '3b887ff34eb1ec5b9f398e98ad6443b03cb3f7d32eeac01abc096c08a048a766' },
    { name: 'PICDIR', bytes: 444, sha256: '221fc588d4831aab72c56b689a0c241480e9a6837f9200189ad1188f57de0a62' },
    { name: 'SIERRA.COM', bytes: 3121, sha256: '04be812d4f645888a08f12b6994fa5984c7bae32cc16760ebc8e55ce9a9fb4b2' },
    { name: 'SNDDIR', bytes: 210, sha256: '9af17843b6d56f4026c5fd323bead0387bbaec88499c9092d79617e96edd448b' },
    { name: 'VG_GRAF.OVL', bytes: 512, sha256: 'd11ac7bcfbef054f4875dc976d5b0c021394da080bebceabaad58492388ecf41' },
    { name: 'VIEWDIR', bytes: 720, sha256: 'd6158b4a87bbdd24e7bbd26828d57f511ed95692a7b5ab817f4010d3781a87e1' },
    { name: 'VOL.0', bytes: 70313, sha256: '561122d2539dcd486afd9e28581bf1950ae9f26bd61953d0597accd486b44de5' },
    { name: 'VOL.1', bytes: 161225, sha256: 'dfd7579c6a51682fd60a70e00f3146e6b4feb2a0a0b4093220600fbd881fc8ac' },
    { name: 'VOL.2', bytes: 411824, sha256: '014298d10f0cf1ab51ce932c29c42d0e4e4eede58d49e3c3823c9cf885fc9382' },
    { name: 'WORDS.TOK', bytes: 6828, sha256: '243a927918759dd3f17654f1bdfb87ea333c81da9c6df63a3a2b39136e433cf5' },
  ] },
];

const SETUP = 'A DOS game in 16 colours';
const PC_SECOND = 4772727;
const AGI_SECOND = 1200000;
const ESC_AT = [40, 60, 80]; // seconds from power-on at which Esc is pressed
const SETTLE = 3;     // seconds that the picture area holds black and still before the first F1
const SAMPLE = 0.25;  // seconds between looks at the screen
const MAX_WAIT = 30;  // seconds to wait for a picture after Enter
const AGI_DRAW = 6;   // seconds that AGI runs for each picture
const W = 160;
const H = 168;
const ESC = 0;        // the PC's keys: bit (scan code - 1)
const F1 = 58;

// The pictures of a game: each PICDIR entry whose volume, among the files, holds a resource (12h 34h) there.
export function pictures(files: Map<string, Uint8Array>): number[] {
  const dir = files.get('PICDIR')!;
  const out: number[] = [];
  for (let n = 0; n * 3 + 2 < dir.length; n++) {
    const [a, b, c] = dir.subarray(n * 3, n * 3 + 3);
    if (a === 0xFF && b === 0xFF && c === 0xFF) continue;
    const vol = files.get(`VOL.${a >> 4}`);
    const at = ((a & 0x0F) << 16) | (b << 8) | c;
    if (vol && at + 1 < vol.length && vol[at] === 0x12 && vol[at + 1] === 0x34) out.push(n);
  }
  return out;
}

// The game's files with logic 0 replaced by `code`, appended to VOL.0 as a resource of volume 0.
function withLogic0(files: Map<string, Uint8Array>, code: number[]): Map<string, Uint8Array> {
  const logic = [code.length & 255, code.length >> 8, ...code, 0, 0, 0]; // its code, then an empty message section
  const vol0 = files.get('VOL.0')!;
  const at = vol0.length;
  const vol = new Uint8Array(at + 5 + logic.length);
  vol.set(vol0);
  vol.set([0x12, 0x34, 0, logic.length & 255, logic.length >> 8, ...logic], at);
  const dir = files.get('LOGDIR')!.slice();
  dir.set([(at >> 16) & 0x0F, (at >> 8) & 255, at & 255], 0);
  return new Map([...files, ['VOL.0', vol], ['LOGDIR', dir]]);
}

// if (cond) { then }
const ifThen = (cond: number[], then: number[]): number[] => [0xFF, ...cond, 0xFF, then.length & 255, then.length >> 8, ...then];
// load.pic v51; draw.pic v51; discard.pic v51; show.pic
const DRAW = [0x18, 51, 0x19, 51, 0x1B, 51, 0x1A];

// Logic 0 on the PC. Once: configure.screen(1, 22, 0); set.key(0, 59, 1) (F1, scan code 59, to controller 1); set f201
// (done once) and f200 (drawn). Then v51 = the picture that v52 counts to (v52 = k + 1 for the k-th); if f200 is reset,
// draw and show v51 and set f200; when controller 1 fires, v52 += 1 and reset f200.
function steppingLogic(list: number[]): number[] {
  return [
    ...ifThen([0xFD, 0x07, 201], [0x6F, 1, 22, 0, 0x79, 0, 59, 1, 0x0C, 201, 0x0C, 200]),
    ...list.flatMap((n, k) => ifThen([0x01, 52, k + 1], [0x03, 51, n])),
    ...ifThen([0xFD, 0x07, 200], [...DRAW, 0x0C, 200]),
    ...ifThen([0x0C, 1], [0x01, 52, 0x0D, 200]),
    0x00,
  ];
}

// Logic 0 on AGI for one picture: v51 = n; configure.screen(1, 22, 0); draw and show v51.
const pictureLogic = (n: number): number[] => [0x03, 51, n, 0x6F, 1, 22, 0, ...DRAW, 0x00];

// The picture area of a frame, as 0xRRGGBB, with `dots` dots across for each of AGI's pixels; null where the dots of
// one pixel differ.
function pictureOf(frame: { width: number; rgba: Uint8Array }, dots: number): Uint32Array | null {
  const out = new Uint32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let colour = -1;
      for (let d = 0; d < dots; d++) {
        const p = ((y + 8) * frame.width + x * dots + d) * 4;
        const c = (frame.rgba[p] << 16) | (frame.rgba[p + 1] << 8) | frame.rgba[p + 2];
        if (colour !== -1 && c !== colour) return null;
        colour = c;
      }
      out[y * W + x] = colour;
    }
  }
  return out;
}

const bytesOf = (p: Uint32Array): Uint8Array => Uint8Array.from({ length: p.length * 3 }, (_, i) => (p[Math.floor(i / 3)] >> (16 - 8 * (i % 3))) & 255);

// The served media of the PC's setups, fetched from their publishers and taken out of them as setups.json says.
async function served(env: CheckEnv, setups: ReturnType<typeof parseSetups>, id: string): Promise<Uint8Array> {
  const f = setups.served[id].file;
  let bytes = await env.fetch(setups.upstream[f.from].url);
  for (const st of f.steps) {
    if ('zip' in st) bytes = (await unzip(bytes)).get(st.zip) ?? new Uint8Array(0);
    else if ('option_rom' in st) bytes = optionRom(bytes, st.option_rom);
    else throw new Error(`served ${id}: this check takes no file out of an ISO image`);
  }
  return bytes;
}

const MADE: Record<string, Record<string, () => Uint8Array>> = { 'checks/egabios.ts': { egaBios, vgaBios } };

// Sierra's interpreter's picture of each of `list`, in order.
async function sierraPictures(env: CheckEnv, game: AgiGame, files: Map<string, Uint8Array>, list: number[]): Promise<(Uint32Array | null)[]> {
  const setups = parseSetups(JSON.parse(await env.text('machines/ibmpc/setups.json')), 'machines/ibmpc/setups.json', (module, name) => MADE[module][name]());
  const setup = setups.setups.find((s) => s.name === SETUP)!;
  const s = new Session(elaborate(await ibmpcSources(env), 'ibm_pc_xt_ega'), compiled);
  const folder: FolderFile[] = [...withLogic0(files, steppingLogic(list))].map(([path, bytes]) => ({ path, bytes }));
  const made = await makeStorages(setups, setup, () => null, (id) => served(env, setups, id), folder, game.command, Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])));
  for (const [name, bytes] of Object.entries(made)) s.load(name, bytes);
  let picture: Uint32Array | null = null;
  const run = (seconds: number): void => {
    const f = s.run(Math.round(PC_SECOND * seconds)).frames.at(-1);
    if (f) picture = pictureOf(f, 4);
  };
  const press = (bit: number): void => {
    s.setInput('keys', 1n << BigInt(bit));
    run(0.2);
    s.setInput('keys', 0n);
  };
  const key = (p: Uint32Array | null): string => (p === null ? 'mixed' : sha256(bytesOf(p)));
  const black = (p: Uint32Array | null): boolean => p !== null && p.every((c) => c === 0);
  let at = 0;
  for (const t of ESC_AT) {
    run(t - at);
    press(ESC);
    at = t + 0.2;
  }
  let last = '';
  let held = 0;
  for (let t = 0; t < MAX_WAIT / SAMPLE && held < SETTLE; t++) {
    run(SAMPLE);
    const now = key(picture);
    held = black(picture) && now === last ? held + SAMPLE : 0;
    last = now;
  }
  if (held < SETTLE) throw new Error(`${game.title}: the picture area is not black and still before the first F1`);
  const out: (Uint32Array | null)[] = [];
  for (let k = 0; k < list.length; k++) {
    const before = key(picture);
    press(F1);
    let changed = false;
    let held = 0;
    let last = before;
    for (let t = 0; t < MAX_WAIT / SAMPLE && held < 2; t++) {
      run(SAMPLE);
      const now = key(picture);
      if (!changed) {
        changed = now !== before;
        last = now;
      } else if (now === last) held++;
      else { last = now; held = 0; }
    }
    out.push(picture);
  }
  return out;
}

// AGI's picture of picture n.
function agiPicture(sources: { file: string; text: string }[], files: Map<string, Uint8Array>, n: number): Uint32Array | null {
  const s = new Session(elaborate(sources, 'agi_v2'), compiled);
  const media: Record<string, string> = { LOGDIR: 'logdir', PICDIR: 'picdir', VIEWDIR: 'viewdir', SNDDIR: 'snddir', 'VOL.0': 'vol0', 'VOL.1': 'vol1', 'VOL.2': 'vol2', 'VOL.3': 'vol3' };
  for (const [name, bytes] of withLogic0(files, pictureLogic(n))) if (media[name]) s.load(media[name], bytes);
  const f = s.run(AGI_SECOND * AGI_DRAW).frames.at(-1);
  return f ? pictureOf(f, 2) : null;
}

export function agiSierraCheck(game: AgiGame): Check {
  return {
    id: `agi-sierra-${game.id}`,
    machine: 'agi',
    own: game.files,
    async run(env: CheckEnv): Promise<CheckResult> {
      const files = new Map<string, Uint8Array>();
      for (const f of game.files) {
        const bytes = await env.own(f);
        if (!bytes) throw new Error(`${game.title}: the copy of ${f.name} is not held`);
        files.set(f.name, bytes);
      }
      const list = pictures(files);
      const sierra = await sierraPictures(env, game, files, list);
      const sources = [{ file: 'machines/agi/agi.ugm', text: await env.text('machines/agi/agi.ugm') }];
      const items: ItemResult[] = list.map((n, k) => {
        const want = sierra[k];
        const got = agiPicture(sources, files, n);
        const id = `picture ${n}`;
        if (want === null) return { id, passed: 0, total: 1, failures: ['on the PC, the dots of one of its pixels differ'], checkpoints: [] };
        const checkpoints = [{ at: n, hash: sha256(bytesOf(want)) }];
        if (got === null) return { id, passed: 0, total: 1, failures: ['on AGI, the dots of one of its pixels differ'], checkpoints };
        const differ: number[] = [];
        for (let i = 0; i < W * H; i++) if (got[i] !== want[i]) differ.push(i);
        const where = differ.slice(0, 3).map((i) => `(${i % W}, ${Math.floor(i / W)}): AGI ${got[i].toString(16)}, Sierra's ${want[i].toString(16)}`);
        return { id, passed: differ.length === 0 ? 1 : 0, total: 1, failures: differ.length === 0 ? [] : [`${differ.length} pixels differ, as ${where.join('; ')}`], checkpoints };
      });
      return { check: this.id, unit: 'picture', items };
    },
  };
}

export const [agiSierraKq1, agiSierraKq2, agiSierraKq3, agiSierraSq1, agiSierraSq2] = AGI_GAMES.map(agiSierraCheck);
