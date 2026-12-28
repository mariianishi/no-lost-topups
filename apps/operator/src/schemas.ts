// What the mock operator accepts: one schema for each request body and query string.
import { type } from 'arktype';
import { err, ok, type Result } from 'neverthrow';
import { decodeCursor } from './payments.js';

// The store keeps an amount as a Postgres integer, so no larger one can be a top-up.
export const createPaymentBody = type({
  reference: 'string >= 1',
  amount_cents: '1 <= number.integer <= 2147483647',
});

// With a time zone, because a time without one would be read in the zone of this machine.
const timestamp = type(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/).to(
  'string.date.iso.parse',
);

export const listPaymentsQuery = type({
  'reference?': 'string >= 1',
  'since?': timestamp,
  'limit?': type('string.integer.parse').to('1 <= number.integer <= 100'),
  'cursor?': type('string').pipe((cursor, context) =>
    decodeCursor(cursor).match(
      (position) => position,
      () => context.error('a cursor of this operator'),
    ),
  ),
});

export function validate<T>(
  schema: (data: unknown) => T | type.errors,
  data: unknown,
): Result<T, 'invalid_request'> {
  const checked = schema(data);
  return checked instanceof type.errors ? err('invalid_request') : ok(checked);
}
