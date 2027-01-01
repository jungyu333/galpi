import {
  isShortcutForPlatform,
  shortcutAction,
  type ShortcutAction,
  type ShortcutApi,
  type ShortcutResult,
  type ShortcutSettings,
} from '../../../shared/shortcuts'
import type { SettingsResult } from '../../../shared/settings'
import type { createShortcutRepository } from './repository'

type ShortcutPatch = Partial<Record<ShortcutAction, string | null>>
type ShortcutError = Extract<ShortcutResult, { kind: 'error' }>

type Options = Pick<ShortcutSettings, 'platform' | 'mode'> & {
  callbacks?: Partial<Record<ShortcutAction, () => void>>
  registry: {
    register(key: string, callback: () => void): boolean
    unregister(key: string): void
  }
}

export function createShortcutService(
  repository: ReturnType<typeof createShortcutRepository>,
  options: Options,
): ShortcutApi & {
  applySettings(
    patch: ShortcutPatch,
    persist: (changes: ShortcutPatch) => Promise<void>,
  ): Promise<SettingsResult>
  close(): Promise<void>
} {
  const { mode, platform, registry, callbacks } = options
  const active = new Map<ShortcutAction, string>()
  const conflicts = new Set<ShortcutAction>()
  const held = new Map<string, symbol>()
  const pendingReleases = new Map<string, symbol>()
  const cleanupPending = { kind: 'error', code: 'CLEANUP_PENDING' } as const
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let retryDelay = 1000
  let keys: Awaited<ReturnType<typeof repository.read>> | undefined
  let closing = false
  let pending = Promise.resolve()

  function reserve(key: string) {
    // A failed release may still own this key. Never replace its owner until cleanup succeeds.
    if (held.has(key)) return false
    const owner = Symbol()
    try {
      const registered = registry.register(key, () => {
        if (closing || held.get(key) !== owner) return
        for (const [action, activeKey] of active) {
          if (activeKey === key) {
            callbacks?.[action]?.()
            return
          }
        }
      })
      if (registered) held.set(key, owner)
      return registered
    } catch {
      return false
    }
  }

  function tryRelease(key: string, owner: symbol) {
    if (held.get(key) !== owner) return true
    try {
      registry.unregister(key)
      held.delete(key)
      pendingReleases.delete(key)
      return true
    } catch {
      return false
    }
  }

  function scheduleCleanup() {
    if (closing || retryTimer || !pendingReleases.size) return
    retryTimer = setTimeout(() => {
      retryTimer = undefined
      for (const [key, owner] of pendingReleases) tryRelease(key, owner)
      retryDelay = pendingReleases.size ? Math.min(retryDelay * 2, 30000) : 1000
      scheduleCleanup()
    }, retryDelay)
  }

  function release(key: string) {
    const owner = held.get(key)
    if (!owner || tryRelease(key, owner) || tryRelease(key, owner)) return true
    pendingReleases.set(key, owner)
    scheduleCleanup()
    return false
  }

  function activate(action: ShortcutAction, key: string) {
    if (mode !== 'production' || !callbacks?.[action]) return
    if (reserve(key)) active.set(action, key)
    else conflicts.add(action)
  }

  async function load() {
    const saved = await repository.read()
    if (closing) return
    for (const action of shortcutAction.options) {
      const key = saved[action]
      if (!key || !isShortcutForPlatform(key, platform)) {
        saved[action] = null
        continue
      }
      if (saved.quickPopup === saved.note) conflicts.add(action)
      else activate(action, key)
    }
    keys = saved
  }

  function currentSettings(saved: Record<ShortcutAction, string | null>): ShortcutSettings {
    return {
      ...saved,
      mode,
      platform,
      active: [...active.keys()],
      conflicts: [...conflicts],
    }
  }

  function snapshot(): ShortcutResult {
    if (!keys || closing) return { kind: 'error', code: 'INTERNAL' }
    return { kind: 'ok', settings: currentSettings(keys) }
  }

  function enqueue<Result>(
    task: () => Promise<Result>,
    reportCleanup = true,
  ): Promise<Result | ShortcutError> {
    const operation = pending.then(async (): Promise<Result | ShortcutError> => {
      if (closing) return { kind: 'error', code: 'INTERNAL' }
      if (pendingReleases.size) return cleanupPending
      try {
        if (!keys) await load()
        if (!keys || closing) return { kind: 'error', code: 'INTERNAL' }
        const result = await task()
        return reportCleanup && pendingReleases.size && !closing ? cleanupPending : result
      } catch {
        if (pendingReleases.size && !closing) return cleanupPending
        return { kind: 'error', code: 'INTERNAL' }
      }
    })
    pending = operation.then(() => undefined)
    return operation
  }

  // Register connected actions on startup. Unconnected actions only probe on save.
  if (mode === 'production' && callbacks) void enqueue(async () => snapshot())

  async function applySettings(
    patch: ShortcutPatch,
    persist: (changes: ShortcutPatch) => Promise<void>,
  ): Promise<SettingsResult> {
    if (!keys) return { kind: 'error', code: 'INTERNAL' }
    const actions = shortcutAction.options.filter((action) => patch[action] !== undefined)
    const changes: ShortcutPatch = {}
    const next = { ...keys }
    for (const action of actions) {
      const key = patch[action] ?? null
      if (key !== null && !isShortcutForPlatform(key, platform)) {
        return { kind: 'error', code: 'INVALID_REQUEST', field: action }
      }
      changes[action] = key
      next[action] = key
    }
    if (actions.length && next.note !== null && next.note === next.quickPopup) {
      return { kind: 'error', code: 'DUPLICATE', field: actions.at(-1) }
    }

    const reserved: string[] = []
    if (mode === 'production') {
      for (const action of actions) {
        const key = next[action]
        if (!key || held.has(key)) continue
        if (!reserve(key)) {
          for (const reservation of reserved) release(reservation)
          return pendingReleases.size
            ? cleanupPending
            : {
                kind: 'error',
                code: 'UNAVAILABLE',
                field: action,
              }
        }
        reserved.push(key)
      }
    }

    try {
      await persist(changes)
    } catch (error) {
      for (const reservation of reserved) release(reservation)
      throw error
    }

    const previous = [...active.values(), ...reserved]
    const resolvedDuplicate = actions.length && keys.note !== null && keys.note === keys.quickPopup
    keys = next
    if (!closing) {
      for (const action of actions) {
        const key = next[action]
        conflicts.delete(action)
        if (key && callbacks?.[action] && held.has(key)) active.set(action, key)
        else active.delete(action)
      }
      if (resolvedDuplicate) {
        for (const action of shortcutAction.options) {
          const key = next[action]
          if (actions.includes(action) || !key) continue
          conflicts.delete(action)
          activate(action, key)
        }
      }
      const retained = new Set(active.values())
      for (const key of previous) {
        if (!retained.has(key)) release(key)
      }
    }
    return {
      kind: 'ok',
      shortcuts: currentSettings(next),
      cleanupPending: pendingReleases.size > 0,
    }
  }

  return {
    read: () => enqueue(async () => snapshot()),
    applySettings: (patch, persist) => enqueue(() => applySettings(patch, persist), false),
    save(action, key) {
      return enqueue<ShortcutResult>(async () => {
        if (
          !keys ||
          !shortcutAction.safeParse(action).success ||
          (key !== null && !isShortcutForPlatform(key, platform))
        )
          return { kind: 'error', code: 'INVALID_REQUEST' }
        const other = action === 'note' ? 'quickPopup' : 'note'
        if (key !== null && key === keys[other]) return { kind: 'error', code: 'DUPLICATE' }
        const duplicate = keys[action] !== null && keys[action] === keys[other]
        const previous = active.get(action)
        if (key && key === previous) return snapshot()
        if (mode === 'production' && key) {
          if (!reserve(key)) return { kind: 'error', code: 'UNAVAILABLE' }
          if (!callbacks?.[action] && !release(key)) return cleanupPending
        }
        try {
          await repository.save(action, key)
        } catch (error) {
          if (key) release(key)
          throw error
        }
        if (closing) return { kind: 'error', code: 'INTERNAL' }
        keys[action] = key
        conflicts.delete(action)
        if (key && held.has(key)) active.set(action, key)
        else active.delete(action)
        if (previous) release(previous)
        if (duplicate && keys[other]) {
          conflicts.delete(other)
          activate(other, keys[other])
        }
        return snapshot()
      })
    },
    close() {
      closing = true
      active.clear()
      clearTimeout(retryTimer)
      for (const key of held.keys()) {
        if (!release(key)) console.warn('Could not release a global shortcut.')
      }
      return pending
    },
  }
}
