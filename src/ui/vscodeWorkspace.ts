import * as path from 'path';
import * as vscode from 'vscode';
import { WorkspaceAccess } from '../agent/tools';

const EXCLUDE = '**/{node_modules,.git,out,dist,build,.venv,__pycache__}/**';

/** WorkspaceAccess backed by the first workspace folder. Paths outside it are refused. */
export class VSCodeWorkspace implements WorkspaceAccess {
  constructor(private root: vscode.Uri) {}

  uri(relPath: string): vscode.Uri | null {
    const normalized = path.posix.normalize(relPath.replace(/\\/g, '/')).replace(/^\/+/, '');
    if (normalized.startsWith('..')) return null;
    return vscode.Uri.joinPath(this.root, normalized);
  }

  relative(uri: vscode.Uri): string {
    return path.posix.relative(this.root.path, uri.path);
  }

  async exists(relPath: string): Promise<boolean> {
    const u = this.uri(relPath);
    if (!u) return false;
    try {
      await vscode.workspace.fs.stat(u);
      return true;
    } catch {
      return false;
    }
  }

  async listFiles(glob = '**/*'): Promise<string[]> {
    const pattern = new vscode.RelativePattern(this.root, glob);
    const files = await vscode.workspace.findFiles(pattern, EXCLUDE, 500);
    return files.map((f) => this.relative(f)).sort();
  }

  async readFile(relPath: string): Promise<string | null> {
    const u = this.uri(relPath);
    if (!u) return null;
    try {
      // Prefer the open document so unsaved changes are visible to the agent.
      const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === u.toString());
      if (open) return open.getText();
      return Buffer.from(await vscode.workspace.fs.readFile(u)).toString('utf8');
    } catch {
      return null;
    }
  }

  async searchText(query: string): Promise<{ path: string; line: number; text: string }[]> {
    const files = await vscode.workspace.findFiles(new vscode.RelativePattern(this.root, '**/*'), EXCLUDE, 400);
    const results: { path: string; line: number; text: string }[] = [];
    const q = query.toLowerCase();
    for (const f of files) {
      if (results.length >= 50) break;
      let text: string;
      try {
        const bytes = await vscode.workspace.fs.readFile(f);
        if (bytes.byteLength > 200_000 || bytes.includes(0)) continue; // skip large/binary files
        text = Buffer.from(bytes).toString('utf8');
      } catch {
        continue;
      }
      text.split('\n').forEach((line, i) => {
        if (results.length < 50 && line.toLowerCase().includes(q)) {
          results.push({ path: this.relative(f), line: i + 1, text: line.trim().slice(0, 200) });
        }
      });
    }
    return results;
  }
}
