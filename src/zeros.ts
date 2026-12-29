// Copying large memories, which are mostly empty. An array or a WebAssembly memory that is new holds only 0, and a page of it
// takes no room in the computer's memory until something is written there, even a 0: so these write no 0 where one is already.

export function allZero(cells: Uint32Array | Uint8Array): boolean {
  const n = cells.length & ~7;
  let i = 0;
  for (; i < n; i += 8) if ((cells[i] | cells[i + 1] | cells[i + 2] | cells[i + 3] | cells[i + 4] | cells[i + 5] | cells[i + 6] | cells[i + 7]) !== 0) return false;
  for (; i < cells.length; i++) if (cells[i] !== 0) return false;
  return true;
}

const PIECE = 65536;
const piece = (all: Uint8Array, i: number): Uint8Array => all.subarray(i * PIECE, (i + 1) * PIECE);
const isEmpty = (bytes: Uint8Array): boolean => allZero(bytes.length % 4 === 0 ? new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4) : bytes);

// For each piece of `bytes`, which begins at a multiple of 4 bytes of its buffer: 1 if it holds only 0.
export const emptyPieces = (bytes: Uint8Array): Uint8Array => Uint8Array.from({ length: Math.ceil(bytes.length / PIECE) }, (_, i) => (isEmpty(piece(bytes, i)) ? 1 : 0));

// The bytes of `from` in `to`, which is as long and begins at such a multiple too; `empty` is what emptyPieces gives for `from`.
export function copyBytes(from: Uint8Array, to: Uint8Array, empty: Uint8Array): void {
  for (let i = 0; i < empty.length; i++) if (empty[i] === 0 || !isEmpty(piece(to, i))) to.set(piece(from, i), i * PIECE);
}
