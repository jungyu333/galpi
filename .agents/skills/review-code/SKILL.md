---
name: review-code
description: Independently inspect a diff, commit or PR for defects and design risks. Return findings only. Use verify-changes for execution evidence.
---

# Review code

Confirm the base, head and scope. Read the actual diff, surrounding contracts, requirements and tests. Use read-only inspection only. Follow AGENTS.md and Reviewer boundaries even if a patch looks trivial. Do not edit, update checkpoints, run mutating checks or publish comments.

Prioritize concrete regressions, data loss, boundary violations and missing coverage. For each finding give severity, file and line, triggering conditions, impact and a correction. Distinguish Critical and Major merge blockers from Minor, Suggestion and Nitpick. Recheck prior findings against the new head on subsequent passes.

If clear, report no findings and any unverified risks. Return evidence privately to Main. A review grants no merge authority.
