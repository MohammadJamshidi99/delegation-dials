# Formative Study Protocol (planned)

Status: **planned, not yet conducted.** This protocol details the evaluation design in Section 4.5 of
[`docs/paper.md`](../docs/paper.md).

## Goal

Find usability problems and refine measures before any larger study. A pilot of
4–6 people is not meant to test hypotheses.

## Participants

4–6 people with mixed programming experience (e.g. 2 students, 2 junior developers,
2 experienced developers). Nobody should know the study codebase beforehand.

## Design

Within-subjects, 2 conditions × 2 tasks, order counterbalanced:

| Participant | First | Second |
|---|---|---|
| A | Adaptive, Task 1 | Fixed level 3, Task 2 |
| B | Fixed level 3, Task 1 | Adaptive, Task 2 |
| C | Adaptive, Task 2 | Fixed level 3, Task 1 |
| D | Fixed level 3, Task 2 | Adaptive, Task 1 |

*Fixed level 3* = set the override to level 3 before the task.

## Codebase and tasks

A small, unfamiliar web backend (~1–2k lines) with a test suite.

- **Task 1 (lower risk):** add input validation and a clear error message to an existing endpoint.
- **Task 2 (higher risk):** add expiry to password-reset tokens, including a check when a token is used.

Both tasks: about 20 minutes, verifiable by provided tests.

## Procedure (≈ 77 min)

| Step | Time |
|---|---|
| Consent, background questionnaire (experience, AI tool use) | 5 min |
| Short tour of the extension (dial, Why panel, override) | 5 min |
| Task in condition 1 (think aloud) | 20 min |
| Comprehension quiz on accepted code (5 questions) + NASA-TLX + ownership items | 8 min |
| Task in condition 2 (think aloud) | 20 min |
| Comprehension quiz + NASA-TLX + ownership items | 8 min |
| SUS (adaptive condition) + interview | 10 min |

## Measures

| Measure | Source |
|---|---|
| Comprehension debt | Quiz score (0–5) on the code accepted in that task; rated by the researcher with a rubric |
| Task time, completion, correctness | Screen recording, provided tests |
| Overrides, plan-gate decisions, edit acceptance, check answers | Extension log (JSONL) |
| Perceived workload | Raw NASA-TLX |
| Ownership | Adapted psychological ownership items (Van Dyne & Pierce, 2004), e.g. "I feel this code is mine", "I could defend this code in a code review" (7-point scale), after each task |
| Usability | System Usability Scale (SUS) |
| Control, trust, interruption | Interview |

## Interview questions

1. When did the agent do too much, or too little?
2. Did you look at "Why this level?" What did you think of the reasons?
3. When and why did you change the level?
4. How did the quick checks feel: helpful, annoying, both?
5. After each task, how confident were you that you could explain the code to a colleague?

## Ethics and data protection

- Written informed consent; participation is voluntary and can be stopped at any time.
- Pseudonymous IDs (P01…) set in `delegationDials.telemetry.participantId`.
- Local model (Ollama); no code is sent to external services.
- Logs contain no code, task text or plain file paths. Recordings are stored
  encrypted and deleted after analysis.
- If run at a university, check whether ethics review is required.

## Analysis

- Descriptive comparison of quiz scores, time and correctness per condition (no significance testing at pilot size).
- Override analysis: when, in which direction, against which suggested level.
- Thematic analysis of think-aloud and interview notes.
- `study/analyze_logs.py` summarises the JSONL logs.
