import { Worker } from 'node:worker_threads';

/** Apart from its use, for bundlers not to take the file that is found from it. */
const here = import.meta.url;

/** Without the options of the process, such as `--eval`: some stop a worker from starting. */
export const startWorker = (): Worker =>
  new Worker(new URL('./worker.js', here), { name: 'imgalchemy', execArgv: [] });
