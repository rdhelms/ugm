// What the storage `board` of machines/lcd-games holds: how a game's buttons and its sounder are wired to the chip.

export const BOARD_SIZE = 128;
export const PLACES = { BA: 36, B: 37, ACL: 38 }; // and 4c + n: the pin K(n + 1) in the column c
export type Contact = { place: number; key: number };
export type Board = {
  direct: boolean; // the pins R are the chip's register
  columnsInR: boolean; // the buttons' columns are the pins R2 to R4, else S1 to S8
  sounder: 'R1' | 'R2' | 'both'; // both: R1 and, twice as strong, S1
  tied: boolean; // the column 5 is selected by the pin after it too
  fixed: number | null; // the column that is always selected
  idle: number; // the levels of BA (bit 0) and B (bit 1) while no button is held
  contacts: Contact[];
};

export function boardOf(b: Board): Uint8Array {
  return Uint8Array.from([
    Number(b.direct) | Number(b.columnsInR) << 1 | ['R1', 'R2', 'both'].indexOf(b.sounder) << 2 | Number(b.tied) << 4, b.fixed ?? 255, b.idle, ...b.contacts.flatMap((c) => [c.place, c.key]), 255]);
}
