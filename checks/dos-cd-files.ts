// UGM's own program that gives a CD-ROM drive a drive letter in DOS, CDFILES.COM, under UGM's licence (MIT or Apache 2.0):
// what Microsoft's MSCDEX does. It stays in memory, answers DOS's network redirector calls (INT 2Fh, AH = 11h) for the
// drive's files, which it reads from the disc's ISO 9660 volume (ECMA-119), and answers MSCDEX's own calls (AH = 15h),
// by which a game finds the drive, reads its sectors and plays its music. The drive itself is run by a CD-ROM device
// driver, which it finds by the name DEVICE. It is 8086 code.
//
// Written from the published descriptions of these interfaces: Ralf Brown's Interrupt List (INT 2Fh, functions 1100h to
// 112Eh and 1500h to 1510h; INT 21h, functions 52h and 5D06h, with the tables that they give), and Microsoft's "MS-DOS
// CD-ROM Extensions Hardware-Dependent Device Driver Specification", version 2.10.
//
// What it leaves out: DOS before 4.0, whose tables differ; discs in the High Sierra format, which came before ISO 9660;
// more than one drive; files in several extents. Of a name that is longer than DOS's, a file has the first eight
// letters and the first three of the extension; of two files of one directory that this makes equal, the first is found.

import { Asm, byte, mem, word, type Mem } from './asm86.ts';

export const DEVICE = 'UGMCD001';

// DOS's error codes.
const NO_FUNCTION = 1, NO_FILE = 2, NO_PATH = 3, DENIED = 5, NO_DRIVE = 0x0F, NO_MORE = 0x12, NOT_READY = 0x15, NOT_READ = 0x1E;
// The swappable data area of DOS 4 and later: the memory to transfer, the path, a search and what it found, the attributes
// to search for, and what an extended open asks for.
const SDA = { transfer: 0x0C, path: 0x9E, search: 0x19E, found: 0x1B3, attributes: 0x24D, action: 0x2DD, mode: 0x2E1 };
// An entry of the system file table, of which the redirector owns the fields that say where on a disk a file is: `sector`
// holds the file's first here.
const SFT = { count: 0, mode: 2, attribute: 4, info: 5, port: 7, cluster: 0x0B, time: 0x0D, date: 0x0F, size: 0x11, position: 0x15, sector: 0x1B, name: 0x20 };
// A search: its drive with bits 7 and 6 set, its pattern and attributes, and of the redirector's own the directory's first sector
// (3 bytes), its number of sectors, and the place in it of the next record (3 bytes).
const SEARCH = { drive: 0, pattern: 1, attributes: 0x0C, sector: 0x0D, sectors: 0x10, next: 0x12 };
// The registers of the caller, pushed at the start, from BP; then the interrupt's own IP, CS and flags, and the caller's stack.
const AT = { ax: 0, bx: 2, cx: 4, dx: 6, si: 8, di: 10, bp: 12, ds: 14, es: 16, flags: 22, stack: 24 };
const STACK = 512;

function assemble(buffer: number): { bytes: Uint8Array; resident: number } {
  const a = new Asm(0x100);
  let k = 0;
  const local = (): string => `.${k++}`;
  const caller = (r: keyof typeof AT): Mem => word(mem('bp', AT[r]));

  // ----- what it keeps ---------------------------------------------------------------------------------------------------
  a.jmp('install');
  const at: Record<string, number> = {};
  const keep = (name: string, bytes: number, ...v: number[]): Mem => {
    at[name] = a.origin + a.here;
    a.db(...v, ...Array<number>(bytes - v.length).fill(0));
    return bytes === 1 ? byte(mem('', at[name])) : word(mem('', at[name]));
  };
  const high = (m: Mem): Mem => ({ ...m, disp: m.disp + 2 });
  const plus = (m: Mem, n: number): Mem => ({ ...m, disp: m.disp + n });
  const before = keep('before', 4); // INT 2Fh as it was
  const strategy = keep('strategy', 4);
  const interrupt = keep('interrupt', 4);
  const header = keep('header', 4);
  const sda = keep('sda', 4);
  const drive = keep('drive', 1); // 0 for A
  const letter = keep('letter', 1);
  const buffered = keep('buffered', 1); // whether the buffer holds the sector `held`
  const held = keep('held', 4);
  const known = keep('known', 1); // whether the volume's facts below are the disc's
  const root = keep('root', 4);
  const rootSectors = keep('rootSectors', 2);
  const blocks = keep('blocks', 4);
  keep('label', 11);
  const dir = keep('dir', 4); // the directory that is read: its first sector, its sectors, and the place of the next record
  const dirSectors = keep('dirSectors', 2);
  const next = keep('next', 4);
  const isRoot = keep('isRoot', 1);
  keep('want', 11); // the name looked for, as a directory of DOS holds it, with ? for any letter
  keep('name', 11); // the name of the record read
  const attribute = keep('attribute', 1);
  const oldSp = keep('oldSp', 2);
  const oldSs = keep('oldSs', 2);
  const sft = keep('sft', 4);
  const place = keep('place', 4);
  const left = keep('left', 2);
  const to = keep('to', 4);
  const tries = keep('tries', 1);
  const spare = keep('spare', 2);
  // The driver's requests: to read sectors, and to ask whether the disc has been changed.
  const REQUEST = 27;
  const read = keep('read', REQUEST, REQUEST, 0, 128);
  const ask = keep('ask', 26, 26, 0, 3);
  keep('changed', 2, 9, 0);

  // Jumps to a label at any distance on a condition: the condition's opposite jumps over a near jump.
  const NOT: Record<string, string> = { jc: 'jnc', jnc: 'jc', je: 'jne', jne: 'je', jb: 'jae', jae: 'jb', ja: 'jbe', jbe: 'ja' };
  const far = (cond: string, label: string): void => {
    const over = local();
    a.j(NOT[cond], over).jmp(label).label(over);
  };

  // MOV of a register and a label's offset.
  const offset = (r: string, label: string): Asm => a.db(0xB8 + ['ax', 'cx', 'dx', 'bx', 'sp', 'bp', 'si', 'di'].indexOf(r)).dwLabel(label);

  // ----- INT 2Fh ---------------------------------------------------------------------------------------------------------
  const SAVED = ['es', 'ds', 'bp', 'di', 'si', 'dx', 'cx', 'bx', 'ax'];
  a.label('entry');
  a.cmp('ah', 0x11).j('je', 'ours').cmp('ah', 0x15).j('je', 'ours');
  a.label('chain').jmpFar({ ...before, seg: 'cs' });
  a.label('ours').sti().cld();
  for (const r of SAVED) a.push(r);
  a.mov('bp', 'sp').push('cs').pop('ds');
  a.cmp('ah', 0x15);
  far('je', 'extensions');

  // The redirector's calls: which are for this drive is said by the path, by the file, by the drive's own table, or by the
  // search.
  const call = (al: number[], known: string, label: string): void => {
    for (const n of al) {
      const over = local();
      a.cmp('al', n).j('jne', over);
      offset('bx', label).jmp(known).label(over);
    }
  };
  a.cmp('al', 0);
  far('je', 'installed');
  call([0x05], 'byPath', 'chdir');
  call([0x0F], 'byPath', 'getAttributes');
  call([0x16], 'byPath', 'open');
  call([0x1B], 'byPath', 'findFirst');
  call([0x2E], 'byPath', 'extendedOpen');
  call([0x01, 0x03, 0x0E, 0x11, 0x13, 0x17, 0x18], 'byPath', 'denied');
  call([0x06], 'byFile', 'close');
  call([0x08], 'byFile', 'readFile');
  call([0x21], 'byFile', 'seekEnd');
  call([0x07, 0x0A, 0x0B], 'byFile', 'done');
  call([0x09], 'byFile', 'denied');
  call([0x0C], 'byDrive', 'space');
  call([0x1C], 'bySearch', 'findNext');
  a.label('pass');
  for (const r of [...SAVED].reverse()) a.pop(r);
  a.jmp('chain');

  a.label('byPath').les('di', sda).mov('al', mem('di', SDA.path, 'es')).label('isOurs').cmp('al', letter).j('jne', 'pass').label('go').db(0xFF, 0xE3); // JMP BX
  a.label('byDrive').mov('al', mem('di', 0, 'es')).jmp('isOurs');
  a.label('byFile').mov('ax', mem('di', SFT.info, 'es')).and('ax', 0x803F).xor('al', drive).cmp('ax', 0x8000).j('jne', 'pass').jmp('go');
  a.label('bySearch').les('di', sda).mov('al', mem('di', SDA.search, 'es')).xor('al', drive).cmp('al', 0xC0).j('jne', 'pass').jmp('go');

  // The ends of a call: DONE with CF clear, or FAILED with CF set and the error in AX.
  a.label('done').and(byte(mem('bp', AT.flags)), 0xFE);
  a.label('leave');
  for (const r of [...SAVED].reverse()) a.pop(r);
  a.iret();
  for (const [name, code] of [['denied', DENIED], ['noFile', NO_FILE], ['noPath', NO_PATH], ['noMore', NO_MORE], ['noFunction', NO_FUNCTION], ['noDrive', NO_DRIVE]] as [string, number][]) a.label(name).mov('ax', code).jmp('failed');
  a.label('failed').mov(caller('ax'), 'ax').or(byte(mem('bp', AT.flags)), 1).jmp('leave');

  // A redirector is installed; MSCDEX says that it is the one by changing the word that the caller pushed.
  a.label('installed').mov(byte(caller('ax')), 0xFF);
  a.cmp(caller('stack'), 0xDADA).j('jne', '.i').mov(caller('stack'), 0xADAD).label('.i').jmp('leave');

  // ----- the drive -------------------------------------------------------------------------------------------------------
  // Has the driver do the request at `bx`, on a stack of its own; AX is the request's status.
  a.label('request');
  for (const r of ['bx', 'cx', 'dx', 'si', 'di', 'bp', 'es', 'ds']) a.push(r);
  a.mov(oldSs, 'ss').mov(oldSp, 'sp').cli().mov('ax', 'cs').mov('ss', 'ax').mov('sp', buffer + 2048 + STACK).sti();
  a.push('cs').pop('es').push('bx').callFar(strategy).callFar(interrupt).pop('bx');
  a.push('cs').pop('ds').cld().cli().mov('ss', oldSs).mov('sp', oldSp).sti();
  a.mov('ax', mem('bx', 3));
  for (const r of ['ds', 'es', 'bp', 'di', 'si', 'dx', 'cx', 'bx']) a.pop(r);
  a.ret();

  // Reads CX sectors from sector DX:AX to ES:DI. CF: AX is the error.
  a.label('readSectors').mov(tries, 4);
  a.mov(plus(read, 14), 'di').mov(plus(read, 16), 'es').mov(plus(read, 18), 'cx').mov(plus(read, 20), 'ax').mov(plus(read, 22), 'dx');
  a.label('.again').mov(plus(read, 3), 0).push('bx').mov('bx', at.read).call('request').pop('bx');
  a.test('ax', 0x8000).j('jne', '.bad').clc().ret();
  a.label('.bad').mov(buffered, 0).dec(tries).j('jne', '.again');
  a.mov('ah', 0).cmp('al', 2).mov('ax', NOT_READY).j('je', '.said').mov('ax', NOT_READ).label('.said').stc().ret();

  // Has the buffer hold sector DX:AX. CF: AX is the error.
  a.label('sector').cmp(buffered, 0).j('je', '.fetch').cmp('ax', held).j('jne', '.fetch').cmp('dx', high(held)).j('jne', '.fetch').clc().ret();
  a.label('.fetch').mov(buffered, 0).push('es').push('di').push('cx').push('cs').pop('es').mov('di', buffer).mov('cx', 1);
  a.push('ax').push('dx').call('readSectors').j('jc', '.fail').pop('dx').pop('ax').mov(held, 'ax').mov(high(held), 'dx').mov(buffered, 1);
  a.pop('cx').pop('di').pop('es').clc().ret();
  a.label('.fail').pop('dx').pop('cx').pop('cx').pop('di').pop('es').stc().ret();

  // Learns the volume of the disc in the drive, unless the drive says that it is the one known. CF: AX is the error.
  a.label('volume').mov(plus(ask, 3), 0).mov(plus(ask, 14), at.changed).mov(plus(ask, 16), 'cs').mov(plus(ask, 18), 2);
  a.mov('bx', at.ask).call('request').test('ax', 0x8000).j('jne', '.new').cmp(byte(mem('', at.changed + 1)), 1).j('jne', '.new');
  a.cmp(known, 0).j('je', '.new').clc().ret();
  a.label('.new').mov(buffered, 0).mov(known, 0).mov('ax', 16).mov('dx', 0).call('sector').j('jnc', '.got').ret();
  const B = (n: number, w = word): Mem => w(mem('', buffer + n));
  a.label('.got');
  for (const [n, v] of [[0, 0x4301], [2, 0x3044], [4, 0x3130]]) a.cmp(B(n), v).j('jne', '.foreign');
  a.mov('al', B(157, byte)).mov('ah', 0).add('ax', B(158)).mov(root, 'ax').mov('ax', B(160)).alu('adc', 'ax', 0).mov(high(root), 'ax');
  a.mov('ax', B(166)).mov('dx', B(168)).call('sectorsOf').mov(rootSectors, 'ax');
  a.mov('ax', B(80)).mov(blocks, 'ax').mov('ax', B(82)).mov(high(blocks), 'ax');
  a.push('es').push('cs').pop('es').mov('si', buffer + 40).mov('di', at.label).mov('cx', 11).rep().movsb().pop('es').mov(known, 1).clc().ret();
  a.label('.foreign').mov('ax', NOT_READ).stc().ret();

  // AX: the sectors that DX:AX bytes take.
  a.label('sectorsOf').add('ax', 2047).alu('adc', 'dx', 0).mov('cx', 11).label('.halve').shr('dx').rcr('ax').j('loop', '.halve').ret();

  // ----- directories -------------------------------------------------------------------------------------------------------
  // Reads the next record of the directory that has a name: SI is its place in the buffer, `name` its name as DOS has it, and
  // `attribute` its attributes. CF: AX is the error, or NO_MORE at the end.
  a.label('record');
  a.mov('ax', next).mov('dx', high(next)).mov('cx', 11).label('.down').shr('dx').rcr('ax').j('loop', '.down');
  a.cmp('ax', dirSectors).j('jb', '.within').mov('ax', NO_MORE).stc().ret();
  a.label('.within').add('ax', dir).mov('dx', high(dir)).alu('adc', 'dx', 0).call('sector').j('jnc', '.here').ret();
  a.label('.here').mov('si', next).and('si', 2047).add('si', buffer).mov('al', mem('si')).mov('ah', 0).cmp('al', 0).j('jne', '.some');
  // No more in this sector.
  a.or(next, 2047).add(next, 1).alu('adc', high(next), 0).jmp('record');
  a.label('.some').add(next, 'ax').alu('adc', high(next), 0);
  // Files are read-only (1), or hidden too (2); a directory is one (10h), and not read-only.
  a.mov('al', mem('si', 25)).test('al', 4).j('je', '.file').jmp('record'); // an associated file is part of another
  a.label('.file').mov('ah', 1).test('al', 1).j('je', '.seen').or('ah', 2).label('.seen').test('al', 2).j('je', '.kind').add('ah', 0x0F).label('.kind').mov(attribute, 'ah');
  a.push('es').push('si').push('cs').pop('es').mov('di', at.name).mov('al', 0x20).mov('cx', 11).rep().stosb();
  a.mov('cl', mem('si', 32)).mov('ch', 0).add('si', 33).mov('di', at.name);
  // The directory itself and the one above it, which the root does not show.
  a.cmp('cx', 1).j('jne', '.letters').cmp(byte(mem('si')), 1).j('ja', '.letters');
  a.cmp(isRoot, 0).j('je', '.dots').pop('si').pop('es').jmp('record');
  a.label('.dots').mov(byte(mem('di')), 0x2E).cmp(byte(mem('si')), 0).j('je', '.named').mov(byte(mem('di', 1)), 0x2E).jmp('.named');
  // BX: where the last dot before the version is, or the end.
  a.label('.letters').mov('dx', 'si').add('dx', 'cx').push('si').mov('bx', 0);
  a.label('.look').mov('al', mem('si')).cmp('al', 0x3B).j('je', '.ends').cmp('al', 0x2E).j('jne', '.on').mov('bx', 'si').label('.on').inc('si').j('loop', '.look');
  a.label('.ends').mov('dx', 'si').pop('si').cmp('bx', 0).j('jne', '.split').mov('bx', 'dx').label('.split');
  a.mov('cx', 8).label('.base').cmp('si', 'bx').j('jae', '.extension').call('letter').j('loop', '.base');
  a.label('.extension').mov('si', 'bx').inc('si').mov('di', at.name + 8).mov('cx', 3).label('.more').cmp('si', 'dx').j('jae', '.named').call('letter').j('loop', '.more');
  a.label('.named').pop('si').pop('es').clc().ret();
  // A letter of a name, as DOS has it.
  a.label('letter').lodsb().call('capital').cmp('al', 0x2E).j('je', '.instead').cmp('al', 0x20).j('jne', '.put').label('.instead').mov('al', 0x5F).label('.put').stosb().ret();
  a.label('capital').cmp('al', 0x61).j('jb', '.is').cmp('al', 0x7A).j('ja', '.is').sub('al', 0x20).label('.is').ret();

  // Whether the record's name is one that `want` stands for: ZF.
  a.label('same').push('si').mov('si', at.want).mov('di', at.name).mov('cx', 11);
  a.label('.each').lodsb().cmp('al', 0x3F).j('je', '.any').cmp('al', mem('di')).j('jne', '.differs').label('.any').inc('di').j('loop', '.each').cmp('al', 'al').label('.differs').pop('si').ret();

  // The first record of the directory that `want` stands for. CF: AX is the error.
  a.label('seek').mov(next, 0).mov(high(next), 0).label('.try').call('record').j('jnc', '.has').ret().label('.has').call('same').j('jne', '.try').clc().ret();

  // Goes along the path at ES:DI to the directory of its last name, which `want` then holds. ZF: the path is the root, and
  // has no name. CF: AX is the error.
  a.label('locate').push('es').push('di').call('volume').pop('di').pop('es').j('jnc', '.known').ret();
  a.label('.known').mov('ax', root).mov(dir, 'ax').mov('ax', high(root)).mov(high(dir), 'ax').mov('ax', rootSectors).mov(dirSectors, 'ax').mov(isRoot, 1);
  a.cmp(byte(mem('di', 1, 'es')), 0x3A).j('jne', '.start').add('di', 2);
  a.label('.start').cmp(byte(mem('di', 0, 'es')), 0x5C).j('jne', '.name').inc('di');
  a.label('.name').cmp(byte(mem('di', 0, 'es')), 0).j('jne', '.part').cmp('al', 'al').ret();
  a.label('.part').mov('si', at.want).mov('cx', 11).label('.blank').mov(byte(mem('si')), 0x20).inc('si').j('loop', '.blank').mov('si', at.want).mov('dx', at.want + 8);
  a.label('.step').mov('al', mem('di', 0, 'es')).cmp('al', 0).j('je', '.last').inc('di').cmp('al', 0x5C).j('je', '.down1').cmp('al', 0x3B).j('je', '.version');
  a.cmp('al', 0x2E).j('jne', '.star').mov('si', at.want + 8).mov('dx', at.want + 11).jmp('.step');
  a.label('.star').cmp('al', 0x2A).j('jne', '.one').label('.fill').cmp('si', 'dx').j('jae', '.step').mov(byte(mem('si')), 0x3F).inc('si').jmp('.fill');
  a.label('.one').cmp('si', 'dx').j('jae', '.step').call('capital').mov(mem('si'), 'al').inc('si').jmp('.step');
  a.label('.version').mov('al', mem('di', 0, 'es')).cmp('al', 0).j('je', '.last').inc('di').jmp('.version');
  a.label('.last').or('al', 1).clc().ret();
  // A backslash: into the directory of that name, unless the path ends with it.
  a.label('.down1').cmp(byte(mem('di', 0, 'es')), 0).j('je', '.last');
  a.push('di').call('seek').j('jnc', '.enter').pop('di').cmp('ax', NO_MORE).j('jne', '.wrong').mov('ax', NO_PATH).label('.wrong').stc().ret();
  a.label('.enter').pop('di').test(attribute, 0x10).j('jne', '.into').mov('ax', NO_PATH).stc().ret();
  a.label('.into').call('extent').mov(dir, 'ax').mov(high(dir), 'dx').mov('ax', mem('si', 10)).mov('dx', mem('si', 12)).call('sectorsOf').mov(dirSectors, 'ax').mov(isRoot, 0).jmp('.name');

  // DX:AX: the first sector of the record's file, after its extended attributes.
  a.label('extent').mov('al', mem('si', 1)).mov('ah', 0).add('ax', mem('si', 2)).mov('dx', mem('si', 4)).alu('adc', 'dx', 0).ret();
  // AX and DX: the record's time and date as DOS has them.
  a.label('when').push('cx').push('bx');
  a.mov('al', mem('si', 21)).mov('ah', 0).mov('cl', 6).shl('ax', 'cl').or('al', mem('si', 22)).mov('cl', 5).shl('ax', 'cl').mov('bl', mem('si', 23)).shr('bl').or('al', 'bl').push('ax');
  a.mov('al', mem('si', 18)).sub('al', 80).j('jnc', '.year').mov('al', 0).label('.year').mov('ah', 0).mov('cl', 4).shl('ax', 'cl').or('al', mem('si', 19)).mov('cl', 5).shl('ax', 'cl').or('al', mem('si', 20)).mov('dx', 'ax');
  a.pop('ax').pop('bx').pop('cx').ret();

  // ----- the redirector's calls ----------------------------------------------------------------------------------------
  // The path of the call: `locate`, and the call's end on an error.
  const path = (): void => { a.les('di', sda).add('di', SDA.path).call('locate'); far('jc', 'failed'); };
  // The first record of the path's last name, and the call's end when there is none.
  const found = (none: string): void => { const ok = local(); a.call('seek').j('jnc', ok).cmp('ax', NO_MORE); far('je', none); a.jmp('failed').label(ok); };

  a.label('chdir');
  path();
  far('je', 'done');
  found('noPath');
  a.test(attribute, 0x10);
  far('je', 'noPath');
  a.jmp('done');

  a.label('getAttributes');
  path();
  a.j('jne', '.a').mov(caller('ax'), 0x10).mov(caller('bx'), 0).mov(caller('di'), 0).mov(caller('cx'), 0).mov(caller('dx'), 0x21).jmp('done').label('.a');
  found('noFile');
  a.mov('al', attribute).mov('ah', 0).mov(caller('ax'), 'ax').mov('ax', mem('si', 10)).mov(caller('di'), 'ax').mov('ax', mem('si', 12)).mov(caller('bx'), 'ax');
  a.call('when').mov(caller('cx'), 'ax').mov(caller('dx'), 'dx').jmp('done');

  // An extended open that would make a file, or empty one, is denied.
  a.label('extendedOpen').les('di', sda).mov('al', mem('di', SDA.action, 'es')).and('al', 0x0F).cmp('al', 1);
  far('jne', 'denied');
  a.mov(caller('cx'), 1).mov('ax', mem('di', SDA.mode, 'es')).jmp('opens');
  a.label('open').mov('ax', caller('stack'));
  // A file is opened to be read: to write only is denied, and to write to one opened for both is.
  a.label('opens').and('ax', 0x7F).mov(spare, 'ax').and('al', 7).cmp('al', 1);
  far('je', 'denied');
  path();
  far('je', 'noFile');
  found('noFile');
  a.test(attribute, 0x10);
  far('jne', 'noFile');
  a.mov('es', caller('es')).mov('di', caller('di'));
  const S = (n: number): Mem => word(mem('di', n, 'es'));
  a.mov('ax', spare).mov(S(SFT.mode), 'ax').mov('al', attribute).mov(mem('di', SFT.attribute, 'es'), 'al').mov('al', drive).mov('ah', 0).or('ax', 0x8040).mov(S(SFT.info), 'ax');
  for (const n of [SFT.port, SFT.port + 2, SFT.cluster, SFT.position, SFT.position + 2, SFT.position + 4]) a.mov(S(n), 0);
  a.call('when').mov(S(SFT.time), 'ax').mov(S(SFT.date), 'dx').mov('ax', mem('si', 10)).mov(S(SFT.size), 'ax').mov('ax', mem('si', 12)).mov(S(SFT.size + 2), 'ax');
  a.call('extent').mov(S(SFT.sector), 'ax').mov(S(SFT.sector + 2), 'dx');
  a.add('di', SFT.name).mov('si', at.name).mov('cx', 11).rep().movsb().jmp('done');

  a.label('close').cmp(S(SFT.count), 0);
  far('je', 'done');
  a.dec(S(SFT.count)).jmp('done');

  a.label('seekEnd').mov('ax', S(SFT.size)).mov('dx', S(SFT.size + 2)).add('ax', caller('dx')).alu('adc', 'dx', caller('cx')).mov(caller('ax'), 'ax').mov(caller('dx'), 'dx').jmp('done');

  // Reads a file from its position: whole sectors straight to where they go, and parts of a sector through the buffer.
  a.label('readFile').mov(sft, 'di').mov(high(sft), 'es');
  a.mov('ax', S(SFT.position)).mov(place, 'ax').mov('dx', S(SFT.position + 2)).mov(high(place), 'dx');
  a.mov('bx', S(SFT.size)).mov('cx', S(SFT.size + 2)).sub('bx', 'ax').alu('sbb', 'cx', 'dx').j('jnc', '.rest').mov('bx', 0).mov('cx', 0).label('.rest');
  a.mov('ax', caller('cx')).cmp('cx', 0).j('jne', '.all').cmp('ax', 'bx').j('jbe', '.all').mov('ax', 'bx').label('.all').mov(left, 'ax').mov(caller('cx'), 'ax');
  a.les('di', sda).les('di', mem('di', SDA.transfer, 'es')).mov(to, 'di').mov(high(to), 'es');
  a.label('.go').cmp(left, 0);
  far('je', '.read');
  // DX:AX: the sector; BX: the place in it. The place to read to keeps its offset below 16.
  a.les('di', sft).mov('ax', place).mov('dx', high(place)).mov('bx', 'ax').and('bx', 2047).mov('cx', 11).label('.s').shr('dx').rcr('ax').j('loop', '.s');
  a.add('ax', S(SFT.sector)).alu('adc', 'dx', S(SFT.sector + 2)).push('ax').mov('ax', to).mov('di', 'ax').and('di', 15).mov('cl', 4).shr('ax', 'cl').add('ax', high(to)).mov(high(to), 'ax').mov(to, 'di').mov('es', 'ax').pop('ax');
  a.cmp('bx', 0).j('jne', '.partly').cmp(left, 2048).j('jb', '.partly');
  a.push('cx').push('ax').mov('ax', left).mov('cl', 11).shr('ax', 'cl').mov('bx', 'ax').pop('ax').pop('cx').mov('cx', 'bx').call('readSectors');
  far('jc', 'failed');
  a.mov('ax', 'bx').mov('cl', 11).shl('ax', 'cl').jmp('.count');
  a.label('.partly').call('sector');
  far('jc', 'failed');
  a.mov('ax', 2048).sub('ax', 'bx').cmp('ax', left).j('jbe', '.fits').mov('ax', left).label('.fits').mov('si', 'bx').add('si', buffer).mov('cx', 'ax').rep().movsb();
  a.label('.count').add(to, 'ax').sub(left, 'ax').add(place, 'ax').alu('adc', high(place), 0).jmp('.go');
  a.label('.read').les('di', sft).mov('ax', place).mov(S(SFT.position), 'ax').mov('ax', high(place)).mov(S(SFT.position + 2), 'ax').jmp('done');

  // The disk's space: clusters of as many sectors as it takes to count them in 16 bits, and none free.
  a.label('space').call('volume');
  far('jc', 'failed');
  a.mov('ax', blocks).mov('dx', high(blocks)).mov('cl', 1).label('.big').cmp('dx', 0).j('je', '.counted').shr('dx').rcr('ax').shl('cl').jmp('.big');
  a.label('.counted').mov(caller('bx'), 'ax').mov('al', 'cl').mov('ah', 0xF8).mov(caller('ax'), 'ax').mov(caller('cx'), 2048).mov(caller('dx'), 0).jmp('done');

  // A search: for the volume's label alone, or for files. The search holds where it goes on.
  a.label('findFirst');
  path();
  far('je', 'noMore');
  a.les('di', sda).mov('ah', mem('di', SDA.attributes, 'es')).add('di', SDA.search);
  a.mov('al', drive).or('al', 0xC0).mov(mem('di', SEARCH.drive, 'es'), 'al').mov(mem('di', SEARCH.attributes, 'es'), 'ah').push('di').add('di', SEARCH.pattern).mov('si', at.want).mov('cx', 11).rep().movsb().pop('di');
  a.mov('dx', dir).mov(S(SEARCH.sector), 'dx').mov('dl', byte(high(dir))).mov(mem('di', SEARCH.sector + 2, 'es'), 'dl').mov('dx', dirSectors).mov(S(SEARCH.sectors), 'dx').mov('dl', isRoot).mov('dh', 0).mov(S(SEARCH.next), 'dx').mov(byte(S(SEARCH.next + 2)), 0);
  a.cmp('ah', 8);
  far('jne', 'findNext');
  a.mov(S(SEARCH.sectors), 0).mov('si', at.label).cmp(byte(mem('si')), 0x20);
  far('je', 'noMore');
  a.add('di', SDA.found - SDA.search).mov('cx', 11).rep().movsb().mov('al', 8).stosb().mov('al', 0).mov('cx', 20).rep().stosb().jmp('done');

  // The next record's place is even, as records are, so that its bit 0 holds whether the directory is the root.
  a.label('findNext').les('di', sda).add('di', SDA.search);
  a.mov('ax', S(SEARCH.sector)).mov(dir, 'ax').mov('al', mem('di', SEARCH.sector + 2, 'es')).mov('ah', 0).mov(high(dir), 'ax').mov('ax', S(SEARCH.sectors)).mov(dirSectors, 'ax');
  a.mov('ax', S(SEARCH.next)).mov('dl', 'al').and('dl', 1).mov(isRoot, 'dl').and('al', 0xFE).mov(next, 'ax').mov('al', mem('di', SEARCH.next + 2, 'es')).mov('ah', 0).mov(high(next), 'ax');
  a.push('es').push('di').push('es').pop('ds').push('cs').pop('es').mov('si', 'di').add('si', SEARCH.pattern).mov('di', at.want).mov('cx', 11).rep().movsb().push('cs').pop('ds').pop('di').pop('es');
  a.label('.search').push('es').push('di').call('record').pop('di').pop('es');
  far('jc', 'failed');
  a.push('di').call('same').pop('di').j('jne', '.search');
  a.mov('al', mem('di', SEARCH.attributes, 'es')).xor('al', 0xFF).and('al', 0x16).push('bx').mov('bl', attribute).and('al', 'bl').pop('bx').j('jne', '.search');
  a.mov('ax', next).or('al', isRoot).mov(S(SEARCH.next), 'ax').mov('al', byte(high(next))).mov(mem('di', SEARCH.next + 2, 'es'), 'al');
  a.add('di', SDA.found - SDA.search).push('si').push('di').mov('si', at.name).mov('cx', 11).rep().movsb().mov('al', attribute).stosb().mov('al', 0).mov('cx', 20).rep().stosb().pop('di').pop('si');
  a.call('when').mov(S(0x16), 'ax').mov(S(0x18), 'dx').mov('ax', mem('si', 10)).mov(S(0x1C), 'ax').mov('ax', mem('si', 12)).mov(S(0x1E), 'ax').jmp('done');

  // ----- MSCDEX's calls ------------------------------------------------------------------------------------------------
  // CX says the drive in all but the first two, 0Ch and 0Dh.
  a.label('extensions');
  a.cmp('al', 0x10);
  far('ja', 'pass');
  a.cmp('al', 0).j('jne', '.x1').mov(caller('bx'), 1).mov('al', drive).mov('ah', 0).mov(caller('cx'), 'ax').jmp('leave').label('.x1');
  a.cmp('al', 1).j('jne', '.xc').mov(byte(mem('bx', 0, 'es')), 0).mov('ax', header).mov(word(mem('bx', 1, 'es')), 'ax').mov('ax', high(header)).mov(word(mem('bx', 3, 'es')), 'ax').jmp('leave').label('.xc');
  a.cmp('al', 0x0C).j('jne', '.xd').mov(caller('bx'), 0x0217).jmp('leave').label('.xd'); // version 2.23
  a.cmp('al', 0x0D).j('jne', '.xb').mov('al', drive).mov(mem('bx', 0, 'es'), 'al').jmp('leave').label('.xb');
  a.mov('dl', drive).cmp('al', 0x0B).j('jne', '.xx').mov(caller('bx'), 0xADAD).mov('ax', 0).cmp('cl', 'dl').j('jne', '.no').inc('ax').label('.no').mov(caller('ax'), 'ax').jmp('leave').label('.xx');
  a.cmp('cl', 'dl');
  far('jne', 'noDrive');
  // 10h: the caller's request to the driver, on the caller's stack, since a game may ask at any time.
  a.cmp('al', 0x10).j('jne', '.x2').mov(byte(mem('bx', 1, 'es')), 0).push('bp').callFar(strategy).callFar(interrupt).pop('bp').cld().push('cs').pop('ds').jmp('done').label('.x2');
  // 2 to 4: the names of the files of the volume's copyright, abstract and bibliography.
  a.cmp('al', 2).j('jb', '.x5').cmp('al', 4).j('ja', '.x5');
  a.sub('al', 2).mov('ah', 37).mul('ah').push('ax').mov('ax', 0).call('descriptor').pop('si');
  far('jc', 'failed');
  a.add('si', buffer + 702).mov('es', caller('es')).mov('di', caller('bx')).mov('cx', 37).rep().movsb().mov('al', 0).stosb().jmp('done').label('.x5');
  // 5: a descriptor of the volume, by its number.
  a.cmp('al', 5).j('jne', '.x8').mov('ax', caller('dx')).call('descriptor');
  far('jc', 'failed');
  a.mov('al', B(0, byte)).mov('ah', 0).mov(caller('ax'), 'ax').mov('es', caller('es')).mov('di', caller('bx')).mov('si', buffer).mov('cx', 1024).rep().movsw().jmp('done').label('.x8');
  // 8: DX sectors from sector SI:DI.
  a.cmp('al', 8).j('jne', '.xe').mov('cx', caller('dx')).mov('dx', caller('si')).mov('ax', caller('di')).mov('di', caller('bx')).call('readSectors');
  far('jc', 'failed');
  a.mov(caller('ax'), 0).jmp('done').label('.xe');
  // 0Eh: which descriptor of the volume it reads: the primary one, and no other.
  a.cmp('al', 0x0E).j('jne', '.xf').cmp(caller('bx'), 0);
  far('jne', 'done');
  a.mov(caller('dx'), 0x0100).jmp('done').label('.xf');
  // 0Fh: the record of a file as the disc holds it, to SI:DI.
  a.cmp('al', 0x0F);
  far('jne', 'noFunction');
  a.test(byte(mem('bp', AT.cx + 1)), 1);
  far('jne', 'noFunction');
  a.mov('di', 'bx').call('locate');
  far('jc', 'failed');
  far('je', 'noFile');
  found('noFile');
  a.mov('es', caller('si')).mov('di', caller('di')).mov('cl', mem('si')).mov('ch', 0).rep().movsb().mov(caller('ax'), 1).jmp('done');
  // Has the buffer hold the volume's descriptor AX.
  a.label('descriptor').push('ax').call('volume').pop('cx').j('jc', '.none').mov('ax', 'cx').add('ax', 16).mov('dx', 0).call('sector').label('.none').ret();

  // ----- the start -----------------------------------------------------------------------------------------------------
  const resident = a.origin + a.here;
  const text = (name: string, t: string): void => { a.label(name).db(...[...t].map((c) => c.charCodeAt(0)), 0x24); };
  a.label('install').cld().mov('ah', 0x30).int(0x21);
  offset('dx', 'old').cmp('al', 4).j('jb', 'refuse');
  a.mov('ax', 0x1500).mov('bx', 0).int(0x2F);
  offset('dx', 'there').cmp('bx', 0).j('jne', 'refuse');
  // The driver, by its name, and its header, by its own answer.
  offset('dx', 'device').mov('ax', 0x3D00).int(0x21);
  a.j('jnc', '.open').label('.none1');
  offset('dx', 'missing').label('refuse').mov('ah', 9).int(0x21).mov('ax', 0x4C01).int(0x21);
  // (`place` and the byte after it are not in use yet.)
  a.label('.open').mov('bx', 'ax').mov('dx', at.place).mov(byte(place), 0).mov('cx', 5).mov('ax', 0x4402).int(0x21).pushf().mov('ah', 0x3E).int(0x21).popf().j('jc', '.none1');
  a.les('di', plus(place, 1)).mov(header, 'di').mov(high(header), 'es').mov('ax', mem('di', 6, 'es')).mov(strategy, 'ax').mov('ax', mem('di', 8, 'es')).mov(interrupt, 'ax').mov(high(strategy), 'es').mov(high(interrupt), 'es');
  a.push('ds').mov('ax', 0x5D06).int(0x21).mov('ax', 'ds').pop('ds').mov(sda, 'si').mov(high(sda), 'ax');
  // The first drive letter past DOS's own drives that nothing has.
  a.mov('ah', 0x52).int(0x21).mov('cl', mem('bx', 0x20, 'es')).mov('ch', 0).mov('dl', mem('bx', 0x21, 'es')).mov('dh', 0).les('di', mem('bx', 0x16, 'es'));
  a.mov('ax', 0x58).push('dx').mul('cx').pop('dx').add('di', 'ax');
  a.label('.free').cmp('cx', 'dx').j('jb', '.look1');
  offset('dx', 'none').jmp('refuse');
  a.label('.look1').cmp(word(mem('di', 0x43, 'es')), 0).j('je', '.take').add('di', 0x58).inc('cx').jmp('.free');
  a.label('.take').mov(drive, 'cl').add('cl', 0x41).mov(letter, 'cl');
  a.push('di').mov('al', 'cl').stosb().mov('ax', 0x5C3A).stosw().mov('al', 0).stosb().pop('di').mov(word(mem('di', 0x43, 'es')), 0xC000);
  for (const n of [0x45, 0x47, 0x49, 0x4B, 0x4D]) a.mov(word(mem('di', n, 'es')), 0);
  a.mov(word(mem('di', 0x4F, 'es')), 2);
  a.les('di', header).mov('al', drive).inc('al').mov(mem('di', 20, 'es'), 'al');
  offset('di', 'where').mov('al', letter).mov(mem('di'), 'al');
  a.mov('ax', 0x352F).int(0x21).mov(before, 'bx').mov(high(before), 'es');
  offset('dx', 'entry').mov('ax', 0x252F).int(0x21);
  a.mov('es', mem('', 0x2C)).mov('ah', 0x49).int(0x21);
  offset('dx', 'ready').mov('ah', 9).int(0x21);
  a.mov('dx', (buffer + 2048 + STACK + 15) >> 4).mov('ax', 0x3100).int(0x21);
  a.label('device').db(...[...DEVICE].map((c) => c.charCodeAt(0)), 0);
  text('old', 'CDFILES needs DOS 4 or later.\r\n');
  text('there', 'The CD-ROM drive already has a letter.\r\n');
  text('missing', 'CDFILES finds no CD-ROM driver named ' + DEVICE + '.\r\n');
  text('none', 'CDFILES finds no free drive letter: raise LASTDRIVE in CONFIG.SYS.\r\n');
  a.label('ready').db(...[...'The CD-ROM drive is drive '].map((c) => c.charCodeAt(0))).label('where');
  a.db(0x3F, ...[...'.\r\n$'].map((c) => c.charCodeAt(0)));
  return { bytes: a.build(), resident };
}

// The program. Its buffer and its stack take the place of the code that installs it.
export function cdFiles(): Uint8Array {
  const { resident } = assemble(0x1000);
  return assemble((resident + 1) & ~1).bytes;
}
