// Runs AccuracyCoin on machines/nes (checks/accuracycoin.ts) and prints its progress and every test's result:
//   node --use-env-proxy test/accuracycoin.ts

import { runAccuracyCoin } from '../checks/accuracycoin.ts';
import { nodeEnv } from './corpus.ts';

const started = Date.now();
const results = await runAccuracyCoin(nodeEnv, (frames, r) => {
  const count = (what: string) => r.filter((i) => (i.failures[0] ?? 'pass').startsWith(what)).length;
  console.log(`${frames} frames, ${Math.round((Date.now() - started) / 1000)} s: ${count('pass')} pass, ${count('error')} fail, ${count('still')} running, ${count('not')} not run`);
});
for (const r of results) console.log(`${r.passed === 1 ? 'pass' : 'FAIL'} ${r.id} ${r.failures.join('; ')}`);
