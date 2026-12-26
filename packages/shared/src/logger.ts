import { createLogger, format, transports } from 'winston';

const REDACTED = '[redacted]';

// Matched against a field name in lower case without "-" and "_", so webhookSecret,
// X-Webhook-Signature and connection_string all match.
const SENSITIVE_NAME = /signature|secret|password|token|authorization|cookie|connectionstring/;

// winston keeps the raw arguments of a log call under this key.
const SPLAT = Symbol.for('splat');

function isSensitiveName(name: string): boolean {
  return SENSITIVE_NAME.test(name.toLowerCase().replaceAll(/[-_]/g, ''));
}

function holdsCredentials(value: string): boolean {
  const url = URL.parse(value);
  if (url?.username || url?.password) return true;
  if (url && [...url.searchParams.keys()].some(isSensitiveName)) return true;
  // Without a host there is nothing to read credentials from reliably, so assume the worst.
  return !url?.host && /@|password\s*=/i.test(value);
}

// The same conversion JSON.stringify makes, so a URL object is checked as the text it becomes.
function toWritten(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value;
  return 'toJSON' in value && typeof value.toJSON === 'function'
    ? (value as { toJSON(): unknown }).toJSON()
    : value;
}

/** Returns a redacted copy of a field value, and leaves the value itself as it is. */
function redact(name: string, value: unknown, ancestors: Set<object>): unknown {
  if (isSensitiveName(name)) return REDACTED;

  const written = toWritten(value);
  if (typeof written === 'string') {
    return /urls?$/i.test(name) && holdsCredentials(written) ? REDACTED : written;
  }
  if (typeof written !== 'object' || written === null) return written;
  if (ancestors.has(written)) return '[Circular]';

  ancestors.add(written);
  const copy = Array.isArray(written)
    ? written.map((item: unknown) => redact(name, item, ancestors))
    : Object.fromEntries(
        Object.entries(written).map(([key, item]) => [key, redact(key, item, ancestors)]),
      );
  ancestors.delete(written);
  return copy;
}

// A format of the logger, so it runs once for every line, before any transport sees it.
const redaction = format((info) => {
  const ancestors = new Set<object>([info]);
  const copy = { ...info };
  for (const [key, value] of Object.entries(info)) {
    copy[key] = redact(key, value, ancestors);
  }
  delete copy[SPLAT];
  return copy;
});

export const logger = createLogger({
  level: 'info',
  // Redaction comes first: the later formats then write to the copy, not to the caller's object.
  format: format.combine(redaction(), format.timestamp(), format.json()),
  transports: [new transports.Console()],
});
