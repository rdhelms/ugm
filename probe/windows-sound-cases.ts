// What UGM asks both of Microsoft's Windows and of its own description of Windows about sound: programs made by windows-program.ts,
// as windows-cases.ts has them for the rest of Windows. The computer that answers has nothing that plays sound, so they ask what
// Windows does without: unpacking packed sound, files in parts, and the words by which a program asks for music.

import { chance, halves, joined, wide, words, type Argument, type Chance, type Program, type Sheet, type There } from './windows-program.ts';

export const [PCM, MICROSOFT, IMA] = [1, 2, 0x11];
const PAIRS = [[256, 0], [512, -256], [0, 0], [192, 64], [240, 0], [460, -208], [392, -232]];

// The form of a sound (WAVEFORMATEX): packed in blocks of so many bytes, or whole numbers of 16 bits.
type Form = { bytes: Uint8Array; tag: number; channels: number; block: number };
export function form(tag: number, channels: number, rate: number, block: number): Form {
  const heads = (tag === MICROSOFT ? 7 : 4) * channels;
  const samples = tag === PCM ? 1 : ((block - heads) * 2) / channels + (tag === MICROSOFT ? 2 : 1);
  const extra = tag === PCM ? [0] : tag === IMA ? [2, samples] : [32, samples, 7, ...PAIRS.flat()];
  return { bytes: joined(halves(tag, channels), words(rate, Math.floor((rate * block) / samples)), halves(block, tag === PCM ? 16 : 4, ...extra)), tag, channels, block };
}
// A block of packed sound, whose steps are drawn by chance.
function block(c: Chance, f: Form): Uint8Array {
  const each = <T>(make: () => T): T[] => Array.from({ length: f.channels }, make);
  const heads = f.tag === IMA
    ? joined(...each(() => joined(halves(c.from(-32768, 32767)), Uint8Array.of(c.below(89), 0))))
    : joined(Uint8Array.from(each(() => c.below(7))), halves(...each(() => c.one([16, 40, 300, 2000]))), halves(...each(() => c.from(-20000, 20000))), halves(...each(() => c.from(-20000, 20000))));
  // Most steps are small, as in a sound; some are any.
  const wild = c.below(3) === 0;
  const step = (): number => (wild ? c.below(16) : c.one([0, 1, 2, 7 + c.below(3), 14, 15]));
  return joined(heads, Uint8Array.from({ length: f.block - heads.length }, () => step() | (step() << 4)));
}

const [FROM_BLOCKS, FIRST, LAST] = [4, 16, 32];
function unpacking(p: Program, from: Form, to: Form): { stream: There; convert(name: string, bytes: Uint8Array, room: number, how: number): void } {
  const at = p.space(4);
  p.value('acmStreamOpen', at, 0, from.bytes, to.bytes, 0, 0, 0, 4);
  const stream = { at };
  return {
    stream,
    convert(name, bytes, room, how) {
      const [out, head] = [p.space(room), p.space(84)];
      p.put(head, words(84, 0, 0, p.data(bytes), bytes.length, 0, 0, out, room));
      p.value('acmStreamPrepareHeader', stream, head, 0);
      p.value('acmStreamConvert', stream, head, how);
      p.copy(head + 20, 4);
      p.copy(head + 36, 4);
      p.copy(out, room);
      p.value('acmStreamUnprepareHeader', stream, head, 0);
      p.end(name);
    },
  };
}

const packed: Sheet = {
  name: 'sound: packed',
  make(p) {
    const c = chance(9001);
    for (const [name, tag] of [['Microsoft ADPCM', MICROSOFT], ['IMA ADPCM', IMA]] as [string, number][]) {
      for (const [channels, rate, size] of [[1, 11025, 256], [2, 22050, 512], [1, 44100, 1024], [2, 11025, 256]]) {
        const from = form(tag, channels, rate, size);
        const to = form(PCM, channels, rate, 2 * channels);
        const is = `${name}, ${rate} a second, ${channels === 1 ? 'one channel' : 'two channels'}`;
        const { stream, convert } = unpacking(p, from, to);
        for (const n of [size, 3 * size, size + 1, size - 1]) { const got = p.tell(4); p.value('acmStreamSize', stream, n, got, 0); }
        for (const n of [2000, 8192]) { const got = p.tell(4); p.value('acmStreamSize', stream, n, got, 1); }
        p.end(`${is}: opened, and how large`);
        for (let i = 0; i < 6; i++) convert(`${is}: block ${i}`, block(c, from), 8192, i === 0 ? FIRST | FROM_BLOCKS : FROM_BLOCKS);
        convert(`${is}: three blocks`, joined(block(c, from), block(c, from), block(c, from)), 16384, FROM_BLOCKS);
        convert(`${is}: a block and a part, of which only whole blocks`, joined(block(c, from), block(c, from).slice(0, size / 2)), 8192, FROM_BLOCKS);
        convert(`${is}: a block and a part, and it ends`, joined(block(c, from), block(c, from).slice(0, size / 2)), 8192, LAST);
        p.value('acmStreamClose', stream, 0);
        p.end(`${is}: closed`);
      }
    }
    for (const [name, from, to, flags] of [
      ['whole numbers from Microsoft ADPCM', form(MICROSOFT, 1, 22050, 512), [PCM, 0, 0, 0], 0x10000],
      ['whole numbers of 16 bits from IMA ADPCM', form(IMA, 2, 44100, 2048), [PCM, 0, 0, 16], 0x90000],
      ['as many channels and as many a second', form(IMA, 2, 11025, 512), [PCM, 2, 11025, 16], 0xF0000],
    ] as [string, Form, number[], number][]) {
      const suggested = p.space(64);
      p.put(suggested, joined(halves(to[0], to[1]), words(to[2], 0), halves(0, to[3], 0)));
      p.value('acmFormatSuggest', 0, from.bytes, suggested, 50, flags);
      p.copy(suggested, 16);
      p.end(`a form is suggested: ${name}`);
    }
    p.value('acmStreamOpen', 0, 0, form(IMA, 1, 11025, 256).bytes, form(PCM, 1, 11025, 2).bytes, 0, 0, 0, 1);
    p.end('whether IMA ADPCM can be unpacked');
    p.value('acmStreamOpen', p.space(4), 0, joined(halves(0x7777, 1), words(11025, 11025), halves(1, 8, 0)), form(PCM, 1, 11025, 2).bytes, 0, 0, 0, 0);
    p.end('a form that nobody unpacks');
    p.value('acmStreamClose', 0, 0);
    p.end('no stream is closed');
  },
};

// A WAV file with a list of words before its sound.
export const wav = (f: Form, sound: Uint8Array): Uint8Array => {
  const part = (id: string, bytes: Uint8Array): Uint8Array => joined(Uint8Array.from([...id], (c) => c.charCodeAt(0)), words(bytes.length), bytes, new Uint8Array(bytes.length & 1));
  const inside = joined(Uint8Array.from([...'WAVE'], (c) => c.charCodeAt(0)), part('LIST', Uint8Array.from([...'INFOINAM\x05\0\0\0tone\0\0'], (c) => c.charCodeAt(0))), part('fmt ', f.bytes), part('data', sound));
  return part('RIFF', inside);
};
function file(p: Program, name: string, bytes: Uint8Array): void {
  const h = p.call('CreateFileA', name, 0x40000000, 0, 0, 2, 0x80, 0);
  p.call('WriteFile', h, bytes, bytes.length, p.space(4), 0);
  p.call('CloseHandle', h);
}
const letters = (four: string): number => [...four].reduce((v, c, i) => v | (c.charCodeAt(0) << (8 * i)), 0);

const parts: Sheet = {
  name: 'sound: files in parts',
  make(p) {
    const sound = Uint8Array.from({ length: 301 }, (_, i) => (i * 7) & 255);
    file(p, 'tone.wav', wav(form(PCM, 1, 8000, 2), sound));
    p.value('mmioStringToFOURCCA', 'fmt', 0); p.value('mmioStringToFOURCCA', 'data', 0); p.value('mmioStringToFOURCCA', 'wave', 0x10);
    p.end('four letters');
    p.value('mmioOpenA', 'nothing.wav', 0, 0);
    p.end('a file that is not there');
    const h = p.call('mmioOpenA', 'tone.wav', 0, 0);
    const [riff, inner] = [p.space(20), p.space(20)];
    const down = (at: number, id: string, parent: Argument, how: number): void => {
      p.put(at, how === 0x20 || how === 0x40 ? words(0, 0, letters(id)) : words(letters(id)));
      p.value('mmioDescend', h, at, parent, how); p.copy(at, 16); p.value('mmioSeek', h, 0, 1);
    };
    down(riff, 'WAVE', 0, 0x20); p.end('down into the sound');
    down(inner, 'fmt ', riff, 0x10); p.value('mmioRead', h, p.tell(16), 16); p.end('its form');
    p.value('mmioAscend', h, inner, 0); p.value('mmioSeek', h, 0, 1); p.end('up from its form');
    down(inner, 'data', riff, 0x10); p.value('mmioRead', h, p.tell(64), 64); p.value('mmioRead', h, p.tell(400), 400); p.value('mmioRead', h, p.tell(8), 8); p.end('its samples, and what follows them');
    p.value('mmioAscend', h, inner, 0); p.value('mmioSeek', h, 0, 1); p.end('up from its samples, whose number is odd');
    down(inner, 'cue ', riff, 0x10); p.end('a part that is not there');
    p.value('mmioSeek', h, 12, 0); down(inner, 'INFO', riff, 0x40); p.end('down into a list');
    p.value('mmioSeek', h, 12, 0); down(inner, 'none', riff, 0); p.end('down into whatever comes');
    p.value('mmioSeek', h, -20 >>> 0, 2); p.value('mmioSeek', h, 5, 1); p.value('mmioSeek', h, 7, 0); p.end('to other places');
    p.value('mmioClose', h, 0); p.end('closed');
  },
};

const control: Sheet = {
  name: 'sound: words that ask for music',
  make(p) {
    file(p, 'tone.wav', wav(form(PCM, 1, 8000, 2), new Uint8Array(16000)));
    const says = (line: string, room = 64): void => { const to = p.tell(room); p.value('mciSendStringA', line, to, room, 0); };
    for (const line of ['', 'play', 'dance tone', 'play nothing', 'close nothing', 'status nothing mode', 'open', 'open nothing.wav alias a', 'open nothing.mid type sequencer alias a', 'open tone.wav type nobody alias a',
      'close all', 'stop all', 'play all', 'status nothing', 'open "tone.wav alias a', 'sysinfo all quantity', 'sysinfo all quantity open']) {
      says(line);
      p.end(`with nothing open: ${line || 'no words'}`);
    }
    for (const line of ['open tone.wav type waveaudio alias tone', 'status tone length', 'status tone mode', 'status tone position', 'status tone time format', 'set tone time format samples', 'status tone length', 'status tone time format',
      'set tone time format bytes', 'status tone length', 'set tone time format milliseconds', 'status tone length', 'status tone ready', 'status tone number of tracks', 'status tone samplespersec', 'status tone channels', 'status tone bitspersample',
      'status tone nonsense', 'capability tone can play', 'capability tone can record', 'capability tone has video', 'capability tone device type', 'capability tone compound device', 'capability tone uses files', 'info tone file',
      'open tone.wav type waveaudio alias tone', 'seek tone to 500', 'status tone position', 'seek tone to end', 'status tone position', 'seek tone to start', 'status tone position', 'seek tone to 5000', 'stop tone', 'pause tone', 'dance tone',
      'STATUS TONE LENGTH', '  status   tone   length  ', 'close tone', 'status tone length']) {
      says(line);
      p.end(`with a sound: ${p.cases.length}. ${line}`);
    }
    for (const [name, message, flags, block] of [
      ['open by a name that is not there', 0x803, 0x200, words(0, 0, 0, p.text('nothing.wav'), 0)],
      ['a device that is not open', 0x814, 0x100, words(0, 0, 1, 0)],
      ['close a device that is not open', 0x804, 0, words(0)],
    ] as [string, number, number, Uint8Array][]) { p.value('mciSendCommandA', message === 0x803 ? 0 : 9, message, flags, block); p.end(`by numbers: ${name}`); }
  },
};

const SHOW = { graph: 0xE436EBB3, tables: { Graph: 0x56A868A9, GControl: 0x56A868B1, GEvent: 0x56A868C0, GPlace: 0x56A868B2, GAudio: 0x56A868B3 } } as const;
const directShow = (first: number): Uint8Array => joined(words(first), halves(0x0AD4, 0x11CE), Uint8Array.of(0xB0, 0x3A, 0x00, 0x20, 0xAF, 0x0B, 0xA7, 0x70));
const graphs: Sheet = {
  name: 'sound: DirectShow',
  make(p) {
    p.call('CoInitialize', 0);
    const at = p.space(4);
    p.value('CoCreateInstance', joined(words(SHOW.graph), halves(0x524F, 0x11CE), Uint8Array.of(0x9F, 0x53, 0x00, 0x20, 0xAF, 0x0B, 0xA7, 0x70)), 0, 1, directShow(SHOW.tables.Graph), at);
    p.end('a graph is made');
    const found = new Map<string, { at: number; methods: number }>();
    const of = (kind: string): { at: number; methods: number } => {
      if (!found.has(kind)) {
        const view = p.space(4);
        p.value(p.methods({ at }, 3), { at }, directShow(SHOW.tables[kind as keyof typeof SHOW.tables]), view);
        found.set(kind, { at: view, methods: p.methods({ at: view }, p.methodsOf(kind)) });
      }
      return found.get(kind)!;
    };
    const asks = (method: string, ...args: Argument[]): void => { const o = of(method.slice(0, method.indexOf('_'))); p.value(o.methods + 4 * p.placeOf(method), { at: o.at }, ...args); };
    for (const kind of ['GControl', 'GEvent', 'GPlace', 'GAudio']) { of(kind); p.end(`its table ${kind}`); }
    const reads = (method: string, n: number, ...args: Argument[]): void => { const to = p.tell(n); asks(method, ...args, to); };
    reads('GControl_GetState', 4, 0); p.end('its state');
    asks('GControl_Stop'); p.end('it stops');
    reads('GPlace_get_Duration', 8); p.end('its length');
    reads('GPlace_get_CurrentPosition', 8); p.end('its place');
    reads('GPlace_get_Rate', 8); p.end('its speed');
    reads('GAudio_get_Volume', 4); p.end('its loudness');
    asks('GAudio_put_Volume', -1000 >>> 0); p.end('another loudness');
    const [code, one, two] = [p.space(4), p.space(4), p.space(4)];
    asks('GEvent_GetEvent', code, one, two, 0); p.end('nothing has happened');
    asks('GEvent_WaitForCompletion', 0, p.space(4)); p.end('waiting for its end');
    asks('GEvent_SetNotifyFlags', 1); reads('GEvent_GetNotifyFlags', 4); p.end('what it tells');
    asks('Graph_RenderFile', wide('nothing.mp3'), 0); p.end('a file that is not there');
  },
};

const names: Sheet = {
  name: 'libraries and names',
  make(p) {
    const NUMBERS = { accept: 1, bind: 2, closesocket: 3, connect: 4, getpeername: 5, getsockname: 6, getsockopt: 7, htonl: 8, htons: 9, inet_addr: 10, inet_ntoa: 11, ioctlsocket: 12, listen: 13, ntohl: 14, ntohs: 15, recv: 16, recvfrom: 17, select: 18,
      send: 19, sendto: 20, setsockopt: 21, shutdown: 22, socket: 23, gethostbyaddr: 51, gethostbyname: 52, getprotobyname: 53, getprotobynumber: 54, getservbyname: 55, getservbyport: 56, gethostname: 57, WSAAsyncSelect: 101,
      WSAAsyncGetHostByAddr: 102, WSAAsyncGetHostByName: 103, WSACancelAsyncRequest: 108, WSASetBlockingHook: 109, WSAUnhookBlockingHook: 110, WSAGetLastError: 111, WSASetLastError: 112, WSACancelBlockingCall: 113, WSAIsBlocking: 114,
      WSAStartup: 115, WSACleanup: 116, __WSAFDIsSet: 151 };
    const sockets = p.call('LoadLibraryA', 'wsock32.dll');
    for (const [name, n] of Object.entries(NUMBERS)) { p.differs(p.call('GetProcAddress', sockets, name), 'GetProcAddress', sockets, n); p.truth('GetProcAddress', sockets, n); }
    p.end('the numbers of the functions of wsock32');
    const id = (text: string): void => { p.value('CLSIDFromString', wide(text), p.tell(16)); p.end(`the number ${text || 'of no text'}`); };
    id('{E436EBB3-524F-11CE-9F53-0020AF0BA770}'); id('{e436ebb3-524f-11ce-9f53-0020af0ba770}'); id('{E436EBB3-524F-11CE-9F53-0020AF0BA770'); id('{G436EBB3-524F-11CE-9F53-0020AF0BA770}'); id('Nothing.Of.This.Name');
    // The first bytes of a library, as a program that unpacks itself reads them.
    const library = p.call('GetModuleHandleA', 'kernel32.dll');
    p.value(p.routine(0x8B, 0x44, 0x24, 0x04, 0x0F, 0xB7, 0x00, 0xC3), library); // mov eax, [esp + 4]; movzx eax, word [eax]; ret
    p.end('a library begins as its file does');
  },
};

export const SOUND: Sheet[] = [packed, parts, control, graphs, names];
