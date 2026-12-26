import { once } from 'node:events';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { transports } from 'winston';
import { logger } from './logger.js';

// A second transport on the real logger, so the tests read the lines it really writes.
let output = '';
const capture = new transports.Stream({
  stream: new Writable({
    write(chunk: Buffer, _encoding, done) {
      output += chunk.toString();
      done();
    },
  }),
});
const consoleTransports = [...logger.transports];

beforeAll(() => {
  for (const transport of consoleTransports) transport.silent = true;
  logger.add(capture);
});

afterAll(() => {
  logger.remove(capture);
  for (const transport of consoleTransports) transport.silent = false;
});

beforeEach(() => {
  output = '';
});

/** Runs one log call and returns the only line it wrote, as raw text and as parsed JSON. */
async function written(log: () => void) {
  const logged = once(capture, 'logged');
  log();
  await logged;
  expect(output.endsWith('\n')).toBe(true);
  const lines = output.trimEnd().split('\n');
  expect(lines).toHaveLength(1);
  return { line: output, entry: JSON.parse(output) as Record<string, unknown> };
}

describe('logger output', () => {
  test('writes one JSON line with a timestamp, level, message and the given fields', async () => {
    const fields = {
      event_id: 'evt-1',
      amount_cents: 5000,
      operator_url: 'http://operator:3001/payments',
    };

    const { entry } = await written(() => logger.info('topup', fields));

    expect(entry).toEqual({
      ...fields,
      level: 'info',
      message: 'topup',
      timestamp: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/) as string,
    });
  });
});

describe('logger redaction', () => {
  test.each([
    ['secret', 'test-only-secret'],
    ['webhookSecret', 'test-only-webhook-secret'],
    ['signature', 'test-only-signature'],
    ['password', 'test-only-password'],
    ['token', 'test-only-token'],
    ['Authorization', 'Bearer test-only-authorization'],
    ['cookie', 'session=test-only-cookie'],
    ['database_url', 'postgres://app:test-only-db@localhost:5432/store_test'],
    ['connection_string', 'postgres://app:test-only-conn@localhost:5432/store_test'],
  ])('redacts the field %s', async (name, value) => {
    const { line, entry } = await written(() => logger.info('call', { [name]: value }));

    expect(entry[name]).toBe('[redacted]');
    expect(line).not.toContain('test-only');
  });

  test.each(['PASSWORD', 'X-Webhook-Signature', 'Set-Cookie', 'ConnectionString'])(
    'matches the name %s regardless of case and separators',
    async (name) => {
      const { line, entry } = await written(() =>
        logger.info('call', { [name]: 'test-only-value' }),
      );

      expect(entry[name]).toBe('[redacted]');
      expect(line).not.toContain('test-only');
    },
  );

  test('redacts inside nested objects and arrays and keeps the other fields', async () => {
    const { line, entry } = await written(() =>
      logger.info('call', {
        request: { authorization: 'test-only-nested', method: 'POST' },
        attempts: [{ authorization: 'test-only-in-array', attempt: 1 }, 'plain', 2, null],
      }),
    );

    expect(entry.request).toEqual({ authorization: '[redacted]', method: 'POST' });
    expect(entry.attempts).toEqual([{ authorization: '[redacted]', attempt: 1 }, 'plain', 2, null]);
    expect(line).not.toContain('test-only');
  });

  test.each([
    ['a user and password', 'databaseUrl', 'postgres://app:test-only@db:5432/store_test'],
    ['a user without a password', 'DATABASE_URL', 'http://test-only@operator:3001'],
    ['a password parameter', 'database_url', 'postgres://db/store_test?password=test-only'],
    ['a token parameter', 'callback_url', 'http://api:3000/webhooks?access_token=test-only'],
    ['a form that does not parse', 'database_url', 'postgres://app:test-only@db1:1,db2:2/store'],
  ])('redacts a url that holds %s', async (_case, name, value) => {
    const { line, entry } = await written(() => logger.info('call', { [name]: value }));

    expect(entry[name]).toBe('[redacted]');
    expect(line).not.toContain('test-only');
  });

  test('redacts URL objects and lists of urls that hold credentials', async () => {
    const { line, entry } = await written(() =>
      logger.info('call', {
        database_url: new URL('postgres://app:test-only@db:5432/store_test'),
        replica_url: ['postgres://app:test-only@replica:5432/store_test', '/health'],
        operator_url: new URL('http://operator:3001/payments'),
      }),
    );

    expect(entry.database_url).toBe('[redacted]');
    expect(entry.replica_url).toEqual(['[redacted]', '/health']);
    expect(entry.operator_url).toBe('http://operator:3001/payments');
    expect(line).not.toContain('test-only');
  });

  test('does not change the object the caller passed', async () => {
    const fields = { password: 'test-only', nested: { token: 'test-only' } };
    const info = { level: 'info', message: 'call', secret: 'test-only' };

    await written(() => logger.info('call', fields));
    output = '';
    const { line } = await written(() => logger.info(info));

    expect(fields).toEqual({ password: 'test-only', nested: { token: 'test-only' } });
    expect(info.secret).toBe('test-only');
    expect(line).not.toContain('test-only');
  });

  test('redacts fields a child logger adds to every line', async () => {
    const child = logger.child({ buyer_id: 'buyer-1', token: 'test-only' });

    const { line, entry } = await written(() => child.info('call'));

    expect(entry).toMatchObject({ buyer_id: 'buyer-1', token: '[redacted]' });
    expect(line).not.toContain('test-only');
  });

  test('writes a line for an object that refers to itself', async () => {
    const order: Record<string, unknown> = { order_id: 'order-1', secret: 'test-only' };
    order.self = order;

    const { line, entry } = await written(() => logger.info('call', { order }));

    expect(entry.order).toEqual({
      order_id: 'order-1',
      secret: '[redacted]',
      self: '[Circular]',
    });
    expect(line).not.toContain('test-only');
  });
});
