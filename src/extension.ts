import * as path from 'path';
import * as vscode from 'vscode';
import { runAgent } from './agent/loop';
import { OpenAICompatibleProvider } from './agent/provider';
import { FadingTracker } from './policy/fading';
import { defaultPolicyPath, loadPolicy } from './policy/loadPolicy';
import { decide } from './policy/policy';
import { Decision, Level, Policy } from './policy/types';
import { authorshipShare, DwellTracker, recentCommits } from './signals/familiarity';
import { estimateFiles, hasTestsNear, mentionedPaths } from './signals/risk';
import { EventLogger } from './telemetry/logger';
import { DialStatusBar } from './ui/statusBar';
import { PROPOSED_SCHEME, ProposedContentProvider, VSCodeAgentUI } from './ui/vscodeAgentUI';
import { VSCodeWorkspace } from './ui/vscodeWorkspace';
import { showWhyPanel } from './ui/whyPanel';

const OVERRIDE_KEY = 'delegationDials.override';
const SECRET_KEY = 'delegationDials.apiKey';

export function activate(context: vscode.ExtensionContext): void {
  const folder = vscode.workspace.workspaceFolders?.[0];
  const out = vscode.window.createOutputChannel('Delegation Dials');
  const statusBar = new DialStatusBar();
  context.subscriptions.push(out, statusBar);
  if (!folder) {
    statusBar.update(null, null);
    return;
  }

  const root = folder.uri.fsPath;
  const ws = new VSCodeWorkspace(folder.uri);
  const proposed = new ProposedContentProvider();
  context.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider(PROPOSED_SCHEME, proposed));

  const policyOverridePath = path.join(root, '.delegation-dials', 'policy.yaml');
  let policy: Policy = loadPolicy(defaultPolicyPath(context.extensionPath), policyOverridePath);

  const cfg = () => vscode.workspace.getConfiguration('delegationDials');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const logger = new EventLogger(
    path.join(context.globalStorageUri.fsPath, 'logs', `session-${stamp}.jsonl`),
    cfg().get<string>('telemetry.participantId', ''),
    cfg().get<boolean>('telemetry.enabled', true),
  );
  logger.log('session_start', { policyOverride: require('fs').existsSync(policyOverridePath) });

  const fading = new FadingTracker(policy);
  const dwell = new DwellTracker();
  let override: Level | null = context.workspaceState.get<Level | null>(OVERRIDE_KEY, null);
  let lastDecision: Decision | null = null;
  let running = false;
  let currentProvider: OpenAICompatibleProvider | null = null;

  // The last workspace code file the developer focused. Focusing the Output panel,
  // a diff view or a settings page should not blank the dial, so those are ignored.
  let lastFile: string | null = null;
  const currentWorkspaceFile = (): string | null => {
    const doc = vscode.window.activeTextEditor?.document;
    if (!doc || doc.uri.scheme !== 'file') return null;
    if (!doc.uri.fsPath.toLowerCase().startsWith(root.toLowerCase())) return null;
    return ws.relative(doc.uri);
  };
  const activeRelPath = (): string | null => {
    const f = currentWorkspaceFile();
    if (f) lastFile = f;
    return lastFile;
  };

  const computeDecision = async (taskText: string): Promise<{ decision: Decision; file: string | null }> => {
    const file = activeRelPath();
    const paths = [...(file ? [file] : []), ...mentionedPaths(taskText)];
    const decision = decide(
      {
        authorshipShare: file ? await authorshipShare(root, file) : null,
        recentCommits: file ? await recentCommits(root, file) : 0,
        dwellMinutes: file ? dwell.minutes(file) : 0,
        comprehensionAccuracy: file ? fading.accuracy(file) : null,
      },
      {
        paths,
        taskText,
        estimatedFiles: estimateFiles(taskText),
        hasTests: file ? await hasTestsNear(file, (p) => ws.exists(p)) : false,
      },
      policy,
      override,
    );
    return { decision, file };
  };

  const refresh = async () => {
    const { decision, file } = await computeDecision('');
    lastDecision = decision;
    statusBar.update(file ? decision : null, file);
  };

  // Track dwell time and keep the dial current as the developer moves between files.
  let timer: NodeJS.Timeout | undefined;
  const scheduleRefresh = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void refresh(), 300);
  };
  dwell.focus(activeRelPath());
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(() => {
      // Only real code files change dwell time and the dial.
      if (currentWorkspaceFile() === null) return;
      // Waiting for the agent is not familiarity: dwell only counts while no task runs.
      dwell.focus(running ? null : activeRelPath());
      scheduleRefresh();
    }),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (doc.uri.fsPath === policyOverridePath) {
        policy = loadPolicy(defaultPolicyPath(context.extensionPath), policyOverridePath);
        logger.log('policy_reloaded');
      }
      scheduleRefresh();
    }),
    { dispose: () => clearTimeout(timer) },
  );
  void refresh();

  context.subscriptions.push(
    vscode.commands.registerCommand('delegationDials.runTask', async () => {
      if (running) {
        const choice = await vscode.window.showWarningMessage('The agent is already working on a task.', 'Stop it');
        if (choice === 'Stop it') {
          currentProvider?.cancel();
          running = false;
          out.appendLine('✗ Stopped by the developer.');
          logger.log('task_cancelled_by_user');
        }
        return;
      }
      const task = await vscode.window.showInputBox({
        title: 'What should the agent help with?',
        placeHolder: 'e.g. Add input validation to the signup handler',
        ignoreFocusOut: true,
      });
      if (!task) return;

      const { decision, file } = await computeDecision(task);
      lastDecision = decision;
      statusBar.update(decision, file);

      const baseUrl = cfg().get<string>('provider.baseUrl', 'http://127.0.0.1:11434/v1');
      const model = cfg().get<string>('provider.model', 'qwen2.5-coder:7b');
      const apiKey = await context.secrets.get(SECRET_KEY);
      const provider = new OpenAICompatibleProvider(
        baseUrl,
        model,
        apiKey,
        cfg().get<number>('provider.timeoutSeconds', 300) * 1000,
        cfg().get<number>('provider.maxTokens', 1200),
      );
      currentProvider = provider;
      const ui = new VSCodeAgentUI(out, ws, proposed);

      out.show(true);
      out.appendLine(`\n━━ Task ━━ ${task}`);
      decision.reasons.forEach((r) => out.appendLine(`  · ${r}`));

      running = true;
      dwell.focus(null); // pause dwell time while the agent works
      out.appendLine(`Model: ${model} at ${baseUrl}`);
      try {
        await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: `Delegation Dials · level ${decision.level}`,
            cancellable: true,
          },
          async (progress, token) => {
            token.onCancellationRequested(() => {
              provider.cancel();
              logger.log('task_cancelled_by_user');
            });
            // Mirror agent progress into the notification so it never looks frozen.
            const progressUi = Object.assign(Object.create(Object.getPrototypeOf(ui)), ui, {
              progress: (text: string) => {
                ui.progress(text);
                progress.report({ message: text });
              },
            });
            progress.report({ message: 'Waiting for the model (the first reply can take a minute)…' });
            const res = await runAgent(task, decision, file, { provider, workspace: ws, ui: progressUi, logger, fading });
            out.appendLine(
              `━━ ${res.status} · ${res.editsApplied} edit(s) applied, ${res.editsRejected} rejected, ${res.checksAsked} check(s) ━━`,
            );
          },
        );
      } catch (err: any) {
        const message = String(err?.message ?? err);
        logger.log('error', { message: message.slice(0, 200) });
        out.appendLine(`✗ ${message}`);
        if (message !== 'Cancelled.') vscode.window.showErrorMessage(`Delegation Dials: ${message}`);
      } finally {
        running = false;
        dwell.focus(activeRelPath()); // resume dwell time
        void refresh();
      }
    }),

    vscode.commands.registerCommand('delegationDials.setLevel', async () => {
      const suggested = lastDecision?.suggestedLevel;
      const items: (vscode.QuickPickItem & { level: Level | null })[] = [
        { label: '$(sync) Automatic', description: suggested !== undefined ? `policy currently suggests ${suggested}` : '', level: null },
        ...([0, 1, 2, 3] as Level[]).map((l) => ({
          label: `${l} · ${policy.levelDefinitions[l].name}`,
          description: policy.levelDefinitions[l].allowWrite ? 'agent edits files' : 'you write the code',
          level: l,
        })),
      ];
      const pick = await vscode.window.showQuickPick(items, { title: 'Delegation level', placeHolder: 'How much should the agent do?' });
      if (!pick) return;
      logger.log('override_set', { from: override, to: pick.level, suggested: suggested ?? null });
      override = pick.level;
      await context.workspaceState.update(OVERRIDE_KEY, override);
      await refresh();
    }),

    vscode.commands.registerCommand('delegationDials.why', async () => {
      await refresh();
      if (!lastDecision) return;
      logger.log('why_opened', { level: lastDecision.level });
      showWhyPanel(lastDecision, activeRelPath());
    }),

    vscode.commands.registerCommand('delegationDials.setApiKey', async () => {
      const key = await vscode.window.showInputBox({ title: 'API key for the configured endpoint', password: true, ignoreFocusOut: true });
      if (key !== undefined) {
        await context.secrets.store(SECRET_KEY, key);
        vscode.window.showInformationMessage('API key saved in VS Code secret storage.');
      }
    }),

    vscode.commands.registerCommand('delegationDials.openLog', async () => {
      try {
        await vscode.window.showTextDocument(vscode.Uri.file(logger.file));
      } catch {
        vscode.window.showInformationMessage('No events logged yet in this session.');
      }
    }),
  );
}

export function deactivate(): void {}
