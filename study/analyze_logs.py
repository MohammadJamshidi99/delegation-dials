"""Summarise Delegation Dials session logs (JSONL).

Usage:
    python study/analyze_logs.py path/to/session-*.jsonl

Prints, per participant: tasks per level, overrides (and their direction),
plan-gate decisions, edit acceptance, and comprehension-check results.
Uses only the Python standard library.
"""
import json
import sys
from collections import Counter, defaultdict


def load(paths):
    for path in paths:
        with open(path, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line:
                    yield json.loads(line)


def main(paths):
    by_p = defaultdict(list)
    for e in load(paths):
        by_p[e.get("participant") or "unknown"].append(e)

    for pid, events in sorted(by_p.items()):
        tasks = [e for e in events if e["type"] == "task_start"]
        overrides = [e for e in events if e["type"] == "override_set"]
        plans = [e for e in events if e["type"] == "plan_gate"]
        edits = [e for e in events if e["type"] == "edit_reviewed"]
        checks = [e for e in events if e["type"] == "comprehension_check"]

        print(f"\n=== {pid} ===")
        print(f"tasks: {len(tasks)}  levels used: {dict(Counter(t['level'] for t in tasks))}")
        overridden = [t for t in tasks if t.get("overridden")]
        if overridden:
            up = sum(t["level"] > t["suggestedLevel"] for t in overridden)
            print(f"tasks run against policy: {len(overridden)} (more delegation: {up}, less: {len(overridden) - up})")
        print(f"override changes: {len(overrides)}")
        print(f"plan gate: {dict(Counter(p['action'] for p in plans))}")
        if edits:
            acc = sum(e["accepted"] for e in edits)
            print(f"reviewed edits: {len(edits)}, accepted {acc} ({acc / len(edits):.0%})")
        answered = [c for c in checks if not c.get("skipped")]
        if checks:
            correct = sum(bool(c.get("correct")) for c in answered)
            disputed = sum(bool(c.get("disputed")) for c in answered)
            print(f"comprehension checks: {len(checks)} asked, {len(checks) - len(answered)} skipped, "
                  f"{correct}/{len(answered)} correct, {disputed} grading(s) disputed")
        print(f"'why' panel opened: {sum(e['type'] == 'why_opened' for e in events)}")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv[1:])
