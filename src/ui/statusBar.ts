import * as vscode from 'vscode';
import { Decision } from '../policy/types';

/** The always-visible dial in the status bar. Clicking it opens the override picker. */
export class DialStatusBar {
  private item: vscode.StatusBarItem;

  constructor() {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    this.item.command = 'delegationDials.setLevel';
    this.item.text = '$(dashboard) Dial: …';
    this.item.show();
  }

  update(d: Decision | null, fileLabel: string | null): void {
    if (!d) {
      this.item.text = '$(dashboard) Dial: –';
      this.item.tooltip = 'Open a file to see the delegation level.';
      return;
    }
    const who = d.overridden ? ' $(person)' : '';
    this.item.text = `$(dashboard) Dial ${d.level} · ${d.definition.name}${who}`;
    const md = new vscode.MarkdownString(
      [
        `**Delegation level ${d.level}: ${d.definition.name}**${fileLabel ? ` for \`${fileLabel}\`` : ''}`,
        '',
        ...d.reasons.map((r) => `- ${r}`),
        '',
        'Click to change the level. Run *Delegation Dials: Why this level?* for the full breakdown.',
      ].join('\n'),
    );
    this.item.tooltip = md;
  }

  dispose(): void {
    this.item.dispose();
  }
}
