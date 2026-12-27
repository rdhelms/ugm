// The class library as the site serves it (machines/java-phone/setups.json). It is made in Node, when the site is built.

import { readdirSync, readFileSync } from 'node:fs';
import { library } from './java-library.ts';

const SOURCE = new URL('java/', import.meta.url);
export const classes = (): Uint8Array =>
  library(Object.fromEntries(readdirSync(SOURCE).sort().map((name) => [name, readFileSync(new URL(name, SOURCE), 'utf8')])));
