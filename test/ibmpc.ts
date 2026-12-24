// What the checks of the IBM PC (machines/ibmpc) in Node and in the browser share: where GLaBIOS
// (https://github.com/640-KB/GLaBIOS, GPL-3.0) and FreeDOS 1.4 (https://www.freedos.org, GPL-2.0) are fetched from at
// test time, the files of King's Quest I and III that a person's own copy holds, and DOS programs written with the assembler
// of checks/asm86.ts, which are this project's own work and need no one's copy of anything.

import { Asm, byte, mem, word } from '../checks/asm86.ts';
import type { OwnFile } from '../src/evidence.ts';
import type { FolderFile } from '../web/setup.ts';
import { blankDisk, writeFiles } from '../web/fat.ts';

export { GLABIOS, GLABIOS_SHA256 } from '../checks/ibmpc-glabios.ts';

export { FREEDOS, FREEDOS_SHA256 } from '../checks/dos-pc-freedos.ts';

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
export const KQ1_EGA_ROOM_1 = '9b56d1cab1619d154e04eae189854ca780b5e70324298d486c3438595835f95b';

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

// WHATDISK.COM: finds which disk is in the drive that it was started from, again and again: it reads the first byte of
// DISK.DAT there, and each time that it finds another one than before, it writes WHICH_FOUND over the file's second byte and
// fills the even lines' half of the CGA's video memory in its 320 x 200 four-colour mode with the first. What DOS fails for
// want of a disk (its critical error, INT 24h) it tries again.
export const WHICH_FOUND = 0x5A;
export function whichProgram(): Uint8Array {
  const a = new Asm(0x100);
  a.mov('ax', 0x2524).db(0xBA).dwLabel('failed').int(0x21);
  a.mov('ax', 0x0004).int(0x10);
  a.label('again').mov('ax', 0x3D02).db(0xBA).dwLabel('name').int(0x21).j('jc', 'again'); // open it to read and write
  a.mov('bx', 'ax').mov('ah', 0x3F).mov('cx', 1).db(0xBA).dwLabel('byte').int(0x21).j('jc', 'close'); // read 1 byte
  a.db(0xBE).dwLabel('byte').lodsb().db(0x3A, 0x04).j('jz', 'close'); // compare it with the byte after it, the last found
  a.db(0x88, 0x04); // which it becomes
  a.db(0x50).mov('ah', 0x40).mov('cx', 1).db(0xBA).dwLabel('found').int(0x21).db(0x58); // write 1 byte
  a.mov('dx', 0xB800).mov('es', 'dx').xor('di', 'di').mov('cx', 8000).cld().rep().stosb();
  a.label('close').mov('ah', 0x3E).int(0x21).jmp('again');
  a.label('failed').db(0xB0, 0x03, 0xCF); // the critical error handler: fail the call
  a.label('name').db(...new TextEncoder().encode('DISK.DAT'), 0);
  a.label('found').db(WHICH_FOUND);
  a.label('byte').db(0, 0);
  return a.build();
}
// A 360 KB disk with WHATDISK.COM whose DISK.DAT starts with `byte`.
export const whichDisk = (byte: number): Uint8Array => writeFiles(blankDisk(368640), [{ path: 'WHATDISK.COM', bytes: whichProgram() }, { path: 'DISK.DAT', bytes: Uint8Array.of(byte, 0) }]);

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
export const KQ3_EGA_ROOM_1 = 'ac196892175b114e65d395576923ebba0f5baebc1cae18820b7bdcfe2973d49b';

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

// CGA.COM: draws in CGA's mode 4 (320 x 200, 4 colours) on an EGA or a VGA, through the BIOS and directly. It sets mode 4
// (INT 10h AX = 0004h); fills the even lines' bank (B800:0000) with bytes 1Bh, pixels 0, 1, 2, 3 from the left, and
// the odd lines' bank (B800:2000) with E4h, pixels 3, 2, 1, 0; writes pixel (319, 199) in colour 2 (AH = 0Ch) and
// reads it back (AH = 0Dh); then, when it read 2, waits.
export function cgaProgram(): Uint8Array {
  const a = new Asm(0x100);
  a.mov('ax', 0x0004).int(0x10);
  a.mov('ax', 0xB800).mov('es', 'ax').xor('di', 'di').cld();
  a.mov('al', 0x1B).mov('cx', 8000).rep().stosb();
  a.mov('di', 0x2000).mov('al', 0xE4).mov('cx', 8000).rep().stosb();
  a.mov('ax', 0x0C02).mov('bh', 0).mov('cx', 319).mov('dx', 199).int(0x10);
  a.mov('ax', 0x0D00).mov('bh', 0).mov('cx', 319).mov('dx', 199).int(0x10);
  a.cmp('al', 2).j('jne', 'wrong');
  a.label('wait').jmp('wait');
  a.label('wrong').mov('ax', 0x0003).int(0x10).jmp('wait');
  return a.build();
}
export const cgaFolder = (): FolderFile[] => [{ path: 'CGA.COM', bytes: cgaProgram() }];
// The colour index of pixel (x, y) that CGA.COM leaves, and the colour of each of mode 4's colour indices on each card:
// the palette registers of IBM's BIOS for mode 4 (00h, 13h, 15h, 17h), on the EGA as the Color Display shows them (bits
// 0, 1, 2 and 4 blue, green, red and intensity) and on the VGA through the EGA's 64 colours in the DAC (bits 0, 1, 2
// blue, green and red at two thirds, bits 3, 4, 5 at one third).
export const cgaPixel = (x: number, y: number): number => (x === 319 && y === 199 ? 2 : y % 2 === 0 ? x & 3 : 3 - (x & 3));
export const cgaColour = (card: 'ega' | 'vga', i: number): number => {
  const e = [0x00, 0x13, 0x15, 0x17][i];
  if (card === 'ega') return [0x000000, 0x0000AA, 0x00AA00, 0x00AAAA, 0xAA0000, 0xAA00AA, 0xAA5500, 0xAAAAAA, 0x555555, 0x5555FF, 0x55FF55, 0x55FFFF, 0xFF5555, 0xFF55FF, 0xFFFF55, 0xFFFFFF][((e >> 1) & 8) | (e & 7)];
  const six = (bit: number) => ((e >> bit) & 1) * 42 + ((e >> (bit + 3)) & 1) * 21;
  const eight = (v: number) => (v << 2) | (v >> 4);
  return (eight(six(2)) << 16) | (eight(six(1)) << 8) | eight(six(0));
};

// MODE10.COM: sets mode 10h (INT 10h AX = 0010h), 640 x 350 in 16 colours, then fills 16 bands of 22 lines (the last
// cut to 20 by the picture's end), band k in colour k through set/reset, and waits.
export function mode10Program(): Uint8Array {
  const a = new Asm(0x100);
  a.mov('ax', 0x0010).int(0x10);
  a.mov('ax', 0xA000).mov('es', 'ax').xor('di', 'di').cld();
  a.mov('dx', 0x3CE).mov('ax', 0x0F01).out('dx', 'ax'); // set/reset enabled on every plane
  a.xor('bl', 'bl');
  a.label('band');
  a.mov('al', 0).mov('ah', 'bl').out('dx', 'ax'); // set/reset: colour BL
  a.mov('cx', 22 * 80).rep().stosb();
  a.inc('bl').cmp('bl', 16).j('jne', 'band');
  a.label('wait').jmp('wait');
  return a.build();
}
export const mode10Folder = (): FolderFile[] => [{ path: 'MODE10.COM', bytes: mode10Program() }];
// The colour of the band of line y that MODE10.COM leaves: the palette register of IBM's BIOS for mode 10h, as the
// Enhanced Color Display shows the EGA's 64 colours (bits 0, 1, 2 blue, green and red at AAh, bits 3, 4, 5 at 55h),
// and as the VGA shows them from the DAC that UGM's VGA BIOS loads.
export const mode10Colour = (y: number): number => {
  const e = [0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x14, 0x07, 0x38, 0x39, 0x3A, 0x3B, 0x3C, 0x3D, 0x3E, 0x3F][Math.floor(y / 22)];
  const level = (bit: number) => ((e >> bit) & 1) * 0xAA + ((e >> (bit + 3)) & 1) * 0x55;
  return (level(2) << 16) | (level(1) << 8) | level(0);
};

// How many seconds VGA.COM takes to have drawn, read back and marked its result, from power on, with the setup "A DOS
// game in 256 colours".
export const VGA_SECONDS = 25;

// King's Quest IV as the King's Quest Collection (Steam) has it, with its own RESOURCE.CFG (MCGA320.DRV, ADL.DRV, a
// mouse driver the folder lacks, ARM.DRV, `directory = \SIERRA\kq4`).
export const KQ4: OwnFile[] = [
  { name: 'ADL.DRV', bytes: 8896, sha256: '7a0604604c2688209dfb846a88527e6089fe21e27645f78c9774d23f47edad23' },
  { name: 'EGA320.DRV', bytes: 1952, sha256: '1c134ec896509f243a5dcc85e8f51389649a0001f27d841a015aa26016c7993e' },
  { name: 'EXISTS.COM', bytes: 574, sha256: '36cd8fca11efe7c21b29f67164273462c54b836526d4c931aa49a61c22401767' },
  { name: 'IBMKBD.DRV', bytes: 446, sha256: '8b2697e846cc103a8b3e3386b0444f2155f569c1703c0bdb8dfa4ed2cec8bc52' },
  { name: 'JOYSTICK.DRV', bytes: 500, sha256: 'c180d5ddb70432feb460888e2a412ad90276461c7ca65dbc810d7affd03d2ae4' },
  { name: 'MCGA320.DRV', bytes: 1626, sha256: '9228947473175ee632238779f65da4296757389bad5715b743ec59e62b56dc89' },
  { name: 'MT32.DRV', bytes: 3056, sha256: 'f803dcf62c10d6159bc1791f7a4a5d72148010d86996a4a89ed2e05d88ea9a15' },
  { name: 'RESOURCE.001', bytes: 452523, sha256: '9ab59fd361281a7691711277398ff684b092c81e35a3c8262d84f09a5b122145' },
  { name: 'RESOURCE.002', bytes: 536573, sha256: 'e99f81af1f3452c483c02f702d6626959a41f5ef4a7900200eff408ae28d6392' },
  { name: 'RESOURCE.003', bytes: 707591, sha256: 'fb99fb3dad460d5a46c3f13ca66ee1fed7c7f1646d99873353afd44260d4ab99' },
  { name: 'RESOURCE.004', bytes: 479562, sha256: '553e65ade9213bbad844cf1189fb4211ca149644d47fea92d2aeded3b1888e29' },
  { name: 'RESOURCE.CFG', bytes: 211, sha256: 'f86faf4ba66fb743aa1619212c3711939ba7d004856e803314b75517c5174fd5' },
  { name: 'RESOURCE.MAP', bytes: 7476, sha256: '2fdbd5c6c90871ecfd83f15fdde7c210e44a88961b9b9a3a3c041b0bba880733' },
  { name: 'SCIV.EXE', bytes: 75075, sha256: 'e81ff6056f739551f98be7a55b36db8449d51baac30d05934a8a27b31f287179' },
  { name: 'SIERRA.COM', bytes: 538, sha256: '79ab4fd67a6d61bcb76acd4e9df0a4a6a59299f94c111e500bbd88402a4d4d0d' },
  { name: 'STD.DRV', bytes: 2468, sha256: 'e73b890c8f2315111f0c4a201dbe5af118869e413cdd476066c3bb433a6fe493' },
  { name: 'VIEW.653', bytes: 1274, sha256: 'b577aa10339869dcc5f38500b6c26d558385fef55628d76a327bc72128ab0a0f' },
  { name: 'VIEW.997', bytes: 66, sha256: 'ece6025aff19cc31730992a17bef150d25c1d0193864a800982ccc9c55bfc9ac' },
];

// King's Quest IV's reference card, as the King's Quest Collection (Steam) has it (Manuals/KQ4_ref_Card.pdf): scanned
// pages, the first of which holds the answer key to King's Quest IV's copy protection. The collection's manual
// (Manuals/KQManual.pdf) prints the same key at the end of King's Quest IV's section (the PDF's page 26); the key's
// pages are those of King's Quest IV's original manual, which the collection does not print with its page numbers,
// so the key is how a player holding these files answers.
export const KQ4_CARD: OwnFile = { name: 'KQ4_ref_Card.pdf', bytes: 960958, sha256: '39f8591c40db1bcb28a5199c865b5d1d0b11a8c512cd730f2ea60361b25f288c' };

// King's Quest IV on the setup "A DOS game in 256 colours", started with SIERRA: by KQ4_ASKED seconds from power on its
// copy protection asks for one word of the original manual, chosen at random, the random numbers seeded from the
// clock. The question waits for the answer, whose letters are typed from then, each held for a tenth of a second and
// then let go for a tenth, then Enter; KQ4_PAST_AFTER seconds after Enter is let go the game has gone past the question
// to Sierra's logo, the frame whose RGBA has the SHA-256 KQ4_PAST.
export const KQ4_ASKED = 64;
export const KQ4_PAST_AFTER = 8.6;
export const KQ4_PAST = 'c23bc023d0a3fb4c70c4cdc07c83dbc697b29f9352fd9695af359f2523514755';

// The game started KQ4_DELAYS seconds later (WAIT.COM before it), so that the clock seeds other questions; each start
// is asked at KQ4_ASKED seconds plus its delay.
export const KQ4_DELAYS = [0, 1, 2, 3];

// The place of a word that King's Quest IV's copy protection asks for, as the question names it and as a row of the
// key gives it: the section of the manual (a page, the overview, a tip, or the verb list), the page's or tip's number,
// the paragraph's number, which word of the paragraph (from 1, or the last), whether the word is counted in a
// sentence, and, in the verb list, the letter the word starts with.
export type Kq4Place = { section: 'page' | 'overview' | 'tip' | 'verb list'; number?: number; paragraph?: number; word?: number | 'last'; sentence?: true; letter?: string };

// The characters of the key's cells left of its words: figures and the letters of "pp", "w", "last" and "sen".
export const KQ4_KEY_CELLS = '0123456789lastwenp';

// The key as a player reads it from the card's first page (`table`, as manual.ts's readTable reads it with the
// characters KQ4_KEY_CELLS): each row's place and word. The table has sections, each headed by its name (PAGE,
// OVERVIEW, TIPS) above its first row; a row is in the section whose heading comes last before it in reading order
// (blocks from the left, rows from the top). A row's three cells are its page or tip number (none in the overview),
// its paragraph ("2pp"; "last" here means the last word, with no paragraph) and its word ("8w", "lastw", a "sen" after
// it counting in a sentence). The row whose line also holds the words "verb list" is the verb list's: the last word
// starting with the letter quoted on that line. The legacy engine reads a "1" as "l", sometimes reads "pp" as "99",
// "119" or "139", and sometimes reads a stray mark before a figure; so a page's or tip's number is the cell's last
// figure, a paragraph's the figure just before the glyphs read for "pp" (the key's page, tip and paragraph numbers
// have one figure each), and a word's the figures before its "w".
export function kq4Key(table: Awaited<ReturnType<typeof import('./manual.ts').readTable>>): { place: Kq4Place; word: string }[] {
  const { rows, words, blocks, em } = table;
  const blockOf = (x: number) => blocks.findIndex((b) => x >= b.left - em && x < b.right);
  const mid = (w: { box: { y0: number; y1: number } }) => (w.box.y0 + w.box.y1) / 2;
  const SECTIONS: Record<string, Kq4Place['section']> = { PAGE: 'page', OVERVIEW: 'overview', TIPS: 'tip' };
  const heads = words.filter((w) => w.text in SECTIONS).map((w) => ({ section: SECTIONS[w.text], block: blockOf(w.box.x0), y: mid(w) }));
  const before = (a: { block: number; y: number }, b: { block: number; y: number }) => a.block < b.block || (a.block === b.block && a.y < b.y);
  const figures = (cell: string) => cell.replace(/l/g, '1').replace(/\s/g, '');
  const key: { place: Kq4Place; word: string }[] = [];
  for (const row of rows) {
    if (!/^[A-Z]{2,}$/.test(row.last) || row.last === 'WORD' || heads.some((h) => h.block === row.block && Math.abs(h.y - row.y) <= em)) continue;
    const head = heads.filter((h) => before(h, row)).sort((a, b) => (before(a, b) ? 1 : -1))[0];
    if (!head) continue;
    const line = words.filter((w) => blockOf(w.box.x0) === row.block && Math.abs(mid(w) - row.y) <= em / 2);
    if (line.some((w) => /^verb$/i.test(w.text))) {
      const letter = line.map((w) => /^["'\u2018\u2019\u201c\u201d]+([A-Za-z])["'\u2018\u2019\u201c\u201d]+$/.exec(w.text)?.[1]).find((x) => x);
      const last = line.some((w) => /^last$/i.test(w.text));
      key.push({ place: { section: 'verb list', ...(last ? { word: 'last' as const } : {}), ...(letter ? { letter: letter.toUpperCase() } : {}) }, word: row.last });
      continue;
    }
    const [n = '', p = '', w = ''] = row.cells;
    const place: Kq4Place = { section: head.section };
    const number = /(\d)\D*$/.exec(figures(n))?.[1];
    if (number !== undefined) place.number = Number(number);
    const para = figures(p);
    if (/^1a/.test(para)) place.word = 'last';
    else {
      const m = /(\d)(?:pp|p9|9p|99|119|139)$/.exec(para);
      if (m) place.paragraph = Number(m[1]);
    }
    const wc = figures(w);
    if (/^1as/.test(wc)) place.word = 'last';
    else {
      const m = /^(\d+)w/.exec(wc);
      if (m) place.word = Number(m[1]);
    }
    if (/sen/.test(w)) place.sentence = true;
    key.push({ place, word: row.last });
  }
  return key;
}

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth'];

// The place that a question names, by its own words (`lines`, the screen's text as checks/sci.ts's sci0ScreenLines
// reads it exactly, in the game's own font): its section is the verb list when it names a verb list, else the
// overview, a tip or a page, whichever it names; a number names the page, tip, paragraph or word when it follows that
// noun ("page 4", "paragraph #2", "word number 7") or, as an ordinal ("7th", "seventh"), comes before it ("the seventh
// word"); "last" before "word" names the last word; a sentence named counts the word in a sentence; in the verb list,
// the letter is the one quoted or named after "letter" or "with". Null when it names no section.
export function kq4Question(lines: string[]): Kq4Place | null {
  const text = ` ${lines.join(' ').toLowerCase().replace(/[\u2018\u2019\u201c\u201d]/g, '"').replace(/\s+/g, ' ')} `;
  const section: Kq4Place['section'] | null = /\bverbs?\b/.test(text) ? 'verb list' : /\boverview\b/.test(text) ? 'overview' : /\btips?\b/.test(text) ? 'tip' : /\bpage\b/.test(text) ? 'page' : null;
  if (!section) return null;
  const ordinal = (s: string): number | 'last' | undefined => {
    if (s === 'last') return 'last';
    const m = /^(\d+)(?:st|nd|rd|th)$/.exec(s);
    if (m) return Number(m[1]);
    const i = ORDINALS.indexOf(s);
    return i >= 0 ? i + 1 : undefined;
  };
  const of = (noun: string): number | 'last' | undefined => {
    const after = new RegExp(`\\b${noun}s?\\s*(?:#|no\\.?|number)?\\s*(\\d+)\\b`).exec(text);
    if (after) return Number(after[1]);
    for (const m of text.matchAll(new RegExp(`\\b([a-z0-9]+)\\s+${noun}\\b`, 'g'))) {
      const v = ordinal(m[1]);
      if (v !== undefined) return v;
    }
    return undefined;
  };
  const place: Kq4Place = { section };
  const number = section === 'page' ? of('page') : section === 'tip' ? of('tip') : undefined;
  if (typeof number === 'number') place.number = number;
  const paragraph = of('paragraph');
  if (typeof paragraph === 'number') place.paragraph = paragraph;
  const word = of('word');
  if (word !== undefined) place.word = word;
  if (/\bsentence\b/.test(text)) place.sentence = true;
  if (section === 'verb list') {
    const letter = /"([a-z])"/.exec(text)?.[1] ?? /\b(?:letter|with)\s+([a-z])\b/.exec(text)?.[1];
    if (letter) place.letter = letter.toUpperCase();
  }
  return place;
}

// The word that answers a question asking for `place`, as a player holding the key takes it: the word of the key's one
// row whose place is that place, in its section, number (but the verb list's), paragraph, word, sentence and letter.
// When no row, or rows with different words, have that place, the question cannot be answered from the key, and this
// says which place it asks for. Nothing in this repository holds the word.
export function kq4Answer(key: { place: Kq4Place; word: string }[], place: Kq4Place): string {
  const same = (a: Kq4Place, b: Kq4Place) => a.section === b.section && (a.section === 'verb list' || a.number === b.number) &&
    a.paragraph === b.paragraph && a.word === b.word && a.sentence === b.sentence && a.letter === b.letter;
  const found = new Set(key.filter((k) => same(k.place, place)).map((k) => k.word));
  if (found.size !== 1) throw new Error(`the key has ${found.size} words for the place the question asks for: ${JSON.stringify(place)}`);
  return [...found][0].toLowerCase();
}

// WAIT.COM: waits `ticks` ticks of the BIOS's clock (the count at 0040:006Ch, 18.2 a second), then ends.
export function waitProgram(ticks: number): Uint8Array {
  const a = new Asm(0x100);
  a.mov('ax', 0x40).mov('es', 'ax').mov('bx', word(mem('', 0x6C, 'es')));
  a.label('wait').mov('ax', word(mem('', 0x6C, 'es'))).sub('ax', 'bx').cmp('ax', ticks).j('jb', 'wait');
  a.mov('ax', 0x4C00).int(0x21);
  return a.build();
}

// A folder with WAIT.COM, waiting `seconds`, and RUN.BAT, which runs it and then `command`.
export const withWait = (files: FolderFile[], command: string, seconds: number): FolderFile[] =>
  [...files, { path: 'WAIT.COM', bytes: waitProgram(Math.round(seconds * 18.2065)) }, { path: 'RUN.BAT', bytes: new TextEncoder().encode(`WAIT\r\n${command}\r\n`) }];

// Space Quest III as the Space Quest Collection (Steam) has it, with its own RESOURCE.CFG (MCGA320.DRV, SNDBLAST.DRV,
// a mouse driver the folder lacks, ARM.DRV).
export const SQ3: OwnFile[] = [
  { name: 'ADL.DRV', bytes: 9778, sha256: 'ac9cdb758169e0bab24f33f65861e51e0dceb573c7421e47cf0f6b96cc5b455c' },
  { name: 'CMS.DRV', bytes: 5825, sha256: '7488c99d03535f43108fb28326c348a1976e44dc2a48a348c7b079232bcfeb2d' },
  { name: 'DEFAULT.CFG', bytes: 219, sha256: '7db20971c17c5390bd33e086a8d5cdb0682446b18c8b33fba8b4f46b81f6c0e0' },
  { name: 'EGA320.DRV', bytes: 1952, sha256: '1c134ec896509f243a5dcc85e8f51389649a0001f27d841a015aa26016c7993e' },
  { name: 'IBMKBD.DRV', bytes: 446, sha256: '8b2697e846cc103a8b3e3386b0444f2155f569c1703c0bdb8dfa4ed2cec8bc52' },
  { name: 'JOYSTICK.DRV', bytes: 541, sha256: 'e245eb3639d60f02c682aad684f5b36969c26a0a5ff4ad08b536894d0f628d27' },
  { name: 'MCGA320.DRV', bytes: 1626, sha256: '9228947473175ee632238779f65da4296757389bad5715b743ec59e62b56dc89' },
  { name: 'MT32.DRV', bytes: 3179, sha256: '5e9467ae15c26dcc79392b0c879f263f7aab8cbd2569a21d96ed04f0fe8907f7' },
  { name: 'RESOURCE.001', bytes: 490247, sha256: 'a8a3aa34df74d7e2425293ad8dee52d1d31e21338d6402a49dd0ffd380e3a47a' },
  { name: 'RESOURCE.002', bytes: 715777, sha256: '88c064e7c5b02b7b30c4b2c720eb5aed2344f73378b77bc103824a276609f01c' },
  { name: 'RESOURCE.003', bytes: 703370, sha256: '17829237d60bba989d56913d22ea51971de7b6e471654a930e4c60db7312cc29' },
  { name: 'RESOURCE.CFG', bytes: 215, sha256: 'ca2ac2b0dacededd8a6d18add4d53db7e476f0e24fc74d37eeb84f962d5ad301' },
  { name: 'RESOURCE.MAP', bytes: 5730, sha256: '9075d55e53cee2f70b75404bb215c5a37cfc2bb8803896706179a10b099efb42' },
  { name: 'SCIV.EXE', bytes: 76609, sha256: '897c28ea6d457ceb4c84cc9d0c6b04067f4d0dcc1743a09f06285da680a31be0' },
  { name: 'SIERRA.COM', bytes: 538, sha256: '79ab4fd67a6d61bcb76acd4e9df0a4a6a59299f94c111e500bbd88402a4d4d0d' },
  { name: 'SIERRA.INF', bytes: 604, sha256: '5cd87500185dd28fcfd83e6320db900d815f48446116d36cf83628700b15a909' },
  { name: 'SNDBLAST.DRV', bytes: 9778, sha256: 'ac9cdb758169e0bab24f33f65861e51e0dceb573c7421e47cf0f6b96cc5b455c' },
  { name: 'SQ3.bat', bytes: 172, sha256: '2eb4d737a43c37e7f5f1c33d0baa1d484786c438b8b7dbaa6e8d19ef740cf3ca' },
  { name: 'STD.DRV', bytes: 2466, sha256: '616ea3a4702972e9d5bf01a12a2bd57b3699ef36ad7ee73e03d7b2e90244ca87' },
  { name: 'VERSION', bytes: 7, sha256: '39da2900e866ee91ce45c9563de6e7195df6a5e7bd972b1cc4fdabe997df17bb' },
  { name: 'webcache.zip', bytes: 184, sha256: '719d7915c5b66c5c664cdfe381530995b78ec0e87be743bf6d2794f3fe108d28' },
];

// Space Quest III on the setup "A DOS game in 256 colours", started with SIERRA: Sierra's logo is drawn by about
// 100 seconds from power on and waits for a key; the space bar at SQ3_KEYS (held a tenth of a second) goes to the
// title, then to the first room, the garbage freighter, with the game's opening message and the game's mouse cursor
// (the setup's machine has a mouse, and CuteMouse is loaded before the game), which at SQ3_SECONDS is the frame whose
// RGBA has the SHA-256 SQ3_ROOM_1.
export const SQ3_KEYS: [number, number][] = [[102, 56]];
export const SQ3_SECONDS = 175;
export const SQ3_ROOM_1 = '1426bb5c07786ee6fd7575bce5c3e2bd3ab439d069b835b6fd1dbd6836dd06f4';

// Writes `val` to the YM3812's register `reg` at ports 388h-389h, reading the status 6 times after the address and 35
// times after the data, the waits the AdLib programming guide asks for: as a subroutine of a program, with AH the
// register and AL the value; it leaves DX at 388h.
function oplWrite(a: Asm): void {
  a.label('opl').push('ax').mov('dx', 0x388).mov('al', 'ah').out('dx', 'al');
  a.mov('cx', 6).label('opl_a').in('al', 'dx').j('loop', 'opl_a');
  a.pop('ax').inc('dx').out('dx', 'al').dec('dx');
  a.mov('cx', 35).label('opl_d').in('al', 'dx').j('loop', 'opl_d').ret();
}

// The colour of every pixel that ADLIB.COM and SB.COM leave in the VGA's mode 13h: 2 when they found the card as its
// documentation says, else 1.
export const FOUND = 2;

// ADLIB.COM: finds an AdLib card as its programming guide says: it clears both timers' flags (register 4 = 60h, then
// 80h), reads the status (its bits 7..5 must be 0), starts timer 1 at FFh (register 2 = FFh, register 4 = 21h), waits
// at least 80 us (200 reads of the status), reads the status again (its bits 7..5 must be C0h, timer 1 overflowed),
// and clears the flags again. Then it plays A at 440 Hz (block 4, frequency number 244h) on channel 0, its carrier a
// sine of attack rate 15 that holds, its modulator at the least level (total level 63), sets the VGA's mode 13h and
// fills the screen with FOUND, or 1 when the card was not found; then waits.
export function adlibProgram(): Uint8Array {
  const a = new Asm(0x100);
  const w = (reg: number, val: number) => a.mov('ax', (reg << 8) | val).call('opl');
  w(4, 0x60);
  w(4, 0x80);
  a.in('al', 'dx').mov('bl', 'al');
  w(2, 0xFF);
  w(4, 0x21);
  a.mov('cx', 200).label('delay').in('al', 'dx').j('loop', 'delay');
  a.in('al', 'dx').mov('bh', 'al');
  w(4, 0x60);
  w(4, 0x80);
  a.and('bl', 0xE0).j('jnz', 'fail').and('bh', 0xE0).cmp('bh', 0xC0).j('jne', 'fail');
  for (const [reg, val] of [[0x20, 0x01], [0x23, 0x01], [0x40, 0x3F], [0x43, 0x00], [0x60, 0xF0], [0x63, 0xF0], [0x80, 0x00], [0x83, 0x00], [0xC0, 0x00], [0xA0, 0x44], [0xB0, 0x32]]) w(reg, val);
  a.mov('al', FOUND).jmp('mark');
  a.label('fail').mov('al', 1);
  a.label('mark').push('ax').mov('ax', 0x0013).int(0x10).pop('ax');
  a.mov('dx', 0xA000).mov('es', 'dx').xor('di', 'di').mov('cx', 64000).cld().rep().stosb();
  a.label('wait').jmp('wait');
  oplWrite(a);
  return a.build();
}
export const adlibFolder = (): FolderFile[] => [{ path: 'ADLIB.COM', bytes: adlibProgram() }];

// SB.COM: finds a Sound Blaster at 220h as Creative's hardware programming guide says, and plays digital sound by DMA.
// It resets the DSP (1, then 0, to 226h), waits for its read buffer (bit 7 of 22Eh) and reads AAh from 22Ah; asks for
// the version (E1h) and reads 02h and 01h; sets its interrupt's handler (interrupt 7, vector 0Fh: it reads 22Eh to
// acknowledge, counts each interrupt in the word at 0000:04F0, and ends the interrupt at the 8259) and unmasks it; turns
// the speaker on (D1h); sets the sample period to 125 us (40h, 131: 8000 samples a second); fills 8000 bytes, that no
// 64 KB boundary crosses, with a 500 Hz square wave (8 bytes of C0h, then 8 of 40h); sets DMA channel 1 to read them
// again and again (mode 59h, its page at 83h); and plays them as blocks of 4000 bytes (48h, then 1Ch), so that the DSP
// interrupts twice a second. It sets the VGA's mode 13h and fills the screen with FOUND, or 1 when the DSP did not
// answer as the guide says; then waits.
export const SB_IRQ_COUNT = 0x4F0;
export function sbProgram(): Uint8Array {
  const a = new Asm(0x100);
  const dspOut = (v: number) => a.mov('al', v).call('dsp_w');
  // Reset: 1 to 226h, at least 3 us, then 0.
  a.mov('dx', 0x226).mov('al', 1).out('dx', 'al').in('al', 'dx').in('al', 'dx').in('al', 'dx').mov('al', 0).out('dx', 'al');
  a.call('dsp_r').cmp('al', 0xAA).j('jne', 'fail_near');
  dspOut(0xE1);
  a.call('dsp_r').cmp('al', 0x02).j('jne', 'fail_near');
  a.call('dsp_r').cmp('al', 0x01).j('je', 'found');
  a.label('fail_near').jmp('fail');
  a.label('found');
  // The handler of interrupt 7.
  a.cli().xor('ax', 'ax').mov('es', 'ax').mov(word(mem('', SB_IRQ_COUNT, 'es')), 'ax');
  a.db(0xBA).dwLabel('isr').mov(word(mem('', 0x3C, 'es')), 'dx').mov('dx', 'cs').mov(word(mem('', 0x3E, 'es')), 'dx');
  a.in('al', 0x21).and('al', 0x7F).out(0x21, 'al').sti();
  dspOut(0xD1);
  dspOut(0x40);
  dspOut(131);
  // The buffer's linear address in BX (its 64 KB page) and AX, moved to the next page if 8000 bytes would cross it.
  a.mov('ax', 'cs').mov('bx', 'ax').mov('cl', 4).shl('ax', 'cl').mov('cl', 12).shr('bx', 'cl');
  a.db(0x05).dwLabel('buf').j('jnc', 'no_carry').inc('bx').label('no_carry'); // ADD AX, offset buf
  a.mov('dx', 'ax').add('dx', 8000).j('jnc', 'placed').xor('ax', 'ax').inc('bx').label('placed');
  a.push('ax').push('bx');
  // Fill it, through ES:DI.
  a.mov('dx', 'bx').mov('cl', 12).shl('dx', 'cl').mov('si', 'ax').mov('cl', 4).shr('si', 'cl').or('dx', 'si').mov('es', 'dx');
  a.mov('di', 'ax').and('di', 15).cld().mov('bp', 500);
  a.label('fill').mov('cx', 8).mov('al', 0xC0).rep().stosb().mov('cx', 8).mov('al', 0x40).rep().stosb().dec('bp').j('jnz', 'fill');
  // DMA channel 1: masked, mode 59h (single, auto-initialize, read from memory), address, count 7999, page; unmasked.
  a.pop('bx').pop('ax');
  a.mov('dx', 'ax').mov('al', 0x05).out(0x0A, 'al').out(0x0C, 'al').mov('al', 0x59).out(0x0B, 'al');
  a.mov('al', 'dl').out(0x02, 'al').mov('al', 'dh').out(0x02, 'al');
  a.mov('al', 7999 & 0xFF).out(0x03, 'al').mov('al', 7999 >> 8).out(0x03, 'al');
  a.mov('al', 'bl').out(0x83, 'al').mov('al', 0x01).out(0x0A, 'al');
  dspOut(0x48);
  dspOut(3999 & 0xFF);
  dspOut(3999 >> 8);
  dspOut(0x1C);
  a.mov('al', FOUND).jmp('mark');
  a.label('fail').mov('al', 1);
  a.label('mark').push('ax').mov('ax', 0x0013).int(0x10).pop('ax');
  a.mov('dx', 0xA000).mov('es', 'dx').xor('di', 'di').mov('cx', 64000).cld().rep().stosb();
  a.label('wait').jmp('wait');
  // Writes AL to the DSP once its write buffer is free (bit 7 of 22Ch clear).
  a.label('dsp_w').push('ax').mov('dx', 0x22C).label('dsp_w_busy').in('al', 'dx').test('al', 0x80).j('jnz', 'dsp_w_busy');
  a.pop('ax').out('dx', 'al').ret();
  // Reads a byte of the DSP into AL once its read buffer holds one (bit 7 of 22Eh set), or FFh after 65535 tries.
  a.label('dsp_r').mov('dx', 0x22E).mov('cx', 0xFFFF).label('dsp_r_wait').in('al', 'dx').test('al', 0x80).j('jnz', 'dsp_r_ready');
  a.j('loop', 'dsp_r_wait').mov('al', 0xFF).ret();
  a.label('dsp_r_ready').mov('dx', 0x22A).in('al', 'dx').ret();
  a.label('isr').push('ax').push('dx').push('ds').xor('ax', 'ax').mov('ds', 'ax').inc(word(mem('', SB_IRQ_COUNT)));
  a.mov('dx', 0x22E).in('al', 'dx').mov('al', 0x20).out(0x20, 'al').pop('ds').pop('dx').pop('ax').iret();
  a.label('buf');
  return a.build();
}
export const sbFolder = (): FolderFile[] => [{ path: 'SB.COM', bytes: sbProgram() }];

// MOUSE.COM: reads the mouse through its driver's INT 33h, as Microsoft's mouse driver defines the interrupt. It
// resets the driver (AX = 0000h), which answers FFFFh and the number of buttons, and keeps both at MOUSE_RESET; sets
// the VGA's mode 0Eh (640 x 200, where the driver's position is the pixel's); shows the cursor (AX = 0001h); then
// again and again reads the buttons and the position (AX = 0003h: BX, CX, DX) into MOUSE_STATE, without end.
export const MOUSE_RESET = 0x4F0; // AX, BX of the reset
export const MOUSE_STATE = 0x4F4; // BX (buttons), CX (column), DX (row)
export function mouseProgram(): Uint8Array {
  const a = new Asm(0x100);
  a.xor('ax', 'ax').int(0x33).xor('cx', 'cx').mov('es', 'cx');
  a.mov(word(mem('', MOUSE_RESET, 'es')), 'ax').mov(word(mem('', MOUSE_RESET + 2, 'es')), 'bx');
  a.mov('ax', 0x000E).int(0x10).mov('ax', 1).int(0x33);
  a.label('read').mov('ax', 3).int(0x33).xor('ax', 'ax').mov('es', 'ax');
  a.mov(word(mem('', MOUSE_STATE, 'es')), 'bx').mov(word(mem('', MOUSE_STATE + 2, 'es')), 'cx').mov(word(mem('', MOUSE_STATE + 4, 'es')), 'dx');
  a.jmp('read');
  return a.build();
}
export const mouseFolder = (): FolderFile[] => [{ path: 'MOUSE.COM', bytes: mouseProgram() }];

// MOUSELOG.COM: a resident program that counts the calls of INT 33h by function (AX = 0000h to 003Fh), to see which of
// the mouse driver's functions a program uses, and passes each call on to the driver. It keeps its segment in the
// word at 0000:MOUSELOG_SEGMENT and the counts, a word each, from MOUSELOG_TABLE in that segment. Loaded after the
// driver and before the program, it changes nothing that the program sees but the memory it takes.
export const MOUSELOG_SEGMENT = 0x4FE;
export const MOUSELOG_TABLE = 0x107;
export function mouseLogProgram(): Uint8Array {
  const a = new Asm(0x100);
  a.jmp('install');
  a.label('old').dw(0, 0); // the driver's vector
  a.label('table');
  for (let i = 0; i < 64; i++) a.dw(0);
  a.label('handler');
  a.db(0x3D, 0x40, 0x00); // CMP AX, 40h
  a.db(0x73, 0x0B); // JAE chain, past the next 11 bytes
  a.db(0x53, 0x89, 0xC3, 0xD1, 0xE3); // PUSH BX; MOV BX, AX; SHL BX, 1
  a.db(0x2E, 0xFF, 0x87).dwLabel('table'); // INC WORD CS:[BX + table]
  a.db(0x5B); // POP BX
  a.db(0x2E, 0xFF, 0x2E).dwLabel('old'); // chain: JMP FAR CS:[old]
  a.label('install');
  a.mov('ax', 0x3533).int(0x21);
  a.db(0x2E, 0x89, 0x1E).dwLabel('old').db(0x2E, 0x8C, 0x06).dw(0x105); // MOV CS:[old], BX; MOV CS:[old + 2], ES
  a.db(0xBA).dwLabel('handler').mov('ax', 0x2533).int(0x21);
  a.xor('ax', 'ax').mov('es', 'ax').mov('ax', 'cs').mov(word(mem('', MOUSELOG_SEGMENT, 'es')), 'ax');
  // Keep the program up to `install`, in paragraphs from the PSP.
  a.db(0xBA).dwLabel('install').mov('cl', 4).shr('dx', 'cl').inc('dx').mov('ax', 0x3100).int(0x21);
  const bytes = a.build();
  // The table where MOUSELOG_TABLE says: the jump is 3 bytes and the vector 4.
  if (bytes[3 + 4 + 128] !== 0x3D) throw new Error('MOUSELOG.COM\'s table is not at MOUSELOG_TABLE');
  return bytes;
}

// Space Quest III and King's Quest IV on the setup with the mouse, whose CuteMouse makes the boot about 1.1 s longer,
// with MOUSELOG.COM before the game: the space bar at SQ3_MOUSE_KEYS, and the game's first room (with its opening
// message) at SQ3_MOUSE_SECONDS; King's Quest IV's copy-protection question at KQ4_MOUSE_SECONDS.
export const SQ3_MOUSE_KEYS: [number, number][] = [[105, 56]];
export const SQ3_MOUSE_SECONDS = 180;
export const KQ4_MOUSE_SECONDS = 66;

// How long MOUSE.COM takes to be reading the mouse, from power on, with the setup "A DOS game in 256 colours".
export const MOUSE_SECONDS = 25;

// How many seconds ADLIB.COM and SB.COM take to have found their card and be playing, from power on, with their
// setups.
export const CARD_SECONDS = 26;

// The machines of the PC setups whose speed is checked, each with its setup and the program that its speed check runs,
// written for this project and keeping the processor busy and the machine's cards working, as a game does: DRAW.COM
// fills the CGA's or the EGA's video memory without end; VGA.COM, ADLIB.COM and SB.COM end in a loop of the processor
// while the VGA shows mode 13h, the AdLib's YM3812 plays its tone, and the Sound Blaster's DSP plays its sound by DMA.
// `seconds`: how long the program takes to be running, from power on.
export type PcSpeed = { machine: string; setup: string; folder: () => FolderFile[]; command: string; seconds: number };
export const PC_SPEED: PcSpeed[] = [
  { machine: 'ibm_pc_xt', setup: 'A DOS game', folder: drawFolder, command: 'DRAW', seconds: TONE_SECONDS },
  { machine: 'ibm_pc_xt_ega', setup: 'A DOS game in 16 colours', folder: drawFolder, command: 'DRAW', seconds: TONE_SECONDS },
  { machine: 'ibm_pc_xt_vga', setup: 'A DOS game in 256 colours', folder: vgaFolder, command: 'VGA', seconds: VGA_SECONDS },
  { machine: 'ibm_pc_xt_vga_adlib', setup: 'A DOS game in 256 colours, with AdLib music', folder: adlibFolder, command: 'ADLIB', seconds: CARD_SECONDS },
  { machine: 'ibm_pc_xt_vga_sb', setup: 'A DOS game in 256 colours, with a Sound Blaster', folder: sbFolder, command: 'SB', seconds: CARD_SECONDS },
];

// The least speed, as a fraction of real time, that the PC's speed check accepts in the browser, measured in the page's
// processor time on the WebAssembly tier. Each machine must run above real time (1) for a game to keep its own speed;
// the check catches a fall in speed, and reports the speed it measured. CI's runners differ: two runs measured the
// slowest of these machines, the one with an EGA card, at 164.8% and 195.7% of real time (runs 46817323335 and
// 46813478835), so the check accepts 90%, in about the proportion (0.565) that the consoles' LEAST_SPEED bears to their
// least measured speed.
export const PC_LEAST_SPEED = 0.9;

// King's Quest IV on the setup "A DOS game in 256 colours, with AdLib music", with its own RESOURCE.CFG (ADL.DRV):
// its question answered as on the VGA alone (KQ4_ASKED), Enter KQ4_FIRST_TIME seconds after the answer's Enter is let
// go answers the game's next question, whether this is the first time it is played, with its first button; then its
// music plays through the AdLib card in the seconds KQ4_MUSIC after that Enter.
export const KQ4_FIRST_TIME = 22.6;
export const KQ4_MUSIC: [number, number] = [4, 9];

// Space Quest III on the setup "A DOS game in 256 colours, with a Sound Blaster", with its own RESOURCE.CFG
// (SNDBLAST.DRV, which is the same file as its ADL.DRV and plays the YM3812 at 388h): Sierra's logo's music plays in
// the seconds SQ3_MUSIC.
export const SQ3_MUSIC: [number, number] = [60, 65];

// The least loudness, of the 32,768 of a 16-bit sample, that a sound must reach to count as heard.
export const HEARD = 1000;
