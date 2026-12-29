// Reruns the web platform tests of drawing on a canvas (html/canvas/element) on machines/web-page, as checks/web-platform-tests.ts says.
// Each page draws, reads back what it drew, and says whether that is right. The tests that only show a picture beside another one for
// comparison are not run.

import { OF_MOST, TESTS } from './web-page-canvas-tests.ts';
import { webPlatformCheck } from './web-platform-tests.ts';

export const webPageCanvas = webPlatformCheck('web-page-canvas', 4, TESTS.map((t) => ({
  id: t.directory + t.name,
  files: (fetch) => {
    const here = `html/canvas/element/${t.directory}`;
    const paths = [`${here}${t.name}.html`, 'resources/testharness.js', ...OF_MOST, ...t.files.map((f) => (f.includes('/') ? f : here + f))];
    return Promise.all(paths.map(async (name) => ({ name, bytes: await fetch(name) })));
  },
})), 6000);
