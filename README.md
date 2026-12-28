# Galpi

English · [한국어](README.ko.md)

Galpi is a desktop app in early development for Windows and macOS that helps you pick up where you left off across Git projects.

**Early development.** The repository contains an Electron, React, and TypeScript app with a basic window. Local SQLite initialization creates an empty `Profile` table. Project tracking, profile rows, the product UI, and installers are not implemented yet.

## Run locally

With Node.js, pnpm and GNU Make installed, run `make install` once, then `make dev`. Installation also generates the local Prisma Client. The current SQLite setup creates an empty `Profile` table. Profile rows and the remaining data models are not implemented yet. Run `make` to list commands or `make check` to validate the app. See [development setup](docs/development/setup.md) for versions, local data paths and recovery guidance.

## Switching projects

Imagine you’re halfway through fixing a failing test when another project needs your attention. The first release is planned to work like this.

1. Press a shortcut and leave a one-line note on the current project, such as “Check the empty response case.”
2. When you return, search for the project in the quick popup. Check its branch, changed files, latest commit, and pinned note.
3. Press Enter to open the project in your editor, or use a shortcut to open a terminal in its folder.

Each Git worktree gets its own notes and launch settings. The dashboard also shows recent commits, so you can retrace your steps even if you left no note.

## Local data

The first release is planned to store project settings and notes locally in SQLite, without requiring an account. Galpi will read Git status without fetching from remotes or modifying repositories. Ahead counts will reflect the last known upstream state. These product behaviors are not implemented in the current scaffold.

Later releases will add tools for comparing and managing Claude Code and Codex configurations across projects.

## Documentation

The design documents are in Korean.

- [Project overview](docs/context.md) · [Roadmap](docs/progress.md)
- [Requirements and acceptance criteria](docs/requirements.md)
- [Architecture](docs/architecture/overview.md) · [Data model](docs/architecture/database.md) · [Testing](docs/architecture/testing.md)
- [Development workflow and Codex harness](docs/harness/overview.md)
- [Development setup](docs/development/setup.md)

## License

[MIT](LICENSE)
