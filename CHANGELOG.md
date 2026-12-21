# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/). Most changes in 0.2.0 came out of the design
walkthrough described in [`docs/walkthrough.md`](docs/walkthrough.md).

## [0.2.0] - 2026-12-21

### Added
- **Contestable grading:** every comprehension-check grade can be disputed ("I think my answer
  was right" / "Actually, I was wrong"); the developer's verdict counts and the dispute is logged.
- **Withheld code at levels 0–1:** code blocks longer than 8 lines in the agent's guidance are
  replaced by a note ("you implement this"), enforced by the extension rather than the prompt.
- **Grounding:** the file the developer has open is sent with the task.
- **Recovery of text tool calls:** tool calls that a model writes as plain JSON text are
  detected and executed.
- **Nudges after announced steps:** a reply that ends with "Let's…" / "Next, we need to…"
  triggers up to two requests to carry the step out.
- **Progress notification with Cancel**, and a "Stop it" option when a task is stuck.
- **Timeout and clear error messages** for unreachable servers, missing models and slow replies.
- Demo workspace script (`scripts/create-demo-workspace.js`) with git history from two authors.
- Design walkthrough (`docs/walkthrough.md`) and "Design iteration" section in the write-up.
- CI builds an installable `.vsix` on every push; tagged versions are released automatically.

### Changed
- **Grader judges the code's actual behaviour**, treats its own reference answer as possibly
  wrong, and must make its verdict agree with its feedback.
- **Comprehension accuracy is tracked per file**, so understanding one file no longer raises
  familiarity with others.
- **Dwell time pauses while the agent works**, so waiting is not counted as familiarity.
- **Edit matching tolerates Windows line endings and indentation differences** and keeps the
  file's original line endings.
- Stricter level-0 instructions: explain the relevant lines and pitfalls instead of solving.
- Default model address is `127.0.0.1` instead of `localhost` (IPv6 resolution on Windows).
- Shorter maximum reply length, which makes local models faster.

### Fixed
- Requests to a local model hung when VS Code routed them through a system proxy; local
  requests now bypass the editor's proxy handling.
- The dial went blank when focus moved to the Output panel or a diff view.
- Edits that change nothing are refused before review instead of being applied.

## [0.1.0] - 2026-12-21

### Added
- First research prototype: policy engine (familiarity and risk from observable signals,
  four delegation levels), levels enforced by gating the agent's tools, plan gate for risky
  tasks, fading comprehension checkpoints, status-bar dial, "Why this level?" panel,
  one-click override, local anonymised research log, Ollama and OpenAI-compatible endpoints,
  14 automated tests, research write-up and planned study protocol.

[0.2.0]: https://github.com/MohammadJamshidi99/delegation-dials/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/MohammadJamshidi99/delegation-dials/releases/tag/v0.1.0
