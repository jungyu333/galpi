---
name: fix-bug
description: Reproduce and correct a defect or regression in Galpi. Use review-code for findings alone.
---

# Fix a bug

Collect expected behavior, observed behavior, environment and a minimal reproduction. Compare against the requirement and check for user changes. Confirm an approved fix scope under AGENTS.md before editing.

As Developer, isolate the cause and capture a failing regression test before the fix. Use temporary fixtures per docs/architecture/testing.md. If reproduction fails, report evidence and missing conditions before claiming a cause. Never change expectations merely to make a check pass.

Apply the smallest correction that addresses the cause. Rerun the reproduction and neighboring cases. Return failure and success evidence, remaining risks and independent retest steps to Main.
