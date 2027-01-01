import {
  toolKind,
  toolKinds,
  type LauncherApi,
  type LaunchTool,
  type ToolId,
  type ToolKind,
} from '../../../shared/launcher'
import type { SettingsResult } from '../../../shared/settings'
import type { createLaunchRepository } from './repository'
import type { createGitExecutor } from '../../infrastructure/git'

export function createLauncher(
  repository: ReturnType<typeof createLaunchRepository>,
  inspect: ReturnType<typeof createGitExecutor>['inspect'],
  discover: () => Promise<LaunchTool[]>,
  open: (tool: LaunchTool, path: string) => Promise<void>,
): LauncherApi & {
  close(): Promise<void>
  withSettings(
    tools: Partial<Record<ToolKind, ToolId>>,
    apply: (resolved: Partial<Record<ToolKind, LaunchTool>>) => Promise<SettingsResult>,
  ): Promise<SettingsResult>
} {
  let cache: Map<ToolId, LaunchTool> | undefined
  let scanning: Promise<Map<ToolId, LaunchTool>> | undefined
  let closing = false
  let release: (() => void) | undefined
  function finish() {
    release?.()
    release = undefined
  }
  let busy = false
  function catalog(rescan = false) {
    if (scanning) return scanning
    if (cache && !rescan) return Promise.resolve(cache)
    cache = undefined
    scanning = discover()
      .then((tools) => {
        cache = new Map(tools.map((tool) => [tool.id, tool]))
        return cache
      })
      .finally(() => {
        scanning = undefined
      })
    return scanning
  }
  async function launchSettings(rescan: boolean) {
    const [tools, defaults] = await Promise.all([catalog(rescan), repository.defaults()])
    return { ...defaults, available: [...tools.keys()] }
  }
  return {
    async close() {
      closing = true
      if (!busy) return
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(resolve, 15000)
        release = () => {
          clearTimeout(timeout)
          resolve()
        }
      })
    },
    launchSettings,
    async withSettings(tools, apply) {
      const changingTools = Object.keys(tools).length > 0
      if (busy || closing || (changingTools && scanning)) return { kind: 'error', code: 'BUSY' }
      busy = true
      try {
        const resolved: Partial<Record<ToolKind, LaunchTool>> = {}
        const available = changingTools ? await catalog(true) : undefined
        if (closing) return { kind: 'error', code: 'BUSY' }
        for (const kind of toolKind.options) {
          const id = tools[kind]
          if (id === undefined) continue
          const tool = available?.get(id)
          if (!tool || tool.kind !== kind || toolKinds[id] !== kind)
            return { kind: 'error', code: 'TOOL_UNAVAILABLE', field: kind }
          resolved[kind] = tool
        }
        return await apply(resolved)
      } catch {
        return { kind: 'error', code: 'INTERNAL' }
      } finally {
        busy = false
        finish()
      }
    },
    async saveTool(kind, id) {
      if (busy || closing) throw Error('Launcher busy')
      busy = true
      try {
        const tool = (await catalog()).get(id)
        if (!tool || tool.kind !== kind || toolKinds[id] !== kind) throw Error('Unavailable tool')
        await repository.save(kind, tool)
        return await launchSettings(false)
      } finally {
        busy = false
        finish()
      }
    },
    async launchProject(projectId, kind) {
      if (busy || closing) return { ok: false, error: 'busy' }
      busy = true
      try {
        const project = await repository.projectRoot(projectId)
        if (!project) return { ok: false, error: 'missing-project' }
        const id = (await repository.defaults())[kind]
        if (!id) return { ok: false, error: 'unconfigured' }
        const tool = (await catalog()).get(id)
        if (!tool || tool.kind !== kind || toolKinds[id] !== kind)
          return { ok: false, error: 'unavailable' }
        const root = await inspect(project.path)
        if (root.kind === 'error') {
          if (root.code === 'GIT_UNAVAILABLE') return { ok: false, error: 'git-unavailable' }
          if (root.code === 'GIT_FAILED') return { ok: false, error: 'git-failed' }
          if (root.code === 'TIMEOUT') return { ok: false, error: 'git-timeout' }
          return { ok: false, error: 'missing-project' }
        }
        if (
          root.needsConfirmation ||
          root.path !== project.path ||
          root.normalizedPath !== project.normalizedPath
        )
          return { ok: false, error: 'missing-project' }
        if (closing) return { ok: false, error: 'busy' }
        await open(tool, root.path)
        const lastOpenedAt = Date.now()
        try {
          await repository.record(projectId, lastOpenedAt)
        } catch {
          return { ok: false, error: 'record-failed' }
        }
        return { ok: true, lastOpenedAt }
      } catch (error) {
        return {
          ok: false,
          error:
            error instanceof Error && 'code' in error && error.code === 'unavailable'
              ? 'unavailable'
              : 'failed',
        }
      } finally {
        busy = false
        finish()
      }
    },
  }
}
