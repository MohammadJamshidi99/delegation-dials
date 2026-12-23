# Architecture

Delegation Dials separates **deciding how to collaborate** (the policy, the research
contribution) from **doing the coding** (a small, replaceable agent). This document shows how a
task flows through the system, how the delegation level is decided, how the agent works at
each level, and what every folder and file in the repository is for.

The diagrams are written in Mermaid and render directly on GitHub.

---

## 1. System overview

```mermaid
flowchart LR
    Dev(["Developer"])

    subgraph Editor["VS Code layer · src/ui, src/extension.ts"]
        Cmd["Command: Give the agent a task"]
        Dial["Status-bar dial"]
        Why["Why this level? panel"]
        Diff["Diff review · Accept / Reject"]
        Check["Quick-check box · Dispute button"]
    end

    subgraph Core["Plain Node core · no VS Code dependency"]
        Sig["Signals<br/>src/signals"]
        Pol["Policy engine<br/>src/policy"]
        Agent["Agent loop<br/>src/agent"]
        Scaf["Scaffolds<br/>src/scaffolding"]
        Log["Event log<br/>src/telemetry"]
    end

    Yaml[("policy/default-policy.yaml")]
    Git[("Git history")]
    LLM[["LLM endpoint<br/>local Ollama or OpenAI-compatible"]]

    Dev --> Cmd
    Dev -->|override| Dial
    Git --> Sig
    Cmd --> Sig --> Pol
    Yaml --> Pol
    Pol -->|level, gates, reasons| Dial
    Pol --> Why
    Pol -->|decision| Agent
    Agent <-->|chat + tool calls| LLM
    Agent --> Scaf
    Agent --> Diff
    Scaf --> Check
    Pol --> Log
    Agent --> Log
    Scaf --> Log
```

**Why this split matters:** everything in the *Core* box is plain TypeScript without VS Code.
It can be tested with a scripted fake model (`test/`), and the same policy could drive a
different agent or editor. Only the *VS Code layer* touches the editor.

---

## 2. What happens when the developer gives a task

```mermaid
flowchart TD
    A(["Developer runs: Give the agent a task"]) --> B["Read the open file and the task text"]
    B --> C["Collect signals<br/>git authorship · recent commits · time in file<br/>quick-check accuracy for this file<br/>sensitive path · risky words · scope · tests nearby"]
    C --> D["Estimate familiarity 0-100%<br/>and risk 0-100%"]
    D --> E["Decide delegation level 0-3<br/>see section 3"]
    E --> F["Show level and reasons<br/>status bar + Why panel"]
    F --> G{"Medium or high risk<br/>and level 1 or higher?"}
    G -->|yes| H["Plan gate:<br/>agent drafts a numbered plan"]
    H --> I{"Developer"}
    I -->|accept| J{"Level 0 or 1?"}
    I -->|request changes| H
    I -->|cancel| Z(["Task ends · logged"])
    J -->|yes| K["Hand the plan to the developer<br/>developer implements"]
    J -->|no| L["Agent loop at level 2 or 3<br/>see section 4"]
    G -->|no| M{"Level 0 or 1?"}
    M -->|yes| N["Agent gives guidance only<br/>no write tool · long code withheld"]
    M -->|no| L
    K --> Q["Maybe a quick check<br/>probability fades per file"]
    N --> Q
    L --> Q
    Q --> R["Write anonymised events to the log"]
    R --> S(["Done"])
```

---

## 3. How the delegation level is decided

```mermaid
flowchart TD
    A["Familiarity score"] --> B{"Which band?"}
    B -->|"below 25%"| L0["Level 0 · Suggest"]
    B -->|"25-50%"| L1["Level 1 · Plan, you implement"]
    B -->|"50-75%"| L2["Level 2 · Edit with review"]
    B -->|"75% or more"| L3["Level 3 · Autonomous"]
    L0 --> R
    L1 --> R
    L2 --> R
    L3 --> R
    R{"Risk high<br/>65% or more?"} -->|"yes, and level is 3"| Cap["Cap at level 2"]
    R -->|no| S["Suggested level"]
    Cap --> S
    S --> O{"Has the developer<br/>set an override?"}
    O -->|yes| U["Use the developer's level<br/>log the disagreement · show person icon"]
    O -->|no| P["Use the suggested level"]
```

All thresholds and weights come from `policy/default-policy.yaml` and can be changed per
workspace in `.delegation-dials/policy.yaml`, without touching code.

| Level | Agent may write files | Each edit reviewed | Guidance | Quick-check base rate |
|---|---|---|---|---|
| 0 Suggest | No (tool not offered) | — | Explains lines and pitfalls; long code withheld | 0.80 |
| 1 Plan, you implement | No (tool not offered) | — | Numbered plan; long code withheld | 0.50 |
| 2 Edit with review | Yes | Yes, as a diff | One sentence per change | 0.25 |
| 3 Autonomous | Yes | Only if risk is high | Summary at the end | 0 |

---

## 4. The agent loop at levels 2 and 3

```mermaid
flowchart TD
    A["Send to model: instructions for the level,<br/>task, open file, available tools"] --> B["Model replies"]
    B --> C{"Tool call?"}
    C -->|"written as text"| T["Recover it as a real tool call"] --> D
    C -->|yes| D{"Which tool?"}
    C -->|no| N{"Does the reply announce<br/>a next step without doing it?"}
    N -->|"yes, fewer than 2 nudges"| NU["Nudge: carry out that step"] --> A
    N -->|no| F(["Final answer shown to developer"])
    D -->|"read_file · list_files · search_text"| R["Run it, return result"] --> A
    D -->|propose_edit| V{"Valid?<br/>text found exactly once<br/>and actually changes something"}
    V -->|no| E["Return the error to the model"] --> A
    V -->|yes| W{"Review each edit?"}
    W -->|"yes, level 2 or high risk"| X["Open diff · Accept / Reject / Feedback"]
    X -->|accept| Y["Apply edit"]
    X -->|reject| E2["Tell the model it was rejected"] --> A
    W -->|"no, level 3"| Y
    Y --> Q["Maybe a quick check on this edit"] --> A
```

Safeguards in this loop came from the design walkthrough (`docs/walkthrough.md`): recovering
tool calls written as text, nudging after announced steps, refusing edits that change nothing,
and tolerating Windows line endings when matching text. A request timeout (300 s) and a Cancel
button make sure a slow model never leaves the task hanging.

---

## 5. Repository map

```
delegation-dials/
├── .github/workflows/     CI/CD on GitHub Actions
├── .vscode/               Launch configuration for development (F5)
├── docs/                  Write-up, architecture, walkthrough, images
├── policy/                The decision rules, in one readable file
├── scripts/               Demo workspace generator
├── src/                   The extension's source code (TypeScript)
│   ├── agent/             Model client, tools, prompts, agent loop
│   ├── policy/            Familiarity/risk estimation, level decision, fading
│   ├── scaffolding/       Plan gate, comprehension checkpoints
│   ├── signals/           Git, dwell time and risk heuristics
│   ├── telemetry/         Anonymised event log
│   ├── ui/                Everything that touches VS Code
│   └── extension.ts       Entry point: wiring and commands
├── study/                 Planned study protocol and log analysis
├── test/                  Automated tests (no editor or model needed)
└── root files             Manifest, build config, metadata
```

### 5.1 Folders

| Folder | What it contains | Why it exists |
|---|---|---|
| `.github/workflows/` | `ci.yml`: runs the 26 tests on Linux and Windows on every push, then builds the `.vsix` package. `release.yml`: when a version tag (e.g. `v0.2.0`) is pushed, tests, packages and publishes a GitHub release with notes from the changelog | Continuous integration and continuous delivery |
| `.vscode/` | `launch.json` and `tasks.json`: pressing **F5** builds the code and opens an *Extension Development Host* window with the extension loaded | Development and debugging |
| `docs/` | `paper.md` (research write-up), `architecture.md` (this file), `walkthrough.md` (design walkthrough: scenarios, findings, fixes), `social-preview.png` (repository image), `why-panel.png` (screenshot) | Documentation for readers, reviewers and developers |
| `policy/` | `default-policy.yaml`: every weight, threshold, sensitive path, risky word and level definition | Makes the decision logic transparent and changeable without code (objective O3) |
| `scripts/` | `create-demo-workspace.js`: creates a small demo project with git history from two authors, so the dial has something to react to | Reproducible demos and walkthroughs |
| `src/agent/` | `provider.ts` (talks to any OpenAI-compatible model; timeouts, cancel, local-model proxy bypass), `tools.ts` (read/list/search/edit tools; edit validation), `prompts.ts` (instructions per level; grading prompts), `loop.ts` (the agent loop in section 4) | The replaceable coding agent |
| `src/policy/` | `types.ts` (shared types), `estimator.ts` (familiarity and risk scores), `policy.ts` (level decision in section 3), `fading.ts` (per-file comprehension accuracy and check probability), `loadPolicy.ts` (reads the YAML and workspace overrides) | The research contribution: deciding how to collaborate |
| `src/scaffolding/` | `planGate.ts` (plan → accept / revise / cancel), `comprehensionCheck.ts` (question → answer → grading → dispute) | Support that protects understanding |
| `src/signals/` | `familiarity.ts` (git blame, git log, dwell time), `risk.ts` (tests nearby, expected scope, mentioned paths) | Raw observations about the developer and the task |
| `src/telemetry/` | `logger.ts`: appends events to a local JSONL file; paths are salted hashes; no code or task text | Research data with privacy by design (objective O5) |
| `src/ui/` | `statusBar.ts` (the dial), `whyPanel.ts` (explanation panel), `vscodeAgentUI.ts` (diffs, plan dialog, quick checks, notifications), `vscodeWorkspace.ts` (safe file access inside the workspace) | The only code that depends on VS Code |
| `src/extension.ts` | Activation, commands (*Give the agent a task*, *Set delegation level*, *Why this level?*, *Set API key*, *Open research log*), progress notification | Wires everything together |
| `study/` | `protocol.md` (planned formative study: tasks, measures, ethics), `analyze_logs.py` (summarises logs per participant) | Evaluation phase of the research |
| `test/` | `policy.test.ts` (levels, risk caps, overrides, fading, missing signals, workspace policy), `loop.test.ts` (agent loop with a scripted model: review, gating, plans, invalid and no-op edits, line endings, text tool calls, nudges, withheld code, disputes, log privacy) | Fast, reproducible checks without an editor or a model |

### 5.2 Root files

| File | Purpose |
|---|---|
| `package.json` | Extension manifest: name, version, commands, settings, scripts (`build`, `test`), dependencies, repository URL |
| `package-lock.json` | Exact dependency versions, so every build installs the same packages |
| `tsconfig.json` | TypeScript compiler settings (`src/` and `test/` → `out/`) |
| `README.md` | Front page of the repository: motivation, how it works, quick start |
| `CHANGELOG.md` | What changed in each version (source of the release notes) |
| `CITATION.cff` | Citation metadata; enables GitHub's *Cite this repository* button |
| `LICENSE` | MIT licence |
| `.gitignore` | Keeps generated files (`node_modules/`, `out/`, `*.vsix`) out of git |
| `.vscodeignore` | Keeps sources, tests, docs and scripts out of the installable `.vsix` package |

### 5.3 Generated, not in the repository

| Item | Created by | What it is |
|---|---|---|
| `node_modules/` | `npm install` | Installed dependencies |
| `out/` | `npm run build` | Compiled JavaScript that VS Code runs |
| `delegation-dials-x.y.z.vsix` | `vsce package` (CI or release) | Installable extension package, attached to each GitHub release |
| Research log (`session-*.jsonl`) | The running extension | Stored in VS Code's extension storage on the developer's machine; open with *Delegation Dials: Open research log* |
| `.delegation-dials/policy.yaml` | The user (optional) | Per-workspace override of the default policy |

---

## 6. What is logged

Event types: `session_start`, `task_start` (familiarity, risk, level, suggested level, override,
gates), `plan_gate`, `edit_reviewed`, `edit_applied`, `comprehension_check` (grader verdict,
dispute, final verdict), `code_withheld`, `override_set`, `why_opened`, `policy_reloaded`,
`task_cancelled_by_user`, `task_end`, `error`. Task text, code and file contents are never logged; file paths are
replaced by salted hashes.
