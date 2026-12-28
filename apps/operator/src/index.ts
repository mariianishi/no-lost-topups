import { serve } from '@hono/node-server';
import { logger } from '@no-lost-topups/shared/logger';
import { createApp } from './app.js';

serve({ fetch: createApp().fetch, port: 3001 }, ({ port }) => {
  logger.info('operator listening', { port });
});
