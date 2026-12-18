// UGM's DOS for the 1541 (machines/c1541): the 16 KiB of the drive's ROM, at $C000-$FFFF, under UGM's licence. It is
// UGM's own work, written from the documented behaviour of the serial bus and of the 1541's hardware, not from
// Commodore's DOS, which UGM may not distribute. It answers the computer on the serial bus as device 8 (+ the jumpers,
// VIA 1 PB6..PB5):
//
// - LOAD: a file opened on a data channel (secondary address 0..14) by its name is sent when the computer talks to
//   that channel: its bytes, from its first block on, block by block along the chain of track and sector links. A name
//   may start with "0:" or ":" and end at a ","; "*" matches any rest of a name and "?" any one character, and the
//   first file of the directory whose name matches is sent. "$" sends the directory as a BASIC program at $0401: the
//   disk's name and ID, a line for each file (its blocks, name and type), and the blocks free.
// - The command channel (secondary address 15): a read gives the status ("00, OK,00,00" and the others below, each
//   ended by a carriage return) and then "00, OK,00,00"; a read after M-R gives the bytes that it asked for. Commands:
//   "M-W" lo hi n bytes writes n bytes of the drive's memory; "M-R" lo hi [n] reads n (1 when not given); "M-E" lo hi
//   calls a routine of the drive's memory; "UJ" and "U:" start the drive again; "I" is accepted; any other command
//   gives "31,SYNTAX ERROR,00,00". A jump to $EAA0, where programs written for the 1541 restart the drive, starts it
//   again.
// - Status: "73,UGM DOS,00,00" after power-on; "62,FILE NOT FOUND,00,00"; "21,READ ERROR,00,00".
// - Not done: SAVE and every other write of the disk, relative and sequential files' channels beyond reading, the
//   other commands of Commodore's DOS, and the fast serial protocols.
//
// The bus: the drive answers ATN with VIA 1's ATN acknowledge (PB4), receives and sends bytes by the handshake of CLK
// and DATA, with EOI by a delay of more than 200 microseconds, as the Commodore 64 Programmer's Reference Guide
// (chapter 6, "The serial bus") gives it. The disk: the head moves by VIA 2's stepper phases, a block is found by its
// header's GCR (track and sector) after a sync mark, and its 325 GCR bytes are read as each byte comes (by the
// processor's overflow flag, which BYTE READY sets through S.O.) and then decoded, as machines/c1541 describes the
// hardware.

import { assemble, image } from '../test/asm6502.ts';

// The PETSCII bytes of text of letters, digits, spaces and punctuation: their ASCII codes.
const text = (s: string): string => [...s].map((c) => c.charCodeAt(0)).join(', ');

const GCR = [0x0a, 0x0b, 0x12, 0x13, 0x0e, 0x0f, 0x16, 0x17, 0x09, 0x19, 0x1a, 0x1b, 0x0d, 0x1d, 0x1e, 0x15];
const UNGCR = Array.from({ length: 32 }, (_, code) => { const v = GCR.indexOf(code); return v < 0 ? 0xff : v; });

export const SOURCE = `
T = $00
S = $01
HT = $02
TMP = $03
G0 = $04
D0 = $09
SRC = $0D
DST = $0F
CNT = $11
LISTEN = $12
TALK = $13
SA = $14
OPENING = $15
PENDING = $16
EOI = $17
ATNW = $18
ATNA = $19
NLEN = $1A
SRCK = $1B
BIDX = $1C
BCNT = $1D
NT = $1E
NS = $1F
CUR = $20
NEXT = $21
SBYTE = $22
STLEN = $23
STIDX = $24
MRPTR = $25
MRCNT = $27
MRON = $28
DIRT = $29
DIRS = $2A
DIRE = $2B
DNEED = $2C
DPHASE = $2D
LLEN = $2E
LIDX = $2F
FT = $30
FS = $31
TRIES = $32
RETRY = $33
TMP2 = $34
TMP3 = $35
DEV = $36
NSTART = $37
NEND = $38
FREEL = $39
FREEH = $3A
E0 = $3B
JMPV = $40
MSG = $42

NAME = $0200
STATUS = $0280
LINE = $0500
BLOCK = $0600

.org $C000
reset: SEI
 CLD
 LDX #$FF
 TXS
 LDA #0
 LDX #0
clrzp: STA $00,X
 INX
 BNE clrzp
 LDA #$1A
 STA $1802
 LDA #$00
 STA $1800
 LDA #$01
 STA $180C
 LDA #$7F
 STA $180E
 STA $1C0E
 LDA #$00
 STA $1C03
 LDA #$6F
 STA $1C02
 LDA #$00
 STA $1C00
 LDA #$EE
 STA $1C0C
 LDA #$01
 STA $1C0B
 LDA $1800
 AND #$60
 LSR A
 LSR A
 LSR A
 LSR A
 LSR A
 CLC
 ADC #8
 STA DEV
 LDX #90
bump: JSR step_out
 DEX
 BNE bump
 LDA #0
 STA HT
 LDA #<msg_dos
 LDY #>msg_dos
 JSR status_set
main: LDA $1800
 BPL main
 JSR atn
 JMP main

; ---- the serial bus ----------------------------------------------------------------------------------------------

; C = 1 when ATN is not as ATNW expects ($80: asserted).
atn_check: LDA $1800
 EOR ATNW
 ASL A
 RTS

atn: LDA #$80
 STA ATNW
 LDA #$10
 STA ATNA
 LDA #$12
 STA $1800
atn_loop: JSR recv_byte
 BCC atn_cmd
 JMP atn_end
atn_cmd: STA TMP
 AND #$E0
 CMP #$20
 BNE not_listen
 LDA TMP
 AND #$1F
 CMP #$1F
 BEQ unlisten
 CMP DEV
 BNE atn_loop
 LDA #1
 STA LISTEN
 LDA #0
 STA TALK
 JMP atn_loop
unlisten: LDA LISTEN
 BEQ atn_loop
 LDA #0
 STA LISTEN
 LDA #1
 STA PENDING
 JMP atn_loop
not_listen: CMP #$40
 BNE not_talk
 LDA TMP
 AND #$1F
 CMP #$1F
 BEQ untalk
 CMP DEV
 BEQ me_talk
untalk: LDA #0
 STA TALK
 JMP atn_loop
me_talk: LDA #1
 STA TALK
 LDA #0
 STA LISTEN
 JMP atn_loop
not_talk: LDA LISTEN
 ORA TALK
 BEQ atn_loop
 LDA TMP
 AND #$0F
 STA SA
 LDA TMP
 AND #$F0
 CMP #$60
 BNE not_data
 LDA #0
 STA OPENING
 STA NLEN
 STA MRON
 JMP atn_loop
not_data: CMP #$E0
 BNE not_close
 LDA #0
 STA OPENING
 JSR close_sa
 JMP atn_loop
not_close: CMP #$F0
 BNE atn_next
 LDA #1
 STA OPENING
 LDA #0
 STA NLEN
atn_next: JMP atn_loop
atn_end: LDA #0
 STA ATNW
 STA ATNA
 LDA LISTEN
 BEQ ae_notl
 LDA #$02
 STA $1800
 JSR listen_data
 JMP ae_done
ae_notl: LDA TALK
 BEQ ae_none
 JSR talk_data
 JMP ae_done
ae_none: LDA #0
 STA $1800
ae_done: LDA PENDING
 BEQ ae_ret
 LDA #0
 STA PENDING
 JSR run_pending
ae_ret: RTS

; Receives a byte as listener: A, with C = 0 and EOI = 1 when the talker marked it as the last; C = 1 when ATN changed
; first.
recv_byte: LDA #0
 STA EOI
rb_w1: JSR atn_check
 BCS rb_abort
 LDA $1800
 AND #$04
 BNE rb_w1
 LDA ATNA
 STA $1800
 LDX #0
rb_w2: LDA $1800
 AND #$04
 BNE rb_go
 INX
 CPX #14
 BNE rb_w2
 LDA #1
 STA EOI
 LDA ATNA
 ORA #$02
 STA $1800
 LDY #14
rb_d1: DEY
 BNE rb_d1
 LDA ATNA
 STA $1800
rb_w3: JSR atn_check
 BCS rb_abort
 LDA $1800
 AND #$04
 BEQ rb_w3
rb_go: LDX #8
rb_bit: LDA $1800
 EOR ATNW
 BMI rb_abort
 AND #$04
 BNE rb_bit
 LDA $1800
 LSR A
 ROR SBYTE
rb_w5: LDA $1800
 EOR ATNW
 BMI rb_abort
 AND #$04
 BEQ rb_w5
 DEX
 BNE rb_bit
 LDA ATNA
 ORA #$02
 STA $1800
 LDA SBYTE
 EOR #$FF
 CLC
 RTS
rb_abort: SEC
 RTS

listen_data: JSR recv_byte
 BCS ld_ret
 STA TMP
 LDA OPENING
 BNE ld_store
 LDA SA
 CMP #15
 BNE ld_skip
ld_store: LDX NLEN
 CPX #120
 BCS ld_skip
 LDA TMP
 STA NAME,X
 INC NLEN
ld_skip: JMP listen_data
ld_ret: RTS

talk_data: LDA #$02
 STA $1800
td_w1: JSR atn_check
 BCS td_ret
 LDA $1800
 AND #$04
 BNE td_w1
 LDA #$08
 STA $1800
 LDY #20
td_d: DEY
 BNE td_d
 JSR get_byte
 BCS td_none
 STA CUR
td_loop: JSR get_byte
 BCS td_last
 STA NEXT
 LDA CUR
 LDX #0
 JSR send_byte
 BCS td_ret
 LDA NEXT
 STA CUR
 JMP td_loop
td_last: LDA CUR
 LDX #1
 JSR send_byte
 BCS td_ret
td_hold: JSR atn_check
 BCC td_hold
td_ret: RTS
td_none: LDA #0
 STA $1800
 JMP td_hold

; Sends A as talker, as the last byte (EOI) when X = 1; C = 1 when ATN came first.
send_byte: STA SBYTE
 LDA #$00
 STA $1800
sb_w1: JSR atn_check
 BCS sb_abort
 LDA $1800
 LSR A
 BCS sb_w1
 CPX #0
 BEQ sb_go
sb_w2: JSR atn_check
 BCS sb_abort
 LDA $1800
 LSR A
 BCC sb_w2
sb_w3: JSR atn_check
 BCS sb_abort
 LDA $1800
 LSR A
 BCS sb_w3
sb_go: LDA #$08
 STA $1800
 LDY #8
sb_d0: DEY
 BNE sb_d0
 LDX #8
sb_bit: LDA #$08
 LSR SBYTE
 BCS sb_one
 LDA #$0A
sb_one: STA $1800
 LDY #4
sb_d1: DEY
 BNE sb_d1
 AND #$02
 STA $1800
 LDY #14
sb_d2: DEY
 BNE sb_d2
 LDA #$08
 STA $1800
 LDY #4
sb_d3: DEY
 BNE sb_d3
 DEX
 BNE sb_bit
 LDY #0
sb_w4: JSR atn_check
 BCS sb_abort
 LDA $1800
 LSR A
 BCC sb_w4
 CLC
 RTS
sb_abort: SEC
 RTS

; ---- channels --------------------------------------------------------------------------------------------------

; The next byte to send on channel SA: A with C = 0, or C = 1 when there is none.
get_byte: LDA SA
 CMP #15
 BNE gb_data
 LDA MRON
 BEQ gb_status
 LDA MRCNT
 BNE gb_mr
 STA MRON
 SEC
 RTS
gb_mr: DEC MRCNT
 LDY #0
 LDA (MRPTR),Y
 INC MRPTR
 BNE gb_mr2
 INC MRPTR+1
gb_mr2: CLC
 RTS
gb_status: LDX STIDX
 CPX STLEN
 BCS gb_st_end
 LDA STATUS,X
 INC STIDX
 CLC
 RTS
gb_st_end: JSR status_ok
 SEC
 RTS
gb_data: LDA SRCK
 CMP #1
 BEQ gb_file
 CMP #2
 BNE gb_none
 JMP dir_byte
gb_none: SEC
 RTS
gb_file: LDA BCNT
 BNE gb_take
 LDA NT
 BNE gb_read
 SEC
 RTS
gb_read: STA T
 LDA NS
 STA S
 JSR read_sector
 BCS gb_err
 LDA BLOCK
 STA NT
 LDA BLOCK+1
 STA NS
 LDA #2
 STA BIDX
 LDA #254
 STA BCNT
 LDA NT
 BNE gb_file
 LDA NS
 SEC
 SBC #1
 STA BCNT
 JMP gb_file
gb_take: LDX BIDX
 LDA BLOCK,X
 INC BIDX
 DEC BCNT
 CLC
 RTS
gb_err: LDA #0
 STA SRCK
 LDA #<msg_read
 LDY #>msg_read
 JSR status_set
 SEC
 RTS

close_sa: LDA SA
 CMP #15
 BEQ cs_ret
 LDA #0
 STA SRCK
 JSR motor_off
cs_ret: RTS

; What a name or command received means, once the computer unlistens.
run_pending: LDA SA
 CMP #15
 BNE rp_open
 LDA #0
 STA OPENING
 JMP command
rp_open: LDA OPENING
 BNE rp_o
 RTS
rp_o: LDA #0
 STA OPENING
 STA SRCK
 LDX #0
 STX NSTART
rp_colon: CPX NLEN
 BEQ rp_end
 LDA NAME,X
 INX
 CMP #$3A
 BNE rp_colon
 STX NSTART
rp_end: LDX NSTART
rp_comma: CPX NLEN
 BEQ rp_named
 LDA NAME,X
 CMP #$2C
 BEQ rp_named
 INX
 JMP rp_comma
rp_named: STX NEND
 LDX NSTART
 CPX NEND
 BEQ rp_nf
 LDA NAME,X
 CMP #$24
 BNE rp_find
 LDA #0
 STA DPHASE
 STA LLEN
 STA LIDX
 LDA #2
 STA SRCK
 JMP status_ok
rp_find: JSR find_file
 BCS rp_nf
 LDA FT
 STA NT
 LDA FS
 STA NS
 LDA #0
 STA BCNT
 LDA #1
 STA SRCK
 JMP status_ok
rp_nf: LDA #<msg_nf
 LDY #>msg_nf
 JMP status_set

command: LDA NLEN
 BNE cm_go
 RTS
cm_go: LDX NLEN
 DEX
 LDA NAME,X
 CMP #$0D
 BNE cm_1
 STX NLEN
cm_1: LDA NAME
 CMP #$4D
 BNE cm_u
 LDA NAME+1
 CMP #$2D
 BNE cm_syn
 LDA NAME+3
 STA MRPTR
 LDA NAME+4
 STA MRPTR+1
 LDA NAME+2
 CMP #$57
 BEQ cm_mw
 CMP #$52
 BEQ cm_mr
 CMP #$45
 BEQ cm_me
cm_syn: LDA #<msg_syntax
 LDY #>msg_syntax
 JMP status_set
cm_mw: LDX NAME+5
 BEQ cm_ok
 LDY #0
cm_mw1: LDA NAME+6,Y
 STA (MRPTR),Y
 INY
 DEX
 BNE cm_mw1
cm_ok: JMP status_ok
cm_mr: LDA #1
 LDX NLEN
 CPX #6
 BCC cm_mr1
 LDA NAME+5
 BNE cm_mr1
 LDA #1
cm_mr1: STA MRCNT
 LDA #1
 STA MRON
 RTS
cm_me: LDA MRPTR
 STA JMPV
 LDA MRPTR+1
 STA JMPV+1
 JSR cm_call
 LDA #$1A
 STA $1802
 LDA #0
 STA $1800
 JMP status_ok
cm_call: JMP (JMPV)
cm_u: CMP #$55
 BNE cm_i
 LDA NAME+1
 CMP #$4A
 BEQ cm_reset
 CMP #$3A
 BEQ cm_reset
 JMP cm_syn
cm_reset: JMP reset
cm_i: CMP #$49
 BNE cm_syn
 JMP status_ok

; ---- status ----------------------------------------------------------------------------------------------------

status_ok: LDA #<msg_ok
 LDY #>msg_ok
; The status: the message at A (low) and Y (high), ended by 0.
status_set: STA MSG
 STY MSG+1
 LDY #0
ss_l: LDA (MSG),Y
 BEQ ss_end
 STA STATUS,Y
 INY
 BNE ss_l
ss_end: STY STLEN
 LDA #0
 STA STIDX
 RTS

; ---- files and the directory -----------------------------------------------------------------------------------

; The first file whose name matches NAME from NSTART to NEND: its first block at FT, FS, with C = 0; C = 1 when none.
find_file: LDA #18
 STA T
 LDA #1
 STA S
ff_sector: JSR read_sector
 BCS ff_fail
 LDA #0
 STA DIRE
ff_entry: LDX DIRE
 LDA BLOCK+2,X
 BEQ ff_skip
 JSR match
 BCC ff_found
ff_skip: LDA DIRE
 CLC
 ADC #32
 STA DIRE
 BNE ff_entry
 LDA BLOCK
 BEQ ff_fail
 STA T
 LDA BLOCK+1
 STA S
 JMP ff_sector
ff_found: LDX DIRE
 LDA BLOCK+3,X
 STA FT
 LDA BLOCK+4,X
 STA FS
 CLC
 RTS
ff_fail: SEC
 RTS

; C = 0 when the name of the entry at BLOCK + X matches the pattern.
match: STX TMP
 LDY NSTART
 LDA #0
 STA CNT
m_loop: CPY NEND
 BEQ m_pat_end
 LDA CNT
 CMP #16
 BEQ m_name_end
 CLC
 ADC TMP
 TAX
 LDA BLOCK+5,X
 CMP #$A0
 BEQ m_name_end
 STA TMP2
 LDA NAME,Y
 CMP #$2A
 BEQ m_yes
 CMP #$3F
 BEQ m_next
 CMP TMP2
 BNE m_no
m_next: INY
 INC CNT
 JMP m_loop
m_name_end: LDA NAME,Y
 CMP #$2A
 BEQ m_yes
 JMP m_no
m_pat_end: LDA CNT
 CMP #16
 BEQ m_yes
 CLC
 ADC TMP
 TAX
 LDA BLOCK+5,X
 CMP #$A0
 BEQ m_yes
m_no: LDX TMP
 SEC
 RTS
m_yes: LDX TMP
 CLC
 RTS

; The directory listing's next byte, as get_byte gives it.
dir_byte: LDX LIDX
 CPX LLEN
 BCC db_take
 JSR dir_line
 BCS db_end
 JMP dir_byte
db_take: LDA LINE,X
 INC LIDX
 CLC
 RTS
db_end: SEC
 RTS

put: LDX LLEN
 STA LINE,X
 INC LLEN
 RTS

link: LDA #1
 JSR put
 JMP put

; Makes the listing's next line in LINE; C = 1 when it has ended.
dir_line: LDA #0
 STA LLEN
 STA LIDX
 LDA DPHASE
 BEQ dl_head
 CMP #1
 BNE dl_not1
 JMP dl_entries
dl_not1: CMP #2
 BEQ dl_foot
 SEC
 RTS
dl_foot: LDA #3
 STA DPHASE
 JSR link
 LDA FREEL
 JSR put
 LDA FREEH
 JSR put
 LDY #0
dl_f1: LDA msg_free,Y
 JSR put
 INY
 CPY #25
 BNE dl_f1
 LDA #0
 JSR put
 JSR put
 JSR put
 CLC
 RTS
dl_head: LDA #18
 STA T
 LDA #0
 STA S
 JSR read_sector
 BCC dl_h0
 RTS
dl_h0: LDA #1
 JSR put
 LDA #4
 JSR put
 JSR link
 LDA #0
 JSR put
 JSR put
 LDA #$12
 JSR put
 LDA #$22
 JSR put
 LDY #0
dl_h1: LDA BLOCK+$90,Y
 JSR put
 INY
 CPY #16
 BNE dl_h1
 LDA #$22
 JSR put
 LDA #$20
 JSR put
 LDA BLOCK+$A2
 JSR put
 LDA BLOCK+$A3
 JSR put
 LDA #$20
 JSR put
 LDA BLOCK+$A5
 JSR put
 LDA BLOCK+$A6
 JSR put
 LDA #0
 JSR put
 STA FREEL
 STA FREEH
 LDX #4
dl_h2: CPX #$48
 BEQ dl_h3
 LDA BLOCK,X
 CLC
 ADC FREEL
 STA FREEL
 BCC dl_h3
 INC FREEH
dl_h3: INX
 INX
 INX
 INX
 CPX #$90
 BNE dl_h2
 LDA #18
 STA DIRT
 LDA #1
 STA DIRS
 LDA #1
 STA DNEED
 STA DPHASE
 CLC
 RTS
dl_entries: LDA DNEED
 BEQ dl_e1
 LDA DIRT
 BNE dl_read
 LDA #2
 STA DPHASE
 JMP dir_line
dl_read: STA T
 LDA DIRS
 STA S
 JSR read_sector
 BCC dl_e0
 RTS
dl_e0: LDA BLOCK
 STA DIRT
 LDA BLOCK+1
 STA DIRS
 LDA #0
 STA DIRE
 STA DNEED
dl_e1: LDX DIRE
 STX TMP3
 TXA
 CLC
 ADC #32
 STA DIRE
 BNE dl_e2
 LDA #1
 STA DNEED
dl_e2: LDA BLOCK+2,X
 BNE dl_e3
 JMP dl_entries
dl_e3: JSR link
 LDX TMP3
 LDA BLOCK+30,X
 JSR put
 LDX TMP3
 LDA BLOCK+31,X
 JSR put
 LDX TMP3
 LDA BLOCK+31,X
 BNE dl_s1
 LDA BLOCK+30,X
 CMP #100
 BCS dl_s1
 CMP #10
 BCS dl_s2
 LDA #$20
 JSR put
dl_s2: LDA #$20
 JSR put
dl_s1: LDA #$20
 JSR put
 LDA #$22
 JSR put
 LDA #0
 STA CNT
dl_n: LDA CNT
 CMP #16
 BEQ dl_n2
 CLC
 ADC TMP3
 TAX
 LDA BLOCK+5,X
 CMP #$A0
 BEQ dl_n2
 JSR put
 INC CNT
 JMP dl_n
dl_n2: LDA #$22
 JSR put
dl_pad: LDA CNT
 CMP #16
 BEQ dl_t
 LDA #$20
 JSR put
 INC CNT
 JMP dl_pad
dl_t: LDX TMP3
 LDA BLOCK+2,X
 BMI dl_closed
 LDA #$2A
 JMP dl_t1
dl_closed: LDA #$20
dl_t1: JSR put
 LDX TMP3
 LDA BLOCK+2,X
 AND #$07
 CMP #5
 BCC dl_t2
 LDA #5
dl_t2: STA TMP2
 ASL A
 CLC
 ADC TMP2
 TAY
 LDA types,Y
 JSR put
 LDA types+1,Y
 JSR put
 LDA types+2,Y
 JSR put
 LDX TMP3
 LDA BLOCK+2,X
 AND #$40
 BEQ dl_t3
 LDA #$3C
 JSR put
dl_t3: LDA #0
 JSR put
 CLC
 RTS

; ---- the disk --------------------------------------------------------------------------------------------------

motor_on: LDA $1C00
 ORA #$0C
 STA $1C00
 RTS

motor_off: LDA $1C00
 AND #$F3
 STA $1C00
 RTS

step_in: LDA $1C00
 AND #$03
 CLC
 ADC #1
 JMP step_set
step_out: LDA $1C00
 AND #$03
 CLC
 ADC #3
step_set: AND #$03
 STA TMP2
 LDA $1C00
 AND #$FC
 ORA TMP2
 STA $1C00
 LDY #200
st_d: DEY
 BNE st_d
 RTS

; Moves the head to track T and sets the density of its zone.
seek: LDA T
 SEC
 SBC #1
 ASL A
 STA TMP
sk_l: LDA HT
 CMP TMP
 BEQ sk_done
 BCC sk_in
 JSR step_out
 DEC HT
 JMP sk_l
sk_in: JSR step_in
 INC HT
 JMP sk_l
sk_done: LDX #3
 LDA T
 CMP #18
 BCC sk_z
 DEX
 CMP #25
 BCC sk_z
 DEX
 CMP #31
 BCC sk_z
 DEX
sk_z: TXA
 ASL A
 ASL A
 ASL A
 ASL A
 ASL A
 STA TMP
 LDA $1C00
 AND #$9F
 ORA TMP
 STA $1C00
 RTS

; Waits for a sync mark: C = 0 in it, with V clear; C = 1 when none comes.
wait_sync: LDX #0
 LDY #$30
ws_l: BIT $1C00
 BPL ws_found
 DEX
 BNE ws_l
 DEY
 BNE ws_l
 SEC
 RTS
ws_found: LDA $1C01
 CLV
 CLC
 RTS

; Reads track T's sector S into BLOCK (its 256 bytes); C = 1 when it cannot.
read_sector: JSR motor_on
 JSR seek
 LDA #$08
 STA D0
 LDA #0
 STA D0+1
 LDA S
 STA D0+2
 LDA T
 STA D0+3
 JSR encode
 LDA #4
 STA RETRY
rs_try: LDA #100
 STA TRIES
rs_hdr: DEC TRIES
 BEQ rs_again
 JSR wait_sync
 BCS rs_again
 LDY #0
rs_h: BVC rs_h
 CLV
 LDA $1C01
 STA G0,Y
 INY
 CPY #5
 BNE rs_h
 LDA G0
 CMP #$52
 BNE rs_hdr
 LDA G0+2
 EOR E0+2
 AND #$0F
 BNE rs_hdr
 LDA G0+3
 CMP E0+3
 BNE rs_hdr
 LDA G0+4
 CMP E0+4
 BNE rs_hdr
 JSR wait_sync
 BCS rs_again
 LDY #0
rs_d1: BVC rs_d1
 CLV
 LDA $1C01
 STA $0300,Y
 INY
 BNE rs_d1
rs_d2: BVC rs_d2
 CLV
 LDA $1C01
 STA $0400,Y
 INY
 CPY #69
 BNE rs_d2
 JSR decode_block
 LDA BLOCK-1
 CMP #$07
 BNE rs_again
 LDA #0
 TAX
rs_sum: EOR BLOCK,X
 INX
 BNE rs_sum
 CMP BLOCK+256
 BNE rs_again
 CLC
 RTS
rs_again: DEC RETRY
 BNE rs_try
 SEC
 RTS

; The 4 bytes at D0 as 5 bytes of GCR at E0.
encode: LDA #0
 LDX #4
en_c: STA E0,X
 DEX
 BPL en_c
 LDX #0
en_l: LDA D0,X
 LSR A
 LSR A
 LSR A
 LSR A
 JSR en5
 LDA D0,X
 AND #$0F
 JSR en5
 INX
 CPX #4
 BNE en_l
 RTS
en5: TAY
 LDA gcr,Y
 ASL A
 ASL A
 ASL A
 LDY #5
en5_l: ASL A
 ROL E0+4
 ROL E0+3
 ROL E0+2
 ROL E0+1
 ROL E0
 DEY
 BNE en5_l
 RTS

; The 5 bytes of GCR at G0 as 4 bytes at D0.
decode_g: LDX #0
dg_l: JSR take5
 TAY
 LDA ungcr,Y
 ASL A
 ASL A
 ASL A
 ASL A
 STA TMP2
 JSR take5
 TAY
 LDA ungcr,Y
 AND #$0F
 ORA TMP2
 STA D0,X
 INX
 CPX #4
 BNE dg_l
 RTS
take5: LDA #0
 LDY #5
t5: ASL G0+4
 ROL G0+3
 ROL G0+2
 ROL G0+1
 ROL G0
 ROL A
 DEY
 BNE t5
 RTS

; The 325 bytes of GCR at $0300 as the block's 260 bytes at BLOCK - 1.
decode_block: LDA #$00
 STA SRC
 LDA #$03
 STA SRC+1
 LDA #$FF
 STA DST
 LDA #$05
 STA DST+1
 LDA #65
 STA CNT
db_g: LDY #0
db_c: LDA (SRC),Y
 STA G0,Y
 INY
 CPY #5
 BNE db_c
 JSR decode_g
 LDY #0
db_o: LDA D0,Y
 STA (DST),Y
 INY
 CPY #4
 BNE db_o
 LDA SRC
 CLC
 ADC #5
 STA SRC
 BCC db_s
 INC SRC+1
db_s: LDA DST
 CLC
 ADC #4
 STA DST
 BCC db_d
 INC DST+1
db_d: DEC CNT
 BNE db_g
 RTS

nothing: RTI

gcr: .byte ${GCR.join(', ')}
ungcr: .byte ${UNGCR.join(', ')}
types: .byte ${text('DELSEQPRGUSRREL???')}
msg_free: .byte ${text('BLOCKS FREE.             ')}
msg_ok: .byte ${text('00, OK,00,00')}, 13, 0
msg_dos: .byte ${text('73,UGM DOS,00,00')}, 13, 0
msg_nf: .byte ${text('62,FILE NOT FOUND,00,00')}, 13, 0
msg_syntax: .byte ${text('31,SYNTAX ERROR,00,00')}, 13, 0
msg_read: .byte ${text('21,READ ERROR,00,00')}, 13, 0

; Programs written for the 1541 restart the drive with JMP $EAA0.
.org $EAA0
 JMP reset

.org $FFFA
 .word nothing, reset, nothing
`;

export function ugmDos(): Uint8Array {
  return image(assemble(SOURCE), 0xc000, 0x10000);
}
