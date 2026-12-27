# Review changes

Use this procedure for a findings-only request or the review step of an
approved change. Follow the [shared rules](../../AGENTS.md). Review grants
no permission to edit files, update checkpoints, publish comments or merge.

## Choose the review session

Main classifies the actual impact before assigning the review. If any part
is important, review the whole change in a separate read-only session.

| Scope | Reviewer |
|---|---|
| Minor documentation with no change to operating rules | Main may review |
| All other non-important changes, including substantive documentation, ordinary features, fixes, small refactors and routine maintenance | Main calls Reviewer directly |
| Core harness rules or permissions | Isolated Reviewer |
| Major architecture, IPC or security boundaries | Isolated Reviewer and Architect |
| Database schema or migrations | Isolated Reviewer and Architect |
| Risk of data loss or final review before a formal release | Isolated Reviewer |

Include Architect for other structural or database changes and Tester for
regressions. Keep prior approval requirements in force.

## Run the review

1. Main identifies the base, exact head or working snapshot, approved scope,
   acceptance criteria and available test evidence. Include staged, unstaged
   and relevant new files. Resolve an unclear target before reviewing.
2. For isolation, start a **new top-level session** in the same checkout.
   Use `codex --sandbox read-only --ask-for-approval never` or a new IDE
   chat in Read-only mode. Verify the effective sandbox before inspection.
   The new Main calls Reviewer directly. Confirm Reviewer inherited
   `read-only`. Reject escalation and external writes. A fresh subagent
   under a writable parent still inherits write access. If isolation cannot
   be confirmed, report the blocker and stop the important review.
3. Use [review-code](../../.agents/skills/review-code/SKILL.md) to inspect
   the diff, contracts and tests. Report severity, location, trigger,
   evidence, impact and suggested correction to Main. State any coverage
   gaps even if there are no findings. For review-only requests, stop here.

## Resolve findings in the implementation session

Main blocks merge for unresolved Critical or Major findings. Record how
Minor, Suggestion and Nitpick findings were handled and why any were declined.
Assign fixes within the approved scope, rerun affected checks and repeat
review on the updated snapshot with the required isolation. After three
fix and re-review cycles, stop and ask the user about remaining issues.
Confirm the reviewed content still matches the proposed commit before
returning to the [publication steps](../../AGENTS.md#coordinate-work).
