import * as vscode from 'vscode';
import { AgentUI } from '../agent/loop';
import { ProposedEdit } from '../agent/tools';
import { PlanResponse } from '../scaffolding/planGate';
import { VSCodeWorkspace } from './vscodeWorkspace';

export const PROPOSED_SCHEME = 'delegation-dials-proposed';

/** Serves the "after" side of proposed edits to VS Code's diff editor. */
export class ProposedContentProvider implements vscode.TextDocumentContentProvider {
  private contents = new Map<string, string>();
  private counter = 0;

  register(relPath: string, content: string): vscode.Uri {
    const uri = vscode.Uri.from({ scheme: PROPOSED_SCHEME, path: `/${relPath}`, query: String(++this.counter) });
    this.contents.set(uri.toString(), content);
    return uri;
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.contents.get(uri.toString()) ?? '';
  }
}

export class VSCodeAgentUI implements AgentUI {
  constructor(
    private out: vscode.OutputChannel,
    private ws: VSCodeWorkspace,
    private proposed: ProposedContentProvider,
  ) {}

  progress(text: string): void {
    this.out.appendLine(text);
  }

  async showAnswer(markdown: string): Promise<void> {
    this.out.appendLine('\n' + markdown + '\n');
    const doc = await vscode.workspace.openTextDocument({ content: markdown, language: 'markdown' });
    await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.Beside, preview: true, preserveFocus: true });
  }

  async reviewPlan(plan: string, round: number): Promise<PlanResponse> {
    this.out.appendLine(`\nProposed plan (round ${round}):\n${plan}\n`);
    const choice = await vscode.window.showInformationMessage(
      'The agent proposes this plan before writing any code:',
      { modal: true, detail: plan },
      'Accept plan',
      'Request changes',
    );
    if (choice === 'Accept plan') return { action: 'accept' };
    if (choice === 'Request changes') {
      const feedback = await vscode.window.showInputBox({ title: 'What should change in the plan?', ignoreFocusOut: true });
      return feedback ? { action: 'revise', feedback } : { action: 'cancel' };
    }
    return { action: 'cancel' };
  }

  async reviewEdit(edit: ProposedEdit): Promise<{ accepted: boolean; feedback?: string }> {
    const original = this.ws.uri(edit.path);
    const left = edit.before === '' || !original ? this.proposed.register(`${edit.path} (new)`, '') : original;
    const right = this.proposed.register(edit.path, edit.after);
    await vscode.commands.executeCommand('vscode.diff', left, right, `Proposed: ${edit.path}`, { preview: true });

    const choice = await vscode.window.showInformationMessage(
      `Apply this edit to ${edit.path}?${edit.rationale ? ` Reason: ${edit.rationale}` : ''}`,
      'Accept',
      'Reject',
      'Reject with feedback',
    );
    if (choice === 'Accept') return { accepted: true };
    if (choice === 'Reject with feedback') {
      const feedback = await vscode.window.showInputBox({ title: 'What should the agent do differently?', ignoreFocusOut: true });
      return { accepted: false, feedback };
    }
    return { accepted: false };
  }

  async applyEdit(edit: ProposedEdit): Promise<void> {
    const uri = this.ws.uri(edit.path);
    if (!uri) throw new Error(`Refusing to write outside the workspace: ${edit.path}`);
    const we = new vscode.WorkspaceEdit();
    if (edit.before === '') {
      we.createFile(uri, { ignoreIfExists: false });
      we.insert(uri, new vscode.Position(0, 0), edit.after);
    } else {
      const doc = await vscode.workspace.openTextDocument(uri);
      we.replace(uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), edit.after);
    }
    await vscode.workspace.applyEdit(we);
    const doc = await vscode.workspace.openTextDocument(uri);
    await doc.save();
    this.out.appendLine(`✓ Applied edit to ${edit.path}`);
  }

  async askQuestion(question: string): Promise<string | undefined> {
    this.out.appendLine(`\nQuick check: ${question}`);
    return vscode.window.showInputBox({
      title: 'Quick check on the change',
      prompt: question,
      placeHolder: 'Answer in a sentence (Esc to skip)',
      ignoreFocusOut: true,
    });
  }

  async showFeedback(correct: boolean, feedback: string, canDispute: boolean): Promise<boolean> {
    this.out.appendLine(`${correct ? '✓' : '•'} ${feedback}`);
    const disputeLabel = correct ? 'Actually, I was wrong' : 'I think my answer was right';
    const choice = await vscode.window.showInformationMessage(
      `${correct ? '✓ Right.' : 'Worth a second look:'} ${feedback}`,
      ...(canDispute ? [disputeLabel] : []),
    );
    const disputed = choice === disputeLabel;
    if (disputed) this.out.appendLine('  ↳ You disputed the grading; your verdict counts and the dispute is logged.');
    return disputed;
  }
}
