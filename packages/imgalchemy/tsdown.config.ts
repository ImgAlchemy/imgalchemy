import { packageConfig } from '@imgalchemy/config/tsdown';

export default packageConfig({
  entry: {
    index: 'src/index.ts',
    worker: 'src/worker.ts',
    tools: 'src/tools.ts',
    vite: 'src/vite.ts',
    // `#start-worker` is one or the other: see `imports` in package.json.
    'start-web': 'src/worker-start/web.ts',
    'start-node': 'src/worker-start/node.ts',
  },
  deps: { neverBundle: [/^#/, /^node:/] },
});
