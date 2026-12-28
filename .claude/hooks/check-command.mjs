// Decides whether a Bash command may run: `refusal` for the evaluator, and `projectRefusal` for
// every agent. Both read the shape of the command, so they stop an agent that strays, and are not a
// sandbox against a hostile one. What they cannot read with certainty, they refuse.

const QUOTES_BASH_READS_DIFFERENTLY = /^\$['"]/;
const HARMLESS_REDIRECT = /^(>>?\s*\/dev\/null|>&[12])(?=$|[\s;&|])/;

/** Splits a command line into simple commands, each a list of words with the quotes removed. */
export function splitCommand(command) {
  const commands = [];
  let words = [];
  let word = null;
  let quote = null;

  const add = (text) => {
    word = (word ?? '') + text;
  };
  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) commands.push(words);
    words = [];
  };

  for (let i = 0; i < command.length; i += 1) {
    const char = command[i];
    const rest = command.slice(i);

    if (quote === "'") {
      if (char === "'") quote = null;
      else add(char);
      continue;
    }
    if (char === '`' || rest.startsWith('$(')) throw new Error('command substitution');
    if (char === '\\') {
      const next = command[i + 1] ?? '';
      // Inside double quotes a backslash only escapes these.
      if (quote === '"' && !['"', '\\', '$', '\n'].includes(next)) add('\\');
      else {
        if (next !== '\n') add(next);
        i += 1;
      }
      continue;
    }
    if (quote === '"') {
      if (char === '"') quote = null;
      else add(char);
      continue;
    }

    if (QUOTES_BASH_READS_DIFFERENTLY.test(rest)) throw new Error("$' or $\" quoting");
    if (char === "'" || char === '"') {
      quote = char;
      add('');
    } else if (char === ' ' || char === '\t') {
      endWord();
    } else if (char === '#' && word === null) {
      const end = rest.indexOf('\n');
      i += end === -1 ? rest.length : end - 1;
    } else if (char === '>' || rest.startsWith('&>')) {
      const redirect = HARMLESS_REDIRECT.exec(char === '&' ? rest.slice(1) : rest);
      if (!redirect) throw new Error('writing to a file');
      // The file descriptor in front of it, as in 2>&1.
      if (word === '1' || word === '2') word = null;
      endWord();
      i += redirect[0].length - (char === '&' ? 0 : 1);
    } else if (char === '<') {
      throw new Error('input redirection');
    } else if (char === '(' || char === ')') {
      throw new Error('a subshell');
    } else if (char === '\n' || char === ';' || char === '|' || char === '&') {
      endCommand();
    } else {
      add(char);
    }
  }
  if (quote) throw new Error('a quote that is not closed');
  endCommand();
  return commands;
}

/** Turns `Bash(ls *)` into a test of a command line, as the permission lists read it. */
function toPattern(rule) {
  const body = rule.startsWith('Bash(') ? rule.slice(5, -1) : rule;
  const escaped = body.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  // A trailing " *" also matches the command without arguments.
  const source = escaped.replace(/ \*$/, '( [\\s\\S]*)?').replace(/(?<!\])\*/g, '[\\s\\S]*');
  return new RegExp(`^${source}$`);
}

const ENV_FILE = /(^|[/=@:])\.(env(?!\.example$)($|\.)|e[a-z]*[*?[])/;

const READONLY_PSQL = 'docker compose exec postgres psql -U agent_readonly';

/** Why this is not a query as agent_readonly, or null if it is one. */
function psqlProblem(words) {
  if (words.slice(0, 7).join(' ') !== READONLY_PSQL) {
    return `psql or a postgres container command other than "${READONLY_PSQL}"`;
  }
  const args = words.slice(7);
  // Without -c, psql reads commands from its input, which can change the user.
  if (!args.includes('-c')) return 'psql without -c';
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '-d' && ['store', 'store_test', 'postgres'].includes(args[i + 1])) i += 1;
    else if (arg === '-c' && args[i + 1] !== undefined) {
      const sql = args[i + 1].trim();
      if (sql.startsWith('\\') && !/^\\(d[a-zA-Z+]*|l\+?)( [\w."*]+)?$/.test(sql)) {
        return 'this psql backslash command';
      }
      i += 1;
    } else if (!/^-[tAqx]+$/.test(arg)) return `the psql argument "${arg}"`;
  }
  return null;
}

function checkCurl(args) {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (/^-[isSfvI]+$/.test(arg)) continue;
    if (arg === '--max-time' || arg === '-m') i += 1;
    else if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+(\/[^@]*)?$/.test(arg)) {
      return `the curl argument "${arg}"`;
    }
  }
  return null;
}

/** Rules that a pattern on the start of a command cannot express. */
function checkArguments(words) {
  const [program, ...args] = words;
  const envFile = words.find((word) => ENV_FILE.test(word));
  if (envFile) return `the env file "${envFile}"`;

  if (program === 'git') {
    const [subcommand, ...rest] = args;
    if (['add', 'commit', 'switch', 'restore'].includes(subcommand)) {
      return `git ${subcommand}, because the evaluator changes nothing`;
    }
    if (subcommand === 'branch' && !rest.every((a) => /^(-a|-r|-v+|--list|--show-current)$/.test(a))) {
      return 'git branch that changes a branch';
    }
    if (rest.some((a) => a.startsWith('--output'))) return 'writing to a file';
  }
  if (program === 'find' && args.some((a) => /^-(delete|exec|execdir|ok|okdir|fls|fprint)/.test(a))) {
    return 'find that changes or runs something';
  }
  if (program === 'rg' && args.some((a) => a.startsWith('--pre'))) return 'rg --pre';
  // `pnpm --filter * run` would otherwise match `pnpm --filter x exec <anything> run`.
  if (program === 'pnpm' && args[0] === '--filter' && !['run', 'test'].includes(args[2])) {
    return 'pnpm --filter with anything but run or test';
  }
  if (program === 'curl') return checkCurl(args);
  // The allow rule has fixed `-U agent_readonly`, and nothing after it may change the user.
  if (words.slice(0, 5).join(' ') === 'docker compose exec postgres psql') return psqlProblem(words);
  return null;
}

function isInside(directory, path) {
  return (path === directory || path.startsWith(`${directory}/`)) && !path.split('/').includes('..');
}

/** Returns why the command is refused, or null if the evaluator may run it. */
export function refusal(command, { allow, deny, projectDir }) {
  let commands;
  try {
    commands = splitCommand(command);
  } catch (error) {
    return `${error.message} is not allowed`;
  }
  const allowed = allow.map(toPattern);
  const denied = deny.filter((rule) => rule.startsWith('Bash(')).map(toPattern);

  for (const words of commands) {
    const line = words.join(' ');
    // Harmless, and needed to label output and to start in the project.
    if (words[0] === 'echo') continue;
    if (words[0] === 'cd' && words.length === 2 && isInside(projectDir, words[1])) continue;

    if (denied.some((pattern) => pattern.test(line))) return `"${line}" is on the deny list`;
    if (!allowed.some((pattern) => pattern.test(line))) return `"${line}" is not approved`;
    const problem = checkArguments(words);
    if (problem) return `${problem} is not allowed`;
  }
  return null;
}

/** Words that run the command that follows them. */
const LAUNCHERS = new Set(
  '! { if then elif else do while until time env command exec nohup nice sudo timeout xargs sh bash zsh eval ssh npx'.split(
    ' ',
  ),
);

function reachesPostgres(text) {
  return (
    /\bpsql\b/.test(text) ||
    (/\bdocker\b/.test(text) && /\b(exec|run)\b/.test(text) && text.includes('postgres'))
  );
}

/** Returns why no agent may run the command, or null. It only looks at ways into Postgres. */
export function projectRefusal(command) {
  let commands;
  try {
    commands = splitCommand(command);
  } catch (error) {
    return reachesPostgres(command) ? `${error.message} in a command that reaches Postgres` : null;
  }

  for (const words of commands) {
    const program = words[0].split('/').pop();
    if (program === 'docker' || program === 'docker-compose') {
      const entersContainer = words.some((word) => word === 'exec' || word === 'run');
      if (entersContainer && words.some((word) => /postgres|psql/.test(word))) {
        const problem = psqlProblem(words);
        if (problem) return problem;
      }
      continue;
    }
    const launches =
      LAUNCHERS.has(program) ||
      /^[A-Za-z_]\w*=/.test(words[0]) ||
      (program === 'pnpm' && ['exec', 'dlx'].includes(words[1])) ||
      (program === 'find' && words.some((word) => /^-(exec|execdir|ok|okdir)$/.test(word)));
    if (program === 'psql' || (launches && reachesPostgres(words.join(' ')))) {
      return `psql other than "${READONLY_PSQL}"`;
    }
  }
  return null;
}
