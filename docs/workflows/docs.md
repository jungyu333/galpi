# Documentation workflow

Use this workflow for documentation and design-note changes.

1. Main identifies the audience, source of truth, authorized files, and whether the request is a draft, plan-only, or approved change. Planner checks applicable requirements and settled decisions. For plan-only or draft requests, return the proposal without edits. Otherwise wait for plan approval. Only minor documentation may skip the issue.
2. Documenter uses `update-docs` to edit only assigned files. Write design notes and progress reports in Korean. Write executable instructions and shared workflows in English. Distinguish verified behavior from planned behavior.
3. Main or Documenter checks relative links, anchors, terminology, and consistency with the actual change. Use `verify-changes` when existing documentation checks apply.
4. Main applies the [review workflow](review.md) based on the actual impact.
5. Main follows the [publication and cleanup rules](../../AGENTS.md#github-flow-and-handoff) after verification and review.

Follow [shared rules](../../AGENTS.md). Stop when source documents conflict or a requested change would silently alter a settled requirement. Keep private paths, credentials, session history, and local reports out of shared documentation.
