---
name: write-tests
description: Create or extend tests and fixtures for Galpi. Use verify-changes to run existing checks without adding tests.
---

# Write tests

As Tester, derive cases from acceptance criteria and docs/architecture/testing.md before inspecting implementation details. Confirm authorization and assigned test paths under AGENTS.md. Cover relevant normal, boundary and failure cases.

Use isolated temporary repositories and file-backed databases for real Git and SQLite behavior. Keep tests deterministic. Capture the expected failure for regression work. Do not modify production code or weaken assertions to hide a failure.

Run focused tests and report the cases, commands, expected and actual outcomes, and uncovered risks. Hand implementation failures to Main.
