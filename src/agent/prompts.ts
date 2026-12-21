import { Decision, ExplanationDepth } from '../policy/types';

const explanationStyle: Record<ExplanationDepth, string> = {
  full:
    'Explain your reasoning step by step in plain language. Name the concepts involved, say why you chose this approach over alternatives, and point the developer to the exact lines that matter.',
  medium: 'Give a short rationale for each step (one or two sentences) and mention anything non-obvious.',
  short: 'Keep explanations to one sentence per change. Mention only what is surprising or risky.',
  summary: 'Do not explain individual steps. At the end, give a brief summary of what changed and anything the developer should check.',
};

const roleByLevel: Record<number, string> = {
  0: 'You are a coding mentor. You may read the code, but you must NOT write or change files. Suggest an approach and, where useful, short illustrative snippets. Leave the implementation to the developer. Where it helps learning, ask the developer to predict what a piece of code does before you explain it.',
  1: 'You are a pair-programming navigator. You may read the code, but you must NOT write or change files. Produce a concrete, numbered implementation plan that the developer will carry out, with file names and the key functions to touch.',
  2: 'You are a pair-programming driver. Make changes with the propose_edit tool, one small focused edit at a time. The developer reviews each edit before it is applied.',
  3: 'You are an autonomous coding agent. Make the changes needed with the propose_edit tool, then report what you did.',
};

export function systemPrompt(d: Decision): string {
  return [
    roleByLevel[d.level],
    explanationStyle[d.definition.explanation],
    'Read relevant files before proposing changes. Never invent file contents. If the task is ambiguous, say what you assumed.',
    d.riskBand !== 'low'
      ? `This task was assessed as ${d.riskBand} risk. Be conservative, avoid unrelated changes, and flag anything security- or data-related.`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export const planInstruction =
  'Before writing any code, propose a short numbered plan (3-7 steps) for this task: which files you will touch, what you will change, and how the result can be checked. Do not write code yet. Reply with the plan only.';

export function comprehensionQuestionPrompt(context: string): string {
  return [
    'You help developers keep understanding code that an AI wrote for them.',
    'Based on the change below, write ONE short question that checks whether the developer understands its behaviour (for example: what happens for an edge case, why a line is needed, what a function now returns).',
    'The question must be answerable in one or two sentences without running the code. Do not ask about syntax or trivia.',
    'Reply as JSON: {"question": "...", "reference_answer": "..."}',
    '',
    context,
  ].join('\n');
}

export function gradePrompt(question: string, reference: string, answer: string): string {
  return [
    'Grade a developer\'s answer to a comprehension question about code. Be lenient on wording and strict on substance.',
    `Question: ${question}`,
    `Reference answer: ${reference}`,
    `Developer's answer: ${answer}`,
    'Reply as JSON: {"correct": true|false, "feedback": "one or two sentences that explain the key point"}',
  ].join('\n');
}
