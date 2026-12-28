// UGM's own start-up program (BIOS) for the NEC PC-9801 (machines/pc98): 64 KiB at F0000, in place of NEC's, which may not be
// passed on. It starts the computer, loads a disk's first sector and answers the calls that PC-98 programs make: INT 18h (the
// keyboard, the text and the graphics), INT 1Bh (the disks), INT 1Ch (the clock and the timer), INT 1Fh (moving memory above
// 1 MiB), and 19h and 1Ah (the serial port and the printer, which the machine lacks, so they say so).
//
// Its calls and what it keeps at 0400-05FF are those of Neko Project II's BIOS (licences/np2kai-MIT.txt), from which they
// are derived, but for its function 45h, which is left out; the code is UGM's.
//
// Not there: INT 18h's functions 44h to 46h, the BASIC in ROM and the graphics' calls that it offers (INT A0h to AFh), and the words
// "NEC" that NEC's own MS-DOS looks for.

import { Asm386 } from './asm386.ts';

const SIZE = 0x10000;
const SEGMENT = 0xf000;

// ----- the keys -----
// What each key gives, in the eight states of the keyboard, by the key's code: a character, 0 for the key's code alone, or FF
// for nothing. From index 56h on the keys F1 to F10 (62h to 6Bh).
const LETTERS: Record<number, string> = {};
[...'qwertyuiop'].forEach((c, i) => { LETTERS[0x10 + i] = c; });
[...'asdfghjkl'].forEach((c, i) => { LETTERS[0x1d + i] = c; });
[...'zxcvbnm'].forEach((c, i) => { LETTERS[0x29 + i] = c; });
const SIGNS: [number, string][] = [
  [1, '1!'], [2, '2"'], [3, '3#'], [4, '4$'], [5, '5%'], [6, '6&'], [7, "7'"], [8, '8('], [9, '9)'], [0xa, '0'], [0xb, '-='], [0xc, '^`'], [0xd, '\\|'],
  [0x1a, '@~'], [0x1b, '[{'], [0x26, ';+'], [0x27, ':*'], [0x28, ']}'], [0x30, ',<'], [0x31, '.>'], [0x32, '/?'],
];
// The katakana of half a width by the key's code, alone and with SHIFT.
const KANA: [number, number, number?][] = [
  [1, 0xc7], [2, 0xcc], [3, 0xb1, 0xa7], [4, 0xb3, 0xa9], [5, 0xb4, 0xaa], [6, 0xb5, 0xab], [7, 0xd4, 0xac], [8, 0xd5, 0xad], [9, 0xd6, 0xae],
  [0xa, 0xdc, 0xa6], [0xb, 0xce], [0xc, 0xcd], [0xd, 0xb0], [0x10, 0xc0], [0x11, 0xc3], [0x12, 0xb2, 0xa8], [0x13, 0xbd], [0x14, 0xb6], [0x15, 0xdd],
  [0x16, 0xc5], [0x17, 0xc6], [0x18, 0xd7], [0x19, 0xbe], [0x1a, 0xde], [0x1b, 0xdf, 0xa2], [0x1d, 0xc1], [0x1e, 0xc4], [0x1f, 0xbc], [0x20, 0xca],
  [0x21, 0xb7], [0x22, 0xb8], [0x23, 0xcf], [0x24, 0xc9], [0x25, 0xd8], [0x26, 0xda], [0x27, 0xb9], [0x28, 0xd1, 0xa3], [0x29, 0xc2, 0xaf],
  [0x2a, 0xbb], [0x2b, 0xbf], [0x2c, 0xcb], [0x2d, 0xba], [0x2e, 0xd0], [0x2f, 0xd3], [0x30, 0xc8, 0xa4], [0x31, 0xd9, 0xa1], [0x32, 0xd2, 0xa5],
  [0x33, 0xdb],
];
// The signs of half a width that GRPH gives.
const GRPH: [number, number][] = [
  [1, 0xf1], [2, 0xf2], [3, 0xf3], [4, 0xf4], [5, 0xf5], [6, 0xf6], [7, 0xf7], [0xb, 0x8c], [0xc, 0x8b], [0xd, 0xf1], [0x10, 0xe8], [0x11, 0xe9], [0x12, 0xea],
  [0x13, 0xeb], [0x14, 0x98], [0x15, 0x91], [0x16, 0x99], [0x17, 0xe1], [0x18, 0xe2], [0x19, 0xe3], [0x1d, 0xec], [0x1e, 0xed], [0x1f, 0xe4], [0x20, 0x93],
  [0x21, 0x8f], [0x22, 0x92], [0x23, 0x95], [0x24, 0x96], [0x25, 0x94], [0x29, 0x80], [0x2a, 0x81], [0x2b, 0x82], [0x2c, 0x9a], [0x2d, 0x90], [0x2e, 0x9b],
  [0x2f, 0xe0], [0x30, 0x9c], [0x31, 0x9d], [0x32, 0x9e],
];
const PAD = '-/789*456+123=0,.';

function keyTables(): number[] {
  const STATES = 8;        // alone, SHIFT, CAPS, both, KANA, SHIFT and KANA, GRPH, CTRL
  const tables = Array.from({ length: STATES }, () => new Array<number>(0x60).fill(0xff));
  tables.forEach((t, state) => {
    const shift = state === 1 || state === 3 || state === 5;
    const kana = state === 4 || state === 5;
    const [grph, ctrl] = [state === 6, state === 7];
    t[0] = 0x1b;
    t[0x0e] = 8;
    t[0x0f] = 9;
    t[0x1c] = 13;
    t[0x34] = 0x20;
    for (let k = 0x36; k <= 0x3f; k++) t[k] = 0;
    [...PAD].forEach((c, i) => { t[0x40 + i] = c.charCodeAt(0); });
    // The keys whose code itself depends on the state: XFER, HOME CLR, NFER and F1 to F10.
    const other = shift ? 1 : ctrl ? 2 : 0;
    t[0x35] = [0x35, 0xa5, 0xb5][other]!;
    t[0x51] = [0x51, 0xa1, 0xb1][other]!;
    t[0x3e] = [0x3e, 0xae, 0xbe][other]!;
    for (let k = 0; k < 10; k++) t[0x56 + k] = [0x62, 0x82, 0x92][other]! + k;
    for (const [code, pair] of SIGNS) if (!grph && !ctrl) t[code] = pair.charCodeAt(shift && pair.length > 1 ? 1 : 0);
    for (const [code, c] of Object.entries(LETTERS)) {
      const upper = c.charCodeAt(0) - 32;
      if (ctrl) t[Number(code)] = upper & 31;
      else if (!grph) t[Number(code)] = state === 1 || state === 2 ? upper : upper + 32;
    }
    if (!grph && !ctrl) t[0x33] = shift ? 0x5f : 0xff;
    if (ctrl) for (const [code, c] of [[0x1a, 0], [0x1b, 0x1b], [0x0d, 0x1c], [0x28, 0x1d], [0x0c, 0x1e], [0x33, 0x1f]]) t[code!] = c!;
    if (kana) for (const [code, alone, shifted] of KANA) t[code] = shift && shifted !== undefined ? shifted : alone;
    if (grph) for (const [code, c] of GRPH) t[code] = c;
  });
  return tables.flat();
}

// ----- the disks' formats: for each length of a sector the last sector's number and the gap in a read, and in formatting; in MFM and
// in FM.
const FORMAT_1M = '0000 0000 1A07 1A1B 1A0E 1A36 0F0E 0F2A 0F1B 0F50 081B 083A 0835 0874 0000 0000';
const FORMAT_640K = '0000 0000 1007 101B 100E 1036 090E 092A 092A 0950 051B 053A 0535 0574 0000 0000';
const FORMAT_1440K = '0000 0000 0000 0000 0000 0000 0000 0000 121B 1254 0000 0000 0000 0000 0000 0000';
const bytesOf = (hex: string): string => hex.replaceAll(' ', '').match(/../g)!.map((b) => `0x${b}`).join(', ');

const CONSTANTS = {
  // The caller's registers on the stack.
  ES: 0, DS: 2, DI: 4, SI: 6, BP: 8, BX: 12, BH: 13, DX: 14, DH: 15, CX: 16, CH: 17, AX: 18, AH: 19, FLAGS: 24,
  // The work area.
  EXTENDED: 0x401, SYSTEM: 0x480, FLAG0: 0x500, FLAG1: 0x501, SHIFTS: 0x522, HEAD: 0x524, TAIL: 0x526, COUNT: 0x528, HELD: 0x52a, STATE: 0x53a,
  RASTER: 0x53b, MODE: 0x53c, CURSOR: 0x53d, PRXCRT: 0x54c, PRXDUPD: 0x54d, EQUIP: 0x55c, DONE_1M: 0x55e, DONE_640K: 0x55f, RESULTS: 0x564,
  BOOT: 0x584, TIMER: 0x58a, CRT: 0x597,
  // This program's own, in a part of the work area that NEC leaves to the machine: what INT 1Bh does.
  WAY: 0x5e0, FAST: 0x5e1, UNIT: 0x5e2, ORDER: 0x5e3, LAST: 0x5e4, GAP: 0x5e5, DMA_WAY: 0x5e6,
};

const POST = `
entry:
  cli
  cld
  in al, 0x35
  test al, 0x20
  jne cold
  xor ax, ax                    ; a program left protected mode: it left where to go on
  mov ds, ax
  mov ss, [0x406]
  mov sp, [0x404]
  retf
cold:
  mov al, 0x92
  out 0x37, al
  mov al, 0xB8
  out 0x35, al
  mov al, 0x82
  out 0x46, al
  mov dx, 0x7FDF
  mov al, 0x93
  out dx, al
  mov dx, 0x7FDD
  mov al, 0xF0
  out dx, al
  xor ax, ax                    ; the first 640 KiB are cleared
  mov bx, ax
clear:
  mov es, bx
  xor di, di
  mov cx, 0x8000
  rep stosw
  add bh, 0x10
  cmp bh, 0xA0
  jne clear
  mov ss, ax
  mov sp, 0x3E6
  mov ds, ax
  mov si, ports
  mov cx, 25
  xor dx, dx
send:
  mov dl, [cs:si]
  mov al, [cs:si+1]
  out dx, al
  add si, 2
  loop send
  xor ax, ax
  mov es, ax
  mov di, ax
  mov si, vectors
  mov cx, 32
vector:
  mov ax, [cs:si]
  stosw
  mov ax, ${SEGMENT}
  stosw
  add si, 2
  loop vector
  ; the work area
  mov byte [EXTENDED], 0x38     ; 7 MiB above the first, in 128 KiB
  mov byte [SYSTEM], 0x03       ; an 80386 or later
  mov byte [FLAG0], 0x03
  mov byte [FLAG1], 0xA4        ; the 8 MHz family; 640 KiB
  mov byte [PRXCRT], 0x4E
  mov byte [PRXDUPD], 0x78
  mov byte [EQUIP], 0x03        ; two drives
  mov byte [0x493], 0xFF
  mov byte [0x5CA], 0xFF
  mov byte [0x5AE], 0x03
  mov word [0x5F8], formats_1m
  mov word [0x5FA], ${SEGMENT}
  mov word [0x5CC], formats_640k
  mov word [0x5CE], ${SEGMENT}
  mov byte [0x45B], 0x80
  in al, 0x42                   ; the memory switches keep what the person set, unless they are empty
  ; the picture
  mov al, 0x0C
  out 0x62, al
  out 0xA2, al
  mov si, text_sync
  mov bx, 0x0E08
  call master
  mov al, 0x6F
  out 0x62, al
  mov si, text_pitch
  mov bx, 0x4701
  call master
  mov si, slave_sync
  mov bx, 0x0E08
  call slave
  mov al, 0x6E
  out 0xA2, al
  mov si, slave_pitch
  mov bx, 0x4701
  call slave
  mov si, no_zoom
  mov bx, 0x4601
  call master
  mov bx, 0x4601
  call slave
  mov si, all_dots
  mov bx, 0x4A02
  call slave
  mov ax, 0x0A00
  int 0x18
  mov ax, 0x1000
  int 0x18
  mov ah, 0x0E
  xor dx, dx
  int 0x18
  mov ah, 0x13
  xor dx, dx
  int 0x18
  mov ax, 0x1600
  mov dx, 0xE120
  int 0x18
  mov ah, 0x0C
  int 0x18
  xor al, al
  out 0x6A, al                  ; 8 colours
  out 0x7C, al                  ; the GRCG is off
  out 0xA4, al
  out 0xA6, al
  mov al, 0x04                  ; and the EGC
  out 0x6A, al
  mov al, 0x06
  out 0x6A, al
  mov al, 0x37
  out 0xA8, al
  mov al, 0x15
  out 0xAA, al
  mov al, 0x26
  out 0xAC, al
  mov al, 0x04
  out 0xAE, al
  mov ax, 0xA800
  call wipe
  mov ax, 0xB000
  call wipe
  mov ax, 0xB800
  call wipe
  mov al, 1
  out 0x6A, al
  mov ax, 0xE000
  call wipe
  xor bx, bx                    ; the 16 colours
colour:
  mov al, bl
  out 0xA8, al
  mov ah, 7
  test bl, 8
  je dim
  mov ah, 15
dim:
  mov al, 0
  test bl, 4
  je no_green
  mov al, ah
no_green:
  out 0xAA, al
  mov al, 0
  test bl, 2
  je no_red
  mov al, ah
no_red:
  out 0xAC, al
  mov al, 0
  test bl, 1
  je no_blue
  mov al, ah
no_blue:
  out 0xAE, al
  inc bx
  cmp bl, 16
  jne colour
  xor al, al
  out 0x6A, al
  mov ch, 0x80
  mov ah, 0x42
  int 0x18
  mov al, 0x0F                  ; the picture is on
  out 0x68, al
  xor al, al
  out 0x64, al
  ; the keyboard
  mov cx, 3
line_reset:
  xor al, al
  out 0x43, al
  out 0x5F, al
  loop line_reset
  mov al, 0x40
  out 0x43, al
  out 0x5F, al
  mov al, 0x5E
  out 0x43, al
  mov ah, 0x03
  int 0x18
  ; the disks
  mov al, 3
  out 0xBE, al
  mov al, 0x98
  out 0x94, al
  out 0x5F, al
  mov al, 0x18
  out 0x94, al
  sti
  mov ax, 0x0390
  int 0x1B
  mov al, 0x01
  out 0x37, al
  mov si, hello
  xor di, di
  call print

boot:
  mov cx, 2                     ; the disk drives, one after the other
  xor bx, bx
next_drive:
  push cx
  push bx
  call boot_drive
  pop bx
  pop cx
  inc bx
  loop next_drive
  xor ax, ax
  mov ds, ax
  test byte [0x5F0], 1
  jne idle_boot
  mov byte [0x5F0], 1
  mov si, insert
  mov di, 0x140
  call print
idle_boot:                           ; half a second, and again
  mov cx, 30
frames:
  in al, 0x60
  test al, 0x20
  jne frames
frame:
  in al, 0x60
  test al, 0x20
  je frame
  loop frames
  jmp boot

basic:                          ; INT 1Eh: the BASIC in ROM, which is not there
  sti
  jmp boot

; Text of the ROM at cs:si, in characters of half a width, from the place di on.
print:
  mov ax, 0xA000
  mov es, ax
print_next:
  mov al, [cs:si]
  inc si
  test al, al
  je print_end
  xor ah, ah
  stosw
  jmp print_next
print_end:
  ret

wipe:
  mov es, ax
  xor di, di
  xor ax, ax
  mov cx, 0x4000
  rep stosw
  ret

; Starts the disk in drive bl, or comes back.
boot_drive:
  mov al, bl
  or al, 0x90                   ; 1.2 MB of 1024 bytes in a sector, or what else has that speed
  call try
  mov al, bl
  or al, 0x30                   ; 1.44 MB
  call try
  mov al, 2                     ; the drives' other interface
  out 0xBE, al
  xor al, al
  out 0xBE, al
  mov al, 0x18
  out 0xCC, al
  mov ax, 0x0370
  int 0x1B
  mov al, bl
  or al, 0x70                   ; 640 or 720 KB
  call try
  mov al, 3
  out 0xBE, al
  ret

try:
  xor cx, cx
  mov ds, cx
  mov [BOOT], al
  push bx
  mov ah, 0x07                  ; to cylinder 0
  int 0x1B
  mov ah, 0x4A                  ; the first ID that passes
  xor dx, dx
  int 0x1B
  jc no_disk
  mov cl, ch
  cmp cl, 3
  ja no_disk
  mov si, 1
  mov ax, 0x1FC0
  cmp cl, 3
  je load
  mov si, 2
  cmp cl, 2
  jne load
  cmp byte [BOOT], 0x9F
  ja load
  cmp byte [BOOT], 0x30
  jb load
  cmp byte [BOOT], 0x40
  ja load
  mov si, 1                     ; of a 1.44 MB disk one sector, to 1FE0:0
  mov ax, 0x1FE0
load:
  push ax
  mov es, ax
  mov bx, 128
  shl bx, cl
  mov ax, bx
  mul si
  mov bx, ax
  xor bp, bp
  xor cl, cl
  mov dx, 1
  mov al, [BOOT]
  mov ah, 0x56
  int 0x1B
  pop ax
  jc no_disk
  mov dl, [BOOT]
  test dl, 0x40                 ; which of the drives there are
  je started
  cmp dl, 0x90
  jae started
  mov word [EQUIP], 0x3000
  and byte [FLAG0], 0xFD
started:
  push ax
  mov ax, 0x1600                ; the ROM's own words go
  mov dx, 0xE120
  int 0x18
  pop ax
  mov bx, 0x30
  mov ss, bx
  mov sp, 0xE6
  push ax
  xor bx, bx
  push bx
  mov al, [BOOT]
  mov es, bx
  xor cx, cx
  xor dx, dx
  xor si, si
  xor di, di
  xor bp, bp
  retf
no_disk:
  pop bx
  ret

; A command with parameters to one of the two uPD7220: the command bh, bl bytes from cs:si on.
master:
  mov dx, 0x60
  jmp chip
slave:
  mov dx, 0xA0
chip:
  push ax
  push cx
  call room
  mov al, bh
  add dx, 2
  out dx, al
  sub dx, 2
  mov cl, bl
  xor ch, ch
  jcxz chip_end
chip_next:
  call room
  mov al, [cs:si]
  inc si
  out dx, al
  loop chip_next
chip_end:
  pop cx
  pop ax
  ret
; Waits until the uPD7220 at port dx can take a byte.
room:
  in al, dx
  test al, 2
  jne room
  ret
; Waits until it has done all that it was given.
idle:
  push ax
idle_wait:
  in al, dx
  and al, 0x0C
  cmp al, 4
  jne idle_wait
  pop ax
  ret
`;

const INTERRUPTS = `
nothing:
  iret

timer:                          ; INT 08h: one interval of INT 1Ch's timer
  push ax
  push ds
  xor ax, ax
  mov ds, ax
  dec word [TIMER]
  je timer_done
  mov al, 0x20
  out 0x00, al
  pop ds
  pop ax
  iret
timer_done:
  in al, 0x02
  or al, 1
  out 0x02, al
  mov al, 0x20
  out 0x00, al
  pop ds
  pop ax
  int 0x07
  iret

keyboard:                       ; INT 09h
  pusha
  push ds
  xor ax, ax
  mov ds, ax
  in al, 0x43
  mov ah, al
  in al, 0x41
  test ah, 0x38
  jne keyboard_end
  mov bl, al
  and bx, 0x7F
  mov si, bx
  mov cl, bl
  and cl, 7
  shr bx, 3
  mov ch, 1
  shl ch, cl
  test al, 0x80
  jne released
  or [bx+HELD], ch
  cmp al, 0x70
  jae state_on
  cmp al, 0x60
  je stop_key
  cmp al, 0x61
  je copy_key
  mov ah, al
  cmp al, 0x62
  jb place
  sub si, 0x0C
place:
  cmp si, 0x60
  jae keyboard_end
  mov bx, [SHIFTS]
  mov dl, [cs:bx+si]
  cmp dl, 0xFF
  je keyboard_end
  cmp al, 0x51
  je code_only
  cmp al, 0x35
  je code_only
  cmp al, 0x3E
  je code_only
  cmp al, 0x62
  jae code_only
  mov al, dl
  jmp store
code_only:
  mov ah, dl
  xor al, al
store:
  cmp byte [COUNT], 16
  jae keyboard_end
  inc byte [COUNT]
  mov bx, [TAIL]
  mov [bx], ax
  add bx, 2
  cmp bx, 0x522
  jb tail_in
  mov bx, 0x502
tail_in:
  mov [TAIL], bx
  jmp keyboard_end
released:
  not ch
  and [bx+HELD], ch
  cmp al, 0xF0
  jb keyboard_end
  cmp al, 0xF5
  jae keyboard_end
  and [STATE], ch
  jmp state_new
state_on:
  cmp al, 0x75
  jae keyboard_end
  or [STATE], ch
state_new:
  mov al, [STATE]
  xor ah, ah
  test al, 0x10
  jne state_ctrl
  test al, 0x08
  jne state_grph
  and al, 7
  cmp al, 6
  jb state_set
  sub al, 2
  jmp state_set
state_ctrl:
  mov al, 7
  jmp state_set
state_grph:
  mov al, 6
state_set:
  mov bx, 0x60
  mul bx
  add ax, keys
  mov [SHIFTS], ax
keyboard_end:
  mov al, 0x20
  out 0x00, al
  pop ds
  popa
  iret
stop_key:
  mov al, 0x20
  out 0x00, al
  pop ds
  popa
  int 0x06
  iret
copy_key:
  mov al, 0x20
  out 0x00, al
  pop ds
  popa
  int 0x05
  iret

other_1:                        ; an interrupt of the first 8259A that nothing waits for
  push ax
  mov al, 0x20
  out 0x00, al
  pop ax
  iret
other_2:                        ; and of the second
  push ax
  call end_2
  pop ax
  iret
end_2:
  mov al, 0x20
  out 0x08, al
  mov al, 0x0B
  out 0x08, al
  out 0x5F, al
  in al, 0x08
  test al, al
  jne end_2_more
  mov al, 0x20
  out 0x00, al
end_2_more:
  ret

disk_640k:                      ; INT 12h: the disk controller for 640 KB has ended a command
  pusha
  push ds
  mov dx, 0xC8
  mov bp, 0x105
  jmp disk
disk_1m:                        ; INT 13h: and the one for 1 MB
  pusha
  push ds
  mov dx, 0x90
  mov bp, 0
disk:
  xor ax, ax
  mov ds, ax
  call end_2
disk_again:
  in al, dx
  test al, 0x10
  jne disk_result
  and al, 0xC0
  cmp al, 0x80
  jne disk_end
  add dx, 2                     ; SENSE INTERRUPT STATUS
  mov al, 0x08
  out dx, al
  sub dx, 2
  out 0x5F, al
  in al, dx
disk_result:
  and al, 0xD0
  cmp al, 0xD0
  jne disk_end
  add dx, 2
  in al, dx
  sub dx, 2
  cmp al, 0x80
  je disk_end
  mov bl, al
  and bx, 3
  mov cl, bl
  shl bx, 3
  mov ch, 1
  shl ch, cl
  test bp, bp
  je disk_store
  shl ch, 4
disk_store:
  mov [bx+RESULTS], al
  inc bx
  out 0x5F, al
  in al, dx
  and al, 0xD0
  cmp al, 0xD0
  jne disk_stored
  add dx, 2
  in al, dx
  sub dx, 2
  jmp disk_store
disk_stored:
  mov bx, DONE_1M
  test bp, bp
  je disk_flag
  mov bx, DONE_640K
disk_flag:
  or [bx], ch
  jmp disk_again
disk_end:
  pop ds
  popa
  iret
`;

const ENTER = `
  pusha
  push ds
  push es
  mov bp, sp
  cld
  sti
  xor bx, bx
  mov ds, bx
`;
const LEAVE = `
  pop es
  pop ds
  popa
  iret
`;

const SCREEN = `
int18:
${ENTER}
  mov bl, ah
  cmp bl, 0x50
  jae int18_end
  add bx, bx
  call word [cs:bx+screen_calls]
int18_end:
${LEAVE}
s_none:
  ret

take_key:                       ; the next key in ax
  dec byte [COUNT]
  mov bx, [HEAD]
  mov ax, [bx]
  add bx, 2
  cmp bx, 0x522
  jb head_in
  mov bx, 0x502
head_in:
  mov [HEAD], bx
  ret
s_key:                          ; 00: waits for a key
  cli
  cmp byte [COUNT], 0
  jne s_key_there
  sti
  hlt
  jmp s_key
s_key_there:
  call take_key
  sti
  mov [bp+AX], ax
  ret
s_see:                          ; 01: says whether there is one, and which
  mov byte [bp+BH], 0
  cmp byte [COUNT], 0
  je s_see_end
  mov bx, [HEAD]
  mov ax, [bx]
  mov [bp+AX], ax
  mov byte [bp+BH], 1
s_see_end:
  ret
s_state:                        ; 02
  mov al, [STATE]
  mov [bp+AX], al
  ret
s_keyboard:                     ; 03: begins anew
  cli
  mov al, 0x3A
  out 0x43, al
  out 0x5F, al
  mov al, 0x32
  out 0x43, al
  out 0x5F, al
  mov al, 0x16
  out 0x43, al
  push es
  xor ax, ax
  mov es, ax
  mov di, 0x502
  mov cx, 16
  rep stosw
  mov di, COUNT
  mov cx, 0x13
  rep stosb
  pop es
  mov word [SHIFTS], keys
  mov word [HEAD], 0x502
  mov word [TAIL], 0x502
  mov word [0x5C6], keys
  mov word [0x5C8], ${SEGMENT}
  ret
s_held:                         ; 04: which of 8 keys are held
  mov bl, al
  and bx, 15
  mov al, [bx+HELD]
  mov [bp+AH], al
  ret
s_take:                         ; 05: a key, if there is one
  mov byte [bp+BH], 0
  cli
  cmp byte [COUNT], 0
  je s_take_end
  call take_key
  mov [bp+AX], ax
  mov byte [bp+BH], 1
s_take_end:
  sti
  ret

s_mode:                         ; 0A: the text's rows and columns
  mov ah, al
  or al, 0x80
  mov [MODE], al
  mov al, 0x07                  ; characters of 16 lines
  out 0x68, al
  mov al, ah                    ; 40 columns
  shr al, 1
  and al, 1
  or al, 0x04
  out 0x68, al
  mov al, ah                    ; signs of 2 x 4 blocks in place of vertical lines
  shr al, 2
  and al, 1
  out 0x68, al
  mov al, ah                    ; how the characters' window is reached
  shr al, 3
  and al, 1
  or al, 0x0A
  out 0x68, al
  mov si, rows_25
  test ah, 1
  je s_mode_rows
  mov si, rows_20
s_mode_rows:
  mov al, [cs:si+1]
  mov [RASTER], al
  mov dx, 0x70
  mov cx, 6
s_mode_next:
  mov al, [cs:si]
  inc si
  out dx, al
  add dx, 2
  loop s_mode_next
  xor al, al
  jmp s_cursor
s_mode_now:                     ; 0B
  mov al, [MODE]
  mov [bp+AX], al
  ret
s_text_on:                      ; 0C
  mov al, 0x0D
  jmp s_text_shown
s_text_off:                     ; 0D
  mov al, 0x0C
s_text_shown:
  push ax
  mov dx, 0x60
  call room
  pop ax
  out 0x62, al
  ret

; The bytes al to the parameters of the uPD7220 at port dx, and a command.
give:
  push ax
  call room
  pop ax
  out dx, al
  ret
order:
  push ax
  call room
  pop ax
  add dx, 2
  out dx, al
  sub dx, 2
  ret
give_word:
  call give
  mov al, ah
  jmp give

s_window:                       ; 0E: one part of the text's memory fills the picture
  mov ax, [bp+DX]
  shr ax, 1
  mov [0x548], ax
  mov cx, ax
  mov word [0x54A], ${400 << 4}
  mov dx, 0x60
  mov al, 0x70
  call order
  mov ax, cx
  call give_word
  mov ax, ${400 << 4}
  call give_word
  mov cx, 12
s_window_rest:
  xor al, al
  call give
  loop s_window_rest
  ret
s_windows:                      ; 0F: several parts, from a table
  mov ax, [bp+CX]
  mov [0x53E], ax
  mov si, ax
  mov ax, [bp+BX]
  mov [0x540], ax
  mov es, ax
  mov al, [bp+DH]
  mov [0x547], al
  mov cx, [bp+DX]
  mov [CURSOR], cl
  mov bl, al
  add al, al
  add al, al
  or al, 0x70
  mov dx, 0x60
  call order
  xor ch, ch
s_windows_next:
  test cl, cl
  je s_windows_end
  cmp bl, 4
  jae s_windows_end
  mov ax, [es:si]
  shr ax, 1
  call give_word
  mov al, [RASTER]
  xor ah, ah
  inc ax
  push dx
  mul word [es:si+2]
  pop dx
  shl ax, 4
  call give_word
  add si, 4
  inc bl
  dec cl
  jmp s_windows_next
s_windows_end:
  ret

s_cursor:                       ; 10: the cursor blinks (al 0) or not, and is not shown yet
  and al, 1
  shl al, 5
  mov [CURSOR], al
  mov cl, al
  mov dx, 0x60
  mov al, 0x4B
  call order
  mov al, [RASTER]
  call give
  mov al, cl
  or al, 0xC0
  call give
  mov al, [RASTER]
  shl al, 3
  or al, 3
  jmp give
s_cursor_on:                    ; 11
  mov cl, 0x80
  jmp s_cursor_shown
s_cursor_off:                   ; 12
  mov cl, 0
s_cursor_shown:
  mov dx, 0x60
  mov al, 0x4B
  call order
  mov al, [RASTER]
  or al, cl
  jmp give
s_cursor_at:                    ; 13
  mov dx, 0x60
  mov al, 0x49
  call order
  mov ax, [bp+DX]
  shr ax, 1
  jmp give_word

s_font:                         ; 14: a character's dots
  mov es, [bp+BX]
  mov di, [bp+CX]
  mov dx, [bp+DX]
  mov al, dl
  out 0xA1, al
  cmp dh, 0x00
  je font_8x8
  cmp dh, 0x80
  je font_ank
  mov al, dh
  sub al, 0x20
  out 0xA3, al
  cmp dh, 0x29
  jb font_16x16
  cmp dh, 0x2C
  jae font_16x16
  mov ax, 0x0102
  mov bl, 0x20
  jmp font_8x16
font_ank:
  xor al, al
  out 0xA3, al
  mov ax, 0x0102
  xor bl, bl
font_8x16:
  stosw
  mov cx, 16
font_line:
  mov al, bl
  out 0xA5, al
  in al, 0xA9
  stosb
  inc bl
  loop font_line
  ret
font_8x8:
  xor al, al
  out 0xA3, al
  mov ax, 0x0101
  stosw
  mov al, 0x06
  out 0x68, al
  mov cx, 8
  xor bl, bl
font_small:
  mov al, bl
  out 0xA5, al
  in al, 0xA9
  stosb
  inc bl
  loop font_small
  mov al, 0x07
  out 0x68, al
  ret
font_16x16:
  mov ax, 0x0202
  stosw
  mov cx, 16
  xor bl, bl
font_pair:
  mov al, bl
  or al, 0x20
  out 0xA5, al
  in al, 0xA9
  stosb
  mov al, bl
  out 0xA5, al
  in al, 0xA9
  stosb
  inc bl
  loop font_pair
  ret

s_fill:                         ; 16: the text's memory
  mov ax, 0xA000
  mov es, ax
  xor di, di
  mov dx, [bp+DX]
  mov al, dl
  xor ah, ah
  mov cx, 0x1000
  rep stosw
  mov al, dh
  mov cx, 0xFF0
  rep stosw
  ret
s_buzz:                         ; 17
  mov al, 0x06
  out 0x37, al
  ret
s_quiet:                        ; 18
  mov al, 0x07
  out 0x37, al
  ret
s_define:                       ; 1A: a character of the person's own
  mov es, [bp+BX]
  mov si, [bp+CX]
  add si, 2
  mov dx, [bp+DX]
  mov al, dl
  out 0xA1, al
  mov al, dh
  and al, 0x7E
  cmp al, 0x76
  jne s_define_end
  mov al, dh
  sub al, 0x20
  out 0xA3, al
  xor bl, bl
  mov cx, 16
define_pair:
  mov al, bl
  or al, 0x20
  out 0xA5, al
  mov al, [es:si]
  out 0xA9, al
  mov al, bl
  out 0xA5, al
  mov al, [es:si+1]
  out 0xA9, al
  add si, 2
  inc bl
  loop define_pair
s_define_end:
  ret
s_reach:                        ; 1B: how the characters' window is reached
  cmp al, 1
  ja s_reach_end
  and byte [MODE], 0xF7
  mov ah, al
  shl ah, 3
  or [MODE], ah
  or al, 0x0A
  out 0x68, al
s_reach_end:
  ret

s_graphics_on:                  ; 40
  or byte [PRXCRT], 0x80
  mov al, 0x0D
  jmp s_graphics_shown
s_graphics_off:                 ; 41
  and byte [PRXCRT], 0x7F
  mov al, 0x0C
s_graphics_shown:
  mov dx, 0xA0
  jmp order

s_area:                         ; 42: which lines of the graphics are shown
  mov dx, 0xA0
  call idle
  mov cl, [bp+CH]
  mov bl, cl
  shr bl, 6
  xor bh, bh
  mov ch, [cs:bx+area_modes]    ; 1 the first 200 lines but one half on, 0 the first, 2 all 400
  cmp ch, 3
  je s_area_end
  mov al, [PRXDUPD]
  cmp ch, 2
  jne area_half
  and al, 0x24
  cmp al, 0x20
  jne area_window
  or byte [PRXDUPD], 0x0C
  mov al, 0x83
  out 0x6A, al
  mov al, 0x85
  out 0x6A, al
  mov si, slave_sync_fast
  mov bx, 0x0E08
  jmp area_sync
area_half:
  and al, 0x24
  cmp al, 0x24
  jne area_window
  and byte [PRXDUPD], 0xFB
  or byte [PRXDUPD], 0x08
  mov al, 0x82
  out 0x6A, al
  mov al, 0x84
  out 0x6A, al
  mov si, slave_sync
  mov bx, 0x0E08
area_sync:
  mov al, [PRXCRT]              ; SYNC says too whether the graphics are shown
  shr al, 7
  or bh, al
  call slave
  mov bx, 0x4701
  call slave
area_window:
  mov al, 0x70
  call order
  xor ax, ax
  test ch, 1
  je area_from
  mov ax, ${200 * 40}
area_from:
  call give_word
  mov ax, ${400 << 4}
  test byte [PRXDUPD], 4
  je area_lines
  or ah, 0x40
area_lines:
  call give_word
  mov al, 0x4B
  call order
  cmp ch, 2
  je area_all
  mov al, 0x09                  ; each second raster is dark
  out 0x68, al
  mov al, 1
  jmp area_rows
area_all:
  mov al, 0x08
  out 0x68, al
  mov al, 0
area_rows:
  call give
  and byte [CRT], 0xFC
  or [CRT], ch
  mov al, cl
  shr al, 4
  and al, 1
  out 0xA4, al
s_area_end:
  mov al, cl
  shr al, 5
  and al, 1
  or al, 0x02
  out 0x68, al
  ret

s_palette:                      ; 43: the 8 colours
  mov es, [bp+DS]
  mov si, [bp+BX]
  mov ax, [es:si+4]             ; the bytes hold the colours 6 and 7, 4 and 5, 2 and 3, 0 and 1
  mov cx, [es:si+6]
  mov bl, al
  and bl, 0x0F
  mov bh, cl
  shl bh, 4
  or bl, bh
  xchg al, bl
  out 0xA8, al                  ; 3 and 7
  xchg al, bl
  and al, 0xF0
  shr al, 4
  mov bl, cl
  and bl, 0xF0
  or al, bl
  out 0xAC, al                  ; 2 and 6
  mov al, ah
  and al, 0x0F
  mov bl, ch
  shl bl, 4
  or al, bl
  out 0xAA, al                  ; 1 and 5
  mov al, ah
  shr al, 4
  and ch, 0xF0
  or al, ch
  out 0xAE, al                  ; 0 and 4
  ret

s_figure:                       ; 47 lines and rectangles, 48 arcs
  mov es, [bp+DS]
  mov si, [bp+BX]
  sub sp, 12                    ; the figure's parameters as VECTW takes them: its kind, DC, D, D2, D1 and DM
  mov bx, sp
  mov word [ss:bx+9], 0xFFFF
  mov al, [es:si+0x28]
  cmp al, 1
  je figure_line
  cmp al, 2
  jbe figure_box
  mov al, [es:si+3]
  and al, 7
  or al, 0x20
  mov [ss:bx], al
  mov ax, [es:si+0x0C]
  mov [ss:bx+1], ax
  mov ax, [es:si+0x1C]
  dec ax
  mov [ss:bx+3], ax
  shr ax, 1
  mov [ss:bx+5], ax
  mov word [ss:bx+7], 0x3FFF
  mov word [ss:bx+9], 0
  cmp byte [es:si+0x28], 4
  jne figure_draw
  mov ax, [es:si+0x1A]
  mov [ss:bx+9], ax
  jmp figure_draw
figure_box:
  mov al, [es:si+3]
  and al, 7
  mov dl, al
  or al, 0x40
  mov [ss:bx], al
  mov word [ss:bx+1], 3
  mov word [ss:bx+7], 0xFFFF
  call spans                    ; ax across, cx down
  test dl, 1
  jne box_slanted
  test dl, 2
  jne box_across
  xchg ax, cx
box_across:                     ; ax along the first side, cx along the second
  mov [ss:bx+3], ax
  mov [ss:bx+9], ax
  mov [ss:bx+5], cx
  jmp figure_draw
box_slanted:
  test dl, 2
  je box_first
  xchg ax, cx
box_first:
  mov dx, ax
  add dx, cx
  shr dx, 1
  mov [ss:bx+5], dx
  sub ax, cx
  shr ax, 1
  and ax, 0x3FFF
  mov [ss:bx+3], ax
  mov [ss:bx+9], ax
  jmp figure_draw
figure_line:
  call spans
  ; the heading, from which of the ends lies further, and whether more across than down
  mov dl, 0
  test ax, ax
  jne line_slanted
  mov dl, 7
  mov di, [es:si+0x18]
  cmp di, [es:si+0x0A]
  jge line_heading
  mov dl, 3
  jmp line_heading
line_slanted:
  mov di, [es:si+0x16]
  cmp di, [es:si+0x08]
  mov di, [es:si+0x18]
  jl line_left
  cmp di, [es:si+0x0A]
  jg line_steep
  mov dl, 2
  jmp line_steep
line_left:
  mov dl, 4
  cmp di, [es:si+0x0A]
  jl line_steep
  mov dl, 6
line_steep:
  test dl, 2
  jne line_flat
  cmp ax, cx
  jl line_heading
  inc dl
  jmp line_heading
line_flat:
  cmp ax, cx
  jg line_heading
  inc dl
line_heading:
  mov dh, dl                    ; in the headings 1, 2, 5 and 6 the line goes further across
  inc dh
  test dh, 2
  jne line_long
  xchg ax, cx
line_long:
  or dl, 8
  mov [ss:bx], dl
  mov [ss:bx+1], ax
  add cx, cx
  mov [ss:bx+7], cx
  sub cx, ax
  mov [ss:bx+3], cx
  sub cx, ax
  mov [ss:bx+5], cx
figure_draw:
  mov dx, 0xA0
  call idle
  mov al, 0x78                  ; the pattern of the line
  call order
  mov ax, [es:si+0x20]
  mov [0x54E], ax
  call turn
  xchg al, ah
  call turn
  call give_word
  mov cl, 0x6C
  mov ch, 11
  call planes
  add sp, 12
  ret

; How far the figure's two places lie apart: across in ax and down in cx.
spans:
  mov ax, [es:si+0x16]
  sub ax, [es:si+0x08]
  jns span_down
  neg ax
span_down:
  mov cx, [es:si+0x18]
  sub cx, [es:si+0x0A]
  jns span_end
  neg cx
span_end:
  ret

; The bits of al in the other order.
turn:
  push cx
  mov ch, al
  mov cl, 8
turn_next:
  shr ch, 1
  rcl al, 1
  dec cl
  jne turn_next
  pop cx
  ret

; Draws with the command cl in the planes that the call names, from the parameters at ss:bx, ch bytes.
planes:
  mov dl, [bp+CH]
  and dl, 0x30
  cmp dl, 0x30
  je planes_all
  mov al, [es:si+2]
  and al, 3
  mov ah, dl
  shr ah, 4
  inc ah
  jmp plane
planes_all:
  mov ah, 1
planes_next:
  mov al, [es:si]               ; its bit of the colour: 3 sets the dots, 2 clears them
  push cx
  mov cl, ah
  shr al, cl
  pop cx
  mov al, 2
  jnc plane_clears
  mov al, 3
plane_clears:
  push ax
  call plane
  pop ax
  inc ah
  cmp ah, 4
  jne planes_next
  ret
; In the plane ah (1 to 3) with the way al.
plane:
  mov dx, 0xA0
  push ax
  call idle
  and byte [PRXDUPD], 0xFC
  or [PRXDUPD], al
  or al, 0x20
  call order
  mov al, 0x49
  call order
  push cx
  mov ax, [es:si+0x0A]
  mov cl, [bp+CH]
  and cl, 0xC0
  cmp cl, 0x40
  jne plane_line
  add ax, 200
plane_line:
  push dx
  mov cx, 40
  mul cx
  pop dx
  mov cx, [es:si+0x08]
  shr cx, 4
  add ax, cx
  pop cx
  mov di, ax
  pop ax
  push ax
  shl ah, 6                     ; the plane is in the bits 14 and 15 of the place
  mov al, 0
  add ax, di
  call give_word
  mov al, [es:si+0x08]
  shl al, 4
  call give
  mov al, 0x4C
  call order
  push bx
  push cx
plane_next:
  mov al, [ss:bx]
  call give
  inc bx
  dec ch
  jne plane_next
  pop cx
  pop bx
  mov al, cl
  call order
  pop ax
  ret

s_pattern:                      ; 49: a pattern of 8 x 8 dots
  mov es, [bp+DS]
  mov si, [bp+BX]
  sub sp, 12
  mov bx, sp
  mov dx, 0xA0
  call idle
  mov al, 0x78
  call order
  mov cx, 8
  mov di, 0
pattern_next:
  push bx
  mov bx, di
  mov al, [es:bx+si+0x20]
  mov [bx+0x54E], al
  pop bx
  call turn
  call give
  inc di
  loop pattern_next
  mov al, [es:si+3]
  and al, 7
  or al, 0x10
  mov [ss:bx], al
  mov ax, 7
  mov dx, 7
  cmp word [es:si+0x0C], 0
  je pattern_size
  mov ax, [es:si+0x1E]
  dec ax
  and ax, 0x3FFF
  mov dx, [es:si+0x0C]
pattern_size:
  mov [ss:bx+1], ax
  mov [ss:bx+3], dx
  mov cl, 0x68
  mov ch, 5
  call planes
  add sp, 12
  ret

s_when:                         ; 4A: whether the graphics are drawn only while the beam is away
  test byte [PRXCRT], 1
  jne s_when_end
  mov dx, 0xA0
  mov al, [PRXCRT]
  shr al, 7
  or al, 0x0E
  call order
  mov al, [bp+CH]
  call give
  or byte [PRXDUPD], 8
  test byte [bp+CH], 0x10
  je s_when_end
  and byte [PRXDUPD], 0xF7
s_when_end:
  ret
`;

const DISKS = `
int1b:
${ENTER}
  mov dl, al
  mov bl, al
  shr bl, 4
  mov bl, [cs:bx+drives]
  test bl, 0x80
  mov al, 0x40
  jne disk_answer
  mov [WAY], bl                 ; bits 1..0 as port BE takes them, 2 turns of 1.44 MB, 3 each second cylinder
  mov al, dl
  and al, 3
  mov [UNIT], al
  in al, 0xBE
  xor al, bl
  test al, 1
  mov al, 0x40
  jne disk_answer
  mov al, bl
  and al, 3
  out 0xBE, al
  mov al, [UNIT]                ; how fast the drive turns
  shl al, 5
  or al, 0x10
  test bl, 4
  je turns
  inc al
turns:
  mov dx, 0x4BE
  out dx, al
  mov al, [bp+AX]
  test al, 0x80                 ; a drive of 640 KB can be set to disks of 40 cylinders
  jne cylinders
  mov cl, [UNIT]
  mov al, [0x5CA]
  test bl, 1
  je density
  mov al, [0x493]
density:
  shr al, 4
  shr al, cl
  test al, 1
  jne cylinders
  or byte [WAY], 8
cylinders:
  mov bl, [bp+AH]
  and bx, 15
  add bx, bx
  call word [cs:bx+disk_calls]
disk_answer:                    ; al: how it ended
  mov [bp+AH], al
  and byte [bp+FLAGS], 0xFE
  cmp al, 0x20
  jb disk_good
  or byte [bp+FLAGS], 1
disk_good:
${LEAVE}

d_none:
  mov al, 0x40
  ret

; The byte al to the disk controller.
tell:
  push ax
  mov dx, 0x90
  test byte [WAY], 1
  jne tell_wait
  mov dx, 0xC8
tell_wait:
  in al, dx
  and al, 0xC0
  cmp al, 0x80
  jne tell_wait
  pop ax
  add dx, 2
  out dx, al
  ret
; The head's and the drive's number for a command.
tell_unit:
  mov al, [bp+DH]
  mov ah, [bp+AX]
  shr ah, 2
  xor al, ah
  and al, 1
  shl al, 2
  or al, [UNIT]
  jmp tell

; The bit of the drive in the flags at bx that the interrupts set.
flag:
  mov cl, [UNIT]
  mov ch, 1
  mov bx, DONE_1M
  test byte [WAY], 1
  jne flag_bit
  mov ch, 0x10
  mov bx, DONE_640K
flag_bit:
  shl ch, cl
  ret
; Before a command that ends with an interrupt, and until it has.
expect:
  call flag
  not ch
  and [bx], ch
  ret
await:
  call flag
await_more:
  cli
  test [bx], ch
  jne await_end
  sti
  hlt
  jmp await_more
await_end:
  not ch
  and [bx], ch
  sti
  mov bl, [UNIT]
  xor bh, bh
  shl bx, 3
  add bx, RESULTS
  ret

; Whether the interrupts that the drives need are on, and the drive has a disk: goes on, or answers in al for the caller.
ready:
  in al, 0x0A
  mov ah, 0x08
  test byte [WAY], 1
  jne ready_mask
  mov ah, 0x04
ready_mask:
  test al, ah
  mov al, 0x40
  jne ready_not
  mov al, 0x04                  ; SENSE DRIVE STATUS
  call tell
  call tell_unit
  sub dx, 2
ready_wait:
  in al, dx
  and al, 0xC0
  cmp al, 0xC0
  jne ready_wait
  add dx, 2
  in al, dx
  mov ah, al
  test al, 0x20
  jne ready_yes
  mov al, 0x60
  call both_kinds
ready_not:
  pop bx                        ; leaves the caller too
  ret
ready_yes:
  ret
; Adds to al, for the calls 84h and C4h, that the drive takes disks of both densities (8) and of 1.44 MB (4).
both_kinds:
  mov cl, [bp+AH]
  and cl, 0x8F
  cmp cl, 0x84
  jne both_end
  or al, 8
  test byte [bp+AH], 0x40
  je both_end
  or al, 4
both_end:
  ret

; Moves the heads to the cylinder that the call names, if it asks for that: al 0, or how it failed.
seek:
  test byte [bp+AH], 0x10
  mov al, 0
  je seek_end
  mov cl, [bp+CX]
  test byte [WAY], 8
  je seek_to
  add cl, cl
seek_to:
  push cx
  call expect
  mov al, 0x0F
  call tell
  call tell_unit
  pop cx
  mov al, cl
  call tell
  call await
  mov al, [bx]
  and al, 0xF8
  cmp al, 0x20
  mov al, 0
  je seek_end
  mov al, 0xE0
seek_end:
  ret

d_seek:                         ; 0
  call ready
  jmp seek
d_home:                         ; 7
  call ready
  mov ch, 2                     ; RECALIBRATE steps 77 times, and a drive can have more cylinders
home_again:
  push cx
  call expect
  mov al, 0x07
  call tell
  mov al, [UNIT]
  call tell
  call await
  pop cx
  mov al, [bx]
  test al, 0x10
  mov al, 0
  je home_end
  dec ch
  jne home_again
  mov al, 0x40
home_end:
  ret
d_begin:                        ; 3
  mov al, [WAY]
  test al, 1
  je begin_640k
  and word [EQUIP], 0x0FF0
  or word [EQUIP], 0x0003
  jmp begin_steps
begin_640k:
  and word [EQUIP], 0x0FFF
  or word [EQUIP], 0x3000
begin_steps:
  mov al, 0x03                  ; SPECIFY: 3 ms for a step, 240 until the head is lifted, 16 until it rests; with DMA
  call tell
  mov al, 0xDF
  call tell
  mov al, 0x10
  call tell
  mov al, 0
  ret
d_sense:                        ; 4
  call ready
  mov al, ah
  and al, 0x40                  ; the disk cannot be written
  shr al, 2
  test byte [bp+AX], 0x80
  je sense_640k
  or al, 1
  jmp both_kinds
sense_640k:
  mov ah, [0x5CA]
  test byte [WAY], 1
  je sense_mode
  mov ah, [0x493]
sense_mode:
  mov cl, [UNIT]
  shr ah, cl
  mov ch, ah
  and ch, 1
  or al, ch
  shr ah, 2
  and ah, 4
  or al, ah
  ret
d_density:                      ; E
  mov bx, 0x5CA
  test byte [WAY], 1
  je density_set
  mov bx, 0x493
density_set:
  mov ah, [bp+AH]
  mov al, ah
  and al, 0x0F
  test ah, 0x80
  je density_low
  shl al, 4
  and byte [bx], 0x0F
  jmp density_keep
density_low:
  and byte [bx], 0xF0
density_keep:
  or [bx], al
  mov al, 0
  ret

; The last sector's number and the gap for sectors of the length [bp+CH], plus al: to LAST and GAP; the last is 0 where there is none.
format:
  push es
  mov ah, 0
  mov si, ax
  les bx, [0x5CC]
  test byte [WAY], 2
  je format_table
  les bx, [0x5F8]
format_table:
  test byte [WAY], 4
  je format_unit
  push cs
  pop es
  mov bx, formats_1440k
format_unit:
  mov al, [UNIT]
  add ax, ax
  add bx, ax
  mov bx, [es:bx]
  mov al, [bp+CH]
  cmp al, 3
  jbe format_length
  mov al, 3
format_length:
  shl ax, 3
  add bx, ax
  test byte [bp+AH], 0x40
  jne format_read
  add bx, 4
format_read:
  mov ax, [es:bx+si]
  mov [LAST], ax
  pop es
  test al, al
  ret

; Lets the DMA move cx bytes from or to dx:ax (a place in memory), in the way DMA_WAY (44 to memory, 48 from it).
dma:
  push ax
  cli
  mov bx, 0x2509                ; the address's port and the page's, of channel 2 or 3
  mov al, 2
  test byte [WAY], 1
  je dma_640k
  mov bx, 0x2309
  jmp dma_1m
dma_640k:
  inc al
dma_1m:
  push ax
  or al, 4                      ; the channel stands still
  out 0x15, al
  pop ax
  push ax
  or al, 4                      ; the address counts on over a border of 64 KiB
  out 0x29, al
  pop ax
  push ax
  or al, [DMA_WAY]
  out 0x17, al
  pop ax
  mov ah, al
  out 0x19, al
  mov bl, ah
  shl bl, 2
  inc bl                        ; 09 or 0D, and the count two further on
  mov bh, bl
  pop di
  mov si, dx
  mov dl, bl
  xor dh, dh
  mov al, 0
  push ax
  mov ax, di
  out dx, al
  mov al, ah
  out dx, al
  pop ax
  mov dl, bh
  add dl, 2
  dec cx
  mov al, cl
  out dx, al
  mov al, ch
  out dx, al
  mov dl, 0x23
  cmp ah, 2
  je dma_page
  mov dl, 0x25
dma_page:
  push ax
  mov ax, si
  out dx, al
  pop ax
  mov al, ah
  out 0x15, al
  sti
  ret
; es:bp of the call as dx:ax.
where:
  mov ax, [bp+ES]
  mov dx, ax
  shr dx, 12
  shl ax, 4
  add ax, [bp+BP]
  adc dx, 0
  ret

d_verify:                       ; 1: what is read goes to the ROM, where it is lost
  mov byte [ORDER], 0x06
  jmp d_move
d_track:                        ; 2
  mov byte [ORDER], 0x02
  jmp d_move
d_write:                        ; 5
  mov byte [ORDER], 0x05
  jmp d_move
d_read:                         ; 6
  mov byte [ORDER], 0x06
  jmp d_move
d_write_deleted:                ; 9
  mov byte [ORDER], 0x09
  jmp d_move
d_read_deleted:                 ; C
  mov byte [ORDER], 0x0C
d_move:
  call ready
  call seek
  test al, al
  jne move_end
  mov al, 0
  call format
  mov al, 0xD0
  je move_end
  mov al, 0
  mov cx, [bp+BX]
  test cx, cx
  je move_end
  mov byte [DMA_WAY], 0x44
  test byte [ORDER], 1
  je move_place
  mov byte [DMA_WAY], 0x48
move_place:
  call where
  mov bl, [bp+AH]
  and bl, 15
  cmp bl, 1
  jne move_dma
  xor ax, ax
  mov dx, 0x0F
move_dma:
  call dma
  call expect
  mov al, [bp+AH]
  and al, 0xE0
  cmp byte [ORDER], 2
  jne move_many
  and al, 0x60
move_many:
  or al, [ORDER]
  test byte [ORDER], 1
  je move_order
  and al, 0xDF                  ; only reads can pass over sectors
move_order:
  call tell
  call tell_unit
  mov al, [bp+CX]
  call tell
  mov al, [bp+DH]
  call tell
  mov al, [bp+DX]
  call tell
  mov al, [bp+CH]
  call tell
  mov al, [LAST]
  call tell
  mov al, [GAP]
  call tell
  mov al, 0xFF
  cmp byte [bp+CH], 0
  jne move_length
  mov al, 0x80
move_length:
  call tell
  call await
  jmp outcome
move_end:
  ret

; What the result at bx says of a command, as INT 1Bh gives it.
outcome:
  mov ah, [bx]
  and ah, 0xC8
  mov al, 0
  je outcome_end
  mov al, 0x60
  test ah, 8
  jne outcome_end
  mov cx, [bx+1]                ; ST1 and ST2
  mov al, 0x70
  test cl, 2
  jne outcome_end
  mov al, 0x50
  test cl, 0x10
  jne outcome_end
  mov al, 0xB0
  test ch, 0x20
  jne outcome_end
  mov al, 0xA0
  test cl, 0x20
  jne outcome_end
  mov al, 0xF0
  test ch, 1
  jne outcome_end
  mov al, 0xE0
  test cl, 1
  jne outcome_end
  mov al, 0xD0
  test ch, 0x10
  jne outcome_end
  mov al, 0xC0
  test cl, 4
  jne outcome_end
  mov al, 0x30
  test cl, 0x80
  jne outcome_end
  mov al, 0x80
outcome_end:
  ret

d_id:                           ; A: the next ID that passes
  call ready
  call seek
  test al, al
  jne move_end
  call expect
  mov al, [bp+AH]
  and al, 0x40
  or al, 0x0A
  call tell
  call tell_unit
  call await
  call outcome
  cmp al, 0x20
  jae move_end
  mov cx, [bx+3]
  mov [bp+CX], cl
  mov [bp+DH], ch
  mov cx, [bx+5]
  mov [bp+DX], cl
  mov [bp+CH], ch
  ret

d_format:                       ; D: a track, with the IDs at es:bp and the byte dl in the sectors
  call ready
  call seek
  test al, al
  jne move_end
  mov al, 2
  call format
  mov al, 0xD0
  je move_end
  mov byte [DMA_WAY], 0x48
  mov cl, [LAST]
  xor ch, ch
  shl cx, 2
  call where
  call dma
  call expect
  mov al, [bp+AH]
  and al, 0x40
  or al, 0x0D
  call tell
  call tell_unit
  mov al, [bp+CH]
  call tell
  mov al, [LAST]
  call tell
  mov al, [GAP]
  call tell
  mov al, [bp+DX]
  call tell
  call await
  jmp outcome
`;

const OTHERS = `
int19:                          ; the serial port has no line
  mov ah, 0
  iret
int1a:                          ; and there is no printer
  mov ah, 0
  iret

int1c:
${ENTER}
  cmp ah, 3
  ja int1c_end
  mov bl, ah
  add bx, bx
  call word [cs:bx+clock_calls]
int1c_end:
${LEAVE}
c_read:                         ; 0: the time to es:bx
  mov cl, 3
  call c_command
  mov cl, 1
  call c_command
  mov di, [bp+BX]
  add di, 5
  mov ch, 6
c_byte:
  mov ah, 0
  mov cl, 8
c_bit:
  in al, 0x33
  shr al, 1
  rcr ah, 1
  mov al, 0x11
  out 0x20, al
  out 0x5F, al
  mov al, 0x01
  out 0x20, al
  dec cl
  jne c_bit
  mov [es:di], ah
  dec di
  dec ch
  jne c_byte
  mov cl, 0
c_command:                      ; the clock's command cl
  mov al, cl
  out 0x20, al
  or al, 8
  out 0x20, al
  out 0x5F, al
  mov al, cl
  out 0x20, al
  ret
c_write:                        ; 1
  mov cl, 1
  call c_command
  mov di, [bp+BX]
  add di, 5
  mov ch, 6
w_byte:
  mov ah, [es:di]
  mov cl, 8
w_bit:
  mov al, ah
  and al, 1
  shl al, 5
  or al, 1
  out 0x20, al
  or al, 0x10
  out 0x20, al
  out 0x5F, al
  and al, 0x21
  out 0x20, al
  shr ah, 1
  dec cl
  jne w_bit
  dec di
  dec ch
  jne w_byte
  mov cl, 2
  call c_command
  mov cl, 0
  jmp c_command
c_timer:                        ; 2: es:bx is called after cx times 10 ms
  mov ax, [bp+BX]
  mov [0x1C], ax
  mov ax, [bp+ES]
  mov [0x1E], ax
  mov ax, [bp+CX]
  mov [TIMER], ax
  mov al, 0x36
  out 0x77, al
c_go_on:                        ; 3
  cli
  mov al, 0x00
  out 0x71, al
  mov al, 0x4E
  out 0x71, al
  in al, 0x02
  and al, 0xFE
  out 0x02, al
  ret

int1f:
${ENTER}
  test ah, 0x80
  je int1f_end
  mov al, 0
  test ah, 0x10
  je int1f_answer
  cmp ah, 0x90
  jne int1f_end
  ; cx bytes from the segment at es:bx+10h, from si on, to the one at es:bx+18h, from di on
  mov bx, [bp+BX]
  mov si, [bp+SI]
  mov di, [bp+DI]
  mov cx, [bp+CX]
  mov al, 1
  cmp si, [es:bx+0x10]
  ja int1f_answer
  cmp di, [es:bx+0x18]
  ja int1f_answer
  cli
  out 0xF2, al
  db 0x66
  push di                       ; the whole registers, which this uses
  db 0x66
  push si
  db 0x66
  push cx
  db 0x66, 0x0F, 0xB7, 0xF6     ; movzx esi, si
  db 0x66, 0x0F, 0xB7, 0xFF     ; movzx edi, di
  db 0x66, 0x0F, 0xB7, 0xC9     ; movzx ecx, cx
  test cx, cx
  jne int1f_some
  db 0x66, 0xB9, 0, 0, 1, 0     ; mov ecx, 10000h
int1f_some:
  db 0x66, 0x26, 0x8B, 0x47, 0x12       ; mov eax, es:[bx+12h]
  db 0x66, 0x25, 0xFF, 0xFF, 0xFF, 0    ; and eax, 0FFFFFFh
  db 0x66, 0x01, 0xC6                   ; add esi, eax
  db 0x66, 0x26, 0x8B, 0x47, 0x1A       ; mov eax, es:[bx+1Ah]
  db 0x66, 0x25, 0xFF, 0xFF, 0xFF, 0    ; and eax, 0FFFFFFh
  db 0x66, 0x01, 0xC7                   ; add edi, eax
  db 0x2E, 0x0F, 0x01, 0x16
  dw flat_table                         ; lgdt cs:[flat_table]
  db 0x0F, 0x20, 0xC0                   ; mov eax, cr0
  or al, 1
  db 0x0F, 0x22, 0xC0                   ; mov cr0, eax
  jmp int1f_protected
int1f_protected:
  mov bx, 8
  mov ds, bx
  mov es, bx
  and al, 0xFE
  db 0x0F, 0x22, 0xC0
  jmp int1f_real
int1f_real:
  xor bx, bx
  mov ds, bx
  mov es, bx
  db 0xF3, 0x67, 0xA4                   ; rep movsb, with the whole registers
  db 0x66
  pop cx
  db 0x66
  pop si
  db 0x66
  pop di
  mov al, 0x03                  ; the gate A20 is shut afterwards, by which FreeDOS(98)'s XMS driver shuts it
  out 0xF6, al
  mov al, 0
int1f_answer:
  and byte [bp+FLAGS], 0xFE
  or [bp+FLAGS], al
int1f_end:
${LEAVE}
`;

const TABLES = `
ports:
  db 0x29, 0, 0x29, 1, 0x29, 2, 0x29, 3, 0x27, 0, 0x21, 0, 0x23, 0, 0x25, 0, 0x1B, 0, 0x11, 0x40
  db 0x77, 0x30, 0x71, 0, 0x71, 0, 0x77, 0x76, 0x73, 0xCD, 0x73, 0x04, 0x77, 0xB6
  db 0x00, 0x11, 0x02, 0x08, 0x02, 0x80, 0x02, 0x1D, 0x08, 0x11, 0x0A, 0x10, 0x0A, 0x07, 0x0A, 0x09
vectors:
  dw nothing, nothing, nothing, nothing, nothing, nothing, nothing, nothing
  dw timer, keyboard, other_1, other_1, other_1, other_1, other_1, other_1
  dw other_2, other_2, disk_640k, disk_1m, other_2, other_2, nothing, other_2
  dw int18, int19, int1a, int1b, int1c, nothing, basic, int1f
screen_calls:
  dw s_key, s_see, s_state, s_keyboard, s_held, s_take, s_none, s_none, s_none, s_none, s_mode, s_mode_now, s_text_on, s_text_off, s_window, s_windows
  dw s_cursor, s_cursor_on, s_cursor_off, s_cursor_at, s_font, s_none, s_fill, s_buzz, s_quiet, s_none, s_define, s_reach, s_none, s_none, s_none, s_none
  dw s_none, s_none, s_none, s_none, s_none, s_none, s_none, s_none, s_none, s_none, s_none, s_none, s_none, s_none, s_none, s_none
  dw s_none, s_none, s_none, s_none, s_none, s_none, s_none, s_none, s_none, s_none, s_none, s_none, s_none, s_none, s_none, s_none
  dw s_graphics_on, s_graphics_off, s_area, s_palette, s_none, s_none, s_none, s_figure, s_figure, s_pattern, s_when, s_none, s_none, s_none, s_none, s_none
disk_calls:
  dw d_seek, d_verify, d_track, d_begin, d_sense, d_write, d_read, d_home, d_none, d_write_deleted, d_id, d_none, d_read_deleted, d_format, d_density, d_none
clock_calls:
  dw c_read, c_write, c_timer, c_go_on
drives:                         ; the ways of the disks 0xh, 1xh and so on; 80 none
  db 0x80, 0x01, 0x80, 0x07, 0x80, 0x08, 0x80, 0x00, 0x80, 0x03, 0x80, 0x07, 0x80, 0x80, 0x80, 0x02
area_modes:
  db 3, 1, 0, 2
rows_25:                        ; ports 70 to 7A
  db 0x00, 0x0F, 0x10, 0, 0, 0
rows_20:
  db 0x1E, 0x11, 0x10, 0, 0, 0
text_sync:
  db 0x10, 0x4E, 0x07, 0x25, 0x07, 0x07, 0x90, 0x65
text_pitch:
  db 80
slave_sync:
  db 0x02, 0x26, 0x03, 0x11, 0x83, 0x07, 0x90, 0x65
slave_pitch:
  db 40
slave_sync_fast:
  db 0x02, 0x4E, 0x07, 0x25, 0x87, 0x07, 0x90, 0x65
  db 80
no_zoom:
  db 0, 0
all_dots:
  db 0xFF, 0xFF
formats_1m:
  dw data_1m, data_1m, data_1m, data_1m
formats_640k:
  dw data_640k, data_640k, data_640k, data_640k
formats_1440k:
  dw data_1440k, data_1440k, data_1440k, data_1440k
data_1m:
  db ${bytesOf(FORMAT_1M)}
data_640k:
  db ${bytesOf(FORMAT_640K)}
data_1440k:
  db ${bytesOf(FORMAT_1440K)}
flat_table:
  dw 15
  dw flat, ${SEGMENT >> 12}
flat:
  dw 0, 0, 0, 0
  dw 0xFFFF, 0, 0x9200, 0x00CF
hello:
  db "UGM start-up program for the PC-9801", 0
insert:
  db "Insert a disk that starts", 0
`;

// The ROM.
export function biosRom(): Uint8Array {
  const a = new Asm386(0, CONSTANTS).text(POST).text(INTERRUPTS).text(SCREEN).text(DISKS).text(OTHERS).text(TABLES);
  a.label('keys');
  a.db(...keyTables());
  const code = a.build();
  if (code.length > SIZE - 16) throw new Error(`the program has ${code.length} bytes`);
  const rom = new Uint8Array(SIZE);
  rom.set(code);
  // The processor starts at FFFF:0000, which is here.
  const entry = a.at('entry');
  rom.set([0xea, entry & 255, entry >> 8, SEGMENT & 255, SEGMENT >> 8], SIZE - 16);
  return rom;
}
