/** The worker of this package: every codec of the core, and the plugins. */
import { serve } from '@imgalchemy/core/worker';
import { heic } from '@imgalchemy/heic/worker';

serve({ plugins: [heic] });
