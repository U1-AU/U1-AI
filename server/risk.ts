export interface CommandRisk {
  riskLevel: 'modify' | 'danger';
  riskReasons: string[];
}

/** Programs that only look, build or test. Anything else that U1 doesn't know is said to be unknown. */
const KNOWN = new Set(
  `ls cat head tail less wc grep egrep rg ag find fd pwd echo printf date whoami which type file stat du df tree diff cmp sort uniq cut tr awk sed jq yq xargs tee test [ true false cd pushd popd export set env sleep basename dirname realpath readlink mkdir touch cp mv ln rm rmdir tar zip unzip gzip gunzip
  node npm npx pnpm yarn bun deno tsc tsx vite eslint prettier jest vitest playwright python python3 pip pip3 uv poetry pytest ruff mypy black ruby gem bundle rake go gofmt cargo rustc rustfmt make cmake ninja gcc clang java javac mvn gradle gradlew swift swiftc xcodebuild xcrun php composer dotnet
  git gh sqlite3 md5 shasum openssl base64 curl wget open seq time kill pkill lsof ps`.split(/\s+/),
);
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'fish']);
const INTERPRETERS = new Set([...SHELLS, 'python', 'python3', 'node', 'ruby', 'perl', 'php', 'osascript', 'deno', 'bun']);
/** Runs what follows it */
const WRAPPERS = new Set(['env', 'nohup', 'time', 'command', 'exec', 'builtin', 'nice', 'stdbuf', 'then', 'do', 'else', 'if', 'while', '!', '{', '(']);

/** Splits a line into its commands and their words. Quotes are respected, and what sits inside $( ) counts as well. */
function commandsOf(line: string): Array<{ words: string[]; piped: boolean }> {
  const commands: Array<{ words: string[]; piped: boolean }> = [];
  let words: string[] = [];
  let word: string | undefined;
  let quote = '';
  let piped = false;
  const endWord = () => {
    if (word !== undefined) words.push(word);
    word = undefined;
  };
  const endCommand = (pipe = false) => {
    endWord();
    if (words.length) commands.push({ words, piped });
    words = [];
    piped = pipe;
  };
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '\\' && quote !== "'" && i + 1 < line.length) word = (word ?? '') + line[(i += 1)];
    else if (quote) {
      if (char === quote) quote = '';
      else if (quote === '"' && char === '$' && line[i + 1] === '(') {
        const inner = inside(line, i + 2);
        commands.push(...commandsOf(inner));
        word = (word ?? '') + '$()';
        i += inner.length + 2;
      } else word = (word ?? '') + char;
    } else if (char === '"' || char === "'") {
      quote = char;
      word ??= '';
    } else if (char === '$' && line[i + 1] === '(') {
      const inner = inside(line, i + 2);
      commands.push(...commandsOf(inner));
      word = (word ?? '') + '$()';
      i += inner.length + 2;
    } else if (char === '`') {
      const end = line.indexOf('`', i + 1);
      const inner = line.slice(i + 1, end < 0 ? undefined : end);
      commands.push(...commandsOf(inner));
      word = (word ?? '') + '$()';
      i += inner.length + 1;
    } else if (char === '|' && line[i + 1] !== '|') endCommand(true);
    else if (';\n|()'.includes(char) || (char === '&' && line[i + 1] !== '>' && line[i - 1] !== '>')) endCommand();
    else if (/\s/.test(char)) endWord();
    else word = (word ?? '') + char;
  }
  endCommand();
  return commands;
}

function inside(line: string, from: number): string {
  let depth = 1;
  for (let i = from; i < line.length; i += 1) {
    if (line[i] === '(') depth += 1;
    if (line[i] === ')' && (depth -= 1) === 0) return line.slice(from, i);
  }
  return line.slice(from);
}

const flag = (args: string[], short: string, long?: string) =>
  args.some((arg) => (long && (arg === long || arg.startsWith(`${long}=`))) || (/^-[a-zA-Z]+$/.test(arg) && arg.includes(short)));

/** What this one command can break, in words that a person understands. */
function reasonsFor(program: string, args: string[], piped: boolean): string[] {
  const reasons: string[] = [];
  const say = (when: unknown, text: string) => when && reasons.push(text);
  const first = args.find((arg) => !arg.startsWith('-')) ?? '';
  const joined = args.join(' ');
  switch (program) {
    case 'sudo':
    case 'su':
    case 'doas':
      say(true, 'Runs with full control of this Mac');
      break;
    case 'rm':
    case 'srm':
      say(flag(args, 'r', '--recursive') || flag(args, 'R'), 'Deletes a whole folder');
      say(args.some((arg) => /[*?]/.test(arg)), 'Deletes every file that matches a pattern');
      break;
    case 'find':
    case 'fd':
      say(args.includes('-delete') || /-exec\w*\s+(\/bin\/)?rm\b|(^|\s)(-x|-X|--exec\S*)\s+rm\b/.test(joined), 'Deletes every file it finds');
      say(/-exec\w*\s+(?!grep|cat|ls|wc|head|tail|echo|rm\b)/.test(joined), 'Runs a command on every file it finds');
      break;
    case 'xargs':
      say(/(^|\s)(rm|sh|bash|zsh)(\s|$)/.test(joined), 'Runs a command on every item it is given');
      break;
    case 'git':
      say(first === 'clean' && !flag(args, 'n', '--dry-run'), 'Deletes files that Git doesn’t track');
      say(first === 'reset' && args.includes('--hard'), 'Discards changes that aren’t committed');
      say((first === 'checkout' || first === 'restore') && args.some((arg) => arg === '.' || arg === '--'), 'Discards changes that aren’t committed');
      say(first === 'push' && (flag(args, 'f', '--force') || joined.includes('--force') || joined.includes('--delete') || joined.includes(' :')), 'Overwrites or deletes work on the server');
      say(first === 'branch' && flag(args, 'D'), 'Deletes a branch with its work');
      say(first === 'stash' && /drop|clear/.test(joined), 'Deletes saved changes');
      say(/filter-branch|filter-repo/.test(first), 'Rewrites the history');
      say(/^(?:config|submodule)$/.test(first) || /(^|\s)-c\s/.test(joined), 'Changes how Git works');
      break;
    case 'chmod':
    case 'chown':
      say(/(^|\s)(0?777|a\+\S*w|o\+\S*w)/.test(joined) || flag(args, 'R', '--recursive'), 'Changes who may use many files');
      break;
    case 'curl':
    case 'wget':
      say(/(^|\s)(-d|--data\S*|-F|--form\S*|-T|--upload-file|--post-\w+)(\s|=)/.test(`${joined} `), 'Sends data to another computer');
      break;
    case 'npm':
    case 'pnpm':
    case 'yarn':
    case 'cargo':
    case 'gem':
    case 'twine':
      say(/^(publish|unpublish|push|upload|yank)$/.test(first), 'Publishes to the public');
      break;
    case 'npx':
    case 'bunx':
    case 'uvx':
      say(true, 'May download and run a program');
      break;
    case 'dd':
    case 'mkfs':
    case 'diskutil':
    case 'fdisk':
      say(program !== 'diskutil' || !/^(list|info)$/.test(first), 'Can erase a disk');
      break;
    case 'launchctl':
    case 'crontab':
    case 'defaults':
    case 'systemsetup':
    case 'csrutil':
    case 'spctl':
      say(true, 'Changes how this Mac works');
      break;
    case 'security':
      say(true, 'Reads or changes saved passwords');
      break;
    case 'shutdown':
    case 'reboot':
    case 'halt':
      say(true, 'Turns this Mac off');
      break;
    case 'killall':
      say(true, 'Closes other programs');
      break;
    case 'osascript':
      say(true, 'Controls other apps');
      break;
    case 'eval':
    case 'source':
    case '.':
      say(true, 'Runs text that can’t be checked beforehand');
      break;
    case 'ssh':
    case 'scp':
    case 'rsync':
    case 'nc':
      say(program !== 'rsync' || joined.includes(':') || joined.includes('--delete'), program === 'rsync' && joined.includes('--delete') ? 'Deletes files that the other side doesn’t have' : 'Connects to another computer');
      break;
    case 'truncate':
    case 'shred':
      say(true, 'Destroys what is in a file');
      break;
  }
  if (INTERPRETERS.has(program) && piped && (!first || first === '-')) reasons.push('Runs text that comes from another command');
  if (/^(python3?|node|ruby|perl|php|deno|bun)$/.test(program) && args.some((arg) => /^(-c|-e|--eval|-p)$/.test(arg)) && /rmtree|rmSync|unlink|os\.remove|rm_rf|child_process|subprocess|os\.system/.test(joined)) {
    reasons.push('Runs a script that deletes files or starts programs');
  }
  return reasons;
}

/** Judges a command by its parts, and says so when it doesn't know a program. */
export function assessCommandRisk(line: string, deep = 0): CommandRisk {
  const reasons = new Set<string>();
  const downloads = new Set<string>();
  let downloaded = false;
  for (const { words, piped } of commandsOf(line)) {
    let at = 0;
    while (at < words.length && (WRAPPERS.has(words[at]) || /^\w+=/.test(words[at]))) at += 1;
    const program = words[at]?.split('/').at(-1) ?? '';
    if (!program || /^(fi|done|esac|for|case|in|function|\}|\)|\d*[<>].*)$/.test(program)) continue;
    const args = words.slice(at + 1);
    for (const reason of reasonsFor(program, args, piped)) reasons.add(reason);
    if (program === 'curl' || program === 'wget') {
      downloaded = true;
      const target = args[args.findIndex((arg) => /^(-o|-O|--output|--output-document|>)$/.test(arg)) + 1];
      if (target) downloads.add(target.split('/').at(-1)!);
    }
    if (downloaded && ((INTERPRETERS.has(program) && args.length > 0) || downloads.has(program) || (program === 'chmod' && /x/.test(args[0] ?? '')))) {
      reasons.add('Runs something it just downloaded');
    }
    const shellText = SHELLS.has(program) && args.findIndex((arg) => /^-\w*c$/.test(arg));
    if (typeof shellText === 'number' && shellText >= 0 && deep < 3) {
      for (const reason of assessCommandRisk(args[shellText + 1] ?? '', deep + 1).riskReasons) reasons.add(reason);
    }
    if (!KNOWN.has(program) && !INTERPRETERS.has(program) && !words[at].startsWith('./') && !reasons.size) reasons.add(`U1 doesn’t know what “${program.slice(0, 40)}” does`);
  }
  if (/(^|[\s"'=>])\/(System|Library|etc|usr|bin|sbin|private)(\/|\s|$)/.test(line) && !/\/usr\/bin\/env|\/dev\/null/.test(line)) reasons.add('Uses a system folder');
  if (/\.ssh\b|\.aws\b|\.gnupg\b|\.netrc\b|Keychains/.test(line)) reasons.add('Uses a folder with keys or passwords');
  if (/>\s*~\/\.|>\s*\$HOME\/\./.test(line)) reasons.add('Changes your personal settings files');
  return { riskLevel: reasons.size ? 'danger' : 'modify', riskReasons: [...reasons] };
}
