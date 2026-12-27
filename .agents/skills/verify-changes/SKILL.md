---
name: verify-changes
description: Run existing checks and assess acceptance evidence for a Galpi change. Use review-code for critique and write-tests for new cases.
---

# Verify changes

Run [isolated handler tests](../../../docs/harness/hooks.md) for changes to those fixtures or policies. Verify approval and Git safeguards manually. A test result does not enforce a policy in the working session.

Identify the diff, acceptance criteria, environment and available scripts. Map each criterion to the narrowest meaningful check. Respect AGENTS.md and docs/architecture/testing.md. For docs, inspect links and consistency. For tooling, check loading and actual behavior in isolation. Apply app checks only when available.

Run applicable checks without fixing files or changing expectations. Capture failure causes, skipped dependencies and any generated changes. Include relevant UI observations, data preservation or before/after measurements.

Use the [verification template](../../../docs/templates/verification.md) to organize the evidence and record results.

Return commands and results per criterion to Main. Separate local evidence from Windows and macOS PR checks. Identify pending or unavailable checks and withhold full verification while CI is pending.
