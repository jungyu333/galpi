---
name: save-context
description: Record or prepare a private Galpi checkpoint, pause summary or handoff for the next session. Keep public documentation separate.
---

# Save session context

On resume or after compaction, reconcile approvals and the latest checkpoint with Git status, the current branch, and GitHub issues and PRs when available. Mark unknowns explicitly and pause work with unclear authorization. Follow AGENTS.md status definitions.

Apply the [session decision guide](../../../docs/harness/sessions.md#세션-전환-판단). When recommending a fresh session, explain why, summarize verified results and remaining work, and offer a copyable restart prompt. Respect the user's choice within the approved scope. The prompt grants no approval.

For plan-only, review-only or draft requests, provide any handoff in the reply without writing a checkpoint.

Follow the [session procedures](../../../docs/harness/sessions.md) when saving, archiving or restoring context. Use the [session template](../../../docs/templates/session.md) for checkpoints.

For a PC transition, follow the [cross-device recovery procedure](../../../docs/harness/cross-device.md). Use the [shared handoff template](../../../docs/templates/handoff.md) for information safe to publish. Keep private records separate and publish only within the approved scope.

For authorized saves, confirm .local/sessions/current.md is ignored and untracked before writing. Preserve prior work. Archive completed records under .local/sessions/archive/ without overwriting older entries. Keep private plans in .local/plans/ and reports in .local/reports/. Never stage these files.

Record in Korean the task, status, branch, issue and PR, approvals, changes, checks and gaps, open decisions and next step. Include the session recommendation and its reason when relevant. Exclude credentials. Verify the saved content and Git exclusion. Reserve DONE for approved and merged work.
