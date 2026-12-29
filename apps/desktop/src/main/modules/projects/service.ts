import { randomUUID } from 'node:crypto'
import { withDriveChecks } from '../../platform/drives'
import { PathError } from '../../platform/paths'
import type { Project, ProjectResult } from '../../../shared/projects'
import type { createGitExecutor } from '../../infrastructure/git'
import type { createProjectRepository } from './repository'

type Inspect = ReturnType<typeof createGitExecutor>['inspect']
export type ProjectService = ReturnType<typeof createProjectService>

export function createProjectService(
  repository: ReturnType<typeof createProjectRepository>,
  inspect: Inspect,
  onRegistered?: (project: Project) => void,
) {
  let pending: { token: string; selected: string; path: string; normalizedPath: string } | undefined
  let generation = 0
  function clear() {
    pending = undefined
    generation++
  }

  async function resolveSelection(
    selected: string,
    confirmed?: typeof pending,
  ): Promise<ProjectResult> {
    const current = generation
    const root = await inspect(selected)
    if (current !== generation) return { kind: 'cancelled' }
    if (root.kind === 'error') return root
    const { path, normalizedPath } = root
    if (confirmed) {
      if (confirmed.normalizedPath !== normalizedPath || confirmed.path !== path)
        return { kind: 'error', code: 'ROOT_CHANGED' }
    } else if (root.needsConfirmation) {
      const token = randomUUID()
      pending = { selected, path, normalizedPath, token }
      return { kind: 'confirmation', path, token }
    }
    const result = await repository.register({ path, normalizedPath })
    if (result.kind === 'registered') onRegistered?.(result.project)
    return result
  }

  async function safely(action: () => Promise<ProjectResult>): Promise<ProjectResult> {
    try {
      return await withDriveChecks(action)
    } catch (error) {
      if (error instanceof PathError) return { kind: 'error', code: error.code }
      return {
        kind: 'error',
        code:
          error instanceof Error && error.message === 'NO_DEFAULT_WORKSPACE'
            ? 'NO_DEFAULT_WORKSPACE'
            : 'INTERNAL',
      }
    }
  }
  return {
    clear,
    async register(selected: string | null): Promise<ProjectResult> {
      clear()
      if (selected === null) return { kind: 'cancelled' }
      return safely(() => resolveSelection(selected))
    },
    async confirm(token: string): Promise<ProjectResult> {
      const selection = pending
      if (!selection || selection.token !== token) return { kind: 'error', code: 'INVALID_REQUEST' }
      clear()
      return safely(() => resolveSelection(selection.selected, selection))
    },
    async cancel(token: string): Promise<ProjectResult> {
      if (!pending || pending.token !== token) return { kind: 'error', code: 'INVALID_REQUEST' }
      clear()
      return { kind: 'cancelled' }
    },
    list: () => safely(async () => ({ kind: 'list', projects: await repository.list() })),
  }
}
