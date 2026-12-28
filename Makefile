.DEFAULT_GOAL := help
# Preserve validation order even when MAKEFLAGS enables parallel jobs.
.NOTPARALLEL:
.PHONY: help install dev build start run lint format format-check typecheck test test-integration test-all check clean

help:
	@echo make install - Install locked dependencies, prepare Electron and generate Prisma Client
	@echo make dev - Start the development app
	@echo make build - Build the desktop app
	@echo make start - Start the existing build
	@echo make run - Build and start the app
	@echo make lint - Run ESLint
	@echo make format - Apply Prettier
	@echo make format-check - Check formatting without writing
	@echo make typecheck - Check TypeScript
	@echo make test - Run unit and component tests
	@echo make test-integration - Run Electron integration tests
	@echo make test-all - Run all app tests
	@echo make check - Check formatting, lint, types, tests and build
	@echo make clean - Remove apps/desktop/out only

install:
	pnpm install --frozen-lockfile
	pnpm --filter @galpi/desktop exec install-electron
	pnpm --filter @galpi/desktop generate

dev build start lint format typecheck test:
	pnpm $@

run: build
	pnpm start

format-check:
	pnpm format:check

test-integration:
	pnpm test:integration

test-all: test test-integration

check: format-check lint typecheck test build test-integration

clean:
	node apps/desktop/scripts/clean.mjs
