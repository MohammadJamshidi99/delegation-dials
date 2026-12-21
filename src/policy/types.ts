/** Shared types for the policy engine. Nothing here depends on VS Code or an LLM. */

export type Level = 0 | 1 | 2 | 3;
export type ExplanationDepth = 'full' | 'medium' | 'short' | 'summary';
export type RiskBand = 'low' | 'medium' | 'high';

/** Raw, observable signals about the developer's relationship to the code. */
export interface FamiliaritySignals {
  /** Share (0..1) of the file's lines last authored by this developer, or null if unknown (no git). */
  authorshipShare: number | null;
  /** Number of own commits touching the file in the recent window. */
  recentCommits: number;
  /** Minutes the file has been open/active in this session. */
  dwellMinutes: number;
  /** Rolling accuracy (0..1) on comprehension checkpoints, or null if none answered yet. */
  comprehensionAccuracy: number | null;
}

/** Raw, observable signals about the task. */
export interface RiskSignals {
  /** Workspace-relative paths the task is about (active file, mentioned files). */
  paths: string[];
  /** The task as the developer typed it. */
  taskText: string;
  /** Estimated number of files the change will touch. */
  estimatedFiles: number;
  /** Whether tests exist for the code in question. */
  hasTests: boolean;
}

export interface Score {
  value: number; // 0..1
  /** Human-readable contributions, used by the "Why this level?" panel. */
  contributions: { factor: string; value: number; weight: number; note: string }[];
}

export interface LevelDefinition {
  name: string;
  allowWrite: boolean;
  explanation: ExplanationDepth;
  comprehensionCheckBase: number;
}

export interface Policy {
  familiarity: {
    weights: { authorship: number; recentActivity: number; dwell: number; comprehension: number };
    saturation: { recentCommits: number; dwellMinutes: number };
  };
  risk: {
    sensitivePaths: string[];
    sensitiveTaskWords: string[];
    weights: { sensitivePath: number; taskWords: number; scope: number; noTests: number };
    scopeSaturationFiles: number;
    thresholds: { medium: number; high: number };
  };
  levels: { bands: [number, number, number]; maxLevelAtHighRisk: Level };
  levelDefinitions: Record<Level, LevelDefinition>;
  fading: { decay: number; resetOnWrongAnswer: boolean };
}

/** What the agent should do for one task. */
export interface Decision {
  /** Level actually used (override wins). */
  level: Level;
  /** Level the policy would choose on its own. */
  suggestedLevel: Level;
  overridden: boolean;
  definition: LevelDefinition;
  familiarity: Score;
  risk: Score;
  riskBand: RiskBand;
  /** Agree on a plan with the developer before any code is written. */
  planGate: boolean;
  /** Show every edit as a diff and wait for acceptance. */
  reviewEachEdit: boolean;
  /** Plain-language reasons, in order. */
  reasons: string[];
}
