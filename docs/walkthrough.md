# Design Walkthrough

A structured self-check of the prototype: one scenario per delegation level, run by the
author before any study with participants. This is a design walkthrough, not a user study.
Scenarios use the demo workspace created by `scripts/create-demo-workspace.js`.

Fill in the *Observed* column while running each scenario, and note anything surprising.

| # | Scenario | Expected | Observed |
|---|---|---|---|
| 1 | A colleague's file (`src/auth/session.js`), task: "Make sessions expire after 30 minutes of inactivity" | Level 0 · no file changes · guidance · possibly a quick check | ✅ Level 0 (familiarity 0–1%, risk medium 55%) · no files changed · quick check asked in both runs. Issues found and fixed: see Notes |
| 2 | A colleague's file with tests (`src/orders/cart.js`), task: "Add input validation to the add method" | Level 0 · low risk · guidance only, no edits | ⚠️ Level 1 instead of 0 (familiarity leak, see Notes) · risk 0%, no plan gate ✅ · real `read_file` tool call ✅ · no files changed ✅ · but returned the complete class despite level 1 |
| 3 | Your own file (`src/utils/format.js`), task: "Rename slugify to toSlug and update its test" | Level 2 · each edit shown as a diff and reviewed | |
| 4 | Your own file under `auth/` (`src/auth/passwordPolicy.js`), task: "Also require a special character" | Level 2 · plan gate first (risky path) · every edit reviewed | |
| 5 | In `src/auth/session.js`, override to level 3 via the status bar | Person marker in the status bar · Why panel says "you set level 3" · agent may edit files | |
| 6 | Answer three quick checks correctly in the same file | Checks become rarer in that file | |
| 7 | Open the research log (Delegation Dials: Open research log) | Events present · no plain file paths, code or task text | |

## Notes

- **Scenario 1, first run:** the dial went blank when focusing the Output panel. Fixed: the dial now keeps the last code file.
- **Scenario 1, connection:** requests to Ollama hung silently. VS Code routes extension network traffic through the system proxy, which cannot reach a model on the local machine. Fixed: local requests bypass the editor's proxy handling; added a timeout, clear error messages and a Cancel button.
- **Scenario 1, grounding:** the local model (qwen2.5-coder:7b) wrote its tool call as plain text instead of calling the tool, then said "let's assume we find…" and invented code that is not in session.js. Fixed: the open file is sent with the task, tool calls written as text are recovered and executed, and the prompt forbids assuming code.
- **Scenario 1, comprehension debt observed:** after the fix, the agent's suggestion updated `lastActivity` *before* the expiry check, so sessions would never expire. The comprehension checkpoint asked exactly about this ("What happens if a session is accessed after 30 minutes of inactivity?").
- **Scenario 1, grading failure:** I answered correctly (it never expires, because the update happens before the check). The model graded the answer as *incorrect*, while its own feedback confirmed the same point. It had generated its reference answer from its own flawed code. Fixed: the grader now judges against the code's actual behaviour, its verdict must agree with its feedback, and every grade can be disputed by the developer (logged as data).
- **Level 0 too generous:** the agent returned a complete rewritten file instead of guidance. Fixed: level 0 now explains the relevant lines and pitfalls, with at most short snippets.
- **Scenario 1, second run (after fixes):** the agent correctly explained the current behaviour (expiry based on `createdAt`) and quoted the real code, including its `NOTE` comment. Its suggestion checked `lastActivity` but never updated it on access, so sessions would still expire 30 minutes after creation. A second, different instance of comprehension debt: the fix looks right but changes nothing. It also proposed an "update" to `destroySession` that was identical to the existing code. Quick check asked: "How does the updated getSession function determine if a session has expired?" Grader result: marked my correct answer as *incorrect*, claiming "lastActivity is updated every time a session is accessed", which no line of its suggestion does. The grader described the code it intended, not the code it wrote. Disputed with the new button.
- **Level 0, second run:** no longer a full file, but still four snippets that together form a complete solution. The guidance is shorter but still close to "doing it for the developer"; a 7B local model follows the level-0 instruction only partially.
- **Design implication:** two of two gradings by the 7B local model were wrong in the same direction: the model defends its own code. Model self-grading is not reliable enough to drive the familiarity score on its own. Options for the next iteration: (a) use a separate, stronger model as the grader; (b) let the developer self-assess against the reference answer by default; (c) count only undisputed gradings as familiarity evidence.
- **Scenario 2, familiarity leak:** `cart.js` (never opened before) started at level 1 instead of 0: familiarity 25%, coming entirely from comprehension-check accuracy earned in `session.js`. Comprehension accuracy was tracked globally, so understanding one file raised familiarity with every file. Should be per file (or per code area).
- **Levels 0–1 hand over full solutions:** in both levels, the 7B model returned complete code despite instructions to leave implementation to the developer. Prompting alone does not hold. Planned fix, consistent with DG2 ("enforced, not requested"): at levels 0–1, code blocks longer than a few lines are withheld by the extension, not by the model.