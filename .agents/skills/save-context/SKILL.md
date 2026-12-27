---
name: save-context
description: Record or prepare a private Galpi checkpoint, pause summary or handoff for the next session. Keep public documentation separate.
---

# Save session context

Treat [hook reminders](../../../docs/harness/hooks.md) as advisory. They neither save a checkpoint nor establish approval. Check the latest record against Git even after compaction.

Reconcile the existing handoff with Git status, current branch, issue and PR when available. Mark unknown state explicitly. Follow AGENTS.md status definitions. For plan-only, review-only or draft requests, do not write a checkpoint.

Follow the [session procedures](../../../docs/harness/sessions.md) when saving, archiving or restoring context. Use the [session template](../../../docs/templates/session.md) for checkpoints.

For a PC transition, follow the [cross-device recovery procedure](../../../docs/harness/cross-device.md). Use the [shared handoff template](../../../docs/templates/handoff.md) for information safe to publish. Keep private records separate and publish only within the approved scope.

For authorized saves, confirm .local/sessions/current.md is ignored and untracked before writing. Preserve prior work. Archive completed records under .local/sessions/archive/ without overwriting older entries. Keep private plans in .local/plans/ and reports in .local/reports/. Never stage these files.

Record in Korean the task, status, branch, issue and PR, approvals, changes, checks and gaps, open decisions and next step. Exclude credentials. Verify the saved content and Git exclusion. Supply a restart prompt at a session transition. Reserve DONE for approved and merged work.
