import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestProject } from 'vitest/node'

declare module 'vitest' {
  interface ProvidedContext {
    projectStorageRoot: string
  }
}

export default async function setup(project: TestProject) {
  // Windows can retain native libSQL handles after a constraint violation.
  // Remove only this run's databases after the isolated test workers exit.
  const root = await mkdtemp(join(tmpdir(), 'galpi projects-'))
  project.provide('projectStorageRoot', root)
  project.vitest.onClose(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))
}
