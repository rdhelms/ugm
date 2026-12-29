// The class library of the Android phone as the site serves it (machines/android/setups.json), from its upstream files, one after the
// other. It is made in Node, when the site is built.

import { readFileSync, readdirSync } from 'node:fs';
import { served, upstreams } from './android-library.ts';

const here = (path: string): URL => new URL(`../${path}`, import.meta.url);
const repository = { text: async (path: string) => readFileSync(here(path), 'utf8'), list: async (path: string) => readdirSync(here(path)).sort() };

export async function library(all: Uint8Array): Promise<Uint8Array> {
  let at = 0;
  return served(repository, (await upstreams(repository)).map(({ bytes }) => all.subarray(at, at += bytes)));
}
