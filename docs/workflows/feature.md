# Feature workflow

Use this workflow for approved behavior or capability additions.

1. Main selects this workflow, identifies applicable requirements and acceptance criteria, and presents scope, priorities, risks, ownership, and checks. Planner maps the criteria and dependencies. Wait for approval before implementation.
2. Main creates the issue and numbered working branch when required, then assigns disjoint file ownership. Architect reviews structural or database decisions. Before implementing business rules, Git parsing, database changes, migrations or IPC validation, demonstrate a failing test. Developer implements one verifiable slice at a time with `implement-feature`.
3. Tester derives cases from the requirements and independently checks the changed behavior. Use `write-tests` when cases are missing and `verify-changes` for existing checks.
4. Main applies the [review workflow](review.md) based on the actual impact.
5. Main follows the [publication and cleanup rules](../../AGENTS.md#github-flow-and-handoff) after verification and review.

Follow [shared rules](../../AGENTS.md). Stop the affected work for conflicting requirements, a major architecture or dependency change, data-loss risk, or changes to core harness or MCP rules until the required decision is made.
