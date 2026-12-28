import { err, ok, type Result } from 'neverthrow';

export function requireVariable(env: NodeJS.ProcessEnv, name: string): Result<string, Error> {
  const value = env[name];
  return value ? ok(value) : err(new Error(`${name} is not set, see .env.example`));
}

// Where docker-compose.yml publishes the mock operator on the host.
const DEFAULT_OPERATOR_URL = 'http://127.0.0.1:3001';

export function operatorUrl(env: NodeJS.ProcessEnv): string {
  return env.OPERATOR_URL || DEFAULT_OPERATOR_URL;
}
