import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../../../scripts/db-query.sh', import.meta.url));

describe('scripts/db-query.sh', () => {
  let bin;

  // A docker that prints its arguments, so the tests need no stack.
  beforeAll(() => {
    bin = mkdtempSync(join(tmpdir(), 'db-query-'));
    writeFileSync(join(bin, 'docker'), '#!/bin/sh\nprintf \'%s\\n\' "$@"\n', { mode: 0o755 });
  });

  afterAll(() => {
    rmSync(bin, { recursive: true, force: true });
  });

  const run = (args) =>
    spawnSync(script, args, {
      env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` },
      encoding: 'utf8',
    });

  it.each(['store', 'store_test'])('queries %s as agent_readonly', (database) => {
    const result = run([database, 'select current_user']);

    expect(result.status).toBe(0);
    expect(result.stdout.split('\n')).toEqual([
      ...'compose exec -T postgres psql -X -U agent_readonly -d'.split(' '),
      database,
      '-c',
      'select current_user',
      '',
    ]);
  });

  it.each([
    [[]],
    [['store']],
    [['store', 'select 1', '-Upostgres']],
    [['postgres', 'select 1']],
    [['user=postgres', 'select 1']],
    [['store', '\\! id']],
    [['store', "select '\\'"]],
  ])('refuses %j without calling docker', (args) => {
    const result = run(args);

    expect(result.status).toBe(2);
    expect(result.stdout).toBe('');
  });
});
