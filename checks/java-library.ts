// UGM's class library for machines/java and machines/java-phone, compiled from its source (checks/java) by java-compiler.ts, and
// programs in Java, compiled with it.

import type { CheckEnv } from '../src/evidence.ts';
import { zip } from '../web/zip.ts';
import { Program, type ClassFile } from './java-compiler.ts';

export type Files = Record<string, string>; // the text of each file, by its name

const read = async (env: Pick<CheckEnv, 'text' | 'list'>, folder: string, names?: string[]): Promise<Files> =>
  Object.fromEntries(await Promise.all((names ?? await env.list(folder)).map(async (name): Promise<[string, string]> => [name, await env.text(`${folder}/${name}`)])));
export const librarySource = (env: Pick<CheckEnv, 'text' | 'list'>): Promise<Files> => read(env, 'checks/java');
export const programSource = (env: Pick<CheckEnv, 'text' | 'list'>, folder: string, name: string): Promise<Files> => read(env, folder, [`${name}.java`]);

export const archive = (classes: ClassFile[], manifest?: string): Uint8Array => zip([
  ...(manifest === undefined ? [] : [{ name: 'META-INF/MANIFEST.MF', bytes: new TextEncoder().encode(manifest) }]),
  ...classes.map((c) => ({ name: `${c.name}.class`, bytes: c.bytes })),
]);
export const library = (source: Files): Uint8Array => archive(new Program(source).compile());

// The classes of a program alone, which are in no package.
export const compiled = (source: Files, program: Files): ClassFile[] => new Program({ ...source, ...program }).compile().filter((c) => !c.name.includes('/'));
