// The files that a person gives, as the page and its worker hold them. A file of more than LARGE bytes, such as the image
// of a whole disc, is never read into memory whole: it stays a Blob, which the browser reads from the disk, with what is
// asked of every file, its SHA-256 and its first bytes, beside it. Like bytes, it can be kept in the browser's storage
// (store.ts) and sent to the worker.

import { sha256Of, type Content } from '../src/content.ts';
import { Sha256 } from '../src/sha256.ts';

export type Large = { length: number; sha256: string; head: Uint8Array; blob: Blob };
export type FileBytes = Uint8Array | Large;

export const LARGE = 64 * 2 ** 20;
const HEAD = 2 ** 20;
const BLOCK = 4 * 2 ** 20;

export const isLarge = (x: unknown): x is Large => typeof x === 'object' && x !== null && (x as Large).head instanceof Uint8Array && typeof (x as Large).sha256 === 'string';

// Reads a file. `said` hears how much of a large one has been read, from 0 to 1.
export async function readBytes(blob: Blob, said: (part: number) => void = () => {}): Promise<FileBytes> {
  const read = async (at: number, count: number) => new Uint8Array(await blob.slice(at, at + count).arrayBuffer());
  if (blob.size <= LARGE) return read(0, blob.size);
  const h = new Sha256();
  for (let at = 0; at < blob.size; at += BLOCK) {
    said(at / blob.size);
    h.update(await read(at, BLOCK));
  }
  return { length: blob.size, sha256: h.digest(), head: await read(0, HEAD), blob };
}

// Bytes as they are kept: many of them as a Blob, like a file's.
export const keepable = async (bytes: Uint8Array): Promise<FileBytes> => (bytes.length <= LARGE ? bytes : readBytes(new Blob([bytes as Uint8Array<ArrayBuffer>])));

// Bytes of a file from `at` on: fewer where it ends.
export const partOfFile = async (f: FileBytes, at: number, count: number): Promise<Uint8Array> => (isLarge(f) ? new Uint8Array(await f.blob.slice(at, at + count).arrayBuffer()) : f.subarray(at, at + count));

// The start of a file, by which rules know it (setup.ts, meets): all of one that is held whole.
export const startOf = (f: FileBytes): Uint8Array => (isLarge(f) ? f.head : f);

// All of a file's bytes, where nothing less will do.
export const whole = async (f: FileBytes): Promise<Uint8Array> => (isLarge(f) ? new Uint8Array(await f.blob.arrayBuffer()) : f);

export const sameBytes = (a: FileBytes | undefined, b: FileBytes): boolean => {
  if (a?.length !== b.length) return false;
  if (isLarge(a) || isLarge(b)) return sha256In(a) === sha256In(b);
  return b.every((x, i) => x === a[i]);
};
const sha256In = (f: FileBytes): string => (isLarge(f) ? f.sha256 : sha256Of(f));

// In a worker: a file as the host boundary takes content (src/content.ts), which reads a large one a block at a time as it is
// asked for, and keeps the last blocks that it read.
declare class FileReaderSync {
  readAsArrayBuffer(blob: Blob): ArrayBuffer;
}
const AHEAD = 2 ** 18;
const KEPT = 8;
export function contentOf(f: FileBytes): Content {
  if (!isLarge(f)) return f;
  const blocks = new Map<number, Uint8Array>(); // by their number, the last asked for at the end
  const block = (n: number): Uint8Array => {
    const b = blocks.get(n) ?? new Uint8Array(new FileReaderSync().readAsArrayBuffer(f.blob.slice(n * AHEAD, (n + 1) * AHEAD)));
    blocks.delete(n);
    blocks.set(n, b);
    if (blocks.size > KEPT) blocks.delete(blocks.keys().next().value!);
    return b;
  };
  return {
    length: f.length,
    sha256: () => f.sha256,
    read(at, count) {
      const out = new Uint8Array(Math.max(0, Math.min(count, f.length - at)));
      for (let n = 0; n < out.length;) {
        const from = (at + n) % AHEAD;
        const part = block(Math.floor((at + n) / AHEAD)).subarray(from, from + out.length - n);
        if (part.length === 0) throw new Error('the file ends before its length');
        out.set(part, n);
        n += part.length;
      }
      return out;
    },
  };
}
