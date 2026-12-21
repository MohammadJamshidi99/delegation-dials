import { ToolDef } from './provider';

/** Read access to the workspace, implemented by the VS Code layer (or a fake in tests). */
export interface WorkspaceAccess {
  listFiles(glob?: string): Promise<string[]>;
  readFile(relPath: string): Promise<string | null>;
  searchText(query: string): Promise<{ path: string; line: number; text: string }[]>;
}

/** A change the agent wants to make. It is never applied by the tool itself. */
export interface ProposedEdit {
  path: string;
  /** Exact text to replace; empty string means "create a new file". */
  oldText: string;
  newText: string;
  /** Agent's one-line reason, shown to the developer next to the diff. */
  rationale: string;
  /** Full file content before and after, filled in after validation. */
  before: string;
  after: string;
}

const readTools: ToolDef[] = [
  {
    name: 'list_files',
    description: 'List workspace files, optionally filtered by a glob such as "src/**/*.ts".',
    parameters: { type: 'object', properties: { glob: { type: 'string' } } },
  },
  {
    name: 'read_file',
    description: 'Read a workspace file by relative path.',
    parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  },
  {
    name: 'search_text',
    description: 'Find lines containing a plain-text query across the workspace.',
    parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
  },
];

const writeTool: ToolDef = {
  name: 'propose_edit',
  description:
    'Propose one change to one file. old_text must match the file exactly once; use an empty old_text to create a new file. Keep each edit small and focused.',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string' },
      old_text: { type: 'string' },
      new_text: { type: 'string' },
      rationale: { type: 'string', description: 'One sentence: why this change.' },
    },
    required: ['path', 'old_text', 'new_text', 'rationale'],
  },
};

/** Tools available at a level. Writing is withheld entirely below level 2, not just discouraged in the prompt. */
export function toolsFor(allowWrite: boolean): ToolDef[] {
  return allowWrite ? [...readTools, writeTool] : readTools;
}

export const readOnlyTools = readTools;

/**
 * Validate a propose_edit call and compute before/after contents. Returns an error string on failure.
 *
 * Matching is tolerant in two ways that small models need in practice:
 *  1. Line endings: files on Windows often use CRLF while models write LF.
 *  2. Whitespace: if the exact text is not found, lines are compared with
 *     leading/trailing spaces ignored, as long as exactly one region matches.
 * The file's original line endings are preserved in the result.
 */
export async function prepareEdit(
  ws: WorkspaceAccess,
  args: { path: string; old_text: string; new_text: string; rationale?: string },
): Promise<ProposedEdit | string> {
  const current = await ws.readFile(args.path);
  if (args.old_text === '') {
    if (current !== null) return `File ${args.path} already exists; provide old_text to edit it.`;
    return { path: args.path, oldText: '', newText: args.new_text, rationale: args.rationale ?? '', before: '', after: args.new_text };
  }
  if (current === null) return `File ${args.path} does not exist.`;

  const crlf = current.includes('\r\n');
  const lf = (s: string) => s.replace(/\r\n/g, '\n');
  const cur = lf(current);
  const oldText = lf(args.old_text);
  const newText = lf(args.new_text);

  let start = -1;
  let end = -1;
  const exact = cur.split(oldText).length - 1;
  if (exact > 1) return `old_text appears ${exact} times in ${args.path}; include more surrounding lines so it is unique.`;
  if (exact === 1) {
    start = cur.indexOf(oldText);
    end = start + oldText.length;
  } else {
    const lines = oldText.split('\n').map((l) => l.trim());
    while (lines.length && lines[0] === '') lines.shift();
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    if (lines.length === 0) return `old_text is empty after trimming whitespace.`;
    const pattern = lines.map((l) => `[ \\t]*${escapeRe(l)}[ \\t]*`).join('\\n');
    const matches = [...cur.matchAll(new RegExp(pattern, 'g'))];
    if (matches.length === 0) {
      return `old_text was not found in ${args.path}. Read the file again and copy the lines exactly, including indentation.`;
    }
    if (matches.length > 1) {
      return `old_text matches ${matches.length} places in ${args.path}; include more surrounding lines so it is unique.`;
    }
    start = matches[0].index!;
    end = start + matches[0][0].length;
  }

  let after = cur.slice(0, start) + newText + cur.slice(end);
  if (after === cur) {
    return `This edit changes nothing: new_text is identical to the text it replaces in ${args.path}. Make the actual change, or stop if none is needed.`;
  }
  if (crlf) after = after.replace(/\n/g, '\r\n');
  return {
    path: args.path,
    oldText: cur.slice(start, end),
    newText,
    rationale: args.rationale ?? '',
    before: current,
    after,
  };
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
