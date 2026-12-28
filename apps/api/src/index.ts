import { serve } from '@hono/node-server';
import { logger } from '@no-lost-topups/shared/logger';
import { app } from './app.js';

serve({ fetch: app.fetch, port: 3000 }, ({ port }) => {
  logger.info('api listening', { port });
});
