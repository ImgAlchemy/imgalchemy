import { type FormatId, route } from '@imgalchemy/formats';

import type { ImgAlchemyPlugin } from './plugin.ts';
import type { EngineOptions } from './types.ts';

/** Formats the core leaves to a plugin. */
const PLUGIN_INPUTS: ReadonlySet<FormatId> = new Set(['heic', 'pdf']);

/** - `needs-plugin`: with `@imgalchemy/heic` or `@imgalchemy/pdf`; `needs-server`: not here. */
export type Capability = true | 'needs-plugin' | 'needs-server' | false;

export type Plan = { can: true; engine: 'native' | 'wasm' } | { can: Exclude<Capability, true> };

/** What the registry says of a pair, and what this converter can do of it. */
export function planConversion(
  from: FormatId,
  to: FormatId,
  options: EngineOptions,
  plugins: readonly ImgAlchemyPlugin[],
  /** Browsers only. */
  readsSvg = true,
): Plan {
  if (from === 'svg' && !readsSvg) return { can: false };
  const engine = route(from, to, options);
  if (engine === null) return { can: false };
  if (engine === 'server') return { can: 'needs-server' };
  if (PLUGIN_INPUTS.has(from) && !plugins.some((plugin) => plugin.decodes.includes(from))) {
    return { can: 'needs-plugin' };
  }
  return { can: true, engine };
}
