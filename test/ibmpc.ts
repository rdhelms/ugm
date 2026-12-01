// What the checks of the IBM PC (machines/ibmpc) in Node and in the browser share: where GLaBIOS
// (https://github.com/640-KB/GLaBIOS, GPL-3.0) and FreeDOS 1.4 (https://www.freedos.org, GPL-2.0) are fetched from at
// test time, the files of King's Quest I and III that a person's own copy holds, and DOS programs written with the assembler
// of checks/asm86.ts, which are this project's own work and need no one's copy of anything.

import { Asm, byte, mem } from '../checks/asm86.ts';
import type { OwnFile } from '../src/evidence.ts';
import type { FolderFile } from '../web/setup.ts';

export const GLABIOS = 'https://github.com/640-KB/GLaBIOS/releases/download/v0.4.2/GLABIOS_0.4.2_8X.ROM';
export const GLABIOS_SHA256 = 'c2bc9ec1893c0ea4098433c862b97e546c4877c6a21c5bc23792ea2b6639c7d4';

export const FREEDOS = 'https://www.ibiblio.org/pub/micro/pc-stuff/freedos/files/distributions/1.4/FD14-FloppyEdition.zip';
export const FREEDOS_SHA256 = '45b1fa7c52dd996c3bfa5e352ffcd410781b952a6ad629f15a4c9ec4bbaefc5a';

// King's Quest I as the King's Quest Collection (Steam) has it, without saved games.
export const KQ1: OwnFile[] = [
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
];

// King's Quest III as the King's Quest Collection (Steam) has it: 24 files, more than a 720 KB floppy disk holds.
export const KQ3: OwnFile[] = [
  { name: 'AGI', bytes: 39424, sha256: 'a46b303d6773cae5c37d5d6bd14b611ba0f8f37be035b4ce62f693a0655444b5' },
  { name: 'AGIDATA.OVL', bytes: 8192, sha256: 'b145061a2385d65060d944ad3a2e39a421037d11970f0dcddff4049909c04bf9' },
  { name: 'CGA_GRAF.OVL', bytes: 1024, sha256: '15d34e22ec347684d687f52126d1fa841c9890e2dca0979a44280ea60d59d7d1' },
  { name: 'EGA_GRAF.OVL', bytes: 1024, sha256: '1fdf25c213c081023605147b16e41e5859ed9d929b87bebd89af62c61b8e650f' },
  { name: 'HGC_FONT', bytes: 3072, sha256: 'd670b9ad81492f6894481553a0b71d4ffb16c60dfb8868a47ae8ab5207fb06fa' },
  { name: 'HGC_GRAF.OVL', bytes: 1536, sha256: 'fac72c92f45341dd6859d64fea923169550a1d39b66f3b36a0cdfc93d8618288' },
  { name: 'HGC_OBJS.OVL', bytes: 1024, sha256: '3747b13b930b43a28eb9251ce06d01494ae8c52138018c0863e44b8b15814015' },
  { name: 'IBM_OBJS.OVL', bytes: 512, sha256: '44f738f0896e1ef69ad2329d19a9378651277c72d32dd26e3e2a28bb4fcca7f5' },
  { name: 'JR_GRAF.OVL', bytes: 512, sha256: '3df3460f286212fc6d7c790bc848ea95917dab8361c330d2da315a239409e284' },
  { name: 'KQ303238.QA', bytes: 10, sha256: '7a66f1eb9d474b53835a27dc6a03e4fbdcb855a12f3b39ab63f29dba0d5d48e7' },
  { name: 'LOGDIR', bytes: 390, sha256: 'abf65a85bfac4f7de80bfa99c7d538e729406c5232f6f83e91803125cf0828e3' },
  { name: 'MAKEPATH.COM', bytes: 74, sha256: '749b64557694022357a8ce044b97690bf2d0cbf28426c9f084fbe0ab6c2767ca' },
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
  { name: 'WHAT.EXE', bytes: 3170, sha256: 'aafd2f3c7ab99a94ba12388b59f4746a6c1716da826165c9fd9110b8ac0e1d02' },
  { name: 'WORDS.TOK', bytes: 5670, sha256: '3119d49660710ab1efcbf11e5d37d299bb8415ba0af19d731a4b8cd5cc12ae54' },
];

// The video memory of the first room, as Sierra's interpreter drew it when this check was written.
export const KQ1_ROOM_1 = 'dbaf35f6300af4a98ed8eddd289103046494f4a4ca36de6d4cbb0738c054047e';

// On the EGA: the first 8000 bytes of each plane in the first room, as Sierra's interpreter drew them when this check
// was written.
export const KQ1_EGA_ROOM_1 = '5a42b02af0300905126abd24967b23ab0277a73b6625104165424d804f8c78d1';

// TONE.COM: reads one byte from DATA\FILL.BIN through DOS, sets the CGA's 320 x 200 four-colour mode through the
// BIOS, fills the even lines' half of video memory (8000 bytes from B800:0000) with that byte, and sounds the speaker
// at 1,193,182 / 2712 = 440.0 Hz; then waits. When DOS cannot open the file, it ends with exit code 1 instead.
export function toneProgram(): Uint8Array {
  const a = new Asm(0x100);
  a.mov('ax', 0x3D00).db(0xBA).dwLabel('name').int(0x21).j('jc', 'fail'); // open DATA\FILL.BIN for reading
  a.mov('bx', 'ax').mov('ah', 0x3F).mov('cx', 1).db(0xBA).dwLabel('byte').int(0x21); // read 1 byte
  a.mov('ax', 0x0004).int(0x10);
  a.db(0xBE).dwLabel('byte').lodsb(); // al = the byte
  a.mov('dx', 0xB800).mov('es', 'dx').xor('di', 'di').mov('cx', 8000).cld().rep().stosb();
  a.mov('al', 0xB6).out(0x43, 'al').mov('ax', 2712).out(0x42, 'al').mov('al', 'ah').out(0x42, 'al');
  a.in('al', 0x61).or('al', 3).out(0x61, 'al');
  a.label('wait').jmp('wait');
  a.label('fail').mov('ax', 0x4C01).int(0x21);
  a.label('name').db(...new TextEncoder().encode('DATA\\FILL.BIN'), 0);
  a.label('byte').db(0);
  return a.build();
}

export const TONE_FILL = 0x55; // the byte of DATA\FILL.BIN: four pixels of colour 1

// The folder a person would open to run TONE.COM, with one file whose name DOS cannot hold, which is left out.
export const toneFolder = (): FolderFile[] => [
  { path: 'TONE.COM', bytes: toneProgram() },
  { path: 'DATA/FILL.BIN', bytes: Uint8Array.of(TONE_FILL) },
  { path: 'Read me first.txt', bytes: new TextEncoder().encode('not on the disk') },
];

// How many seconds TONE.COM takes to be drawing and sounding, from power on, with the setup "A DOS game".
export const TONE_SECONDS = 20;

// KEEP.COM: keeps a byte in a file across runs. When KEPT.DAT can be opened, it reads its one byte; otherwise it
// creates KEPT.DAT, writes KEEP_WRITTEN to it, closes it, and takes KEEP_CREATED. Then it sets the CGA's 320 x 200
// four-colour mode through the BIOS, fills the even lines' half of video memory (8000 bytes from B800:0000) with the
// byte it took, and waits. When DOS fails it, it ends with exit code 1 instead.
export const KEEP_WRITTEN = 0xAA; // four pixels of colour 2
export const KEEP_CREATED = 0x55; // four pixels of colour 1
export function keepProgram(): Uint8Array {
  const a = new Asm(0x100);
  a.mov('ax', 0x3D00).db(0xBA).dwLabel('name').int(0x21).j('jnc', 'found'); // open KEPT.DAT for reading
  a.mov('ax', 0x3C00).mov('cx', 0).db(0xBA).dwLabel('name').int(0x21).j('jc', 'fail'); // create it
  a.mov('bx', 'ax').mov('ah', 0x40).mov('cx', 1).db(0xBA).dwLabel('written').int(0x21).j('jc', 'fail'); // write 1 byte
  a.mov('ah', 0x3E).int(0x21).j('jc', 'fail'); // close it
  a.mov('al', KEEP_CREATED).db(0xBF).dwLabel('byte').stosb().jmp('show');
  a.label('found').mov('bx', 'ax').mov('ah', 0x3F).mov('cx', 1).db(0xBA).dwLabel('byte').int(0x21).j('jc', 'fail'); // read 1 byte
  a.mov('ah', 0x3E).int(0x21);
  a.label('show').mov('ax', 0x0004).int(0x10);
  a.db(0xBE).dwLabel('byte').lodsb(); // al = the byte
  a.mov('dx', 0xB800).mov('es', 'dx').xor('di', 'di').mov('cx', 8000).cld().rep().stosb();
  a.label('wait').jmp('wait');
  a.label('fail').mov('ax', 0x4C01).int(0x21);
  a.label('name').db(...new TextEncoder().encode('KEPT.DAT'), 0);
  a.label('written').db(KEEP_WRITTEN);
  a.label('byte').db(0);
  return a.build();
}
export const keepFolder = (): FolderFile[] => [{ path: 'KEEP.COM', bytes: keepProgram() }];

// DRAW.COM: keeps the processor busy and the video card drawing, as a game does: it sets the CGA's 320 x 200
// four-colour mode through the BIOS, then fills the even lines' half of video memory with one byte after another,
// for ever, while the timer's interrupts run the BIOS's clock.
export function drawProgram(): Uint8Array {
  const a = new Asm(0x100);
  a.mov('ax', 0x0004).int(0x10);
  a.mov('dx', 0xB800).mov('es', 'dx').cld().xor('al', 'al');
  a.label('fill').xor('di', 'di').mov('cx', 8000).rep().stosb().inc('al').jmp('fill');
  return a.build();
}
export const drawFolder = (): FolderFile[] => [{ path: 'DRAW.COM', bytes: drawProgram() }];

// A folder whose files do not fit on a 720 KB floppy disk, so that a setup puts it on the hard disk: KEEP.COM and a
// file of 720 KB.
export const keepHardDiskFolder = (): FolderFile[] => [...keepFolder(), { path: 'FILL.DAT', bytes: new Uint8Array(737280).fill(0xF6) }];

// How many seconds KEEP.COM takes to be drawing, from power on, from the hard disk: the XTIDE Universal BIOS looks for
// the drive and the absent second one, and shows its drives for 4 seconds, before the hard disk starts drive A.
export const HARD_DISK_SECONDS = 32;

// King's Quest III on the setup "A DOS game in 16 colours", started with SIERRA: Enter at its title, and Enter again
// to close the wizard's first message, as the seconds from power on at which they are pressed; then the first room.
export const KQ3_KEYS: [number, number][] = [[36, 27], [60, 27]];
export const KQ3_SECONDS = 70;

// On the EGA: the first 8000 bytes of each plane in King's Quest III's first room, as Sierra's interpreter drew them
// when this check was written.
export const KQ3_EGA_ROOM_1 = 'f9b737d49ec7324bd129197e93dbd8cf5f9391caf5a6db1b460b6df828033545';

// VGA.COM: draws in the VGA's mode 13h (320 x 200, 256 colours) through the BIOS and directly, and reads it back. It
// sets mode 13h (INT 10h AX = 0013h); loads all 256 DAC entries from VGA_DAC (AX = 1012h) and reads them back
// (AX = 1017h); sets entry 1 to red through the DAC's ports (3C8h, 3C9h) and entry 2 to green through the BIOS
// (AX = 1010h), and reads entry 1 back (AX = 1015h); fills the screen with pixel (x, y) = (x XOR y) AND FFh, a byte
// at a time from A000:0000; writes pixel (319, 199) in colour ABh (AH = 0Ch); reads every pixel back, directly and
// the last through the BIOS (AH = 0Dh); then fills the 16 x 16 pixels at the top left with colour 2 when every value
// read back was the one written, or 1 when one was not; then waits.
export const VGA_DAC = Array.from({ length: 256 }, (_, i) => [i >> 2, (i & 3) * 21, 63 - (i >> 2)]);
export function vgaProgram(): Uint8Array {
  const a = new Asm(0x100);
  let k = 0;
  const orFail = () => { const ok = `ok${k++}`; return a.j('je', ok).jmp('fail').label(ok); }; // JNE fail, as far as it is
  a.mov('ax', 0x0013).int(0x10);
  a.mov('ax', 0x1012).xor('bx', 'bx').mov('cx', 256).push('cs').pop('es').db(0xBA).dwLabel('table').int(0x10);
  a.mov('ax', 0x1017).xor('bx', 'bx').mov('cx', 256).db(0xBA).dwLabel('buf').int(0x10);
  a.db(0xBE).dwLabel('table').db(0xBF).dwLabel('buf').mov('cx', 768);
  a.label('dac_cmp').mov('al', mem('si')).cmp('al', mem('di'));
  orFail().inc('si').inc('di').j('loop', 'dac_cmp');
  a.mov('dx', 0x3C8).mov('al', 1).out('dx', 'al').inc('dx').mov('al', 0x3F).out('dx', 'al').xor('al', 'al').out('dx', 'al').out('dx', 'al');
  a.mov('ax', 0x1010).mov('bx', 2).mov('dh', 0).mov('cx', 0x3F00).int(0x10);
  a.mov('ax', 0x1015).mov('bx', 1).int(0x10);
  a.cmp('dh', 0x3F);
  orFail().cmp('cx', 0);
  orFail();
  // The pattern, a row at a time: BX the row, CX the column.
  a.mov('ax', 0xA000).mov('es', 'ax').xor('di', 'di').cld().xor('bx', 'bx');
  a.label('row').xor('cx', 'cx');
  a.label('col').mov('al', 'cl').xor('al', 'bl').stosb().inc('cx').cmp('cx', 320).j('jne', 'col');
  a.inc('bx').cmp('bx', 200).j('jne', 'row');
  a.mov('ax', 0x0CAB).mov('bh', 0).mov('cx', 319).mov('dx', 199).int(0x10);
  // Every pixel read back but the last, which the BIOS wrote.
  a.xor('di', 'di').xor('bx', 'bx');
  a.label('rrow').xor('cx', 'cx');
  a.label('rcol').mov('al', 'cl').xor('al', 'bl').cmp('al', mem('di', 0, 'es')).j('jne', 'last').inc('di').inc('cx').cmp('cx', 320).j('jne', 'rcol');
  a.inc('bx').cmp('bx', 200).j('jne', 'rrow');
  a.jmp('fail');
  a.label('last').cmp('di', 63999);
  orFail().cmp(byte(mem('di', 0, 'es')), 0xAB);
  orFail();
  a.mov('ax', 0x0D00).mov('bh', 0).mov('cx', 319).mov('dx', 199).int(0x10).cmp('al', 0xAB);
  orFail();
  a.mov('al', 2).jmp('mark');
  a.label('fail').mov('al', 1);
  a.label('mark').mov('dx', 0xA000).mov('es', 'dx').xor('di', 'di').mov('bx', 16);
  a.label('mrow').mov('cx', 16).rep().stosb().add('di', 320 - 16).dec('bx').j('jnz', 'mrow');
  a.label('wait').jmp('wait');
  a.label('table').db(...VGA_DAC.flat());
  a.label('buf');
  return a.build();
}
export const vgaFolder = (): FolderFile[] => [{ path: 'VGA.COM', bytes: vgaProgram() }];

// The colour index of pixel (x, y) that VGA.COM leaves when every value it read back was right, and the 8-bit red,
// green and blue of each DAC entry it leaves.
export const vgaPixel = (x: number, y: number): number => (x < 16 && y < 16 ? 2 : x === 319 && y === 199 ? 0xAB : (x ^ y) & 0xFF);
export const vgaColour = (i: number): number => {
  const [r, g, b] = i === 1 ? [63, 0, 0] : i === 2 ? [0, 63, 0] : VGA_DAC[i];
  const eight = (v: number) => (v << 2) | (v >> 4);
  return (eight(r) << 16) | (eight(g) << 8) | eight(b);
};

// How many seconds VGA.COM takes to have drawn, read back and marked its result, from power on, with the setup "A DOS
// game in 256 colours".
export const VGA_SECONDS = 25;
