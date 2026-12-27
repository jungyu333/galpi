---
name: commit-changes
description: Prepare or create a scoped Conventional Commit for approved Galpi changes. Push and PR creation are separate actions.
---

# Commit changes

Main checks AGENTS.md, the approved scope, current branch, working tree and index. For a draft message, planning request or missing authorization, return a proposal without staging or committing. Use a working branch. Resolve ambiguous ownership before touching the index.

Review local verification and applicable formatting and lint results. If unrelated changes are already staged, leave the index intact and stop to resolve scope with the user. Stage explicit approved paths or hunks only.

Inspect the entire staged diff for unrelated work, credentials and private artifacts. Run `git diff --cached --check` for whitespace, then `git diff --cached --quiet` separately. Only exit code 1 from the latter indicates changes. Stop on an empty index diff, errors, failed checks or any unapproved content. Commit only the reviewed index without path arguments.

Commit with an English Conventional Commit message. Verify the resulting hash, changed paths and remaining status. Report them to the user. Do not infer push, PR or merge permission from a commit request.
