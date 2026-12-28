// PreToolUse hook for every agent, see .claude/settings.json. It keeps psql on agent_readonly.
// Exit 0 leaves the command to the normal permission flow, and exit 2 blocks it.
// Any other exit is a broken guard, and the hook command then blocks what mentions psql.
import { readFileSync } from 'node:fs';
import { projectRefusal } from './check-command.mjs';

const input = JSON.parse(readFileSync(0, 'utf8'));
const reason = projectRefusal(input.tool_input.command);
if (reason) {
  process.stderr.write(
    `Refused by the project's psql guard: ${reason}. ` +
      'Agents query Postgres only as agent_readonly. Do not try another way.\n',
  );
  process.exitCode = 2;
}
