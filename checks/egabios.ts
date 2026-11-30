// UGM's EGA BIOS: an option ROM of this project's own (MIT or Apache-2.0, as all of UGM's code) for the Enhanced
// Graphics Adapter (machines/ega) at 200 lines, which a person may use in place of IBM's.
//
// At start-up (the system BIOS calls C000:0003) it moves the system BIOS's INT 10h to INT 42h, as EGA BIOSes do,
// puts its own INT 10h in its place, and sets mode 3. Its INT 10h:
//   AH = 00h  modes 0Dh (320 x 200, 16 colours) and 0Eh (640 x 200, 16 colours) it sets itself: the registers, the
//             planes cleared, and the BIOS data area. For the text modes 00h-03h it lets the system BIOS set the mode
//             (the data area, the cursor and the screen's text), then sets the EGA's registers and loads the
//             system BIOS's 8 x 8 font (F000:FA6E, characters 0 to 127) into plane 2. Other modes go to INT 42h.
//   AH = 10h  AL = 00h sets palette register BL to BH; 01h the border (register 11h) to BH; 02h the 16 registers
//             and the border from ES:DX; 03h blinking (BL = 1) or intensity (BL = 0).
//   AH = 12h  BL = 10h returns the EGA's information: BH = 0 (colour), BL = 3 (256 KiB), CH = 0, CL = the switches.
//   other     INT 42h, the system BIOS.
// The mode tables are the register values of IBM's EGA for those modes with the Color Display (200 lines).
//
//   AH = 06h  in modes 0Dh and 0Eh: scrolls the window CH,CL-DH,DL up AL rows (0: clears it), filling with colour BH;
//             in other modes INT 42h.
//   AH = 09h, 0Ah  in modes 0Dh and 0Eh: AL drawn CX times at page 0's cursor in colour BL (bit 7: XOR), from the
//             system BIOS's 8 x 8 font; in other modes INT 42h.
// Not yet: writing and reading pixels (AH = 0Ch, 0Dh) and teletype (AH = 0Eh) in modes 0Dh and 0Eh, the
// 350-line modes, the character generator functions (AH = 11h), and the other subfunctions of AH = 10h and 12h.

import { Asm, byte, mem, word } from './asm86.ts';

const SWITCHES = 0x09;

// Per mode: the sequencer's registers 1 to 4, the miscellaneous output, the CRT controller's 25 registers, the
// attribute controller's 20, and the graphics controller's 9: 59 bytes.
const PALETTE = [0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17];
const TABLES: Record<string, number[]> = {
  text40: [
    0x0B, 0x03, 0x00, 0x03, 0x23,
    0x37, 0x27, 0x2D, 0x37, 0x31, 0x15, 0x04, 0x11, 0x00, 0x07, 0x06, 0x07, 0x00, 0x00, 0x00, 0x00, 0xE1, 0x24, 0xC7, 0x14,
    0x08, 0xE0, 0xF0, 0xA3, 0xFF,
    ...PALETTE, 0x08, 0x00, 0x0F, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x0E, 0x00, 0xFF,
  ],
  text80: [
    0x01, 0x03, 0x00, 0x03, 0x23,
    0x70, 0x4F, 0x5C, 0x2F, 0x5F, 0x07, 0x04, 0x11, 0x00, 0x07, 0x06, 0x07, 0x00, 0x00, 0x00, 0x00, 0xE1, 0x24, 0xC7, 0x28,
    0x08, 0xE0, 0xF0, 0xA3, 0xFF,
    ...PALETTE, 0x08, 0x00, 0x0F, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x0E, 0x00, 0xFF,
  ],
  mode0d: [
    0x0B, 0x0F, 0x00, 0x06, 0x23,
    0x37, 0x27, 0x2D, 0x37, 0x30, 0x14, 0x04, 0x11, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xE1, 0x24, 0xC7, 0x14,
    0x00, 0xE0, 0xF0, 0xE3, 0xFF,
    ...PALETTE, 0x01, 0x00, 0x0F, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x05, 0x0F, 0xFF,
  ],
  mode0e: [
    0x01, 0x0F, 0x00, 0x06, 0x23,
    0x70, 0x4F, 0x59, 0x2D, 0x5E, 0x06, 0x04, 0x11, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xE0, 0x23, 0xC7, 0x28,
    0x00, 0xDF, 0xEF, 0xE3, 0xFF,
    ...PALETTE, 0x01, 0x00, 0x0F, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x05, 0x0F, 0xFF,
  ],
};

export function egaBios(): Uint8Array {
  const a = new Asm();
  // The option ROM's header: its signature, its length in 512-byte blocks, and its entry.
  a.db(0x55, 0xAA, 0x20);
  a.jmp('init');

  // ----- start-up -----
  a.label('init');
  a.push('ds').push('ax');
  a.xor('ax', 'ax').mov('ds', 'ax');
  a.cli();
  a.mov('ax', mem('', 0x40)).mov(mem('', 0x108), 'ax');
  a.mov('ax', mem('', 0x42)).mov(mem('', 0x10A), 'ax');
  a.db(0xB8).dwLabel('int10'); // MOV AX, offset int10
  a.mov(mem('', 0x40), 'ax');
  a.mov(mem('', 0x42), 'cs');
  a.sti();
  a.mov(byte(mem('', 0x487)), 0x60); // EGA information: 256 KiB, this adapter active
  a.mov(byte(mem('', 0x488)), SWITCHES);
  a.mov('ax', 0x0003).int(0x10);
  a.pop('ax').pop('ds');
  a.retf();

  // ----- INT 10h -----
  a.label('int10');
  a.cmp('ah', 0x00).j('jne', 'not00').jmp('setmode');
  a.label('not00');
  a.cmp('ah', 0x10).j('jne', 'not10').jmp('palette');
  a.label('not10');
  a.cmp('ah', 0x06).j('jne', 'not06').jmp('gscroll');
  a.label('not06');
  a.cmp('ah', 0x09).j('jne', 'not09').jmp('gchar');
  a.label('not09');
  a.cmp('ah', 0x0A).j('jne', 'not0a').jmp('gchar');
  a.label('not0a');
  a.cmp('ah', 0x12).j('je', 'info');
  a.label('chain');
  a.int(0x42);
  a.iret();

  a.label('info');
  a.cmp('bl', 0x10).j('jne', 'chain');
  a.mov('bh', 0).mov('bl', 3).mov('cx', SWITCHES);
  a.iret();

  // AH = 10h: the attribute controller's registers. DX = 3DAh resets its index/data order.
  a.label('palette');
  a.push('ax').push('bx').push('cx').push('dx').push('si');
  a.mov('si', 'dx');
  a.mov('ah', 'al');
  a.mov('dx', 0x3DA).in('al', 'dx').mov('dx', 0x3C0);
  a.cmp('ah', 0x00).j('jne', 'pal1');
  a.mov('al', 'bl').out('dx', 'al').mov('al', 'bh').out('dx', 'al').jmp('paldone');
  a.label('pal1');
  a.cmp('ah', 0x01).j('jne', 'pal2');
  a.mov('al', 0x11).out('dx', 'al').mov('al', 'bh').out('dx', 'al').jmp('paldone');
  a.label('pal2');
  a.cmp('ah', 0x02).j('jne', 'pal3');
  // ES:SI: 16 palette registers, then the border.
  a.mov('cl', 0);
  a.label('p2loop');
  a.mov('al', 'cl').cmp('al', 16).j('jne', 'p2index').mov('al', 0x11);
  a.label('p2index');
  a.out('dx', 'al').mov('al', mem('si', 0, 'es')).inc('si').out('dx', 'al');
  a.inc('cl').cmp('cl', 17).j('jne', 'p2loop');
  a.jmp('paldone');
  a.label('pal3');
  a.cmp('ah', 0x03).j('jne', 'paldone');
  a.mov('al', 0x10).out('dx', 'al').mov('al', 'bl').and('al', 1).shl('al').shl('al').shl('al').out('dx', 'al');
  a.label('paldone');
  a.mov('al', 0x20).out('dx', 'al');
  a.pop('si').pop('dx').pop('cx').pop('bx').pop('ax');
  a.iret();

  // ----- AH = 09h, 0Ah: characters in modes 0Dh and 0Eh -----
  // AL the character, BL its colour (bit 7: XOR it onto the screen), CX how many, from the cursor of page 0. Each row
  // of the glyph is written in write mode 2 with the glyph as the bit mask, then (without XOR) colour 0 with the
  // rest. The font: the system BIOS's at F000:FA6E for characters 0..127, INT 1Fh's table for 128..255.
  a.label('gchar');
  a.push('ds').push('ax').xor('ax', 'ax').mov('ds', 'ax').mov('al', mem('', 0x449));
  a.cmp('al', 0x0D).j('je', 'gc_ok').cmp('al', 0x0E).j('je', 'gc_ok');
  a.pop('ax').pop('ds').jmp('chain');
  a.label('gc_ok');
  a.pop('ax').pop('ds');
  a.push('bp').push('es').push('ds').push('di').push('si').push('dx').push('cx').push('bx').push('ax');
  a.xor('si', 'si').mov('ds', 'si');
  a.mov('bp', mem('', 0x44A)); // columns: bytes a line
  a.mov('dx', mem('', 0x450)); // DL the column, DH the row
  a.mov('al', 'dh').mov('ah', 0).shl('ax').shl('ax').shl('ax');
  a.push('dx').mul('bp').pop('dx');
  a.mov('di', 'ax').mov('al', 'dl').mov('ah', 0).add('di', 'ax');
  a.pop('ax').push('ax');
  a.mov('ah', 0).mov('si', 'ax').shl('si').shl('si').shl('si');
  a.cmp('al', 0x80).j('jae', 'gc_high');
  a.mov('ax', 0xF000).mov('ds', 'ax').add('si', 0xFA6E).jmp('gc_font');
  a.label('gc_high');
  a.add('si', mem('', 0x7C)).sub('si', 0x400).mov('ax', mem('', 0x7E)).mov('ds', 'ax');
  a.label('gc_font');
  a.mov('ax', 0xA000).mov('es', 'ax');
  a.mov('dx', 0x3CE).mov('ax', 0x0205).out('dx', 'ax');
  a.test('bl', 0x80).j('jz', 'gc_char');
  a.mov('ax', 0x1803).out('dx', 'ax');
  a.label('gc_char');
  a.push('si').push('di').mov('bh', 8);
  a.label('gc_row');
  a.mov('ah', mem('si')).mov('al', 8).out('dx', 'ax');
  a.mov('al', mem('di', 0, 'es')).mov(mem('di', 0, 'es'), 'bl');
  a.test('bl', 0x80).j('jnz', 'gc_next');
  a.mov('ah', mem('si')).xor('ah', 0xFF).mov('al', 8).out('dx', 'ax');
  a.mov('al', mem('di', 0, 'es')).mov(byte(mem('di', 0, 'es')), 0);
  a.label('gc_next');
  a.inc('si').add('di', 'bp').dec('bh').j('jnz', 'gc_row');
  a.pop('di').pop('si').inc('di');
  a.j('loop', 'gc_char');
  a.mov('ax', 0x0005).out('dx', 'ax').mov('ax', 0xFF08).out('dx', 'ax').mov('ax', 0x0003).out('dx', 'ax');
  a.pop('ax').pop('bx').pop('cx').pop('dx').pop('si').pop('di').pop('ds').pop('es').pop('bp');
  a.iret();

  // ----- AH = 06h: scroll a window up in modes 0Dh and 0Eh -----
  // AL rows (0: clear it), BH the colour of the rows it leaves, CH, CL its top left row and column, DH, DL its bottom
  // right. Rows move in write mode 1 (through the latches); the rows it leaves are filled in write mode 2.
  a.label('gscroll');
  a.push('ds').push('ax').xor('ax', 'ax').mov('ds', 'ax').mov('al', mem('', 0x449));
  a.cmp('al', 0x0D).j('je', 'gs_ok').cmp('al', 0x0E).j('je', 'gs_ok');
  a.pop('ax').pop('ds').jmp('chain');
  a.label('gs_ok');
  a.pop('ax').pop('ds');
  a.push('bp').push('es').push('ds').push('di').push('si').push('dx').push('cx').push('bx').push('ax');
  a.xor('ax', 'ax').mov('ds', 'ax').mov('bp', mem('', 0x44A));
  a.mov('ax', 0xA000).mov('es', 'ax').mov('ds', 'ax');
  a.pop('ax').push('ax');
  a.mov('bl', 'dl').sub('bl', 'cl').inc('bl'); // BL: the width in bytes
  a.sub('dh', 'ch').inc('dh'); // DH: the height in rows
  a.cmp('al', 0).j('je', 'gs_all').cmp('al', 'dh').j('jb', 'gs_some');
  a.label('gs_all');
  a.mov('al', 'dh');
  a.label('gs_some');
  a.push('ax');
  // DI: the window's top left; SI: the row AL rows below it.
  a.push('ax').push('dx');
  a.mov('al', 'ch').mov('ah', 0).shl('ax').shl('ax').shl('ax').mul('bp');
  a.mov('di', 'ax').mov('al', 'cl').mov('ah', 0).add('di', 'ax');
  a.pop('dx').pop('ax');
  a.mov('ah', 0).shl('ax').shl('ax').shl('ax').push('dx').mul('bp').pop('dx');
  a.mov('si', 'di').add('si', 'ax');
  a.pop('ax').push('ax');
  a.mov('ch', 0).mov('cl', 'dh').sub('cl', 'al').shl('cx').shl('cx').shl('cx'); // lines to move
  a.push('dx').mov('dx', 0x3CE).mov('ax', 0x0105).out('dx', 'ax').pop('dx');
  a.j('jcxz', 'gs_clear');
  a.label('gs_copy');
  a.push('cx').push('si').push('di').mov('cl', 'bl').mov('ch', 0).cld().rep().movsb().pop('di').pop('si').pop('cx');
  a.add('si', 'bp').add('di', 'bp').j('loop', 'gs_copy');
  a.label('gs_clear');
  a.pop('ax');
  a.mov('ah', 0).shl('ax').shl('ax').shl('ax').mov('cx', 'ax'); // lines to fill
  a.mov('dx', 0x3CE).mov('ax', 0x0205).out('dx', 'ax').mov('ax', 0xFF08).out('dx', 'ax');
  a.j('jcxz', 'gs_done');
  a.label('gs_fill');
  a.push('cx').push('di').mov('cl', 'bl').mov('ch', 0).mov('al', 'bh').rep().stosb().pop('di').pop('cx');
  a.add('di', 'bp').j('loop', 'gs_fill');
  a.label('gs_done');
  a.mov('ax', 0x0005).out('dx', 'ax');
  a.pop('ax').pop('bx').pop('cx').pop('dx').pop('si').pop('di').pop('ds').pop('es').pop('bp');
  a.iret();

  // ----- AH = 00h: set a mode -----
  a.label('setmode');
  a.push('ax').push('bx').push('cx').push('dx').push('si').push('di').push('ds').push('es');
  a.mov('bl', 'al').and('bl', 0x7F);
  a.cmp('bl', 0x0D).j('je', 'm0d');
  a.cmp('bl', 0x0E).j('je', 'm0e');
  a.cmp('bl', 0x03).j('jbe', 'mtext');
  // Not a mode of this ROM's: the system BIOS's.
  a.pop('es').pop('ds').pop('di').pop('si').pop('dx').pop('cx').pop('bx').pop('ax');
  a.jmp('chain');

  a.label('mtext');
  a.int(0x42); // the system BIOS sets its text mode: the data area, the cursor, the screen's characters
  a.db(0xBE).dwLabel('t_text80'); // MOV SI, offset table
  a.cmp('bl', 0x01).j('ja', 'mtext2');
  a.db(0xBE).dwLabel('t_text40');
  a.label('mtext2');
  a.call('program');
  a.call('loadfont');
  a.jmp('mdone');

  a.label('m0d');
  a.db(0xBE).dwLabel('t_mode0d');
  a.mov('cx', 40).mov('dx', 0x2000);
  a.jmp('mgraph');
  a.label('m0e');
  a.db(0xBE).dwLabel('t_mode0e');
  a.mov('cx', 80).mov('dx', 0x4000);
  a.label('mgraph');
  a.push('cx').push('dx');
  a.call('program');
  // Clear the planes: every plane enabled, write mode 0, the bit mask FFh.
  a.mov('ax', 0xA000).mov('es', 'ax').xor('di', 'di').xor('ax', 'ax').mov('cx', 0x8000).cld().rep().stosw();
  // The BIOS data area.
  a.xor('ax', 'ax').mov('ds', 'ax');
  a.pop('dx').pop('cx');
  a.mov(mem('', 0x449), 'bl');
  a.mov(mem('', 0x44A), 'cx');
  a.mov(mem('', 0x44C), 'dx');
  a.mov(word(mem('', 0x44E)), 0);
  a.mov('di', 0x450).push('ds').pop('es').xor('ax', 'ax').mov('cx', 8).rep().stosw();
  a.mov(byte(mem('', 0x462)), 0);
  a.mov(word(mem('', 0x463)), 0x3D4);
  a.mov(byte(mem('', 0x484)), 24);
  a.mov(word(mem('', 0x485)), 8);
  a.label('mdone');
  // The display on.
  a.mov('dx', 0x3DA).in('al', 'dx').mov('dx', 0x3C0).mov('al', 0x20).out('dx', 'al');
  a.pop('es').pop('ds').pop('di').pop('si').pop('dx').pop('cx').pop('bx').pop('ax');
  a.iret();

  // Writes the 59 bytes of the table at CS:SI to the registers.
  a.label('program');
  a.push('ds').push('cs').pop('ds');
  // Sequencer 1..4.
  a.mov('dx', 0x3C4).mov('ah', 1);
  a.label('pseq');
  a.mov('al', 'ah').out('dx', 'al').inc('dx').lodsb().out('dx', 'al').dec('dx').inc('ah').cmp('ah', 5).j('jne', 'pseq');
  // Miscellaneous output.
  a.mov('dx', 0x3C2).lodsb().out('dx', 'al');
  // CRT controller 0..24.
  a.mov('dx', 0x3D4).mov('ah', 0);
  a.label('pcrtc');
  a.mov('al', 'ah').out('dx', 'al').inc('dx').lodsb().out('dx', 'al').dec('dx').inc('ah').cmp('ah', 25).j('jne', 'pcrtc');
  // Attribute controller 0..19 (the display stays off until the index's bit 5 is set).
  a.mov('dx', 0x3DA).in('al', 'dx').mov('dx', 0x3C0).mov('ah', 0);
  a.label('pattr');
  a.mov('al', 'ah').out('dx', 'al').lodsb().out('dx', 'al').inc('ah').cmp('ah', 20).j('jne', 'pattr');
  // Graphics controller 0..8.
  a.mov('dx', 0x3CE).mov('ah', 0);
  a.label('pgc');
  a.mov('al', 'ah').out('dx', 'al').inc('dx').lodsb().out('dx', 'al').dec('dx').inc('ah').cmp('ah', 9).j('jne', 'pgc');
  a.pop('ds');
  a.ret();

  // Loads the system BIOS's 8 x 8 font (characters 0..127) into plane 2, 32 bytes a character, and puts the text
  // registers back.
  a.label('loadfont');
  a.mov('dx', 0x3C4).mov('ax', 0x0402).out('dx', 'ax'); // map mask: plane 2
  a.mov('ax', 0x0604).out('dx', 'ax'); // memory mode: no odd/even
  a.mov('dx', 0x3CE).mov('ax', 0x0005).out('dx', 'ax'); // write mode 0
  a.mov('ax', 0x0406).out('dx', 'ax'); // A0000h, 64 KiB
  a.mov('ax', 0xA000).mov('es', 'ax').mov('ax', 0xF000).mov('ds', 'ax').mov('si', 0xFA6E).xor('di', 'di').cld();
  a.mov('bx', 128);
  a.label('lfchar');
  a.mov('cx', 8).rep().movsb().add('di', 24).dec('bx').j('jnz', 'lfchar');
  a.mov('dx', 0x3C4).mov('ax', 0x0302).out('dx', 'ax').mov('ax', 0x0304).out('dx', 'ax');
  a.mov('dx', 0x3CE).mov('ax', 0x1005).out('dx', 'ax').mov('ax', 0x0E06).out('dx', 'ax');
  a.ret();

  for (const [name, t] of Object.entries(TABLES)) {
    if (t.length !== 59) throw new Error(`table ${name} has ${t.length} bytes`);
    a.label(`t_${name}`).db(...t);
  }

  // 16 KiB, with the last byte making the sum of every byte 0 (mod 256), as the system BIOS checks.
  const code = a.build();
  const rom = new Uint8Array(16384);
  rom.set(code);
  const sum = rom.reduce((s, b) => (s + b) & 0xFF, 0);
  rom[16383] = (256 - sum) & 0xFF;
  return rom;
}
