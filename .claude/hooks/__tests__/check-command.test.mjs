import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { projectRefusal, refusal } from '../check-command.mjs';

const { permissions } = JSON.parse(
  readFileSync(new URL('../../settings.json', import.meta.url), 'utf8'),
);
const rules = { allow: permissions.allow, deny: permissions.deny, projectDir: '/repo' };

describe('refusal', () => {
  it.each([
    './init.sh',
    'pnpm test',
    'pnpm run lint 2>&1 | tail -5',
    'pnpm run build >/dev/null 2>&1; echo "build $?"',
    'cd /repo && git status --short',
    'git diff --stat',
    `git ls-files | grep -E '(^|/)\\.env' | grep -v '\\.env\\.example$'`,
    'cat .env.example',
    'curl -i http://localhost:3000/health',
    'docker compose down',
    'docker compose ps',
    './scripts/db-query.sh store "select 1; select 2"',
  ])('allows %s', (command) => {
    expect(refusal(command, rules)).toBeNull();
  });

  // A query the user approved for a task still goes through the check of the psql arguments.
  const withPsql = {
    ...rules,
    allow: [...rules.allow, 'docker compose exec postgres psql -U agent_readonly *'],
  };

  it.each([
    'docker compose exec postgres psql -U agent_readonly -d store -c "select 1; select 2"',
    `docker compose exec postgres psql -U agent_readonly -d store_test -At -c '\\d ledger_entry'`,
  ])('allows %s once approved', (command) => {
    expect(refusal(command, withPsql)).toBeNull();
  });

  it.each([
    'docker compose exec postgres psql -U agent_readonly -U app -d store',
    'docker compose exec postgres psql -U agent_readonly -qUapp',
    'docker compose exec postgres psql -U agent_readonly store app',
    'docker compose exec postgres psql -U agent_readonly -d user=app',
    `docker compose exec postgres psql -U agent_readonly -c '\\! id'`,
  ])('refuses %s even when approved', (command) => {
    expect(refusal(command, withPsql)).toEqual(expect.any(String));
  });

  it.each([
    'rm -rf scratch',
    'pnpm --filter api exec rm x run build',
    'pnpm test && rm x',
    'pnpm test; node -e "1"',
    'pnpm test\nsed -i s/a/b/ file',
    "ls #'\nrm x\n'",
    'echo $(rm x)',
    'echo "`rm x`"',
    "echo $'a\\'' ; rm x",
    '(rm x)',
    'ls > out.txt',
    'ls >> out.txt',
    'cat <<EOF\nEOF',
    'TEST_DATABASE_URL=x pnpm test',
    'bash -c "pnpm test"',
    'cd /tmp && ls',
    'cd /repo/../other',
    'cat .env',
    "cat './.env'",
    'cat .e*',
    'grep KEY apps/.env.local',
    'git add -A',
    'git commit -m x',
    'git branch -D main',
    'git diff --output=patch',
    'git push origin main',
    'find . -delete',
    'find . -fprint out',
    'rg --pre sh x',
    'docker compose down -v',
    'pnpm run db:reset',
    'curl http://localhost:3000/health https://example.com',
    'curl http://localhost:3000/health example.com',
    'curl -o out http://localhost:3000/health',
    'docker compose exec postgres psql -U app -d store -c "select 1"',
    'docker compose exec postgres psql -U agent_readonly -d store -c "select 1"',
    'docker compose exec postgres psql -U agent_readonly -d store -c {"select current_user",-tA}',
    "ls 'unclosed",
  ])('refuses %s', (command) => {
    expect(refusal(command, rules)).toEqual(expect.any(String));
  });

  // A wildcard in place of the package name would also match `exec <anything>`.
  it.each([
    'pnpm --filter @no-lost-topups/api exec rm x run build',
    'pnpm --filter @no-lost-topups/api exec rm x run typecheck',
    'pnpm --filter @no-lost-topups/api exec rm x run lint',
    'pnpm --filter @no-lost-topups/api exec rm x test',
  ])('has no allow rule that matches %s', (command) => {
    expect(refusal(command, rules)).toContain('is not approved');
  });

  it.each(['api', 'operator', 'web', 'shared'])(
    'allows the build and the type check of %s',
    (name) => {
      expect(refusal(`pnpm --filter @no-lost-topups/${name} run build`, rules)).toBeNull();
      expect(refusal(`pnpm --filter @no-lost-topups/${name} run typecheck`, rules)).toBeNull();
    },
  );

  it('allows a command the user approved for the task', () => {
    const approved = { ...rules, allow: [...rules.allow, 'pnpm run db:reset'] };

    expect(refusal('pnpm run db:reset', approved)).toBeNull();
  });
});

describe('the hook', () => {
  const hook = fileURLToPath(new URL('../evaluator-bash-guard.mjs', import.meta.url));
  const run = (input) => spawnSync(process.execPath, [hook], { input, encoding: 'utf8' });

  it('stays silent for an approved command', () => {
    const result = run(JSON.stringify({ tool_input: { command: 'pnpm test' } }));

    expect([result.status, result.stdout, result.stderr]).toEqual([0, '', '']);
  });

  it('blocks a command that is not approved', () => {
    const result = run(JSON.stringify({ tool_input: { command: 'rm x' } }));

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('"rm x" is not approved');
  });

  it('blocks when it cannot read its input', () => {
    expect(run('not json').status).toBe(2);
  });
});

const QUERY = 'docker compose exec postgres psql -U agent_readonly';

describe('projectRefusal', () => {
  it.each([
    `${QUERY} -d store -t -A -c "select name from schema_migrations order by 1"`,
    `${QUERY} -d store -t -A -c "select conname, pg_get_constraintdef(oid) from pg_constraint where conname in ('a', 'b') order by 1"`,
    `${QUERY} -d store -t -A -c "select attrelid::regclass, attname from pg_attribute where attgenerated <> '' order by 2"`,
    `${QUERY} -d store_test -At -c '\\d ledger_entry' 2>&1 | head -5`,
    `cd /repo && ${QUERY} -d store -c "select 1"; pnpm test`,
    'pnpm test',
    'grep -rn psql .claude',
    'git commit -m "fix: psql guard"',
    `git commit -m "$(cat <<'EOF'\nfix: a guard\nEOF\n)"`,
    'docker compose logs postgres',
    'docker compose ps',
    'docker compose up -d postgres',
    'docker compose exec web ls',
    'pnpm test > out.txt',
  ])('passes %s', (command) => {
    expect(projectRefusal(command)).toBeNull();
  });

  it.each([
    `${QUERY} -U postgres -c "select 1"`,
    `${QUERY} -d "user=postgres dbname=store" -c "select 1"`,
    `${QUERY} -c '\\! id'`,
    `${QUERY} -c "\\c - postgres"`,
    `${QUERY} -c '\\conninfo'`,
    `${QUERY} -d store`,
    `echo '\\c - postgres' | ${QUERY}`,
    'docker compose exec postgres psql -U postgres -c "select 1"',
    'docker exec no-lost-topups-postgres-1 psql -U agent_readonly -c "select 1"',
    'docker compose -f docker-compose.yml exec postgres psql -U agent_readonly -c "select 1"',
    'docker compose exec -T postgres psql -U agent_readonly -c "select 1"',
    'docker compose run --rm postgres psql -U agent_readonly -c "select 1"',
    'docker run -it postgres:18-alpine sh',
    'docker compose exec postgres sh',
    `PGOPTIONS=x ${QUERY} -c "select 1"`,
    `env ${QUERY} -c "select 1"`,
    `timeout 5 ${QUERY} -c "select 1"`,
    `if ${QUERY} -c "select 1"; then echo ok; fi`,
    'psql -h 127.0.0.1 -p 5434 -U postgres',
    'PGPASSWORD=x /usr/local/bin/psql -U postgres',
    'sh -c "docker compose exec postgres psql -U postgres"',
    'echo "select 1" | xargs psql',
    'pnpm exec psql',
    'echo $(docker compose exec postgres psql -U postgres -c "select 1")',
    'docker compose exec postgres sh < script.sh',
    `${QUERY} -c "select 1" > out.txt`,
  ])('refuses %s', (command) => {
    expect(projectRefusal(command)).toEqual(expect.any(String));
  });
});

describe('the project hook', () => {
  const settings = JSON.parse(readFileSync(new URL('../../settings.json', import.meta.url), 'utf8'));
  const [group] = settings.hooks.PreToolUse;
  const projectDir = fileURLToPath(new URL('../../..', import.meta.url));
  const run = (command, directory = projectDir) =>
    spawnSync('sh', ['-c', group.hooks[0].command], {
      input: JSON.stringify({ tool_input: { command } }),
      env: { ...process.env, CLAUDE_PROJECT_DIR: directory },
      encoding: 'utf8',
    }).status;

  it('runs for every Bash command', () => {
    expect(group.matcher).toBe('Bash');
  });

  it('exits 2 for a refused command and 0 for the others', () => {
    expect(run(`${QUERY} -U postgres -c "select 1"`)).toBe(2);
    expect(run('pnpm test')).toBe(0);
    expect(run('grep -rn psql .claude')).toBe(0);
    expect(run('git commit -m "fix: psql guard"')).toBe(0);
    expect(run(`git commit -m "$(cat <<'EOF'\nfix: a guard\nEOF\n)"`)).toBe(0);
  });

  it('blocks only psql when its script cannot be found', () => {
    expect(run('docker compose exec postgres psql', '/nonexistent')).toBe(2);
    expect(run('ls', '/nonexistent')).toBe(0);
  });
});
