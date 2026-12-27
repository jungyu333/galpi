---
name: plan-task
description: Analyze a proposed Galpi change, prioritize steps or define acceptance criteria before implementation.
---

# Plan a task

Start from the request, settled decisions and applicable FR/NFR entries in docs/requirements.md. Check the roadmap and relevant ADRs against the current tree. Identify missing decisions separately from implementation details.

Use the [plan template](../../../docs/templates/plan.md) to structure the proposal.

When planning resumed work on another PC, use the [cross-device recovery procedure](../../../docs/harness/cross-device.md) to compare local Git state with shared records. Distinguish confirmed scope from unknown or pending approval. Keep this planning step read-only.

As Planner, return a Korean plan with scope, exclusions, dependencies, ordered priorities, affected files or roles, and a check for each acceptance criterion. Flag approval-sensitive changes under AGENTS.md. Ask only the next blocking question. For planning alone, stop without writes, issue creation or branch changes. Main tracks any subsequent approval.
