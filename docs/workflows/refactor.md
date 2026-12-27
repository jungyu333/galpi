# Refactor workflow

Use this workflow for internal restructuring that is intended to preserve behavior.

1. Main states the behavior and boundaries to preserve, identifies requirements and available tests, and presents scope, ownership, risks, and checks. Planner maps impacts. Wait for approval before editing.
2. Main assigns disjoint files. Architect evaluates structural, IPC, and database impacts. Establish baseline behavior with existing checks or authorized characterization tests before Developer makes small, isolated changes.
3. Tester independently checks preserved behavior and relevant failure cases. Use `verify-changes` for focused and neighboring checks. Add tests only where authorized and needed to establish behavior.
4. Main applies the [review workflow](review.md) based on the actual impact.
5. Main follows the [publication and cleanup rules](../../AGENTS.md#github-flow-and-handoff) after verification and review.

Follow [shared rules](../../AGENTS.md). If the work changes externally visible behavior, reclassify it as a feature or bugfix. Stop for an unapproved architecture or dependency change, data-loss risk, or unresolved requirement conflict.
