export function toError(cause: unknown): Error {
  return cause instanceof Error ? cause : new Error(String(cause));
}

/** Says what failed, and keeps the original error as the cause. */
export function wrapError(context: string) {
  return (cause: unknown): Error =>
    new Error(`${context}: ${toError(cause).message}`, { cause: toError(cause) });
}
