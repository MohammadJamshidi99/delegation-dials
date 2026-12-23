# Delegation Dials: Situational Scaffolding for Human–Agent Collaboration in Software Development

**Mohammad Jamshidi** · Research prototype · 2026

> **Status.** This document describes a design science project in progress: the problem and
> research gap, the research design, the artifact (an open-source VS Code prototype), a
> demonstration through a structured design walkthrough (details in `docs/walkthrough.md`),
> and the planned formative evaluation. No participant data exist yet.

---

## Abstract

Generative AI has moved from completing lines of code to completing tasks. Recent empirical
work on its adoption in the German software industry shows that its benefits are unevenly
distributed: developer experience moderates how useful AI support is, distrust of AI output
goes together with slower work, and experienced engineers worry that newcomers lose their
understanding of the code they ship [Felder et al. 2026]. The same work recommends that tools
balance agent autonomy with collaboration and add a structured planning step. It does not yet
say *when* an agent should act on its own, *how much* it should explain, or how a tool could
protect understanding while the developer works. This project addresses that question with
**situational delegation**: a coding agent that adapts its autonomy and explanation depth to
(a) the developer's familiarity with the specific code at hand and (b) the risk of the task.
Following design science research, we derive five objectives from prior work, instantiate them
in *Delegation Dials*, a VS Code extension, and demonstrate it in a design walkthrough with a
local language model. The walkthrough produced *comprehension debt*, code that is accepted but
not understood, in the agent's very first suggestions, and showed that the model could not
reliably grade understanding of its own code. We outline a formative evaluation and the
contributions the project can make to human-centered research on AI-assisted software engineering.

---

## 1. Introduction

AI coding agents now read a codebase, plan a change, edit several files and run commands. As
implementation becomes cheap, the developer's role shifts towards specifying, reviewing and
taking responsibility for code they did not write themselves.

A mixed-methods study of German software engineers (18 interviews, 109 survey responses)
documents what this shift means in practice [Felder et al. 2026]. Three findings frame this project:

1. **Experience changes what helps.** Junior engineers rated detailed, specific instructions
   as effective far more often than senior engineers (78% vs. 39%), and the benefits of
   generative AI were distributed unevenly across experience levels.
2. **Verification is a cost.** Distrust of AI output was associated with lower perceived
   workflow speed, and the agent's limited awareness of the whole project creates extra
   checking work, described as a "verification tax".
3. **Understanding is at risk.** Experienced engineers worried that newcomers who rely on AI
   do not build problem-solving skills and depend on tools whose output they cannot validate.

From these findings the authors derive implications for tool vendors: support guided
exploration, let users specify context, **balance agent autonomy with collaboration**, clarify
intent before generating code, and add **a structured planning step** in which agent and
engineer define the task together [Felder et al. 2026]. Earlier work from the same research
group points in the same direction from a user-centered perspective: evaluating generative AI
tools along the software life cycle with students, Fischer & Lanquillon [2024] conclude that
human oversight and critical evaluation of AI output remain essential; and a review of trust in
conversational AI identifies predictability, reliability and transparency as key factors
[Becker & Fischer 2024].

Current tools offer partial answers, such as a manual switch between a planning mode and an
acting mode [Cline Bot Inc. 2026]. Such switches are binary and leave the decision entirely to
the developer, whatever their familiarity with the code.

These recommendations describe *what* good tools should do. They leave open *how* a tool should
decide, moment by moment, how much to do itself, and *how* it could keep the developer's
understanding intact while it works. Two observations suggest that a fixed answer will not do.

**The right amount of help is situational.** A senior developer in an unfamiliar legacy module
is, for that moment, a newcomer; a student who wrote a utility yesterday is, for that file, the
expert. Learning research calls the cost of mismatched guidance the *expertise reversal effect*
[Kalyuga et al. 2003]: support that helps novices hinders experts. Familiarity is therefore a
property of a *person–code pair* at a point in time, not of a person.

**The cost of misunderstanding depends on the task.** Accepting a renamed variable without full
understanding is harmless; accepting a change to session handling or a data migration is not.

This project therefore asks:

> **How can a coding agent adapt its autonomy and explanation depth to the developer's
> familiarity with the code and the risk of the task, so that experienced developers are not
> slowed down and less familiar developers keep understanding, and ownership of, the code they
> accept?**

We approach the question with design science research [Hevner et al. 2004; Peffers et al. 2007]:
objectives derived from prior work, an artifact that instantiates them, a demonstration, and a
planned evaluation. Section 2 reviews the research this project builds on, Section 3 states the
gap, Section 4 presents the research design, Section 5 the artifact, Section 6 the demonstration,
Section 7 the potential contributions and Section 8 the limitations.

---

## 2. Background

### 2.1 Human-centered research on generative AI in software engineering

Fischer and colleagues study generative AI in software engineering from a human-centered
perspective, combining empirical work with practitioners and students:

- **Adoption in industry.** The FSE'26 study above shows that experience and organisational
  context moderate the effectiveness of generative AI tools, identifies verification and project
  context as central barriers, and formulates design implications for tool vendors
  [Felder et al. 2026].
- **User-centered evaluation.** Fischer & Lanquillon [2024] combine a literature review with a
  classroom evaluation (18 business information systems students) to identify tasks along the
  software development life cycle where generative AI helps, and criteria such as usability,
  effectiveness and integration into existing workflows for evaluating tools.
- **Trust.** Becker & Fischer [2024] review the factors that build trust in conversational AI
  (among them predictability, reliability and transparency), grouped into system-related,
  environmental and user-related factors.
- **Human-centered AI design.** A systematic review of UX frameworks for human-centered AI in
  generative AI systems [Schröder & Fischer 2025], user reception of LLM-powered systems in
  academic settings [Langer et al. 2025], and a regulatory framework for LLM-based systems in
  higher education [Becker & Fischer 2026] extend this line to responsible design.
- **Adaptivity.** Earlier work on context-adaptive e-learning [F. Fischer & M. Fischer 2024a] and
  personalized gamification [F. Fischer & M. Fischer 2024b] shows a recurring theme: adaptation
  to the user and context is promising, but a personalised concept is no guarantee of success and
  must fit its specific context.

Together, this body of work establishes that *who* uses generative AI, *in which context*, and
*with how much trust* shapes its value, and that human oversight must be preserved. This project
takes these findings as its starting point and asks how a tool can act on them.

### 2.2 Theoretical lenses

- **Expertise reversal and scaffolding.** Guidance that benefits novices can hinder experts
  [Kalyuga et al. 2003]. Scaffolding should be withdrawn ("faded") as competence is demonstrated
  [Wood, Bruner & Ross 1976; Collins, Brown & Newman 1989].
- **Levels of automation.** Autonomy is a continuum, not a switch [Parasuraman, Sheridan &
  Wickens 2000]. Heavy automation erodes exactly the skills needed to supervise it
  [Bainbridge 1983; Parasuraman & Manzey 2010].
- **Trust calibration and mixed initiative.** Appropriate reliance needs trust that matches the
  system's actual reliability [Lee & See 2004]; users must be able to understand and redirect
  a system that acts on their behalf [Horvitz 1999].
- **Psychological ownership.** The feeling that something is "mine" [Van Dyne & Pierce 2004];
  here, the feeling that accepted code is the developer's own and that they can answer for it.

### 2.3 Comprehension debt

By analogy with technical debt, we use **comprehension debt** for the gap between code a
developer has accepted into their project and code they can explain. Like technical debt, it is
invisible when incurred and costly later, when the code must be debugged, extended or defended
in review. It is the behavioural counterpart of the skill-erosion concern reported by
practitioners [Felder et al. 2026], and it can be measured during work by asking short
questions about the behaviour of accepted code.

---

## 3. Research Gap

| Established in prior work | What remains open | Response in this project |
|---|---|---|
| Developer experience moderates the benefit of generative AI; newcomers risk losing understanding [Felder et al. 2026] | Tools treat everyone the same. How could a tool respond to experience, and more precisely to familiarity with *this* code? | Situational familiarity, estimated per person–code pair |
| Tools should balance autonomy with collaboration and add a joint planning step [Felder et al. 2026] | *When* should an agent act autonomously, when only advise, and when plan first, and who decides? | Graded delegation levels; risk-triggered plan gate; developer override |
| Evidence is self-reported and cross-sectional [Felder et al. 2026] | How can understanding be observed *behaviourally, during work*? | Comprehension checkpoints; comprehension debt as outcome |
| Human oversight and critical evaluation of AI output remain essential; criteria assess tools [Fischer & Lanquillon 2024] | How can a tool *support* critical evaluation, and how should the interaction itself be evaluated? | Checkpoints after accepted code; evaluation criteria for the interaction (comprehension, appropriate delegation, ownership) |
| Predictability, reliability and transparency build trust [Becker & Fischer 2024] | How do these factors apply to an agent that acts on code and adapts itself? | Visible, explained, overridable adaptation; contestable grading |
| Personalisation must fit its context and is no guarantee of success [F. Fischer & M. Fischer 2024b] | Adaptation must be situational, correctable and evaluated, not assumed | Override always wins and is logged; formative evaluation |

**In short:** prior work tells us *that* coding assistance should depend on the developer and
the situation, and *which* qualities (oversight, transparency, a planning step) good tools need.
What is missing is a concrete, transparent **mechanism** for adapting a coding agent's
autonomy and guidance, and a way to **observe whether the developer still understands** the
result.

---

## 4. Research Design

### 4.1 Object and subject of the research

- **Object of study:** the *interaction policy* between a developer and a coding agent, that is,
  the rules that decide how much the agent does, how much it explains, and when it asks the
  developer to plan or to demonstrate understanding. The policy is instantiated in the
  artifact *Delegation Dials* (Section 5), but it is independent of a particular agent or model.
- **Subjects:** developers working with a coding agent in situations of varying familiarity and
  risk: students, junior developers and experienced developers, each of whom can be familiar
  with one part of a codebase and unfamiliar with another.
- **Unit of analysis:** a *task episode*, one developer working on one task in one piece of code,
  characterised by familiarity, risk, the delegation level used, and what the developer
  understood afterwards.

### 4.2 Research questions

- **RQ1 (effect).** Compared with a fixed autonomous mode, does situational delegation reduce
  comprehension debt, and at what cost in efficiency?
- **RQ2 (policy).** How often, in which situations and in which direction do developers override
  the policy, and what does this reveal about how familiarity and risk should be estimated?
- **RQ3 (experience).** How do developers experience visible, adjustable delegation in terms of
  control, trust and ownership of the resulting code?

### 4.3 Objectives

| | Objective | Derived from | Realised in the artifact by |
|---|---|---|---|
| **O1** | **Estimate familiarity situationally.** Treat competence as a property of a person–code pair, not of a person. | Experience moderates benefit [Felder et al. 2026]; expertise reversal [Kalyuga et al. 2003] | Familiarity score from git authorship, recent commits, time in file and comprehension per file |
| **O2** | **Adapt autonomy and guidance, and enforce it.** A level must change what the agent *can* do, not only what it is asked to do; risky work starts with a joint plan. | Balance autonomy, planning step [Felder et al. 2026]; levels of automation [Parasuraman et al. 2000] | Four delegation levels; write tools withheld below level 2; long solutions withheld at levels 0–1; risk-triggered plan gate |
| **O3** | **Make adaptation legible and contestable.** The developer always sees the level and why, can override it, and can dispute any grading. | Predictability, reliability, transparency [Becker & Fischer 2024]; trust calibration [Lee & See 2004]; mixed initiative [Horvitz 1999] | Status-bar dial; "Why this level?" panel; one-click override; dispute button; rules in one readable file |
| **O4** | **Protect understanding and ownership.** Detect comprehension debt while working and fade support as understanding is shown. | Skill erosion concern [Felder et al. 2026]; oversight and critical evaluation [Fischer & Lanquillon 2024]; scaffolding [Wood et al. 1976] | Comprehension checkpoints with fading; developer implements at levels 0–1 and reviews each edit at level 2 |
| **O5** | **Be private and evaluable by design.** Work within organisational and regulatory constraints and produce data for research. | GDPR and AI Act constraints [Felder et al. 2026]; responsible AI in education [Becker & Fischer 2026] | Local models via Ollama; anonymised event log (no code, task text or plain paths) |

### 4.4 Research process

The project follows the design science research methodology of Peffers et al. [2007], with
evaluation planned as a sequence of formative, increasingly naturalistic steps
[Venable et al. 2016].

```mermaid
flowchart LR
    P["1 Problem<br/>uneven benefit, verification cost,<br/>risk to understanding"] --> O["2 Objectives<br/>O1 to O5"]
    O --> D["3 Design and development<br/>Delegation Dials"]
    D --> W["4 Demonstration<br/>design walkthrough"]
    W -->|"findings feed back"| D
    W --> E["5 Evaluation<br/>formative pilot, planned"]
    E -->|"refine policy"| D
    E --> C["6 Communication<br/>open-source repo, write-up"]
```

| Phase | What was done | Status |
|---|---|---|
| 1 Problem identification | Grounded in empirical findings on GenAI adoption and human-centered evaluation (Sections 1–3) | Done |
| 2 Objectives | Five objectives derived from prior work and theory (4.3) | Done |
| 3 Design and development | VS Code prototype, 26 automated tests, CI/CD (Section 5) | Done (v0.2.0) |
| 4 Demonstration | Structured design walkthrough with a local model; led to more than a dozen design changes (Section 6) | Done |
| 5 Evaluation | Formative pilot with participants (4.5) | Planned |
| 6 Communication | Public repository, this write-up | Ongoing |

### 4.5 Evaluation design

**Design.** A within-subjects formative pilot: two conditions, *adaptive* (policy decides,
override allowed) vs. *fixed level 3* (autonomous agent), × two comparable tasks in a small,
unfamiliar codebase (one lower-risk, one security-relevant), order counterbalanced, 4–6
participants with mixed experience (students, junior and experienced developers). Following
Fischer & Lanquillon [2024], participants work in a realistic setting and think aloud. A pilot of
this size serves to refine the artifact and the measures, not to test hypotheses. Based on the
walkthrough (Section 6), it should use a model that completes multi-step edits reliably, so that
interaction design is not confounded with model failures.

**Constructs and measures.**

| Construct | Measure | RQ |
|---|---|---|
| Comprehension debt (understanding) | Five-question quiz on the accepted code after each task, rated with a rubric | RQ1 |
| Efficiency | Task time, completion, functional correctness (provided tests), raw NASA-TLX workload | RQ1 |
| Appropriateness of delegation | Overrides (direction, situation), plan-gate decisions, edit acceptance, grading disputes (log) | RQ2 |
| Ownership | Adapted psychological ownership items [Van Dyne & Pierce 2004] ("I feel this code is mine", "I could defend this code in a review") + interview | RQ3 |
| Trust and control | Interview; whether flawed suggestions are accepted or rejected (calibration) | RQ3 |
| Usability | System Usability Scale (SUS) | RQ3 |

**Analysis.** Descriptive comparison per condition; thematic analysis of think-aloud and
interview data. To examine whether the familiarity score means what it should, answers are
grouped by familiarity band to estimate *P(correct answer | familiarity)*; with more data, the
information that each signal carries about comprehension (for example, mutual information
between a signal and quiz correctness) can guide the weights in the policy file instead of
initial guesses. Overrides serve as labelled examples of where the policy was wrong.

**Ethics and data protection.** Informed consent, pseudonymous IDs, local models, no code or task
text in logs; protocol details in `study/protocol.md`.

---

## 5. Artifact: Delegation Dials

*Delegation Dials* is a VS Code extension (TypeScript, about 1,700 lines) that instantiates the
interaction policy. The technical structure, with flowcharts and an explanation of every part of
the repository, is described in `docs/architecture.md`.

### 5.1 Estimating familiarity and risk (O1)

| Construct | Signal | Source |
|---|---|---|
| Familiarity | Share of the file's lines last authored by the developer | `git blame` |
| | Own commits touching the file in the last 90 days | `git log` |
| | Time the file has been active in the session, excluding time spent waiting for the agent | Editor focus events |
| | Rolling accuracy on comprehension checkpoints *about this file* | Prototype |
| Risk | File in a sensitive area (auth, payments, migrations, CI, infrastructure) | Path patterns |
| | Task mentions risky operations (delete, migrate, token, permission, …) | Task text |
| | Expected scope (number of files) | Task text heuristic |
| | No tests found near the code | File system |

Each construct is a weighted mean of its normalised signals. Missing signals (for example, no
git history) are dropped and the remaining weights renormalised, so absence of evidence is not
treated as unfamiliarity.

### 5.2 Delegation levels and policy (O2)

| Level | Name | Agent may write files | Guidance | Comprehension checks (base rate) |
|---|---|---|---|---|
| 0 | Suggest | No | Explains relevant lines and pitfalls; no full solutions | 0.80 |
| 1 | Plan, you implement | No | Numbered plan; no full solutions | 0.50 |
| 2 | Edit with review | Yes, one diff at a time, each reviewed | One sentence per change | 0.25 |
| 3 | Autonomous | Yes | Summary at the end | 0 |

1. Familiarity selects a base level through three thresholds (default 0.25 / 0.50 / 0.75).
2. **High risk caps** the level (default: never fully autonomous).
3. **Medium or high risk adds a plan gate:** before planning or writing, the agent proposes a
   numbered plan that the developer accepts, revises or rejects, the "structured planning step"
   recommended by Felder et al. [2026]. The gate applies regardless of an override.
4. **The developer's override always wins** for the level itself; the policy's suggestion is
   still logged, so disagreements between person and policy become data.

Levels are **enforced in code**: below level 2 the editing tool is not offered to the model at
all, and code blocks longer than eight lines are withheld from its guidance. The whole policy is
one human-readable file (`policy/default-policy.yaml`) that a team or researcher can change per
workspace.

### 5.3 Legibility and contestability (O3)

The status bar always shows the current level, with a marker when the developer has overridden
it. A *Why this level?* panel lists every factor with its value, weight and observation (e.g.
"you last wrote 12% of these lines"). One click changes the level or returns it to automatic.
Every grading of a comprehension check can be disputed; the developer's verdict then counts.

### 5.4 Comprehension checkpoints (O4)

After an accepted change, or after guidance at levels 0–1, the agent may ask one short question
about the behaviour of the code. The answer is graded against the code's actual behaviour, and
feedback is always shown, so a wrong answer becomes a short explanation. Answers can be skipped.
The probability of a check is the level's base rate × 0.5 for each consecutive correct answer
about the same file, and resets after a wrong answer: support fades as understanding is shown.

### 5.5 Privacy and instrumentation (O5)

Any OpenAI-compatible model endpoint can be used; the default is a local Ollama server, so no
code leaves the machine. An event log records levels, overrides, plan-gate decisions, edit
reviews, checkpoints with grader verdict and disputes, and withheld code, with file paths
replaced by salted hashes and without code or task text.

---

## 6. Demonstration: Design Walkthrough

Before involving participants, the author ran five scenarios with a local model
(qwen2.5-coder:7b via Ollama) in a demo codebase with git history from two authors
(`docs/walkthrough.md`). The policy behaved as designed: an unfamiliar, security-relevant file
started at level 0 (familiarity 0–1%, risk 55%); the author's own file reached level 2
(familiarity 53%); risky tasks triggered the plan gate even under an override to level 3; and the
*Why* panel stated disagreements explicitly ("You chose this level; the policy suggested level 0").
The walkthrough also produced five findings that changed the design:

1. **Comprehension debt appeared immediately.** Two suggested fixes for session expiry looked
   correct but were not: one updated the activity timestamp before checking it, so sessions never
   expired; the other never updated it at all. In both cases the checkpoint asked precisely about
   the faulty behaviour.
2. **The model could not grade understanding of its own code.** In both cases it graded a correct
   answer as wrong, defending the code it intended rather than the code it wrote. Grading is now
   based on the code's actual behaviour and is contestable (O3).
3. **Constraints must be enforced, not requested.** The model handed over complete solutions at
   levels 0–1, wrote tool calls as text and then "assumed" code, announced steps without doing
   them, and proposed edits that changed nothing. Each was addressed in the extension, not the
   prompt (O2).
4. **Familiarity signals need scoping.** Comprehension earned in one file raised the level in
   another, and time spent waiting for the agent counted as familiarity. Both are now scoped (O1).
5. **A gate creates an opportunity for scrutiny, not scrutiny itself.** The plan gate triggered
   correctly, but an accepted plan contained an irrelevant step: comprehension debt can arise at
   the planning stage too.

---

## 7. Potential Contributions

The project is at an early stage; its contributions are *potential* until the evaluation is
carried out. Each builds directly on the research described in Section 2.

**C1. A mechanism for the design implications of the FSE'26 adoption study.** Felder et al. [2026]
recommend balancing agent autonomy with collaboration and adding a structured planning step,
and show that experience moderates the benefit of generative AI. This project turns these
recommendations into an explicit, inspectable policy: graded delegation levels driven by
situational familiarity and task risk, with a risk-triggered joint plan. It proposes an answer to
the question the study leaves to tool vendors: *how* much autonomy, *when*.

**C2. A behavioural measure of the skill-erosion concern.** Where practitioners report, in
surveys and interviews, that understanding of AI-generated code is at risk, comprehension
checkpoints observe understanding *during work*, per file and per task. Comprehension debt offers
a construct that future studies can measure alongside self-reports, complementing the
self-reported, cross-sectional evidence base [Felder et al. 2026].

**C3. Trust factors operationalised for acting, adapting agents.** The trust factors identified
by Becker & Fischer [2024] (predictability, reliability, transparency) are translated into
concrete interface mechanisms for an agent that changes code: a visible level, an explanation of
every factor, rules in one readable file, overrides, and contestable grading. The walkthrough
adds a new reliability concern: a model that grades understanding of its own flawed code.

**C4. Interaction-level criteria for user-centered evaluation.** Fischer & Lanquillon [2024]
propose criteria such as usability, effectiveness and workflow integration for evaluating
generative AI tools, and stress human oversight. This project adds criteria at the level of the
interaction (comprehension debt, appropriateness of delegation measured through overrides,
ownership), together with an instrumented, privacy-preserving prototype that can collect them in
classroom and industry settings.

**C5. Situational adaptivity as a design principle.** Extending the group's work on context-
adaptive and personalised systems [F. Fischer & M. Fischer 2024a, 2024b] to software engineering,
the project models competence as a property of a person–code pair and treats every override as
evidence. This makes adaptation correctable and evaluable, rather than assumed.

**C6. An open, reusable research instrument.** The prototype, its policy file, demo workspace,
walkthrough protocol and log analysis are open source, run with local models, and are covered by
26 automated tests and CI/CD, so that studies with students and partner companies can reuse and
extend them.

| Contribution | Builds on | Evidence so far |
|---|---|---|
| C1 Mechanism for autonomy and planning | Felder et al. 2026 | Designed and demonstrated |
| C2 Behavioural measure of understanding | Felder et al. 2026 | Demonstrated (two cases); to be evaluated |
| C3 Trust factors operationalised | Becker & Fischer 2024 | Designed; one new reliability finding |
| C4 Interaction-level evaluation criteria | Fischer & Lanquillon 2024 | Proposed; to be evaluated |
| C5 Situational adaptivity | F. Fischer & M. Fischer 2024a, 2024b | Designed and demonstrated |
| C6 Open research instrument | Whole line of work | Released (v0.2.0) |

---

## 8. Limitations

- **Familiarity is approximated.** Git authorship and recent commits are proxies; developers can
  understand code they did not write and forget code they did. Dwell time measures visibility,
  not attention.
- **Risk is heuristic.** Path patterns and keywords will miss risky changes in innocuous places
  and flag harmless ones; the heuristic is deliberately simple and transparent so it can be
  challenged.
- **Weights and thresholds are initial guesses**, configurable precisely so that evaluation data
  can calibrate them.
- **Model-graded comprehension is unreliable.** In the walkthrough, a 7B model graded correct
  answers as wrong when its own code was flawed. Disputes mitigate this but shift the burden to
  the developer; a human-rated subset is needed.
- **Small local models complete multi-step tasks unreliably.** The agent announced steps without
  executing them, proposed no-op edits, did not complete a two-file rename, and exceeded a
  300-second timeout at level 3. Model quality can confound interaction quality.
- **The demonstration is a self-check, not a study.** One author, one machine, one model, five of
  seven planned scenarios. Participants unfamiliar with the code may accept flawed plans or empty
  diffs more readily.
- **Several cited works are used at the level of their published titles and abstracts**; their
  full findings may refine the positioning above.

---

## References

- Bainbridge, L. (1983). Ironies of automation. *Automatica, 19*(6), 775–779.
- Becker, C., & Fischer, M. (2024). Factors of Trust Building in Conversational AI Systems: A Literature Review. In *Artificial Intelligence in HCI (AI-HCI 2024, HCII 2024)*, LNCS, 27–44. https://doi.org/10.1007/978-3-031-60611-3_3
- Becker, C., & Fischer, M. (2026). A Regulatory Framework for LLM-Based Recommendation Systems in Higher Education. In *Artificial Intelligence in HCI (AI-HCI 2026, HCII 2026)*, LNCS 16743, 417–434. https://doi.org/10.1007/978-3-032-30846-7_27
- Cline Bot Inc. (2026). Cline: open-source coding agent (Plan/Act modes). https://github.com/cline/cline
- Collins, A., Brown, J. S., & Newman, S. E. (1989). Cognitive apprenticeship: Teaching the crafts of reading, writing, and mathematics. In L. B. Resnick (Ed.), *Knowing, Learning, and Instruction* (pp. 453–494). Erlbaum.
- Felder, L., Eisenreich, T., Fischer, M., Wagner, S., & Chen, C. (2026). Adoption of Generative Artificial Intelligence in the German Software Engineering Industry: An Empirical Study. *FSE Companion '26*, 334–344. arXiv:2601.16700
- Fischer, F., & Fischer, M. (2024a). Context-Adaptive E-Learning Concept in a Smart Home Scenario. *INTED2024 Proceedings*, 3305–3314.
- Fischer, F., & Fischer, M. (2024b). Personalized Gamification to Promote User Engagement: A Case Study. *INTED2024 Proceedings*, 3330–3340.
- Fischer, M., & Lanquillon, C. (2024). Evaluation of Generative AI-Assisted Software Design and Engineering: A User-Centered Approach. In *Artificial Intelligence in HCI (AI-HCI 2024, HCII 2024)*, LNCS, 31–47. https://doi.org/10.1007/978-3-031-60606-9_3
- Hevner, A. R., March, S. T., Park, J., & Ram, S. (2004). Design science in information systems research. *MIS Quarterly, 28*(1), 75–105.
- Horvitz, E. (1999). Principles of mixed-initiative user interfaces. *Proc. CHI '99*, 159–166.
- Kalyuga, S., Ayres, P., Chandler, P., & Sweller, J. (2003). The expertise reversal effect. *Educational Psychologist, 38*(1), 23–31.
- Lang, J., & Fischer, M. (2026). Generative Artificial Intelligence for Requirements Engineering in Software Development – Analysis of the State-of-the-Art. In *HCI International 2025 – Late Breaking Papers*, LNCS, 175–185. https://doi.org/10.1007/978-3-032-13187-4_12
- Langer, Y., Jamali, M., & Fischer, M. (2025). Bridging AI and Academia: Assessing User Reception of LLM-Powered Recommendation Systems. In *HCI International 2025*, LNCS, 70–85. https://doi.org/10.1007/978-3-031-93864-1_6
- Lee, J. D., & See, K. A. (2004). Trust in automation: Designing for appropriate reliance. *Human Factors, 46*(1), 50–80.
- Parasuraman, R., & Manzey, D. H. (2010). Complacency and bias in human use of automation: An attentional integration. *Human Factors, 52*(3), 381–410.
- Parasuraman, R., Sheridan, T. B., & Wickens, C. D. (2000). A model for types and levels of human interaction with automation. *IEEE Transactions on Systems, Man, and Cybernetics – Part A, 30*(3), 286–297.
- Peffers, K., Tuunanen, T., Rothenberger, M. A., & Chatterjee, S. (2007). A design science research methodology for information systems research. *Journal of Management Information Systems, 24*(3), 45–77.
- Schröder, F., & Fischer, M. (2025). State-of-the-Art UX Frameworks for Human-Centered AI in Generative AI Systems: A Systematic Literature Review. In *Artificial Intelligence in HCI (AI-HCI 2025, HCII 2025)*, LNCS, 435–450. https://doi.org/10.1007/978-3-031-93412-4_27
- Van Dyne, L., & Pierce, J. L. (2004). Psychological ownership and feelings of possession: Three field studies predicting employee attitudes and organizational citizenship behavior. *Journal of Organizational Behavior, 25*(4), 439–459.
- Venable, J., Pries-Heje, J., & Baskerville, R. (2016). FEDS: A framework for evaluation in design science research. *European Journal of Information Systems, 25*(1), 77–89.
- Wood, D., Bruner, J. S., & Ross, G. (1976). The role of tutoring in problem solving. *Journal of Child Psychology and Psychiatry, 17*(2), 89–100.
