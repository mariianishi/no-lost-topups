import { createLogger, format, transports } from "winston";

const REDACTED = "[redacted]";

// Matched against a field name in lower case without "-" and "_", so webhookSecret,
// X-Webhook-Signature and connection_string all match.
const SENSITIVE_NAME = /signature|secret|password|token|authorization|cookie|connectionstring/;

// Secrets that free text shows by their shape. Every pattern takes linear time, because an outside
// caller controls some of the text that is logged.
// The user and password of a URL, as in "postgres://user:password@host".
const URL_CREDENTIALS = /(?<=:\/\/)[^\s/?#"]*@/g;
const BEARER_TOKEN = /(?<![\w-])(bearer[ \t]+)[^\s"',;]+/gi;
// The name in "name=value". It only starts at the start of a word, so no word is read twice.
const ASSIGNED_NAME = /(?<![\w-])([\w-]+)=/g;
// Sticky: matched only where the value of a sensitive name starts.
const ASSIGNED_VALUE = /"[^"]*"|'[^']*'|[^\s&]+/y;

// winston keeps the raw arguments of a log call under this key.
const SPLAT = Symbol.for("splat");

function isSensitiveName(name: string): boolean {
    return SENSITIVE_NAME.test(name.toLowerCase().replaceAll(/[-_]/g, ""));
}

function holdsCredentials(value: string): boolean {
    const url = URL.parse(value);
    if (url?.username || url?.password) return true;
    if (url && [...url.searchParams.keys()].some(isSensitiveName)) return true;
    // Without a host there is nothing to read credentials from reliably, so assume the worst.
    return !url?.host && /@|password\s*=/i.test(value);
}

function scrubAssignments(text: string): string {
    let scrubbed = "";
    let end = 0;
    for (const match of text.matchAll(ASSIGNED_NAME)) {
        const [assignment, name = ""] = match;
        const start = match.index + assignment.length;
        if (start < end || !isSensitiveName(name)) continue;
        ASSIGNED_VALUE.lastIndex = start;
        const value = ASSIGNED_VALUE.exec(text)?.[0];
        if (value === undefined) continue;
        scrubbed += text.slice(end, start) + REDACTED;
        end = start + value.length;
    }
    return scrubbed + text.slice(end);
}

function scrub(text: string): string {
    const withoutBearer = text.replace(URL_CREDENTIALS, `${REDACTED}@`).replace(BEARER_TOKEN, `$1${REDACTED}`);
    // Last, so "Authorization=Bearer x" loses the token and not only the word "Bearer".
    return scrubAssignments(withoutBearer);
}

// The message and stack of a line are free text, so no field name protects them.
function scrubText(fields: Record<string, unknown>): void {
    for (const name of ["message", "stack"]) {
        const text = fields[name];
        if (typeof text === "string") fields[name] = scrub(text);
    }
}

/** Copies an Error into a plain object, with the properties that a spread leaves out. */
function errorFields(error: Error): Record<string, unknown> {
    return {
        ...error,
        message: error.message,
        stack: error.stack,
        ...("cause" in error && { cause: error.cause }),
        ...(error instanceof AggregateError && { errors: error.errors as unknown[] }),
    };
}

// The same conversion JSON.stringify makes, so a URL object is checked as the text it becomes.
function toWritten(value: unknown): unknown {
    if (typeof value !== "object" || value === null) return value;
    return "toJSON" in value && typeof value.toJSON === "function" ? (value as { toJSON(): unknown }).toJSON() : value;
}

/**
 * Returns a redacted copy of a field value, and leaves the value itself as it is.
 * With inError, the value is part of an Error, so every string in it is searched for secrets.
 */
function redact(name: string, value: unknown, inError: boolean, ancestors: Set<object>): unknown {
    if (isSensitiveName(name)) return REDACTED;

    // An Error stays itself, because a toJSON of its own may leave out the message or the stack.
    const written = value instanceof Error ? value : toWritten(value);
    if (typeof written === "string") {
        if (/urls?$/i.test(name) && holdsCredentials(written)) return REDACTED;
        return inError ? scrub(written) : written;
    }
    // The JSON format would call a toJSON, and write what it returns without redaction.
    if (typeof written === "function") return undefined;
    if (typeof written !== "object" || written === null) return written;
    if (ancestors.has(written)) return "[Circular]";

    ancestors.add(written);
    const isError = written instanceof Error;
    const copy = Array.isArray(written)
        ? written.map((item: unknown) => redact(name, item, inError, ancestors))
        : Object.fromEntries(
              Object.entries(isError ? errorFields(written) : written).map(([key, item]) => [
                  key,
                  redact(key, item, inError || isError, ancestors),
              ]),
          );
    ancestors.delete(written);
    return copy;
}

// A format of the logger, so it runs once for every line, before any transport sees it.
const redaction = format((info) => {
    const ancestors = new Set<object>([info]);
    const copy = { ...info };
    // The second argument of a log call, as in logger.error('x', err).
    const [meta] = (info[SPLAT] ?? []) as unknown[];
    // winston makes an Error passed alone the line itself, or its message if the Error has no text.
    if (info instanceof Error) {
        Object.assign(copy, errorFields(info));
    } else if (info.message instanceof Error) {
        Object.assign(copy, errorFields(info.message), info, { message: info.message.message });
    }
    // winston merges a second argument into the line, but not the errors of an AggregateError.
    if (meta instanceof AggregateError) copy.errors = meta.errors;
    // winston can also merge an Error into the line and pass on only a plain object, as it does for a
    // child logger. Such a line still has a stack, and all its strings may come from the Error.
    const fromError = "stack" in copy || meta instanceof Error;
    for (const [key, value] of Object.entries(copy)) {
        copy[key] = redact(key, value, fromError, ancestors);
    }
    scrubText(copy);
    delete copy[SPLAT];
    return copy;
});

export const logger = createLogger({
    level: "info",
    // Redaction comes first: the later formats then write to the copy, not to the caller's object.
    format: format.combine(redaction(), format.timestamp(), format.json()),
    transports: [new transports.Console()],
});
