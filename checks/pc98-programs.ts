// UGM's own programs for the NEC PC-9801, which take the place of its start-up ROM: a program of steps, which follow its code
// in the 32 KiB at F8000. It uses the memory 00000-004FF for its stack and its variables, and keeps what it reads from LOG on.

import { Asm386 } from './asm386.ts';

// Places are the whole computer's (0 to FFFFF), and counts are at most 32768.
export type Step =
  | ['o', number, ...number[]]                              // bytes to a port
  | ['i', number, number]                                   // reads a port so many times into the log, a word each
  | ['w', number, ...number[]]                              // words to memory, one after the other
  | ['b', number, ...number[]]                              // bytes
  | ['fill', number, number, number, number, number]        // words: where, how many, and from a seed random & a mask | bits
  | ['r', number, number]                                   // reads so many words of memory into the log
  | ['copy', number, number, number, 1 | 2, 1 | -1]         // REP MOVS: from, to, how many, of so many bytes, and which way
  | ['until', number, number, number]                       // waits until a port & a mask is a value
  | 'show';                                                 // the picture is as it shall be: held for some pictures

export const SCENE = 0x400;    // the number of the picture that is shown, a word; FFFF at the end
export const LOGGED = 0x404;   // where the log ends: an offset, then a segment
export const LOG = 0x20000;    // what was read, a word each
const SIZE = 0x8000;
const PICTURES = 8;            // how long each picture is held

const CODE = `
start:
  cli
  cld
  xor ax, ax
  mov ss, ax
  mov sp, 0x400
  mov [ss:0x400], ax
  mov [ss:0x404], ax
  mov ax, 0x2000
  mov [ss:0x406], ax
  push cs
  pop ds
  mov si, steps
next:
  cld
  lodsb
  cmp al, 1
  je step_o
  cmp al, 2
  je step_i
  cmp al, 3
  je step_w
  cmp al, 4
  je step_b
  cmp al, 5
  je step_fill
  cmp al, 6
  je step_r
  cmp al, 7
  je step_copy
  cmp al, 8
  je step_until
  cmp al, 9
  je step_show
  mov ax, 0xffff
  mov [ss:0x400], ax
halt:
  jmp halt

step_o:
  call port
o_more:
  lodsb
  out dx, al
  loop o_more
  jmp next

step_i:
  call port
i_more:
  in al, dx
  xor ah, ah
  call log
  loop i_more
  jmp next

step_w:
  call place
w_more:
  lodsw
  mov [es:di], ax
  add di, 2
  loop w_more
  jmp next

step_b:
  call place
b_more:
  lodsb
  mov [es:di], al
  inc di
  loop b_more
  jmp next

step_fill:
  call place
  lodsw
  mov bx, ax
fill_more:
  mov ax, bx
  mov dx, 25173
  mul dx
  add ax, 13849
  mov bx, ax
  xchg al, ah
  and ax, [si]
  or ax, [si+2]
  mov [es:di], ax
  add di, 2
  loop fill_more
  add si, 4
  jmp next

step_r:
  call place
r_more:
  mov ax, [es:di]
  add di, 2
  call log
  loop r_more
  jmp next

step_copy:
  call place
  push es
  push di
  lodsw
  mov es, ax
  lodsw
  mov di, ax
  lodsw
  mov dx, ax
  mov bx, si
  pop si
  pop ds
  test dl, 2
  je copy_forward
  std
copy_forward:
  test dl, 1
  je copy_words
  rep movsb
  jmp copied
copy_words:
  rep movsw
copied:
  cld
  push cs
  pop ds
  mov si, bx
  jmp next

step_until:
  call port
  lodsw
  mov bx, ax
until_more:
  in al, dx
  and al, bl
  cmp al, bh
  jne until_more
  jmp next

step_show:
  mov ax, [ss:0x400]
  inc ax
  mov [ss:0x400], ax
  mov cx, ${PICTURES}
show_on:
  in al, 0x60
  test al, 0x20
  je show_on
show_off:
  in al, 0x60
  test al, 0x20
  jne show_off
  loop show_on
  jmp next

port:
  lodsw
  mov dx, ax
  lodsw
  mov cx, ax
  ret

place:
  lodsw
  mov es, ax
  lodsw
  mov di, ax
  lodsw
  mov cx, ax
  ret

log:
  push es
  push di
  les di, [ss:0x404]
  mov [es:di], ax
  add di, 2
  cmp di, 16
  jne log_on
  xor di, di
  mov ax, es
  inc ax
  mov [ss:0x406], ax
log_on:
  mov [ss:0x404], di
  pop di
  pop es
  ret

steps:
`;

const word = (n: number): number[] => [n & 0xff, (n >> 8) & 0xff];
const place = (at: number): number[] => [...word(at >> 4), ...word(at & 15)];

function bytesOf(s: Step): number[] {
  if (s === 'show') return [9];
  switch (s[0]) {
    case 'o': return [1, ...word(s[1]), ...word(s.length - 2), ...(s.slice(2) as number[])];
    case 'i': return [2, ...word(s[1]), ...word(s[2])];
    case 'w': return [3, ...place(s[1]), ...word(s.length - 2), ...(s.slice(2) as number[]).flatMap(word)];
    case 'b': return [4, ...place(s[1]), ...word(s.length - 2), ...(s.slice(2) as number[])];
    case 'fill': return [5, ...place(s[1]), ...s.slice(2).flatMap((n) => word(n as number))];
    case 'r': return [6, ...place(s[1]), ...word(s[2])];
    case 'copy': return [7, ...place(s[1]), ...word(s[3]), ...place(s[2]), (s[4] === 1 ? 1 : 0) | (s[5] === -1 ? 2 : 0), 0];
    case 'until': return [8, ...word(s[1]), ...word(1), s[2], s[3]];
  }
}

// The 32 KiB at F8000. The processor starts at FFFF0.
export function program(steps: readonly Step[]): Uint8Array {
  const code = new Asm386(SIZE).text(CODE).build();
  const bytes = [...code, ...steps.flatMap(bytesOf), 0];
  if (bytes.length > SIZE - 16) throw new Error(`the program is ${bytes.length} bytes long, more than its ROM holds`);
  const rom = new Uint8Array(SIZE).fill(0xff);
  rom.set(bytes);
  rom.set([0xea, ...word(SIZE), ...word(0xf000)], SIZE - 16);
  return rom;
}

// ----- what several programs do -------------------------------------------------------------------------------------------

export const PLANES = [0xa8000, 0xb0000, 0xb8000, 0xe0000];

export function random(seed: number): (n: number) => number {
  let x = seed >>> 0 || 1;
  return (n) => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % n;
  };
}

export const noise = (seed: number, words = 16000): Step[] => PLANES.map((p, i) => ['fill', p, words, seed + i, 0xffff, 0]);

// The EGC's registers in the order of their ports, from 4A0 on.
export const egc = (...registers: (number | null)[]): Step[] => registers.flatMap((v, i): Step[] => (v === null ? [] : [['o', 0x4a0 + 2 * i, v & 0xff], ['o', 0x4a1 + 2 * i, v >> 8]]));

// Its dots can be written while the pattern is chosen, which is why that comes first.
export const EGC_ON: Step[] = [['o', 0x7c, 0x80], ['o', 0x6a, 7, 5, 6], ...egc(0xfff0, 0x00ff, 0, 0, 0xffff, 0, 0, 15)];

export const EGC_OFF: Step[] = [['o', 0x6a, 7, 4, 6], ['o', 0x7c, 0]];

// Movements through the EGC, each to a place of its own. aligned: words on words. shifted: the first dots of both sides lie
// anywhere in their words, in both directions. bytes: a byte at a time, the first dots in the first bytes, in both directions.
// processor: what the processor writes is the source.
export type Kind = 'aligned' | 'shifted' | 'bytes' | 'processor';
export function movements(kind: Kind, seed: number): Step[] {
  const below = random(seed * 77 + kind.length);
  const steps: Step[] = [];
  for (let n = 0; n < (kind === 'aligned' ? 40 : 100); n++) {
    const [source, target] = kind === 'aligned' ? [0, 0] : [below(kind === 'bytes' ? 8 : 16), below(kind === 'bytes' ? 8 : 16)];
    const dots = kind === 'aligned' ? 16 * (4 + below(12)) : 1 + below(200), words = Math.ceil((target + dots) / 16);
    const back = (kind === 'shifted' || kind === 'bytes') && below(2) === 1, way = back ? -1 : 1, first = back ? 32 : 0;
    const from = below(200) * 2 + first, to = 0x2000 + n * 80 + first;
    // MAME keeps dots of the movement before this one, which a word that the processor gives clears.
    if (kind !== 'aligned') steps.push(...egc(0xfff0, 0, 0x0400, 0, null, 0, 0, 15), ['w', 0xaff00, 0]);
    const pattern = below(3), compose = below(4) === 0 && (kind === 'aligned' || kind === 'processor') ? 2 : 1;
    // The pattern is taken as the source is read or, where that is moved, as the target is written.
    const take = pattern !== 0 ? 0 : kind === 'aligned' ? 1 : 2;
    steps.push(...egc(0xfff0 | below(16), (pattern << 13) | (below(4) << 8) | 0xff, (compose << 11) | (kind === 'processor' ? 0x400 : 0) | (take << 8) | below(256), below(16), null, below(16),
      (back ? 0x1000 : 0) | (target << 4) | source, dots - 1));
    if (kind === 'processor') {
      steps.push(['w', 0xa8000 + to, ...Array.from({ length: words + (source > target ? 1 : 0) }, () => below(0x10000))]);
      continue;
    }
    if (kind === 'bytes') {
      const ahead = source > target ? 1 : 0;
      if (ahead > 0) steps.push(['copy', 0xa8000 + from, 0x10000, ahead, 1, way]);
      steps.push(['copy', 0xa8000 + from + ahead * way, 0xa8000 + to, Math.ceil((target + dots) / 8), 1, way]);
      continue;
    }
    // Where the source's first word has fewer dots than the target's takes, one more word is read first.
    if (source > target) steps.push(['copy', 0xa8000 + from, 0x10000, 1, 2, 1]);
    steps.push(['copy', 0xa8000 + from + (source > target ? 2 * way : 0), 0xa8000 + to, words, 2, way]);
  }
  return steps;
}
