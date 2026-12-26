// The content of a storage (ir.ts, Storage) as a host gives it, and the media that a machine reads in parts.

import type { Design, Part } from './ir.ts';
import type { Executor } from './executor.ts';
import { checkFits } from './interpret.ts';
import { Sha256, sha256 } from './sha256.ts';

// A content that a host does not hold as one array, such as a file larger than the host's memory: `read` gives the `count`
// bytes from `at` on, or as many of them as there are. What it holds never changes.
export type Medium = { readonly length: number; read(at: number, count: number): Uint8Array; sha256(): string };
export type Content = Uint8Array | Medium;

export const partOf = (c: Content, at: number, count: number): Uint8Array => (c instanceof Uint8Array ? c.subarray(at, at + count) : c.read(at, count));
export const sha256Of = (c: Content): string => (c instanceof Uint8Array ? sha256(c) : c.sha256());

// The SHA-256 of what `read` gives, read in blocks.
export const BLOCK = 2 ** 20;
export function sha256In(m: Pick<Medium, 'length' | 'read'>): string {
  const h = new Sha256();
  for (let at = 0; at < m.length; at += BLOCK) h.update(m.read(at, BLOCK));
  return h.digest();
}

// Sets a memory to what `bytes` hold: each element takes ceil(width / 8) bytes, little-endian, and what is past the end of
// `bytes` becomes 0. `name` is what an error calls the memory.
export function fillMemory(m: Executor, slot: number, bytes: Uint8Array, name: string): void {
  const mem = m.design.mems[slot];
  const per = Math.ceil(mem.width / 8);
  if (mem.width <= 32) {
    const cell = (i: number): number => {
      let v = 0;
      for (let j = 0; j < per; j++) v += (bytes[i * per + j] ?? 0) * 2 ** (8 * j);
      return v;
    };
    if (mem.width % 8 !== 0) for (let i = 0; i * per < bytes.length; i++) if (cell(i) >= 2 ** mem.width) checkFits(BigInt(cell(i)), mem.width, `${name}[${i}]`);
    // A block at a time, so that a large memory does not take several times its size beside it.
    const values = new Uint32Array(Math.min(BLOCK, mem.size));
    for (let at = 0; at < mem.size; at += BLOCK) {
      const count = Math.min(BLOCK, mem.size - at);
      const given = Math.max(0, Math.min(count, Math.ceil(bytes.length / per) - at));
      if (per === 1) values.set(bytes.subarray(at, at + given));
      else for (let i = 0; i < given; i++) values[i] = cell(at + i);
      values.fill(0, given);
      m.writeMemory(slot, values.subarray(0, count), at);
    }
    return;
  }
  const values = new Array<bigint>(mem.size);
  for (let i = 0; i < mem.size; i++) {
    let v = 0n;
    if (i * per < bytes.length) for (let j = 0; j < per; j++) v |= BigInt(bytes[i * per + j] ?? 0) << BigInt(8 * j);
    checkFits(v, mem.width, `${name}[${i}]`);
    values[i] = v;
  }
  for (let i = 0; i < mem.size; i++) m.setMemValue(slot, i, values[i]);
}

// The records of a save of changes (ir.ts, Storage): the elements of a part, and the bytes of each element.
export type Records = { elements: number; bytes: number };
const headOf = (r: Records): number => Math.ceil(4 / r.bytes) * r.bytes;

// The bytes of a content that a machine reads in parts, with what the records of `changes` say over it.
export function withChanges(content: Content, changes: Uint8Array, r: Records): Uint8Array {
  const [head, part] = [headOf(r), r.elements * r.bytes];
  const records = Array.from({ length: Math.floor(changes.length / (head + part)) }, (_, k) => changes.subarray(k * (head + part), (k + 1) * (head + part)));
  const placed = records.map((x) => ({ at: new DataView(x.buffer, x.byteOffset).getUint32(0, true) * part, bytes: x.subarray(head) }));
  const out = new Uint8Array(placed.reduce((n, x) => Math.max(n, x.at + part), content.length));
  if (content instanceof Uint8Array) out.set(content);
  else for (let at = 0; at < content.length; at += BLOCK) out.set(content.read(at, BLOCK), at);
  for (const x of placed) out.set(x.bytes, x.at);
  return out;
}

// The changes that make the bytes `now` of the content `was`: a record of each part in which they differ, in order. Past
// the end of either are 0s.
export function changesFrom(was: Uint8Array, now: Uint8Array, r: Records): Uint8Array {
  const [head, part] = [headOf(r), r.elements * r.bytes];
  const parts: number[] = [];
  for (let at = 0; at < Math.max(was.length, now.length); at += part) {
    let i = at;
    while (i < at + part && (was[i] ?? 0) === (now[i] ?? 0)) i++;
    if (i < at + part) parts.push(at / part);
  }
  const out = new Uint8Array(parts.length * (head + part));
  parts.forEach((n, k) => {
    new DataView(out.buffer).setUint32(k * (head + part), n, true);
    out.set(now.subarray(n * part, (n + 1) * part), k * (head + part) + head);
  });
  return out;
}

// The media of a Design that its machine reads in parts, each with the content that the host holds for it, by its name.
// Whatever runs an executor of such a Design runs it with `run`.
export class Parts {
  readonly media: readonly (Part & { name: string; mem: number; count: number; per: number })[]; // count: the bytes of a part
  contents: ReadonlyMap<string, Content> = new Map();

  constructor(design: Design) {
    this.media = design.host.media.flatMap((x) => {
      if (x.part === null) return [];
      const { width, size } = design.mems[x.mem];
      const per = Math.ceil(width / 8);
      return [{ name: x.name, mem: x.mem, ...x.part, count: size * per, per }];
    });
  }

  // The bytes of the content of `media[k]` from element `at` on that its memory takes.
  bytes(k: number, at: number): Uint8Array {
    const p = this.media[k];
    const c = this.contents.get(p.name);
    return c ? partOf(c, at * p.per, p.count) : new Uint8Array(0);
  }

  // As Executor.run, which returns after a tick whose clock phase the host follows by filling a memory.
  run(m: Executor, ticks: number, watch: readonly number[], visit: (n: number) => boolean, reads?: readonly number[]): number {
    if (this.media.length === 0) return m.run(ticks, watch, visit, reads);
    const all = [...new Set([...watch, ...this.media.map((p) => p.fetch)])];
    const asked: { k: number; at: number }[] = [];
    let ran = 0;
    let ended = false;
    while (ran < ticks && !ended) {
      const before = ran;
      ran += m.run(ticks - ran, all, (n) => {
        this.media.forEach((p, k) => { if (m.signalNumber(p.fetch) === 1) asked.push({ k, at: m.signalNumber(p.at) }); });
        if (watch.some((s) => m.signalNumber(s) === 1)) ended = visit(before + n);
        return ended || asked.length > 0;
      }, reads);
      if (asked.length === 0) break;
      for (const { k, at } of asked.splice(0)) fillMemory(m, this.media[k].mem, this.bytes(k, at), this.media[k].name);
    }
    return ran;
  }
}
