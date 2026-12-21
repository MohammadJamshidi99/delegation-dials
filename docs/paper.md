# Delegation Dials: Situational Scaffolding for Human–Agent Collaboration in Software Development

**Mohammad Jamshidi** · Independent research prototype · December 2026

> **Status.** This document describes the design rationale and implementation of an
> open-source prototype, the results of a structured design walkthrough by the author
> (Section 5.1, details in `docs/walkthrough.md`), and a protocol for a formative study with
> participants (Section 6). No participant data exist yet.

---

## Abstract

Coding agents can now plan and implement multi-file changes with little human input.
Their interaction model, however, is largely uniform: the same degree of autonomy and the
same depth of explanation regardless of who is working, on which code, and with what
consequences. Research on learning and on automation suggests that uniformity is costly
in both directions. Guidance that helps a newcomer slows an expert down (the *expertise
reversal effect*), while full automation erodes the very skills needed to supervise it.
This project explores **situational delegation**: a coding agent that adjusts how much it
does and how much it explains according to (a) the developer's familiarity with the
specific code at hand and (b) the risk of the task, rather than a fixed notion of user
seniority. We present *Delegation Dials*, a VS Code extension that estimates familiarity and
risk from observable signals, maps them to one of four delegation levels, enforces each
level by gating the agent's capabilities in code, and adds two scaffolds: a **plan gate**
for risky work and **comprehension checkpoints** that fade as the developer shows
understanding. The current level is always visible, explained and overridable. We
introduce the notion of *comprehension debt* (code a developer has accepted but does not
understand) as the main outcome to measure. A design walkthrough with a local model
surfaced comprehension debt in the agent's very first suggestions and showed that the model
could not reliably grade understanding of its own code, which led to contestable grading and
to enforcing guidance limits in code rather than in prompts. We outline a formative study
design for evaluation with participants.

---

## 1. Introduction

AI support for programming has moved from completing lines to completing tasks. Coding
agents read a codebase, decide what to change, edit several files and run commands. As
implementation becomes cheap, the developer's role shifts towards specifying, reviewing
and taking responsibility for code they did not write. Empirical work reflects both sides
of this shift. Developers report productivity gains, but also a "verification" burden and a
concern that continuous AI use weakens basic understanding of how the code works, a concern
voiced especially on behalf of junior developers [Felder et al. 2026].

Two observations motivate this project.

**First, the right amount of help is situational.** A senior developer working in an
unfamiliar module of a legacy system is, for that moment, a newcomer. A student who wrote a
small utility yesterday is, for that file, the expert. Adapting only to a person's general
experience level misses this variation. Familiarity is a property of a *person–code pair*
at a point in time, not of a person.

**Second, the cost of misunderstanding depends on the task.** Accepting a renamed variable
without full understanding is harmless; accepting a change to session handling or a data
migration is not. The agent's autonomy should therefore also respond to risk.

Current tools offer partial answers. Several agents provide a manual switch between a
planning mode and an acting mode (e.g. Cline's *Plan/Act*). Such switches are binary, rely
entirely on the developer to choose well, and do not respond to how well the developer
actually understands the resulting code.

This project asks:

> **How can a coding agent adjust its autonomy and explanation depth to the developer's
> familiarity with the code and the risk of the task, without increasing the developer's
> comprehension debt?**

**Contributions.** (1) A transparent policy model that maps familiarity and risk signals to
graded delegation levels, expressed as a human-readable configuration. (2) An open-source VS
Code prototype that *enforces* each level by gating agent capabilities and the content of its
guidance, rather than only instructing the model. (3) Two scaffolds, a plan gate and fading,
contestable comprehension checkpoints. (4) Findings from a design walkthrough, a
privacy-preserving instrumentation layer, and a formative study protocol.

---

## 2. Background and Related Work

### 2.1 Why one level of support does not fit all

The **expertise reversal effect** describes instructional techniques that benefit novices
but become ineffective, or even harmful, for more knowledgeable learners, because experts
must reconcile redundant guidance with what they already know [Kalyuga et al. 2003]. Applied
to coding agents, long explanations and step-by-step confirmation help a developer who is
new to the code and cost time and attention for one who knows it well.

**Scaffolding** [Wood, Bruner & Ross 1976] and **cognitive apprenticeship** [Collins, Brown
& Newman 1989] add a temporal dimension: support should be withdrawn ("faded") as competence
is demonstrated. Fading in Delegation Dials is driven by evidence of understanding, not by
elapsed time.

### 2.2 Levels of automation and their side effects

Autonomy is a continuum, not a switch. Parasuraman, Sheridan & Wickens [2000] describe
levels of automation applied to different stages of information processing. The
*ironies of automation* [Bainbridge 1983] and research on automation complacency
[Parasuraman & Manzey 2010] show that heavy automation can erode operator skill exactly
where it is needed: in supervising and recovering from automation failures. For coding
agents, the parallel is a developer who can no longer evaluate the code the agent produces.

### 2.3 Trust, transparency and control

Appropriate reliance requires trust that is *calibrated* to the system's actual reliability
[Lee & See 2004]. In conversational AI, predictability, reliability and transparency are
recurring trust factors [Becker & Fischer 2024]. **Mixed-initiative** design [Horvitz 1999]
asks when a system should act on its own and when it should defer to the user, and stresses
that users must be able to understand and redirect the system. Delegation Dials therefore
makes every adaptation visible, explainable and overridable.

### 2.4 Developers, students and AI coding tools

Studies of novices using AI code generators report both benefits and difficulties in
understanding and steering generated code [Prather et al. 2023]. Interviews with
software engineering students highlight over-reliance as a central concern [Choudhuri et al.
2025]. In industry, a mixed-methods study of German software engineers found that perceived
effectiveness of interaction strategies differs markedly with experience, that distrust of
output is associated with slower workflows, and recommends guided exploration and a joint
planning step before code generation [Felder et al. 2026]. Repository mining studies show that
core and peripheral contributors use coding agents differently [Cynthia et al. 2026], and
that agent adoption changes development practice over time [Agarwal et al. 2026]. A
user-centered evaluation approach for GenAI-assisted software design and engineering has
been proposed that combines literature-derived tasks and criteria with classroom evaluation
[Fischer & Lanquillon 2024].

Together, this work suggests that the interaction should differ between developers and
situations. What is missing is a concrete, testable mechanism for *how* it should differ,
and evidence of its effect on understanding.

### 2.5 Comprehension debt

By analogy with technical debt, we use **comprehension debt** for the gap between code a
developer has accepted into their project and code they can explain. Like technical debt,
it is invisible at the moment it is incurred and costly later, when the code must be
debugged, extended or defended in review. It is measurable at small scale: after a task,
ask the developer short questions about the behaviour of the code they accepted.

---

## 3. Design Goals

| | Goal | Grounded in |
|---|---|---|
| **DG1** | **Situational, not identity-based.** Adapt to familiarity with this code and to task risk, not to job title. | Expertise reversal; familiarity as a person–code property |
| **DG2** | **Enforced, not requested.** A level must change what the agent *can* do, not only what it is asked to do. | Reliability of LLM instruction-following is limited |
| **DG3** | **Legible and contestable.** The current level, its reasons and the rules behind it are visible; the developer can override the level and dispute any grading at any time. | Trust calibration; mixed-initiative design |
| **DG4** | **Support fades with demonstrated understanding.** | Scaffolding; cognitive apprenticeship |
| **DG5** | **Private by design.** Runs with local models; logs contain no code, task text or plain file paths. | Organisational constraints on public AI tools |

---

## 4. Approach

### 4.1 Signals

Delegation Dials uses only signals that are cheap to collect and easy to explain.

| Construct | Signal | Source |
|---|---|---|
| Familiarity | Share of the file's lines last authored by the developer | `git blame` |
| | Own commits touching the file in the last 90 days | `git log` |
| | Time the file has been active in the current session, excluding time spent waiting for the agent | Editor focus events |
| | Rolling accuracy on comprehension checkpoints *about this file* | Prototype |
| Risk | File is in a sensitive area (auth, payments, migrations, CI, infrastructure) | Path patterns |
| | Task mentions risky operations (delete, migrate, token, permission, …) | Task text |
| | Expected scope (number of files) | Task text heuristic |
| | No tests found near the code | File system |

Each construct is a weighted mean of its normalised signals. Missing signals (for example,
no git history) are dropped and the remaining weights renormalised, so absence of evidence
is not treated as evidence of unfamiliarity.

### 4.2 Delegation levels

| Level | Name | Agent may write files | Explanations | Comprehension checks (base rate) |
|---|---|---|---|---|
| 0 | Suggest | No | Full reasoning, concepts named; no full solutions | 0.80 |
| 1 | Plan, you implement | No | Short rationale per step; no full solutions | 0.50 |
| 2 | Edit with review | Yes, one diff at a time, each reviewed | One sentence per change | 0.25 |
| 3 | Autonomous | Yes | Summary at the end | 0 |

### 4.3 Decision policy

1. Familiarity selects a base level through three thresholds (default 0.25, 0.50, 0.75).
2. **High risk caps** the level (default: never fully autonomous).
3. **Medium or high risk adds a plan gate**: whenever the agent plans or writes, it first
   proposes a numbered plan that the developer accepts, revises or rejects. The gate applies
   regardless of the developer's override.
4. **The developer's override always wins** for the level itself. The policy's own suggestion
   is still recorded, so disagreements between person and policy become data.

The entire policy is a single YAML file (`policy/default-policy.yaml`). A team or a
researcher can change thresholds and weights per workspace without touching code, and a
developer can read exactly why the agent behaves as it does.

### 4.4 Scaffolds

**Plan gate.** Before any code is written for non-trivial risk, the agent reads the relevant
files and proposes a plan. At levels 0–1 the agreed plan *is* the deliverable: the developer
implements it.

**Comprehension checkpoints.** After an accepted change (or after guidance at levels 0–1),
the agent may ask one short question about the behaviour of the code, such as an edge case
or why a line is needed. The model grades the answer against the code's actual behaviour,
treating its own earlier reference answer as possibly wrong, and always shows feedback, so a
wrong answer turns into a short explanation. **Every grading can be disputed** by the
developer; their verdict then counts, and the dispute is logged. Answers can be skipped. The
probability of a check is the level's base rate multiplied by 0.5 for each consecutive correct
answer about the same file, and resets after a wrong answer.

---

## 5. Prototype

Delegation Dials is a VS Code extension written in TypeScript (about 1,700 lines).

```
 Signals ──► Estimator ──► Policy ──► Agent loop ──► LLM (OpenAI-compatible / Ollama)
     ▲                                     │
     │                         Plan gate · Comprehension checks
     └──── Status-bar dial · "Why this level?" · Override · Dispute
                         │
                   Local event log (JSONL, hashed paths)
```

**Separation of concerns.** The policy engine, signal collection, agent loop, scaffolds and
logging are plain Node modules with no dependency on VS Code. Only the UI layer touches the
editor API. This makes the full interaction flow testable with a scripted fake model, and it
would allow the same policy to drive a different agent or editor.

**Enforcement (DG2).** At levels 0–1 the file-editing tool is not offered to the model at
all, and any attempt to call it is refused; code blocks longer than eight lines in the
agent's guidance are withheld by the extension. At level 2 every edit opens VS Code's diff
view and waits for acceptance. Edits are validated before review: the text to replace must
match exactly one place (tolerating line-ending and indentation differences), and edits that
change nothing are refused, so the developer never reviews a change that cannot be applied or
that does nothing.

**Grounding.** The file the developer has open is sent with the task, so the agent does not
need to guess its content. Tool calls that a model writes as plain text are recovered and
executed, and a reply that ends by announcing a next step triggers up to two nudges to carry
it out.

**Legibility (DG3).** The status bar always shows the current level, with a marker when the
developer has overridden it. A *Why this level?* panel lists every factor with its value,
weight and observation (e.g. "you last wrote 12% of these lines"). One click changes the
level or returns it to automatic.

**Model.** Any OpenAI-compatible endpoint with tool calling. The default is a local Ollama
server, so no participant code leaves the machine during studies (DG5). Requests to the model
bypass the editor's proxy handling (a system proxy cannot reach a model on the local
machine), have a timeout, and can be cancelled at any time.

**Instrumentation.** Events (task start with scores and level, plan-gate decisions, edit
reviews, comprehension checks with the grader's verdict and any dispute, withheld code,
overrides, opening the *Why* panel) are appended to a local JSONL file. File paths are
replaced by salted hashes; task text and code are never written.

**Testing.** Twenty-six automated tests cover the policy (level selection, risk capping,
plan gate, overrides, handling of missing signals, workspace policy overrides), fading and
per-file comprehension accuracy, signal heuristics, the network client (timeouts, cancellation,
unreachable servers), and the agent loop with a scripted model: edit review, capability gating
at level 0, cancelled plans, invalid and no-op edits, tolerant matching of Windows line endings,
recovery of tool calls written as text, nudges after announced steps, withholding of long code at
levels 0–1, contestable grading, and that logs contain no plain paths. Continuous integration
runs them on Linux and Windows.

### 5.1 Design iteration from a walkthrough

Before any study with participants, the author ran a structured design walkthrough with a
local model (qwen2.5-coder:7b via Ollama) in a small demo codebase with git history from two
authors (`docs/walkthrough.md`). Five scenarios were run; they led to more than a dozen
changes, grouped here by what they reveal:

**The agent must be grounded and constrained in code, not only in prompts.** The local model
wrote tool calls as plain text and then "assumed" code it had not read, announced steps
without carrying them out, proposed edits that changed nothing, and, at levels 0–1, handed over
complete solutions despite instructions not to. Each was addressed in the extension: the open
file is sent with the task, text tool calls are recovered, announced steps trigger a bounded
nudge, no-op edits are refused, and long code blocks are withheld at levels 0–1. This extends
design goal DG2 (*enforced, not requested*) from tool permissions to the content of guidance.

**Comprehension debt appeared immediately.** In the first scenario, two suggested fixes for
session expiry looked correct but were not: one updated the activity timestamp before checking
it, so sessions never expired; the other never updated it at all. In both cases the
comprehension checkpoint asked precisely about the faulty behaviour.

**The model cannot be trusted to grade understanding of its own code.** In both cases above,
the model graded a correct answer as wrong, defending the code it had intended rather than the
code it had written. Grading is therefore now based on the code's actual behaviour and,
following DG3, contestable: the developer can dispute any grade, their verdict counts, and the
dispute is logged.

**Familiarity signals need care.** Comprehension accuracy earned in one file raised the level
in an unrelated file, and time spent waiting for the agent was counted as familiarity. Both
are now scoped: accuracy per file, and dwell time paused while a task runs.

**Gates create opportunities for scrutiny, not scrutiny itself.** In scenario 4 the plan gate
triggered correctly, but the accepted plan contained an irrelevant step. This motivates
comprehension checks on plans, not only on code.

**Override and explanation worked as intended; the local model's speed did not.** When the
developer overrode the policy to level 3 for an unfamiliar, medium-risk file, the status bar
and the *Why* panel stated the disagreement explicitly ("You chose this level; the policy
suggested level 0"), and the plan gate still applied. The first working step then exceeded
the 300-second timeout on the local hardware; the task ended with a clear message instead of
an indefinite wait.

---

## 6. Planned Formative Evaluation

*No participant results yet. This section describes the protocol (see `study/protocol.md`).*

**Questions.**
- **RQ1.** Compared with a fixed autonomous mode, does situational delegation reduce
  comprehension debt, and at what cost in time?
- **RQ2.** How often, in which situations and in which direction do developers override the
  policy, and what does this reveal about the familiarity and risk model?
- **RQ3.** How do developers experience the visible, adjustable dial in terms of control,
  trust and interruption?

**Design.** Within-subjects pilot, two conditions (*adaptive* vs. *fixed level 3*) × two
comparable tasks in a small unfamiliar codebase, order counterbalanced, 4–6 participants
with mixed experience. A pilot of this size is meant to find usability problems and refine
measures, not to test hypotheses. Given the walkthrough results, the pilot should use a model
that completes multi-step edits reliably, so that interaction design is not confounded with
model failures.

**Measures.** Comprehension debt (five-question quiz on the accepted code after each task),
task completion and time, functional correctness (provided tests), overrides, plan-gate
decisions and grading disputes (logs), System Usability Scale, raw NASA-TLX, and a short
semi-structured interview on control and trust.

---

## 7. Limitations

- **Familiarity is approximated.** Git authorship and recent commits are proxies; developers
  can understand code they did not write, and forget code they did. Dwell time measures
  visibility, not attention.
- **Risk is heuristic.** Path patterns and keywords will miss risky changes in innocuous
  places and flag harmless ones. The heuristic is deliberately simple and transparent so it
  can be challenged and refined.
- **LLM-graded comprehension is unreliable.** The model writes and grades its own questions.
  In the walkthrough, a 7B model graded correct answers as wrong when its own code was flawed.
  Disputes mitigate this but shift the burden to the developer; a human-rated subset is needed
  to assess grading reliability.
- **Weights and thresholds are initial guesses.** They are configurable precisely because
  they should be calibrated with data.
- **Small local models complete multi-step tasks unreliably.** With qwen2.5-coder:7b, the agent
  announced steps without executing them, proposed edits that changed nothing, did not complete
  a two-file rename, and exceeded a 300-second timeout at level 3, despite the safeguards above.
  The policy and interaction design are independent of the model, but their usefulness in
  practice depends on the agent's reliability, and model quality can confound interaction
  quality.
- **The walkthrough is a self-check, not a study.** One author, one machine, one model, five
  of seven planned scenarios. The author knew what to look for; participants unfamiliar with
  the code may accept flawed plans or empty diffs more readily.
- **The editor layer is tested by hand only.** Automated tests cover everything except the VS
  Code user interface (status bar, diff review, notifications).

---

## 8. Future Work

- Calibrate weights and thresholds from logged overrides and disputes: each is a labelled
  example of where the policy or the grader was wrong.
- Improve grading: a separate, stronger grader model; developer self-assessment against the
  reference answer by default; or counting only undisputed gradings as familiarity evidence.
- Comprehension checks on plans, before a plan can be accepted.
- Learn familiarity per code region (function, module) rather than per file.
- Longitudinal use: does comprehension debt accumulate or shrink over weeks, and does fading
  converge to an appropriate level?
- Compare situational adaptation with adaptation to self-reported experience, and with
  simple manual mode switching.
- Use in teaching: a delegation ceiling set by the instructor for assignments, with
  comprehension checkpoints as formative feedback.
- Engineering: a configurable timeout for slow local hardware, end-to-end tests of the editor
  layer, and linting.

---

## References

- Agarwal, S., He, H., & Vasilescu, B. (2026). AI IDEs or Autonomous Agents? Measuring the Impact of Coding Agents on Software Development. *MSR '26*. https://doi.org/10.1145/3793302.3793589
- Bainbridge, L. (1983). Ironies of automation. *Automatica, 19*(6), 775–779.
- Becker, C., & Fischer, M. (2024). Factors of Trust Building in Conversational AI Systems: A Literature Review. In *Artificial Intelligence in HCI (HCII 2024)*, LNCS, 27–44. https://doi.org/10.1007/978-3-031-60611-3_3
- Choudhuri, R., Ramakrishnan, A., Chatterjee, A., Trinkenreich, B., Steinmacher, I., Gerosa, M., & Sarma, A. (2025). Insights from the Frontline: GenAI Utilization Among Software Engineering Students. *CSEE&T 2025*.
- Cline Bot Inc. (2026). Cline: open-source coding agent (Plan/Act modes). https://github.com/cline/cline
- Collins, A., Brown, J. S., & Newman, S. E. (1989). Cognitive apprenticeship: Teaching the crafts of reading, writing, and mathematics. In L. B. Resnick (Ed.), *Knowing, Learning, and Instruction* (pp. 453–494). Erlbaum.
- Cynthia, S. T., Das, J. K., & Roy, B. (2026). Are We All Using Agents the Same Way? An Empirical Study of Core and Peripheral Developers' Use of Coding Agents. *MSR '26*. https://doi.org/10.1145/3793302.3793377
- Felder, L., Eisenreich, T., Fischer, M., Wagner, S., & Chen, C. (2026). Adoption of Generative Artificial Intelligence in the German Software Engineering Industry: An Empirical Study. *FSE Companion '26*, 334–344. arXiv:2601.16700
- Fischer, M., & Lanquillon, C. (2024). Evaluation of Generative AI-Assisted Software Design and Engineering: A User-Centered Approach. In *HCII 2024*, LNCS. https://doi.org/10.1007/978-3-031-60606-9_3
- Horvitz, E. (1999). Principles of mixed-initiative user interfaces. *Proc. CHI '99*, 159–166.
- Kalyuga, S., Ayres, P., Chandler, P., & Sweller, J. (2003). The expertise reversal effect. *Educational Psychologist, 38*(1), 23–31.
- Lee, J. D., & See, K. A. (2004). Trust in automation: Designing for appropriate reliance. *Human Factors, 46*(1), 50–80.
- Parasuraman, R., & Manzey, D. H. (2010). Complacency and bias in human use of automation: An attentional integration. *Human Factors, 52*(3), 381–410.
- Parasuraman, R., Sheridan, T. B., & Wickens, C. D. (2000). A model for types and levels of human interaction with automation. *IEEE Transactions on Systems, Man, and Cybernetics – Part A, 30*(3), 286–297.
- Prather, J., Reeves, B. N., Denny, P., et al. (2023). "It's Weird That it Knows What I Want": Usability and Interactions with Copilot for Novice Programmers. *ACM Transactions on Computer-Human Interaction, 31*(1). arXiv:2304.02491
- Wood, D., Bruner, J. S., & Ross, G. (1976). The role of tutoring in problem solving. *Journal of Child Psychology and Psychiatry, 17*(2), 89–100.