// A file's fingerprint: its name, its length and the SHA-256 of its content, computed in the browser. The fingerprint
// identifies a file without holding any of it, so a person can tell the project which files they ran (src/evidence.ts
// names the files of a person's own copy the same way) while the files stay with them.

import { isLarge, readBytes, type FileBytes } from './files.ts';

export type Print = { name: string; bytes: number; sha256: string };

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');

export async function printOf(name: string, data: Blob | FileBytes): Promise<Print> {
  const bytes = data instanceof Blob ? await readBytes(data) : data;
  if (isLarge(bytes)) return { name, bytes: bytes.length, sha256: bytes.sha256 };
  return { name, bytes: bytes.length, sha256: hex(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)) };
}

// The fingerprints of files chosen in a file input (with their paths within a chosen folder, when it gives them).
export async function printsOf(files: FileList | File[]): Promise<Print[]> {
  const out: Print[] = [];
  for (const f of Array.from(files)) out.push(await printOf(f.webkitRelativePath || f.name, f));
  return out;
}

// Fingerprints as text, one per line: the SHA-256, the length and the name, as `sha256sum` prints the first and last.
export const printLines = (prints: readonly Print[]): string => prints.map((p) => `${p.sha256}  ${p.bytes} bytes  ${p.name}`).join('\n');
