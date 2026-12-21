import { execFile } from 'child_process';
import { promisify } from 'util';

const run = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string | null> {
  try {
    const { stdout } = await run('git', args, { cwd, maxBuffer: 16 * 1024 * 1024 });
    return stdout;
  } catch {
    return null; // not a repo, file untracked, or git missing
  }
}

/** Share of the file's current lines last authored by the configured git user, or null if unknown. */
export async function authorshipShare(repoRoot: string, relPath: string): Promise<number | null> {
  const email = (await git(repoRoot, ['config', 'user.email']))?.trim();
  if (!email) return null;
  const out = await git(repoRoot, ['blame', '--line-porcelain', '--', relPath]);
  if (!out) return null;
  const authors = out.split('\n').filter((l) => l.startsWith('author-mail '));
  if (authors.length === 0) return null;
  const mine = authors.filter((l) => l.toLowerCase().includes(`<${email.toLowerCase()}>`)).length;
  return mine / authors.length;
}

/** Own commits touching the file in the last `days` days. */
export async function recentCommits(repoRoot: string, relPath: string, days = 90): Promise<number> {
  const email = (await git(repoRoot, ['config', 'user.email']))?.trim();
  if (!email) return 0;
  const out = await git(repoRoot, ['log', `--since=${days}.days`, `--author=${email}`, '--format=%h', '--', relPath]);
  return out ? out.split('\n').filter(Boolean).length : 0;
}

/**
 * Time each file has been the active editor in this session.
 * Fed by editor focus events; no dependency on VS Code itself.
 */
export class DwellTracker {
  private totals = new Map<string, number>();
  private current: { file: string; since: number } | null = null;

  focus(file: string | null, now = Date.now()): void {
    if (this.current) {
      const prev = this.totals.get(this.current.file) ?? 0;
      this.totals.set(this.current.file, prev + (now - this.current.since));
    }
    this.current = file ? { file, since: now } : null;
  }

  minutes(file: string, now = Date.now()): number {
    let ms = this.totals.get(file) ?? 0;
    if (this.current?.file === file) ms += now - this.current.since;
    return ms / 60000;
  }
}
