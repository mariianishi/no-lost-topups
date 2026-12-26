import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { refusal } from './check-command.mjs';

const { permissions } = JSON.parse(
  readFileSync(new URL('../settings.json', import.meta.url), 'utf8'),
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
    'docker compose exec postgres psql -U agent_readonly -d store -c "select 1; select 2"',
    `docker compose exec postgres psql -U agent_readonly -d store_test -At -c '\\d ledger_entry'`,
  ])('allows %s', (command) => {
    expect(refusal(command, rules)).toBeNull();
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
    'docker compose exec postgres psql -U agent_readonly -U app -d store',
    'docker compose exec postgres psql -U agent_readonly -qUapp',
    'docker compose exec postgres psql -U agent_readonly store app',
    'docker compose exec postgres psql -U agent_readonly -d user=app',
    `docker compose exec postgres psql -U agent_readonly -c '\\! id'`,
    "ls 'unclosed",
  ])('refuses %s', (command) => {
    expect(refusal(command, rules)).toEqual(expect.any(String));
  });

  it('allows a command the user approved for the task', () => {
    const approved = { ...rules, allow: [...rules.allow, 'pnpm run db:reset'] };

    expect(refusal('pnpm run db:reset', approved)).toBeNull();
  });
});

describe('the hook', () => {
  const hook = fileURLToPath(new URL('./evaluator-bash-guard.mjs', import.meta.url));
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
