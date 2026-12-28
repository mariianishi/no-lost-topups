// The payments of the mock operator. They live in memory only, so a restart loses them.
import { randomUUID } from 'node:crypto';
import { err, ok, type Result } from 'neverthrow';

export interface Payment {
  id: string;
  reference: string;
  amount_cents: number;
  currency: 'USD';
  status: 'succeeded';
  created_at: string;
}

export interface PaymentPage {
  payments: Payment[];
  next_cursor: string | null;
}

export interface PaymentQuery {
  reference?: string;
  /** Only payments created at this moment or later. */
  since?: Date;
  limit: number;
  /** Only payments after this position in creation order, and 0 for all of them. */
  after: number;
}

export interface PaymentStore {
  /** A reference has one payment. Asking for it again returns that payment. */
  create(
    reference: string,
    amountCents: number,
  ): Result<{ payment: Payment; created: boolean }, 'reference_conflict'>;
  get(id: string): Result<Payment, 'not_found'>;
  /** A page of payments, oldest first. */
  list(query: PaymentQuery): PaymentPage;
  /** Removes every payment, and returns how many there were. */
  reset(): number;
}

// A cursor is opaque to the caller. It holds the position of the last payment of a page.
function encodeCursor(position: number): string {
  return Buffer.from(String(position)).toString('base64url');
}

export function decodeCursor(cursor: string): Result<number, 'invalid_cursor'> {
  const position = Number(Buffer.from(cursor, 'base64url').toString());
  // Encoding it again refuses every text that only happens to decode to a number.
  return Number.isSafeInteger(position) && position > 0 && encodeCursor(position) === cursor
    ? ok(position)
    : err('invalid_cursor');
}

export function createPaymentStore(now: () => Date): PaymentStore {
  // In creation order. The position of payments[i] is removed + i + 1.
  const payments: Payment[] = [];
  const byReference = new Map<string, Payment>();
  const byId = new Map<string, Payment>();
  // Counts across resets, so no position is used twice and an old cursor skips nothing.
  let removed = 0;

  return {
    // Not async: no other request can run between the lookup and the insert.
    create(reference, amountCents) {
      const existing = byReference.get(reference);
      if (existing) {
        return existing.amount_cents === amountCents
          ? ok({ payment: existing, created: false })
          : err('reference_conflict');
      }
      const payment: Payment = {
        id: randomUUID(),
        reference,
        amount_cents: amountCents,
        currency: 'USD',
        status: 'succeeded',
        created_at: now().toISOString(),
      };
      payments.push(payment);
      byReference.set(reference, payment);
      byId.set(payment.id, payment);
      return ok({ payment, created: true });
    },

    get(id) {
      const payment = byId.get(id);
      return payment ? ok(payment) : err('not_found');
    },

    list({ reference, since, limit, after }) {
      const page: Payment[] = [];
      let lastPosition = 0;
      for (let index = Math.max(after - removed, 0); index < payments.length; index += 1) {
        const payment = payments[index]!;
        if (reference !== undefined && payment.reference !== reference) continue;
        if (since && Date.parse(payment.created_at) < since.getTime()) continue;
        // One match more than the page holds, so there is a next page.
        if (page.length === limit) {
          return { payments: page, next_cursor: encodeCursor(lastPosition) };
        }
        page.push(payment);
        lastPosition = removed + index + 1;
      }
      return { payments: page, next_cursor: null };
    },

    reset() {
      const count = payments.length;
      removed += count;
      payments.length = 0;
      byReference.clear();
      byId.clear();
      return count;
    },
  };
}
