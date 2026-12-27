# Bugfix workflow

Use this workflow to correct a reproducible defect or regression.

1. Main records expected and observed behavior, environment, and reproduction steps, then maps the issue to requirements. Planner identifies affected behavior and risks. Present scope and checks and wait for approval before changes.
2. Main assigns the affected production and test files. Developer uses `fix-bug` to reproduce the problem and capture a failing regression test before applying the smallest correction. If reproduction fails, stop the fix and report the missing conditions without asserting a cause.
3. Tester independently checks the regression and neighboring normal, boundary, and failure cases using isolated fixtures where applicable. Use `verify-changes` to run the relevant existing checks.
4. Main applies the [review workflow](review.md) based on the actual impact.
5. Main follows the [publication and cleanup rules](../../AGENTS.md#github-flow-and-handoff) after verification and review.

Follow [shared rules](../../AGENTS.md). Stop for conflicting expected behavior, data-loss risk, or a major design or dependency change that needs a decision. Never change test expectations just to make a check pass.
