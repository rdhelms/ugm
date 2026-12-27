// Fetches a file as the checks do (corpus.ts), and copies it to a path:
//
//   node test/fetch.ts <url> <path>

import { writeFileSync } from 'node:fs';
import { nodeEnv } from './corpus.ts';

const [url, path] = process.argv.slice(2);
writeFileSync(path, await nodeEnv.fetch(url));
