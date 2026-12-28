// The webhooks of the mock operator: one signed event for each new payment, sent again until the
// receiver answers 2xx or the retries run out. What is still to be sent lives in memory only.
import { createHmac, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { logger } from '@no-lost-topups/shared/logger';
import { ResultAsync } from 'neverthrow';
import type { WebhookSettings } from './config.js';
import type { Payment } from './payments.js';

export interface Webhooks {
  /** Starts sending the event of a new payment. It returns at once, and never fails. */
  send(payment: Payment): void;
  /** Drops every waiting retry, and aborts the requests in flight. */
  cancel(): void;
}

/** Why an attempt got no answer: "timeout", or the code of the error, such as ECONNREFUSED. */
function failureReason(error: unknown): string {
  // Never the message of the error, which may hold the URL.
  if (!(error instanceof Error)) return 'request_failed';
  if (error.name === 'TimeoutError') return 'timeout';
  // fetch puts what went wrong on the network in the cause.
  const { cause } = error;
  return cause instanceof Error && 'code' in cause && typeof cause.code === 'string'
    ? cause.code
    : 'request_failed';
}

export function createWebhooks(settings: WebhookSettings, now: () => Date): Webhooks {
  // One for each event that is neither delivered nor given up.
  const pending = new Set<AbortController>();

  /** One attempt, signed with the moment it is sent. */
  async function post(body: Buffer<ArrayBuffer>, cancelled: AbortSignal): Promise<Response> {
    const timestamp = Math.floor(now().getTime() / 1000);
    const signature = createHmac('sha256', settings.secret)
      .update(`${timestamp}.`)
      .update(body)
      .digest('hex');
    const response = await fetch(settings.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'operator-signature': `t=${timestamp},v1=${signature}`,
      },
      body,
      // A redirect is not a 2xx of the receiver, and following it could end in one.
      redirect: 'manual',
      signal: AbortSignal.any([cancelled, AbortSignal.timeout(settings.timeoutMs)]),
    });
    // The status is the whole answer. Cancelling the unread body frees the connection, and a
    // failure to do that changes nothing.
    await response.body?.cancel().catch(() => undefined);
    return response;
  }

  async function deliver(payment: Payment, cancelled: AbortSignal): Promise<void> {
    // Serialized once, so every attempt signs and sends the same bytes.
    const eventId = randomUUID();
    const body = Buffer.from(JSON.stringify({ event_id: eventId, payment }));
    const ids = { event_id: eventId, payment_id: payment.id };

    for (let attempt = 1; ; attempt += 1) {
      const startedAt = performance.now();
      const answer = await ResultAsync.fromPromise(post(body, cancelled), failureReason);
      // After a reset this webhook is forgotten, so nothing more is said about it.
      if (cancelled.aborted) return;

      const fields = {
        ...ids,
        attempt,
        duration_ms: Math.round(performance.now() - startedAt),
        ...answer.match<{ status: number } | { reason: string }>(
          ({ status }) => ({ status }),
          (reason) => ({ reason }),
        ),
      };
      if (answer.isOk() && answer.value.ok) {
        logger.info('webhook delivered', fields);
        return;
      }
      logger.warn('webhook attempt failed', fields);

      const delay = settings.retryDelaysMs[attempt - 1];
      if (delay === undefined) {
        logger.warn('webhook gave up', { ...ids, attempt });
        return;
      }
      // The delay starts now, when the failed attempt has ended. The wait rejects only when a
      // reset aborts it, which also clears its timer.
      const waited = await ResultAsync.fromPromise(
        sleep(delay, undefined, { signal: cancelled }),
        () => 'cancelled' as const,
      );
      if (waited.isErr()) return;
    }
  }

  return {
    send(payment) {
      const controller = new AbortController();
      pending.add(controller);
      void deliver(payment, controller.signal).finally(() => pending.delete(controller));
    },

    cancel() {
      for (const controller of pending) controller.abort();
      pending.clear();
    },
  };
}
