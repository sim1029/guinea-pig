// Read-only view of the app's source, so the agent can learn what a feature is
// *supposed* to do. Shallow-clones the repo to a temp dir and exposes three
// tools. All tools are read-only and confined to that dir.
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const MAX_OUTPUT = 12_000; // chars returned to the model per call
const MAX_LINES = 400;

export const CODEBASE_TOOLS = [
  {
    name: 'list_files',
    description: 'List the entries of a directory in the app\'s source repo (directories end in "/"). Use "." for the root.',
    input_schema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  },
  {
    name: 'read_file',
    description: `Read a source file with line numbers. Returns at most ${MAX_LINES} lines; use start/end (1-based, inclusive) for more.`,
    input_schema: {
      type: 'object',
      properties: { path: { type: 'string' }, start: { type: 'integer' }, end: { type: 'integer' } },
      required: ['path'],
    },
  },
  {
    name: 'search_code',
    description: 'Search the source repo with `git grep -E` (extended regex). Returns path:line:text matches.',
    input_schema: { type: 'object', properties: { pattern: { type: 'string' } }, required: ['pattern'] },
  },
] as const;

export type Repo = { run(name: string, input: Record<string, any>): Promise<string>; cleanup(): Promise<void> };

export async function openRepo(repoUrl: string): Promise<Repo> {
  const dir = await mkdtemp(join(tmpdir(), 'guinea-pig-repo-'));
  const cleanup = () => rm(dir, { recursive: true, force: true });
  try {
    // execFile (no shell) + `--` so a hostile URL can't inject flags or commands.
    // GIT_TERMINAL_PROMPT=0: fail fast on private repos instead of hanging on a password prompt.
    await run('git', ['clone', '--depth', '1', '--quiet', '--', repoUrl, dir], {
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      timeout: 120_000,
    });
  } catch (e) {
    await cleanup();
    throw new Error(`could not clone ${repoUrl}: ${(e as Error).message.split('\n')[0]}`);
  }
  const root = await realpath(dir);

  // Resolve symlinks before checking containment, so a link inside the repo can't point out of it.
  async function safe(path: string): Promise<string> {
    const real = await realpath(join(root, path));
    const rel = relative(root, real);
    if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw new Error(`path escapes the repository: ${path}`);
    if (rel.split(sep)[0] === '.git') throw new Error('.git is off limits'); // may hold clone credentials
    return real;
  }
  const cap = (s: string) => (s.length > MAX_OUTPUT ? s.slice(0, MAX_OUTPUT) + '\n…(truncated)' : s);

  return {
    cleanup,
    async run(name, input) {
      switch (name) {
        case 'list_files': {
          const entries = await readdir(await safe(String(input.path)), { withFileTypes: true });
          return cap(entries.filter((e) => e.name !== '.git').map((e) => e.name + (e.isDirectory() ? sep : '')).sort().join('\n') || '(empty)');
        }
        case 'read_file': {
          const lines = (await readFile(await safe(String(input.path)), 'utf8')).split('\n');
          const start = Math.max(1, input.start ?? 1);
          const end = Math.min(lines.length, input.end ?? start + MAX_LINES - 1, start + MAX_LINES - 1);
          const body = lines.slice(start - 1, end).map((l, i) => `${start + i}\t${l}`).join('\n');
          return cap(`${body}\n[lines ${start}-${end} of ${lines.length}]`);
        }
        case 'search_code': {
          try {
            const { stdout } = await run('git', ['grep', '-n', '-I', '-E', '-e', String(input.pattern), '--'], { cwd: root, maxBuffer: 5_000_000 });
            return cap(stdout.split('\n').slice(0, 100).join('\n'));
          } catch (e) {
            if ((e as { code?: number }).code === 1) return 'no matches'; // git grep: 1 = no match
            throw e;
          }
        }
        default: throw new Error(`unknown tool: ${name}`);
      }
    },
  };
}
