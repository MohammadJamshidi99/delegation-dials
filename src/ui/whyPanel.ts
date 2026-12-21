import * as vscode from 'vscode';
import { Decision, Score } from '../policy/types';

/** "Why this level?" A transparent breakdown of every factor behind the current decision. */
export function showWhyPanel(d: Decision, fileLabel: string | null): void {
  const panel = vscode.window.createWebviewPanel('delegationDialsWhy', 'Why this level?', vscode.ViewColumn.Beside, {});
  panel.webview.html = render(d, fileLabel);
}

function render(d: Decision, fileLabel: string | null): string {
  const table = (title: string, s: Score) => `
    <h3>${esc(title)}: ${pct(s.value)}</h3>
    <table>
      <tr><th>Factor</th><th>Value</th><th>Weight</th><th>Observation</th></tr>
      ${s.contributions
        .map((c) => `<tr><td>${esc(c.factor)}</td><td>${pct(c.value)}</td><td>${c.weight.toFixed(2)}</td><td>${esc(c.note)}</td></tr>`)
        .join('')}
    </table>`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';">
  <style>
    body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 0 16px; line-height: 1.5; }
    table { border-collapse: collapse; width: 100%; margin-bottom: 16px; }
    th, td { text-align: left; padding: 4px 8px; border-bottom: 1px solid var(--vscode-panel-border); }
    .level { font-size: 1.4em; font-weight: 600; }
    .muted { opacity: 0.75; }
  </style></head><body>
    <p class="level">Level ${d.level}: ${esc(d.definition.name)}</p>
    <p class="muted">${fileLabel ? `For ${esc(fileLabel)}. ` : ''}${
      d.overridden ? `You chose this level; the policy suggested level ${d.suggestedLevel}.` : 'Chosen automatically. You can override it any time from the status bar.'
    }</p>
    <ul>${d.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
    <p>
      Agent may change files: <b>${d.definition.allowWrite ? 'yes' : 'no'}</b> ·
      Plan first: <b>${d.planGate ? 'yes' : 'no'}</b> ·
      Review each edit: <b>${d.reviewEachEdit ? 'yes' : 'no'}</b> ·
      Explanations: <b>${d.definition.explanation}</b>
    </p>
    ${table('Familiarity', d.familiarity)}
    ${table('Risk', d.risk)}
    <p class="muted">All rules live in a readable policy file (policy/default-policy.yaml), and a workspace can override them in .delegation-dials/policy.yaml.</p>
  </body></html>`;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
