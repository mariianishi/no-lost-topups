import { logger } from '@no-lost-topups/shared/logger';
import { Hono } from 'hono';
import { ResultAsync } from 'neverthrow';
import { createPaymentStore } from './payments.js';
import { createPaymentBody, listPaymentsQuery, validate } from './schemas.js';

const DEFAULT_PAGE_SIZE = 50;

export interface AppOptions {
  /** The clock that stamps new payments. */
  now?: () => Date;
}

/** One operator, with payments of its own. */
export function createApp({ now = () => new Date() }: AppOptions = {}): Hono {
  const app = new Hono();
  const payments = createPaymentStore(now);

  app.get('/health', (context) => context.json({ status: 'ok' }));

  app.post('/payments', async (context) => {
    const result = await ResultAsync.fromPromise(
      context.req.json<unknown>(),
      () => 'invalid_request' as const,
    )
      .andThen((body) => validate(createPaymentBody, body))
      .andThen(({ reference, amount_cents }) => payments.create(reference, amount_cents));

    return result.match(
      ({ payment, created }) => {
        if (!created) return context.json(payment, 200);
        logger.info('payment created', { id: payment.id, reference: payment.reference });
        return context.json(payment, 201);
      },
      (error) => context.json({ error }, error === 'reference_conflict' ? 409 : 400),
    );
  });

  app.get('/payments', (context) =>
    validate(listPaymentsQuery, context.req.query()).match(
      ({ reference, since, limit = DEFAULT_PAGE_SIZE, cursor: after = 0 }) =>
        context.json(
          payments.list({
            limit,
            after,
            ...(reference !== undefined && { reference }),
            ...(since && { since }),
          }),
        ),
      (error) => context.json({ error }, 400),
    ),
  );

  app.get('/payments/:id', (context) =>
    payments.get(context.req.param('id')).match(
      (payment) => context.json(payment),
      (error) => context.json({ error }, 404),
    ),
  );

  app.post('/reset', (context) => {
    logger.info('operator reset', { count: payments.reset() });
    return context.body(null, 204);
  });

  return app;
}
