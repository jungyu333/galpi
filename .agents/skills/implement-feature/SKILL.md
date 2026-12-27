---
name: implement-feature
description: Add approved Galpi behavior or extend a feature. Route regressions to fix-bug and test-only work to write-tests.
---

# Implement a feature

Confirm the approved criteria, working branch and assigned files with Main under AGENTS.md. If approval is missing, present the plan and wait. Check docs/architecture/overview.md and the relevant contracts before editing. Escalate conflicts or major design changes.

As Developer, implement one verifiable slice at a time. Start with a failing test where AGENTS.md requires it. Preserve unrelated changes and use the existing platform and IPC boundaries. Exercise the changed path and its failure cases.

Return the changed behavior, criterion-level evidence and gaps to Main for independent testing. Leave publication to Main.
