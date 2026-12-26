// PreToolUse hook of the evaluator, see .claude/agents/evaluator.md.
// Exit 0 leaves the command to the normal permission flow, and exit 2 blocks it.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { refusal } from './check-command.mjs';

function read(path) {
  return readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
}

try {
  const input = JSON.parse(readFileSync(0, 'utf8'));
  const { permissions } = JSON.parse(read('../settings.json'));
  // Commands the user approved for the current task, on top of the allow list.
  const approved = read('./evaluator-approved.txt')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));

  const reason = refusal(input.tool_input.command, {
    allow: [...permissions.allow.filter((rule) => rule.startsWith('Bash(')), ...approved],
    deny: permissions.deny,
    projectDir: fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, ''),
  });
  if (reason) {
    process.stderr.write(
      `Refused by the evaluator's command guard: ${reason}. ` +
        'Do not try another way. Report the step as not run, with this command.\n',
    );
    process.exitCode = 2;
  }
} catch (error) {
  process.stderr.write(`The evaluator's command guard failed, so nothing runs: ${error.message}\n`);
  process.exitCode = 2;
}
