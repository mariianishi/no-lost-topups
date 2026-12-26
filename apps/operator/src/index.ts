import { serve } from '@hono/node-server';
import { logger } from '@no-lost-topups/shared/logger';
import { app } from './app.js';

serve({ fetch: app.fetch, port: 3001 }, ({ port }) => {
  logger.info('operator listening', { port });
});
