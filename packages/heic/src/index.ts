import type { ImgAlchemyPlugin } from '@imgalchemy/core';

/**
 * Reads HEIC and HEIF files in every browser. This is the page part, which only tells the
 * converter that the format is available: the decoder is in `@imgalchemy/heic/worker`.
 */
export const heic = (): ImgAlchemyPlugin => ({
  name: '@imgalchemy/heic',
  decodes: ['heic'],
  worker: async () => (await import('./worker.ts')).heic,
});
