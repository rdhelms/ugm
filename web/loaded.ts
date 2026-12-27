// What the page or its worker, whichever asks, has loaded: the addresses that the browser has noted for it. A browser notes
// 250 of them unless it is told to note more.

performance.setResourceTimingBufferSize(4000);
export const loadedHere = (): string[] => performance.getEntriesByType('resource').map((e) => e.name);
