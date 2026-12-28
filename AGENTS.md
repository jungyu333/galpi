# Working on Galpi

Galpi helps developers resume work across local Git projects on Windows and
macOS. Start with the [project context](docs/context.md) and [roadmap](docs/progress.md).
Use the [requirements](docs/requirements.md) for acceptance criteria and the
[harness design](docs/harness/overview.md) for development procedures. Keep the
development harness separate from Galpi's future harness management features.
Verify the harness before scaffolding the app.

## Scope and approval

- Communicate with the user in Korean. Write design notes, progress reports and
  handoffs in Korean. Use English for executable instructions, workflows, code,
  comments, tests, commits, issues and PRs.
- For plan-only requests, return a prioritized sequence and verification plan
  without editing files or creating issues or branches. For review-only requests,
  report findings and evidence only. Do not apply fixes or publish comments.
- Work one step at a time. Preserve settled decisions. Ask one question at a
  time when a decision is needed. For changes, present the scope, priorities,
  sequence and checks. Wait for plan approval before starting implementation.
- Within an approved plan, create the issue and branch, implement, verify, fix,
  commit, push and open a PR. Obtain separate approval for merge and release.
  Never infer either from plan approval or passing checks.
- Stop the affected work for a decision on conflicting requirements, major
  architecture or dependency changes, data loss risks, force pushes, changes
  to core harness rules or MCP configuration. Respect runtime permissions.
  Never overwrite user changes.

## Coordinate work

Main owns user communication, approvals, planning, coordination and final
verification. Handle simple tasks directly. For complex work, Main assigns
independent sessions directly when available and authorized. Parallelize only
disjoint file ownership within one feature. Do not rely on nested delegation.

- Planner maps acceptance criteria and impact. Architect evaluates design,
  structural changes and database changes.
- Developer implements and fixes. Tester independently checks requirements
  and regressions. Reviewer reports findings without editing code.
- Explorer investigates code and references. Documenter maintains docs,
  change summaries and PR drafts.

Follow the workflow matching the user's intent. Plan-only requests stop
after planning. For findings alone use [review](docs/workflows/review.md).
For changes choose [feature](docs/workflows/feature.md) for new behavior,
[bugfix](docs/workflows/bugfix.md) for defects, [refactor](docs/workflows/refactor.md)
for behavior-preserving changes, [docs](docs/workflows/docs.md) for documentation
or [chore](docs/workflows/chore.md) for tooling and maintenance.
Honor explicitly requested skills. Check which tools, skills and workflows are
actually installed. Report missing independent checks accurately.

Main uses `plan-task` to define scope and checks. After approval, record
the checkpoint, create the issue and branch, and assign work. Before
publication, use `verify-changes` and follow the [review procedure](docs/workflows/review.md).
Use a separate read-only session for important changes as defined there,
even when the changes are instructions or documentation. If unavailable,
report the gap and pause publication. After verification and review,
use `commit-changes` and `create-pr`, then check CI and report to the user.

## Protect project boundaries

Follow the [foundation ADR](docs/adr/0001-foundation.md),
[app architecture](docs/architecture/overview.md) and
[database policy](docs/architecture/database.md). Start with one Electron,
React and TypeScript app in a pnpm workspace. Route renderer access through
`apps/desktop/src/renderer/src/shared/api/api.ts` and allowlisted preload
methods. Never expose raw IPC, filesystem or database access to the renderer.
Add ordered SQL migrations. Never edit a shipped migration.

Preserve users' repositories when managing registrations. Apply NFR-06 to
app traffic. Keep credentials, private paths, session history and local reports
out of Git and public discussions. Never send private code or sensitive data
to external documentation services. Use gh for GitHub work.

## Verify and review

1. Map changes to applicable acceptance criteria. Follow the
   [testing strategy](docs/architecture/testing.md). First demonstrate a failing
   test for business rules, Git parsing, database changes, migrations, IPC
   validation and bug fixes. UI and initial setup may be verified afterward.
   Use isolated repositories and temporary databases.
2. Check preserved behavior for refactors, consistency and links for docs,
   and startup and builds for environment changes. Run applicable formatting,
   lint, type and test checks. Inspect actual UI, verify data preservation
   and measure performance before and after relevant changes.
3. Distinguish local results from Windows and macOS CI after PR creation.
   Once the app is scaffolded, verify the build and run the full unit,
   component and integration test suites on both Windows and macOS for every PR.
   Report pending, unavailable and skipped checks. Never claim full verification
   while CI is pending. Never bypass checks, remove or disable tests to pass,
   or change expectations without evidence.
4. Seek independent review for substantive changes. Main may review minor
   documentation. Include Architect for structure or database changes and
   Tester for regressions. Block merge on unresolved Critical or Major findings.
   Record dispositions and reasons for declining Minor, Suggestion and Nitpick
   findings. Limit fix and re-review cycles to three.
5. On failure, diagnose the cause, try a different approach, then seek a
   stronger model or independent analysis. If blocked, report attempts,
   impact and options. Continue unaffected work.

## GitHub Flow and handoff

- Write issue and PR bodies in English without emoji. Use short section headings
  and concise bullets with one point per item. Use task lists for completion
  status and tables for comparisons. Omit sections that do not apply.
- Create an issue with purpose, relevant FR/NFR IDs, scope, acceptance criteria,
  tests, dependencies and completion conditions. Minor docs may skip the issue.
  Use a working branch with the issue number when available. Never push
  directly to main. Inspect the staged diff and use Conventional Commits.
- Summarize changes, linked issue and requirements, tests, actual results,
  review status, relevant screenshots, risks and checklist in the PR.
  Check docs and handoff before completion. Squash merge only after approval.
- After the approved merge, confirm the merged PR and its exact head. Update
  local main by fast-forward only. Verify the squash commit is on main and
  compare its changes with the reviewed branch, accounting for base updates.
  Stop cleanup on discrepancies, local work, another checkout of the branch
  or unexpected branch tips. Remove only the matching local and remote work
  branches if still present. Require the reviewed tip to match at deletion
  time for each branch. If this cannot be guaranteed, leave the branch
  intact and report it. Prune stale remote references and verify branch
  and working tree status. Never delete main or discard unmerged work.
- Track PLANNED → IN_PROGRESS → IMPLEMENTED → VERIFIED → IN_REVIEW → DONE.
  Mark stalled work BLOCKED. Identify the scope of verification explicitly.
  Reserve DONE for approved, merged work.
- For approved changes, update the ignored `.local/sessions/current.md` at
  approval, major milestones, unresolved failures, interruption, PR creation
  and completion. Record task, branch, issue/PR, authorization, changes,
  verification, open decisions and next step. Archive completed records in
  `.local/sessions/archive/`. Keep private plans in `.local/plans/` and reports
  in `.local/reports/`. Put shared decisions in docs.
- On resume or after compaction, reconcile approvals and the latest checkpoint
  with Git and GitHub. Pause affected work when approval or required evidence is unclear.
- Follow the [session decision guide](docs/harness/sessions.md#세션-전환-판단).
  At major phase transitions, proactively recommend a fresh session. Explain
  why, summarize verified results and remaining work, and offer a copyable
  restart prompt. Respect the user's choice within the approved scope.
  A restart prompt grants no approval. For planning or review only, keep
  any handoff in the reply.
