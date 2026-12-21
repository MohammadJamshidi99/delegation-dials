import * as path from 'path';

/**
 * Heuristic: does the file have tests next to it or in a parallel test folder?
 * `exists` is injected so this works with any file system (and in tests).
 */
export async function hasTestsNear(relPath: string, exists: (p: string) => Promise<boolean>): Promise<boolean> {
  const dir = path.posix.dirname(relPath.replace(/\\/g, '/'));
  const ext = path.posix.extname(relPath);
  const base = path.posix.basename(relPath, ext);
  if (/(\.test|\.spec)$|^test_|_test$/.test(base)) return true;

  const candidates = [
    `${dir}/${base}.test${ext}`,
    `${dir}/${base}.spec${ext}`,
    `${dir}/__tests__/${base}.test${ext}`,
    `${dir}/test_${base}${ext}`,
    `${dir}/${base}_test${ext}`,
    `tests/test_${base}${ext}`,
    `test/${base}.test${ext}`,
    `${dir.replace(/^src(\/|$)/, 'test$1')}/${base}.test${ext}`,
  ];
  for (const c of candidates) {
    if (await exists(path.posix.normalize(c))) return true;
  }
  return false;
}

/**
 * Rough estimate of how many files a task will touch, from its wording.
 * Deliberately simple and transparent; it is one input among four.
 */
export function estimateFiles(taskText: string): number {
  const mentioned = new Set(taskText.match(/[\w./-]+\.[a-z]{1,5}\b/gi) ?? []).size;
  const broad = /\b(all|every|across|everywhere|whole|entire|project-wide|refactor|rename)\b/i.test(taskText);
  return Math.max(1, mentioned, broad ? 4 : 1);
}

/** Workspace-relative file paths mentioned in the task text. */
export function mentionedPaths(taskText: string): string[] {
  return [...new Set(taskText.match(/[\w./-]+\.[a-z]{1,5}\b/gi) ?? [])];
}
