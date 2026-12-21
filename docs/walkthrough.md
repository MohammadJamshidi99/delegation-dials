# Design Walkthrough

A structured self-check of the prototype: one scenario per delegation level, run by the
author before any study with participants. This is a design walkthrough, not a user study.

Fill in the *Observed* column while running each scenario, and note anything surprising.

| # | Scenario | Expected | Observed |
|---|---|---|---|
| 1 | Open a file you did not write, task: "explain how this function handles empty input" | Level 0 · no file changes · full explanation · possibly a quick check | |
| 2 | Same file, task: "add input validation to this function" | Level 0–1 · plan or guidance only, no edits | |
| 3 | A file you wrote and committed recently, task: "rename this helper and update its callers" | Level 2–3 · edits applied (reviewed at 2) | |
| 4 | Your own file under `auth/`, task: "refresh the session token when it expires" | Capped at level 2 · plan gate first · every edit reviewed | |
| 5 | In scenario 1, override to level 3 | Status bar shows the person marker · Why panel says "you set level 3" · agent edits files | |
| 6 | Answer three quick checks correctly in the same file | Checks become rarer in that file | |
| 7 | Open the research log | Events present · no plain file paths, code or task text | |

## Notes

-
