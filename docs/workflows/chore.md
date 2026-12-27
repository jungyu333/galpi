# Chore workflow

Use this workflow for tooling, environment, configuration, and dependency maintenance. Obtain a decision before changing core harness rules or MCP configuration.

1. Main identifies the affected environment and compatibility expectations, maps applicable requirements, and presents scope, risks, ownership, and checks. Planner assesses impact. Wait for approval before changing files.
2. Main assigns disjoint files. Architect reviews structural or dependency changes. Developer makes the approved change in a working branch, preserving unrelated configuration and user data.
3. Tester checks the affected setup and relevant regressions. Use `verify-changes` for applicable formatting, lint, type, test, startup, and build checks. Report unavailable platforms and dependencies explicitly.
4. Main applies the [review workflow](review.md) based on the actual impact.
5. Main follows the [publication and cleanup rules](../../AGENTS.md#github-flow-and-handoff) after verification and review.

Follow [shared rules](../../AGENTS.md). Stop for a major architecture or dependency change, data-loss risk, or an environment change that could overwrite user state until the required decision and preservation checks are resolved.
