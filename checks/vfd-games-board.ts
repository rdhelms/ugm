// What the storage `board` of machines/vfd-games holds: how a game's buttons, sounder and display are wired to the chip.

export const BOARD_SIZE = 256;
export const [ALWAYS, INVERTED, KEY] = [63, 128, 64]; // lines, besides 0 to 47, the pins that the chip drives; KEY: and what closes a contact
export const NEVER = ALWAYS | INVERTED;
export const setting = (s: number, n: number): number => 32 + 8 * s + n; // what closes a contact while the switch s has its setting n
export const PLACES = { INT0: 48, INT1: 49, RESET: 50 }; // inputs of the chip, besides 0 to 47, its pins
export type Contact = { key: number; line: number; place: number };
export type Board = {
  plates: number[]; // the line of each
  grids: number[];
  idle: number[]; // the inputs whose level is 1 while no contact is closed
  switches: { settings: number; first: number }[]; // at most three
  loud: number; // the line that gives the sounder its full loudness
  sounder: { line: number; level: number }[]; // at most three; a level is from -1 to 1
  contacts: Contact[];
};

export function boardOf(b: Board): Uint8Array {
  const lines = (from: number[], count: number): number[] => Array.from({ length: count }, (_, i) => from[i] ?? NEVER);
  const idle = Array.from({ length: 8 }, (_, i) => b.idle.reduce((all, place) => all | (place >> 3 === i ? 1 << (place & 7) : 0), 0));
  const bytes = [
    ...lines(b.plates, 32), ...lines(b.grids, 16), ...idle, ...[0, 1, 2].map((s) => (b.switches[s] ? b.switches[s].settings | b.switches[s].first << 4 : 0)), b.loud,
    ...[0, 1, 2].flatMap((n) => (b.sounder[n] ? [b.sounder[n].line, Math.round(100 * b.sounder[n].level) & 255] : [NEVER, 0])),
    ...b.contacts.flatMap((c) => [c.key, c.line, c.place]), 255,
  ];
  if (bytes.length > BOARD_SIZE || b.plates.length > 32 || b.grids.length > 16 || b.switches.length > 3 || b.sounder.length > 3) throw new Error('the game does not fit a board');
  return Uint8Array.from(bytes);
}
