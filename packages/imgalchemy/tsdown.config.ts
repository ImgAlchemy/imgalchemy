import { packageConfig } from '@imgalchemy/config/tsdown';

export default packageConfig({ entry: ['src/index.ts', 'src/worker.ts', 'src/vite.ts'] });
