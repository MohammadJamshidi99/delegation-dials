![Delegation Dials](docs/social-preview.png)

# Delegation Dials

[![CI](https://github.com/MohammadJamshidi99/delegation-dials/actions/workflows/ci.yml/badge.svg)](https://github.com/MohammadJamshidi99/delegation-dials/actions/workflows/ci.yml)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178c6)
![VS Code](https://img.shields.io/badge/VS%20Code-extension-007acc)
![Status](https://img.shields.io/badge/status-research%20prototype-orange)
[![Release](https://img.shields.io/github/v/release/MohammadJamshidi99/delegation-dials)](https://github.com/MohammadJamshidi99/delegation-dials/releases)

**Situational scaffolding for human–agent collaboration in software development**

A research prototype of a VS Code coding agent that adjusts **how much it does** and
**how much it explains** to the developer's familiarity with the code at hand and to the
risk of the task. The current level is always visible, explained, and overridable.

📄 **Full write-up:** [docs/paper.md](docs/paper.md) · 🏗 [Architecture](docs/architecture.md) · 🧪 [Planned study](study/protocol.md)

<!-- Add demo GIF here: ![Demo](docs/demo.gif) -->

---

## Motivation

Coding agents can implement whole features, yet they usually interact the same way with
everyone: the same autonomy and the same depth of explanation, whoever is working, on
whatever code, with whatever consequences. That is costly in both directions.

- Guidance that helps a newcomer slows an expert down, which learning research calls the
  **expertise reversal effect** (Kalyuga et al., 2003).
- Full automation erodes the skills needed to supervise it, the **ironies of automation**
  (Bainbridge, 1983). For coding agents, this means accepting code you cannot explain.

But "newcomer" and "expert" are not fixed identities. A senior developer in an unfamiliar
legacy module is a newcomer *there*; a student is the expert on the file they wrote
yesterday. And misunderstanding a renamed variable is harmless, while misunderstanding a
change to session handling is not.

**Question:** *How can a coding agent adjust its autonomy and explanations to the
developer's familiarity with the code and the risk of the task, without increasing
**comprehension debt**, the gap between code a developer has accepted and code they can
explain?*

## How it works

```
 Signals ──► Estimator ──► Policy ──► Agent ──► LLM (local Ollama or OpenAI-compatible)
 git blame,   familiarity    level 0–3,   tools gated
 commits,     & risk         plan gate,   by level
 dwell time,  scores         fading
 task text,
 quick checks
     ▲                                 │
     └── Status-bar dial · "Why this level?" · one-click override
```

| Level | Name | Agent edits files | Explanations | Quick checks |
|---|---|---|---|---|
| 0 | Suggest | ✗ | Full reasoning | Often |
| 1 | Plan, you implement | ✗ | Short rationale | Sometimes |
| 2 | Edit with review | ✓ each diff reviewed | One sentence per change | Rarely |
| 3 | Autonomous | ✓ | Summary | Off |

- **Familiarity** (share of lines you wrote, your recent commits, time in the file, quick-check
  accuracy) picks the base level.
- **Risk** (sensitive paths, risky task wording, scope, missing tests) caps it and adds a
  **plan gate**: agree on a plan before code is written.
- **Comprehension checkpoints** ask one short question about a change; they become rarer in
  a file as you answer correctly, and return after a wrong answer.
- **Levels are enforced in code.** Below level 2 the agent is not given a write tool at all.
- **You stay in charge.** Your override always wins; the policy's suggestion is kept in the
  log, so disagreements become data.
- **Transparent rules.** The whole policy is one readable file,
  [`policy/default-policy.yaml`](policy/default-policy.yaml), overridable per workspace.

## Design goals

| | |
|---|---|
| **DG1** Situational, not identity-based | Adapt to this code and this task, not to job titles |
| **DG2** Enforced, not requested | A level changes what the agent *can* do |
| **DG3** Legible and contestable | Visible dial, explained reasons, override at any time |
| **DG4** Support fades with understanding | Scaffolding withdraws as competence is shown |
| **DG5** Private by design | Local models; logs hold no code, task text or plain paths |

## Quick start

Requirements: [VS Code](https://code.visualstudio.com), [Node.js LTS](https://nodejs.org),
and [Ollama](https://ollama.com/download) (or an OpenAI-compatible API key).

```bash
ollama pull qwen2.5-coder:7b      # any model with tool calling works
git clone <this-repo> && cd delegation-dials
npm install
npm test                          # 26 tests, no model or editor needed
```

Open the folder in VS Code and press **F5**. In the new window, open a project and run
**Delegation Dials: Give the agent a task** from the command palette.

To use OpenAI instead: set `delegationDials.provider.baseUrl` to `https://api.openai.com/v1`,
set `delegationDials.provider.model`, and run **Delegation Dials: Set API key**.

| Command | |
|---|---|
| Give the agent a task | Start a task in the context of the open file |
| Set delegation level | Override, or return to automatic |
| Why this level? | Every factor, value and weight behind the decision |
| Open research log | This session's local JSONL event log |

## Project structure

```
policy/default-policy.yaml   all decision rules, human-readable
src/policy/                  familiarity & risk estimation, level decision, fading
src/signals/                 git authorship, dwell time, risk heuristics
src/agent/                   OpenAI-compatible client, tools, prompts, agent loop
src/scaffolding/             plan gate, comprehension checkpoints
src/telemetry/               local, anonymised event log
src/ui/                      VS Code: diff review, status bar, Why panel
test/                        policy + agent-loop tests with a scripted model
study/                       planned study protocol, log analysis script
docs/                        write-up, architecture, design walkthrough
```

Everything outside `src/ui/` runs in plain Node, so the full interaction flow is tested
without an editor or a real model.

## Status and limitations

Working prototype (v0.2.0), demonstrated in a structured
[design walkthrough](docs/walkthrough.md); **no user evaluation yet**. The formative study is
designed in [Section 4.5 of the write-up](docs/paper.md#45-evaluation-design) and detailed in
[`study/protocol.md`](study/protocol.md). Main limitations: familiarity and risk are
approximated by simple, transparent heuristics; weights are initial guesses meant to be
calibrated with study data; comprehension questions are generated and graded by the model,
which in the walkthrough misjudged answers about its own flawed code (hence contestable
grading); and small local models complete multi-step edits unreliably. Details in
[Section 8 of the write-up](docs/paper.md#8-limitations).

## Related ideas

Expertise reversal (Kalyuga et al., 2003) · scaffolding and cognitive apprenticeship
(Wood et al., 1976; Collins et al., 1989) · levels of automation (Parasuraman et al., 2000) ·
trust calibration (Lee & See, 2004) · mixed-initiative interfaces (Horvitz, 1999) ·
empirical studies of developers and AI coding tools, e.g. Felder et al. (2026),
Cynthia et al. (2026), Prather et al. (2023). Full references in the
[write-up](docs/paper.md#references).

## Citation

```bibtex
@software{delegation_dials_2026,
  author = {[Mohammad Jamshidi]},
  title  = {Delegation Dials: Situational Scaffolding for Human--Agent Collaboration in Software Development},
  year   = {2026},
  url    = {https://github.com/<you>/delegation-dials}
}
```

## License

MIT
