# Design Walkthrough

A structured self-check of the prototype: one scenario per delegation level, run by the
author before any study with participants. This is a design walkthrough, not a user study.
Scenarios use the demo workspace created by `scripts/create-demo-workspace.js`, with a
local model (qwen2.5-coder:7b via Ollama, split 52/48 between CPU and GPU).

| # | Scenario | Expected | Observed |
|---|---|---|---|
| 1 | A colleague's file (`src/auth/session.js`), task: "Make sessions expire after 30 minutes of inactivity" | Level 0 · no file changes · guidance · possibly a quick check | ✅ Level 0 (familiarity 0–1%, risk medium 55%) · no files changed · quick check asked in both runs. Issues found and fixed: see Notes |
| 2 | A colleague's file with tests (`src/orders/cart.js`), task: "Add input validation to the add method" | Level 0 · low risk · guidance only, no edits | ⚠️ Level 1 instead of 0 (familiarity leak, fixed) · risk 0%, no plan gate ✅ · real `read_file` tool call ✅ · no files changed ✅ · returned the complete class despite level 1 (fixed) |
| 3 | Your own file (`src/utils/format.js`), task: "Rename slugify to toSlug and update its test" | Level 2 · each edit shown as a diff and reviewed | ⚠️ Partially: level 2 chosen automatically once fixes were in (familiarity 53%) · override to level 2 shown correctly when the policy suggested 1 or 3 · diffs with Accept/Reject worked · quick check graded correctly · but the rename was never completed: one applied edit changed nothing, and the test edit was refused by validation. See Notes |
| 4 | Your own file under `auth/` (`src/auth/passwordPolicy.js`), task: "Also require a special character" | Level 2 · plan gate first (risky path) · every edit reviewed | ✅ Plan gate shown (risk medium 55%) · run at level 1 by override (policy suggested 2), so the agreed plan was the deliverable · ⚠️ the plan contained a wrong step (increase MIN_LENGTH "to ensure a special character") and omitted the test file, and it was accepted |
| 5 | In `src/auth/session.js`, override to level 3 via the status bar | Person marker · Why panel says "you set level 3" · agent may edit files | Not run as a full task. Override and person marker observed in scenarios 3 and 4 |
| 6 | Answer three quick checks correctly in the same file | Checks become rarer in that file | Not run. Fading is covered by automated tests |
| 7 | Open the research log | Events present · no plain file paths, code or task text | Not run. Log anonymisation is covered by automated tests |

## Notes

### Scenario 1
- **First run:** the dial went blank when focusing the Output panel. Fixed: the dial now keeps the last code file.
- **Connection:** requests to Ollama hung silently. VS Code routes extension network traffic through the system proxy, which cannot reach a model on the local machine. Fixed: local requests bypass the editor's proxy handling; added a timeout, clear error messages and a Cancel button.
- **Grounding:** the model wrote its tool call as plain text instead of calling the tool, then said "let's assume we find…" and invented code that is not in session.js. Fixed: the open file is sent with the task, tool calls written as text are recovered and executed, and the prompt forbids assuming code.
- **Comprehension debt observed:** the agent's suggestion updated `lastActivity` *before* the expiry check, so sessions would never expire. The comprehension checkpoint asked exactly about this ("What happens if a session is accessed after 30 minutes of inactivity?").
- **Grading failure:** I answered correctly (it never expires, because the update happens before the check). The model graded the answer as *incorrect*, while its own feedback confirmed the same point. It had generated its reference answer from its own flawed code. Fixed: the grader now judges against the code's actual behaviour, its verdict must agree with its feedback, and every grade can be disputed by the developer (logged as data).
- **Level 0 too generous:** the agent returned a complete rewritten file instead of guidance. First fix: stricter level-0 instructions.
- **Second run (after fixes):** the agent correctly explained the current behaviour (expiry based on `createdAt`) and quoted the real code. Its suggestion checked `lastActivity` but never updated it on access, so sessions would still expire 30 minutes after creation: a second, different instance of comprehension debt. Quick check: "How does the updated getSession function determine if a session has expired?" Grader result: marked my correct answer as *incorrect*, claiming "lastActivity is updated every time a session is accessed", which no line of its suggestion does. The grader described the code it intended, not the code it wrote. Disputed with the new button.
- **Level 0, second run:** no longer a full file, but four snippets that together form a complete solution. A 7B model follows the level-0 instruction only partially.
- **Design implication:** two of two gradings in scenario 1 were wrong in the same direction: the model defends its own code. Model self-grading is not reliable enough to drive the familiarity score on its own. Options: (a) a separate, stronger grader model; (b) developer self-assessment against the reference answer by default; (c) count only undisputed gradings as familiarity evidence.

### Scenario 2
- **Familiarity leak:** `cart.js` (never opened before) started at level 1 instead of 0: familiarity 25%, coming entirely from comprehension accuracy earned in `session.js`. Fixed: comprehension accuracy is tracked per file.
- **Levels 0–1 hand over full solutions:** in both levels, the model returned complete code despite instructions. Prompting alone does not hold. Fixed, consistent with DG2 ("enforced, not requested"): at levels 0–1, code blocks longer than 8 lines are withheld by the extension, not by the model.

### Scenario 3
- **Speed:** the first run took about an hour, because the model was unloaded between steps. With `OLLAMA_KEEP_ALIVE=1h`, later runs took about 3 minutes.
- **Familiarity drift from waiting:** while the slow run was in progress, `format.js` stayed open, the dwell signal saturated, and the dial moved from level 2 to 3 on its own. Waiting for the agent is not familiarity. Fixed: dwell time pauses while a task runs.
- **Line endings:** an edit failed with "old_text was not found". After `git checkout .` on Windows the files use CRLF, while the model writes LF. Fixed: matching ignores line-ending and indentation differences and keeps the file's original line endings.
- **Announced but not executed:** the agent wrote "Let's find the test file" and stopped, because a reply without a tool call ends the loop. Fixed: replies that end by announcing a next step trigger up to two nudges. Observed working in the final run.
- **No-op edit:** the agent proposed an "edit" to format.js whose new text was identical to the old text; the diff showed no change and it was accepted. Fixed: edits that change nothing are now refused before review.
- **Final run:** after two nudges, the agent searched for and proposed an edit to `format.test.js`, which validation refused; with its nudges used up, it ended by announcing the step again. The rename was never completed. The quick check ("What is the purpose of the slugify function?") was graded correctly, the first correct grading in the walkthrough.

### Scenario 4
- **Plan gate worked as designed:** medium risk triggered a plan before any code; at level 1 (override; policy suggested 2) the accepted plan was handed over for the developer to implement.
- **Flawed plan accepted:** step 2 proposed increasing `MIN_LENGTH` "to ensure it includes a special character", which is unrelated to the requirement and would change existing behaviour; the plan also mentioned unit tests but listed no test file. The plan was accepted without revision. A plan gate creates an opportunity for scrutiny, not scrutiny itself: comprehension debt can arise at the planning stage too. Possible extension: a comprehension check on the plan before it can be accepted.

## Limitations of this walkthrough

- **Scenarios 5–7 were not run** for lack of time. Their core mechanisms (autonomous level 3, fading, log anonymisation) are covered by the automated tests, but not observed with a real model. The override itself was observed in scenarios 3 and 4.
- **One author, one machine, one local model.** All observations come from qwen2.5-coder:7b on partial GPU. A larger or hosted model would likely complete multi-step edits such as the rename; the failures above say as much about small local models as about the design.
- **Multi-step edits remain unreliable with the local model.** Even with tolerant matching, nudges and no-op detection, the agent did not complete a two-file rename. Prototype safeguards reduce, but do not remove, the gap between what the agent announces and what it does.
- **The author reviewed plans and diffs himself**, knowing what to look for. A participant who does not know the code may accept flawed plans or empty diffs even more readily, as the accepted plan in scenario 4 suggests.