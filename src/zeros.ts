// Copying large memories, which are mostly empty. An array or a WebAssembly memory that is new holds only 0, and a page of it
// takes no room in the computer's memory until something is written there, even a 0: so these write no 0 where one is already.

export function allZero(cells: Uint32Array | Uint8Array): boolean {
  for (let i = 0; i < cells.length; i++) if (cells[i] !== 0) return false;
  return true;
}

const PIECE = 65536;
// The bytes of `from` in `to`, which is as long; both begin at a multiple of 4 bytes of their buffers.
export function copyBytes(from: Uint8Array, to: Uint8Array): void {
  const words = (all: Uint8Array): Uint32Array => new Uint32Array(all.buffer, all.byteOffset, all.length >> 2);
  const [a, b] = [words(from), words(to)];
  const n = PIECE >> 2;
  let at = 0;
  for (; at + PIECE <= from.length; at += PIECE) {
    if (!allZero(a.subarray(at >> 2, (at >> 2) + n)) || !allZero(b.subarray(at >> 2, (at >> 2) + n))) to.set(from.subarray(at, at + PIECE), at);
  }
  to.set(from.subarray(at), at);
}
