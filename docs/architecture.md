# Architecture

Delegation Dials separates **deciding how to collaborate** from **doing the coding**.
The policy engine is the research contribution; the agent is a deliberately small,
replaceable component.

```
 Signals ──► Estimator ──► Policy ──► Agent loop ──► LLM (OpenAI-compatible / Ollama)
 git blame,   familiarity,   level 0–3,   tools gated      
 dwell time,  risk scores    plan gate,   by level         
 task text,                  review,      │
 comprehension               fading       ▼
     ▲                                  Scaffolding: plan gate, comprehension checks
     └──── UI: status-bar dial, "Why this level?", override ◄──┘
                         │
                   Event log (local JSONL, hashed paths)
```

## Layers

| Folder | Depends on VS Code? | Role |
|---|---|---|
| `src/policy/` | No | Scores familiarity and risk, maps them to a level, applies overrides and fading. Configured by `policy/default-policy.yaml`. |
| `src/signals/` | No | Collects raw signals: git authorship and recent commits, dwell time, tests nearby, task scope. |
| `src/agent/` | No | OpenAI-compatible client, tool definitions, prompts per level, tool-calling loop. |
| `src/scaffolding/` | No | Plan gate and comprehension checkpoints. |
| `src/telemetry/` | No | Append-only JSONL research log with salted path hashes. |
| `src/ui/` | Yes | Workspace access, diff review, status bar, "Why" panel. |
| `src/extension.ts` | Yes | Wiring and commands. |

Everything except `src/ui/` and `src/extension.ts` runs in plain Node, which is why
the whole agent flow can be tested with a scripted fake model (`test/loop.test.ts`).

## Delegation levels

| Level | Name | Agent writes files | Explanations | Comprehension checks (base rate) |
|---|---|---|---|---|
| 0 | Suggest | No | Full | 0.8 |
| 1 | Plan, you implement | No | Medium | 0.5 |
| 2 | Edit with review | Yes, each edit reviewed as a diff | Short | 0.25 |
| 3 | Autonomous | Yes | Summary | 0 |

At levels 0–1 the write tool is **not offered to the model at all**. The restriction is
enforced in code, not just requested in the prompt.

## Decision rules (summary)

1. Familiarity selects a base level via bands (default 0.25 / 0.5 / 0.75).
2. High risk caps the level (default: max 2).
3. Medium or high risk adds a plan gate whenever the agent works at level ≥ 1.
4. A developer override always wins; the policy's suggestion is still logged.
5. Comprehension-check probability halves with each correct answer in a file and resets on a wrong one.

## What is logged

Event types: `session_start`, `task_start`, `plan_gate`, `edit_reviewed`, `edit_applied`,
`comprehension_check`, `override_set`, `why_opened`, `task_end`, `error`.
Task text, code and file contents are never logged; file paths are replaced by salted hashes.
