---
name: create-pr
description: Draft or open a GitHub PR for Galpi, including verification evidence. Use commit-changes for a local commit only.
---

# Create a pull request

Main checks AGENTS.md, the approved scope, base and head, issue, complete branch diff and any existing PR. For a wording draft or missing publication approval, return the proposed text only. Never infer push permission from a request for text. If publication intent is unclear, clarify before acting.

Use short English headings and one concise bullet per point. Link the issue and applicable FR/NFR IDs. Include changes, actual checks, review findings, risks, relevant screenshots and a task list. Use tables for comparisons. Omit unused sections, emoji and private details.

When a PR includes a cross-device handoff, use the [shared handoff template](../../../docs/templates/handoff.md) and the publication checks in the [cross-device recovery procedure](../../../docs/harness/cross-device.md). Include safe facts only and verify that any referenced work commit is available on the remote.

Before an authorized push, verify the commits, applicable type checks and related tests. Never force push or push directly to main. Use `gh pr create --draft` for an approved GitHub Draft PR and `gh pr create` for an approved ready-for-review PR. Check for an existing PR before retrying uncertain results. Verify the URL, draft status, base, head, body and CI state. Record the checkpoint. Leave merge and release for separate approval.
