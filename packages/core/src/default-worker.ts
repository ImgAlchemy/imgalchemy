/** The worker of the converters that don't bring their own: every codec, no plugin. */
import { serve } from './worker/serve.ts';

serve();
