// What a link holds in the part of its address that a browser sends to no site: bytes, compressed, in letters that no address
// needs to escape. A link can come from anyone, so what is read from one is checked before anything is made of it.

import { inflated } from './zip.ts';

export const LONGEST = 32_000; // the most characters of a link: programs that carry messages cut or refuse longer ones
export const MOST = 2 ** 22; // the most bytes that a link may hold once it is inflated
export const DAMAGED = 'it is damaged, or only part of it was copied';

const toText = (bytes: Uint8Array): string => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromText = (text: string): Uint8Array => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export async function linkText(bytes: Uint8Array): Promise<string> {
  const packed = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return toText(new Uint8Array(await new Response(packed).arrayBuffer()));
}

export async function linkBytes(text: string): Promise<Uint8Array> {
  const parts: BlobPart[] = [];
  try {
    const reader = inflated(new Blob([fromText(text) as BlobPart])).body!.getReader();
    for (let size = 0; ;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MOST) throw new Error('it holds too much');
      parts.push(value as BlobPart);
    }
  } catch {
    throw new Error(DAMAGED);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}
