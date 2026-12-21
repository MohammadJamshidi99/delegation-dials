import * as fs from 'fs';
import * as path from 'path';
import { parse } from 'yaml';
import { Policy } from './types';

/** Load the default policy, then deep-merge a workspace override if one exists. */
export function loadPolicy(defaultPath: string, overridePath?: string): Policy {
  const base = parse(fs.readFileSync(defaultPath, 'utf8')) as Policy;
  if (overridePath && fs.existsSync(overridePath)) {
    const over = parse(fs.readFileSync(overridePath, 'utf8'));
    return deepMerge(base, over) as Policy;
  }
  return base;
}

export function defaultPolicyPath(extensionRoot: string): string {
  return path.join(extensionRoot, 'policy', 'default-policy.yaml');
}

function deepMerge(a: any, b: any): any {
  if (Array.isArray(b) || typeof b !== 'object' || b === null) return b ?? a;
  const out: any = { ...a };
  for (const k of Object.keys(b)) out[k] = k in a ? deepMerge(a[k], b[k]) : b[k];
  return out;
}
