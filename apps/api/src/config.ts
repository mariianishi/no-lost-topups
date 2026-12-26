import { err, ok, type Result } from 'neverthrow';

export function requireVariable(env: NodeJS.ProcessEnv, name: string): Result<string, Error> {
  const value = env[name];
  return value ? ok(value) : err(new Error(`${name} is not set, see .env.example`));
}
