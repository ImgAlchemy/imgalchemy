/** Literal `new Worker(new URL(…, import.meta.url))`: how bundlers find the file. */
export const startWorker = (): Worker =>
  new Worker(new URL('./worker.js', import.meta.url), { type: 'module', name: 'imgalchemy' });
