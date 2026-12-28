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
