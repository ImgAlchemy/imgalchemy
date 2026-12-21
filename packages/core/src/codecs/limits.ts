import type { FormatId } from '@imgalchemy/formats';

import { ImgAlchemyError } from '../errors.ts';

/** Longest side that a format can store, in pixels. */
const MAX_SIDE: Partial<Record<FormatId, number>> = {
  webp: 16_383,
  jpg: 65_500,
  gif: 65_535,
  avif: 65_536,
};

/** Refuses what the encoder would refuse, with an explanation. */
export function checkSides(to: FormatId, width: number, height: number): void {
  const max = MAX_SIDE[to];
  if (max === undefined || Math.max(width, height) <= max) return;
  throw new ImgAlchemyError(
    'TOO_MANY_PIXELS',
    `${width}×${height}: the sides of a ${to} image have ${max} pixels at most. Use \`resize\`.`,
  );
}
