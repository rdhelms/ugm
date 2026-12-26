// The check of Scratch that the evidence check checks/scratch-recorded.ts rests on and does not itself make: Scratch's own program
// (test/scratch-original.ts) gives the results that the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { farthest, PROJECTS, type Result } from '../checks/scratch-recorded.ts';
import { RESULTS } from '../checks/scratch-results.ts';
import { ARGS, original } from './scratch-original.ts';

const PARTS = 6;
const PAGES = 3; // at once
const SAME = 1;  // of 255: what a tile's mean colour may differ by from one computer to another

for (let part = 0; part < PARTS; part++) {
  partsOnlyTest(`Scratch's own program gives, for each project of checks/scratch-recorded.ts, the result that the check records: part ${part + 1} of ${PARTS}`, async () => {
    const projects = PROJECTS.filter((_, i) => i % PARTS === part);
    const browser = await chromium.launch({ args: ARGS });
    try {
      const got: Record<string, Result> = {};
      let next = 0;
      await Promise.all(Array.from({ length: PAGES }, async () => {
        const play = await original(browser);
        while (next < projects.length) {
          const { name, make } = projects[next++];
          got[name] = await play(make());
        }
      }));
      for (const { name } of projects) {
        assert.equal(got[name].held, RESULTS[name].held, `what ${name} holds`);
        assert.ok(farthest(got[name].seen, RESULTS[name].seen) <= SAME, `what ${name} looks like`);
      }
    } finally {
      await browser.close();
    }
  });
}
