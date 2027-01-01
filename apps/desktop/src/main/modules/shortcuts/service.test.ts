import { afterEach, expect, test, vi } from 'vitest'
import { createShortcutService } from './service'
import type { ShortcutAction } from '../../../shared/shortcuts'

const first = 'Control+Alt+K'
const second = 'Control+Shift+J'
const replacement = 'Alt+Shift+9'

afterEach(() => vi.useRealTimers())

function setup(
  options: {
    mode?: 'disabled' | 'production'
    platform?: 'darwin' | 'win32'
    keys?: { quickPopup: string | null; note: string | null }
    callbacks?: Partial<Record<ShortcutAction, () => void>>
  } = {},
) {
  const keys = options.keys ?? { quickPopup: null, note: null }
  const repository = {
    read: vi.fn(async () => ({ ...keys })),
    save: vi.fn(async (action: ShortcutAction, key: string | null) => {
      keys[action] = key
    }),
  }
  const registered = new Map<string, () => void>()
  const registry = {
    register: vi.fn((key: string, callback: () => void) => {
      if (registered.has(key)) return false
      registered.set(key, callback)
      return true
    }),
    unregister: vi.fn((key: string) => registered.delete(key)),
  }
  const service = createShortcutService(repository, {
    mode: options.mode ?? 'production',
    platform: options.platform ?? 'darwin',
    callbacks: options.callbacks,
    registry,
  })
  return { service, repository, registry, registered, keys }
}

test.each(['win32', 'darwin'] as const)(
  'routes the two default shortcuts independently on %s',
  async (platform) => {
    const prefix = platform === 'darwin' ? 'Command+Shift+' : 'Control+Shift+'
    const keys = { quickPopup: prefix + 'K', note: prefix + 'J' }
    const callbacks = { quickPopup: vi.fn(), note: vi.fn() }
    const { service, registered } = setup({ platform, keys, callbacks })
    expect(await service.read()).toMatchObject({ settings: { active: ['quickPopup', 'note'] } })
    const capture = registered.get(keys.note)!
    capture()
    expect(callbacks.note).toHaveBeenCalledOnce()
    expect(callbacks.quickPopup).not.toHaveBeenCalled()
    await service.save('note', null)
    capture()
    registered.get(keys.quickPopup)!()
    expect(callbacks.note).toHaveBeenCalledOnce()
    expect(callbacks.quickPopup).toHaveBeenCalledOnce()
    await service.close()
  },
)

test('saves disabled settings without probing or registering OS shortcuts', async () => {
  const { service, registry, keys } = setup({
    mode: 'disabled',
    callbacks: { quickPopup: vi.fn() },
  })
  expect(await service.save('quickPopup', first)).toEqual({
    kind: 'ok',
    settings: {
      quickPopup: first,
      note: null,
      active: [],
      conflicts: [],
      mode: 'disabled',
      platform: 'darwin',
    },
  })
  expect(keys.quickPopup).toBe(first)
  await service.close()
  expect(registry.register).not.toHaveBeenCalled()
  expect(registry.unregister).not.toHaveBeenCalled()
})

test('probes only on save when an action is unconnected and releases before writing', async () => {
  const { service, repository, registered, registry } = setup({
    keys: { quickPopup: first, note: second },
  })
  await service.read()
  expect(registry.register).not.toHaveBeenCalled()
  repository.save.mockImplementationOnce(async () => {
    expect(registered.size).toBe(0)
  })
  expect((await service.save('quickPopup', replacement)).kind).toBe('ok')
  expect(registry.register).toHaveBeenCalledExactlyOnceWith(replacement, expect.any(Function))
  expect(registry.unregister).toHaveBeenCalledExactlyOnceWith(replacement)
  await service.close()
  expect(registry.unregister).toHaveBeenCalledOnce()
})

test('rejects concurrent duplicates and unsupported Windows keys before probing', async () => {
  const { service, registry, repository } = setup({ platform: 'win32' })
  const results = await Promise.all([
    service.save('quickPopup', first),
    service.save('note', first),
  ])
  expect(results[0].kind).toBe('ok')
  expect(results[1]).toEqual({ kind: 'error', code: 'DUPLICATE' })
  expect(await service.save('note', 'Command+Alt+Q')).toEqual({
    kind: 'error',
    code: 'INVALID_REQUEST',
  })
  expect(registry.register).toHaveBeenCalledOnce()
  expect(repository.save).toHaveBeenCalledOnce()
})

test('preserves previous settings on a failed probe and does not release another owner', async () => {
  const { service, registry, repository, keys } = setup({ keys: { quickPopup: first, note: null } })
  registry.register.mockReturnValueOnce(false)
  expect(await service.save('quickPopup', replacement)).toEqual({
    kind: 'error',
    code: 'UNAVAILABLE',
  })
  expect(keys.quickPopup).toBe(first)
  expect(repository.save).not.toHaveBeenCalled()
  expect(registry.unregister).not.toHaveBeenCalled()
})

test('registers only connected actions at startup and routes callbacks while active', async () => {
  const open = vi.fn()
  const { service, registry, registered } = setup({
    keys: { quickPopup: first, note: second },
    callbacks: { quickPopup: open },
  })
  expect(await service.read()).toMatchObject({
    settings: { active: ['quickPopup'], conflicts: [] },
  })
  const callback = registered.get(first)!
  callback()
  expect(open).toHaveBeenCalledOnce()
  await service.close()
  callback()
  expect(open).toHaveBeenCalledOnce()
  expect(registry.unregister).toHaveBeenCalledExactlyOnceWith(first)
})

test('reports a startup conflict without suppressing another action and retries on save', async () => {
  const { service, registry, registered } = setup({
    keys: { quickPopup: first, note: second },
    callbacks: { quickPopup: vi.fn(), note: vi.fn() },
  })
  registry.register.mockReturnValueOnce(false)
  expect(await service.read()).toMatchObject({
    settings: { active: ['note'], conflicts: ['quickPopup'] },
  })
  expect(await service.save('quickPopup', first)).toMatchObject({ settings: { conflicts: [] } })
  expect(registered.size).toBe(2)
  await service.close()
  expect(registered.size).toBe(0)
})

test('keeps the previous registration on conflict and rolls back a failed write', async () => {
  const { service, registry, repository, registered, keys } = setup({
    keys: { quickPopup: first, note: null },
    callbacks: { quickPopup: vi.fn() },
  })
  await service.read()
  registry.register.mockReturnValueOnce(false)
  expect(await service.save('quickPopup', replacement)).toEqual({
    kind: 'error',
    code: 'UNAVAILABLE',
  })
  repository.save.mockRejectedValueOnce(Error('private'))
  expect(await service.save('quickPopup', replacement)).toEqual({ kind: 'error', code: 'INTERNAL' })
  expect([...registered.keys()]).toEqual([first])
  expect(keys.quickPopup).toBe(first)
  expect(await service.save('quickPopup', replacement)).toMatchObject({
    settings: { quickPopup: replacement },
  })
  expect([...registered.keys()]).toEqual([replacement])
  await service.save('quickPopup', null)
  expect(registered.size).toBe(0)
})

test('waits for a pending write on close and rejects later requests', async () => {
  const { service, repository, registered } = setup({ callbacks: { note: vi.fn() } })
  let release!: () => void
  repository.save.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        release = resolve
      }),
  )
  const save = service.save('note', second)
  await vi.waitFor(() => expect(repository.save).toHaveBeenCalledOnce())
  const closed = vi.fn()
  const closing = service.close().then(closed)
  expect(registered.size).toBe(0)
  await Promise.resolve()
  expect(closed).not.toHaveBeenCalled()
  release()
  await Promise.all([save, closing])
  expect(await service.save('note', null)).toEqual({ kind: 'error', code: 'INTERNAL' })
  expect(registered.size).toBe(0)
})

test('does not register invalid stored shortcuts or platform-specific keys', async () => {
  const { service, registry } = setup({
    platform: 'win32',
    keys: { quickPopup: 'Control+K', note: 'Command+Alt+J' },
    callbacks: { quickPopup: vi.fn(), note: vi.fn() },
  })
  expect(await service.read()).toMatchObject({ settings: { quickPopup: null, note: null } })
  expect(registry.register).not.toHaveBeenCalled()
})

test('does not activate ambiguous stored shortcuts and permits a different replacement', async () => {
  const { service, registry, registered } = setup({
    keys: { quickPopup: first, note: first },
    callbacks: { quickPopup: vi.fn(), note: vi.fn() },
  })
  expect(await service.read()).toMatchObject({
    settings: { active: [], conflicts: ['quickPopup', 'note'] },
  })
  expect(registry.register).not.toHaveBeenCalled()
  expect(await service.save('note', second)).toMatchObject({
    settings: { active: ['note', 'quickPopup'], conflicts: [] },
  })
  expect(registered.size).toBe(2)
  await service.close()
})

test('does not register a startup shortcut after shutdown begins', async () => {
  const { service, repository, registry } = setup({ callbacks: { note: vi.fn() } })
  let release!: () => void
  repository.read.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve({ quickPopup: null, note: second })
      }),
  )
  await vi.waitFor(() => expect(repository.read).toHaveBeenCalledOnce())
  const closing = service.close()
  release()
  await closing
  expect(registry.register).not.toHaveBeenCalled()
})

test('treats native registration errors as unavailable without writing or releasing the previous key', async () => {
  const { service, registry, repository, registered } = setup({
    keys: { quickPopup: first, note: null },
    callbacks: { quickPopup: vi.fn() },
  })
  await service.read()
  registry.register.mockImplementationOnce(() => {
    throw Error('private')
  })
  expect(await service.save('quickPopup', second)).toEqual({ kind: 'error', code: 'UNAVAILABLE' })
  expect(repository.save).not.toHaveBeenCalled()
  expect([...registered.keys()]).toEqual([first])
  await service.close()
})

test('continues shutdown if one native shortcut cannot be released', async () => {
  const { service, registry, registered } = setup({
    keys: { quickPopup: first, note: second },
    callbacks: { quickPopup: vi.fn(), note: vi.fn() },
  })
  await service.read()
  registry.unregister.mockImplementation((key) => {
    if (key === second) return registered.delete(key)
    throw Error('private')
  })
  await service.close()
  expect(registry.unregister).toHaveBeenCalledWith(second)
  expect(registered.has(second)).toBe(false)
})

test('retries a transient probe release failure before writing the setting', async () => {
  const { service, registry, registered, repository } = setup()
  registry.unregister.mockImplementationOnce(() => {
    throw Error('private')
  })
  repository.save.mockImplementationOnce(async () => {
    expect(registered.size).toBe(0)
  })
  expect((await service.save('quickPopup', first)).kind).toBe('ok')
  expect(registry.unregister).toHaveBeenCalledTimes(2)
  expect(registered.size).toBe(0)
})

test('retries persistent release failures without saving or repeatedly scheduling timers', async () => {
  vi.useFakeTimers()
  const { service, registry, registered, repository } = setup()
  registry.unregister.mockImplementation(() => {
    throw Error('private')
  })
  const cleanup = { kind: 'error', code: 'CLEANUP_PENDING' }
  expect(await service.save('note', first)).toEqual(cleanup)
  expect(await service.read()).toEqual(cleanup)
  expect(await service.save('quickPopup', second)).toEqual(cleanup)
  expect(await service.save('note', first)).toEqual(cleanup)
  expect(registry.register).toHaveBeenCalledOnce()
  expect([...registered.keys()]).toEqual([first])
  expect(repository.save).not.toHaveBeenCalled()
  expect(registry.unregister).toHaveBeenCalledTimes(2)
  expect(vi.getTimerCount()).toBe(1)
  await vi.advanceTimersByTimeAsync(1000)
  expect(registry.unregister).toHaveBeenCalledTimes(3)
  expect(vi.getTimerCount()).toBe(1)
  registry.unregister.mockImplementation((key) => registered.delete(key))
  await vi.advanceTimersByTimeAsync(2000)
  expect(registered.size).toBe(0)
  expect(vi.getTimerCount()).toBe(0)
  expect(await service.read()).toMatchObject({ settings: { quickPopup: null, note: null } })
  expect(await service.save('quickPopup', second)).toMatchObject({
    settings: { quickPopup: second },
  })
  expect(registered.size).toBe(0)
  await service.close()
})

test('releases a previous key on retry after replacement without affecting the new callback', async () => {
  vi.useFakeTimers()
  const open = vi.fn()
  const { service, registry, registered } = setup({
    keys: { quickPopup: first, note: null },
    callbacks: { quickPopup: open },
  })
  await service.read()
  const oldCallback = registered.get(first)!
  registry.unregister.mockImplementationOnce(() => {
    throw Error('private')
  })
  registry.unregister.mockImplementationOnce(() => {
    throw Error('private')
  })
  const cleanup = { kind: 'error', code: 'CLEANUP_PENDING' }
  expect(await service.save('quickPopup', replacement)).toEqual(cleanup)
  expect(await service.read()).toEqual(cleanup)
  expect(await service.save('quickPopup', second)).toEqual(cleanup)
  expect(registry.register).toHaveBeenCalledTimes(2)
  oldCallback()
  expect(open).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1000)
  expect(await service.read()).toMatchObject({ settings: { quickPopup: replacement } })
  expect([...registered.keys()]).toEqual([replacement])
  registered.get(replacement)!()
  expect(open).toHaveBeenCalledOnce()
  await service.close()
})

test('cleans up a failed write without releasing the previous key or a later registration', async () => {
  vi.useFakeTimers()
  const open = vi.fn()
  const { service, registry, repository, registered } = setup({
    keys: { quickPopup: first, note: null },
    callbacks: { quickPopup: open },
  })
  await service.read()
  registry.unregister.mockImplementationOnce(() => {
    throw Error('private')
  })
  registry.unregister.mockImplementationOnce(() => {
    throw Error('private')
  })
  repository.save.mockRejectedValueOnce(Error('private'))
  const cleanup = { kind: 'error', code: 'CLEANUP_PENDING' }
  expect(await service.save('quickPopup', replacement)).toEqual(cleanup)
  const abandoned = registered.get(replacement)!
  registered.get(first)!()
  abandoned()
  expect(open).toHaveBeenCalledOnce()
  expect(await service.save('quickPopup', replacement)).toEqual(cleanup)
  expect(await service.read()).toEqual(cleanup)
  expect(registry.register).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(1000)
  expect([...registered.keys()]).toEqual([first])
  expect(await service.save('quickPopup', replacement)).toMatchObject({
    settings: { quickPopup: replacement },
  })
  await vi.advanceTimersByTimeAsync(1000)
  expect([...registered.keys()]).toEqual([replacement])
  abandoned()
  registered.get(replacement)!()
  expect(open).toHaveBeenCalledTimes(2)
  await service.close()
})

test('cancels pending cleanup and retries outstanding releases on shutdown', async () => {
  vi.useFakeTimers()
  const { service, registry, registered } = setup()
  registry.unregister.mockImplementationOnce(() => {
    throw Error('private')
  })
  registry.unregister.mockImplementationOnce(() => {
    throw Error('private')
  })
  await service.save('quickPopup', first)
  expect(vi.getTimerCount()).toBe(1)
  await service.close()
  expect(vi.getTimerCount()).toBe(0)
  expect(registered.size).toBe(0)
})

const alternate = 'Control+Shift+P'

function batch(options?: Parameters<typeof setup>[0]) {
  const context = setup({
    keys: { quickPopup: first, note: second },
    callbacks: { quickPopup: vi.fn(), note: vi.fn() },
    ...options,
  })
  const persist = vi.fn(async (patch: Partial<Record<ShortcutAction, string | null>>) => {
    Object.assign(context.keys, patch)
  })
  return { ...context, persist }
}

test('swaps callbacks on commit while retaining both native registrations', async () => {
  const callbacks = { quickPopup: vi.fn(), note: vi.fn() }
  const { service, registry, registered, persist } = batch({ callbacks })
  await service.read()
  const popup = registered.get(first)!
  const note = registered.get(second)!
  const patch = { quickPopup: second, note: first }
  persist.mockImplementationOnce(async () => {
    note()
    expect(callbacks.note).toHaveBeenCalledOnce()
    expect(callbacks.quickPopup).not.toHaveBeenCalled()
  })

  expect(await service.applySettings(patch, persist)).toMatchObject({
    kind: 'ok',
    shortcuts: patch,
    cleanupPending: false,
  })
  expect(persist).toHaveBeenCalledExactlyOnceWith(patch)
  expect(registry.register).toHaveBeenCalledTimes(2)
  expect(registry.unregister).not.toHaveBeenCalled()
  note()
  popup()
  expect(callbacks.quickPopup).toHaveBeenCalledOnce()
  expect(callbacks.note).toHaveBeenCalledTimes(2)
  await service.close()
})

test('rejects a final duplicate or unsupported shortcut without probing or writing', async () => {
  const { service, registry, persist } = batch({ platform: 'win32' })
  await service.read()
  registry.register.mockClear()
  expect(await service.applySettings({ note: first }, persist)).toEqual({
    kind: 'error',
    code: 'DUPLICATE',
    field: 'note',
  })
  expect(await service.applySettings({ note: 'Command+Alt+L' }, persist)).toEqual({
    kind: 'error',
    code: 'INVALID_REQUEST',
    field: 'note',
  })
  expect(registry.register).not.toHaveBeenCalled()
  expect(persist).not.toHaveBeenCalled()
  await service.close()
})

test('rolls back the first reservation when the second new shortcut is unavailable', async () => {
  const { service, registry, registered, keys, persist } = batch()
  await service.read()
  const register = registry.register.getMockImplementation()!
  registry.register.mockImplementation((key, callback) =>
    key === alternate ? false : register(key, callback),
  )
  expect(
    await service.applySettings({ quickPopup: replacement, note: alternate }, persist),
  ).toEqual({
    kind: 'error',
    code: 'UNAVAILABLE',
    field: 'note',
  })
  expect(persist).not.toHaveBeenCalled()
  expect(keys).toEqual({ quickPopup: first, note: second })
  expect([...registered.keys()]).toEqual([first, second])
  await service.close()
})

test('defers new callbacks until commit and preserves previous keys on a write failure', async () => {
  const callbacks = { quickPopup: vi.fn(), note: vi.fn() }
  const { service, registered, keys, persist } = batch({ callbacks })
  await service.read()
  let fail!: (error: Error) => void
  persist.mockImplementationOnce(
    () =>
      new Promise<void>((_, reject) => {
        fail = reject
      }),
  )
  const saving = service.applySettings({ quickPopup: replacement, note: null }, persist)
  await vi.waitFor(() => expect(persist).toHaveBeenCalledOnce())
  registered.get(replacement)!()
  expect(callbacks.quickPopup).not.toHaveBeenCalled()
  registered.get(first)!()
  expect(callbacks.quickPopup).toHaveBeenCalledOnce()
  fail(Error('write failed'))
  expect(await saving).toEqual({
    kind: 'error',
    code: 'INTERNAL',
  })
  expect(keys).toEqual({ quickPopup: first, note: second })
  expect([...registered.keys()]).toEqual([first, second])
  registered.get(first)!()
  expect(callbacks.quickPopup).toHaveBeenCalledTimes(2)
  await service.close()
})

test('preserves an unrelated startup conflict while committing an opt-out', async () => {
  const { service, registry, persist, keys } = batch()
  registry.register.mockReturnValueOnce(false)
  await service.read()
  expect(await service.applySettings({ note: null }, persist)).toMatchObject({
    kind: 'ok',
    shortcuts: { active: [], conflicts: ['quickPopup'], note: null },
  })
  expect(persist).toHaveBeenCalledExactlyOnceWith({ note: null })
  expect(keys).toEqual({ quickPopup: first, note: null })
  await service.close()
})

test.each([true, false])(
  'restores the other action after fixing a stored duplicate (available: %s)',
  async (available) => {
    const callbacks = { quickPopup: vi.fn(), note: vi.fn() }
    const { service, registered, persist } = batch({
      keys: { quickPopup: first, note: first },
      callbacks,
    })
    const external = vi.fn()
    if (!available) registered.set(first, external)
    expect(await service.applySettings({ note: second }, persist)).toMatchObject({
      kind: 'ok',
      shortcuts: {
        note: second,
        quickPopup: first,
        conflicts: available ? [] : ['quickPopup'],
        active: available ? ['note', 'quickPopup'] : ['note'],
      },
    })
    registered.get(first)!()
    registered.get(second)!()
    expect(callbacks.quickPopup).toHaveBeenCalledTimes(available ? 1 : 0)
    expect(callbacks.note).toHaveBeenCalledOnce()
    await service.close()
    if (!available) expect(registered.get(first)).toBe(external)
  },
)

test('writes an empty shortcut patch even with a previously stored duplicate', async () => {
  const { service, registry, persist } = batch({ keys: { quickPopup: first, note: first } })
  expect(await service.applySettings({}, persist)).toMatchObject({
    kind: 'ok',
    shortcuts: { conflicts: ['quickPopup', 'note'] },
  })
  expect(persist).toHaveBeenCalledExactlyOnceWith({})
  expect(registry.register).not.toHaveBeenCalled()
  await service.close()
})

test('saves a batch in disabled mode without accessing the native registry', async () => {
  const { service, registry, persist } = batch({ mode: 'disabled' })
  expect(
    await service.applySettings({ quickPopup: replacement, note: null }, persist),
  ).toMatchObject({
    kind: 'ok',
    shortcuts: { quickPopup: replacement, note: null, active: [] },
    cleanupPending: false,
  })
  expect(registry.register).not.toHaveBeenCalled()
  expect(registry.unregister).not.toHaveBeenCalled()
  await service.close()
})

test('reports a successful commit separately from pending release of an old shortcut', async () => {
  vi.useFakeTimers()
  const callbacks = { quickPopup: vi.fn(), note: vi.fn() }
  const { service, registry, registered, persist } = batch({ callbacks })
  await service.read()
  const old = registered.get(first)!
  registry.unregister.mockImplementationOnce(() => {
    throw Error('private')
  })
  registry.unregister.mockImplementationOnce(() => {
    throw Error('private')
  })
  expect(await service.applySettings({ quickPopup: replacement }, persist)).toMatchObject({
    kind: 'ok',
    shortcuts: { quickPopup: replacement },
    cleanupPending: true,
  })
  expect(await service.applySettings({}, persist)).toEqual({
    kind: 'error',
    code: 'CLEANUP_PENDING',
  })
  old()
  expect(callbacks.quickPopup).not.toHaveBeenCalled()
  registered.get(replacement)!()
  expect(callbacks.quickPopup).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(1000)
  expect(registered.has(first)).toBe(false)
  await service.close()
})

test('serializes batch persistence with the legacy writer', async () => {
  const { service, persist } = batch()
  let finish!: () => void
  persist.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve
      }),
  )
  const saving = service.applySettings({ quickPopup: replacement }, persist)
  await vi.waitFor(() => expect(persist).toHaveBeenCalledOnce())
  const legacy = service.save('note', replacement)
  finish()
  expect((await saving).kind).toBe('ok')
  expect(await legacy).toEqual({ kind: 'error', code: 'DUPLICATE' })
  await service.close()
})

test('keeps failed reservations inert until their releases can be retried', async () => {
  vi.useFakeTimers()
  const callbacks = { quickPopup: vi.fn(), note: vi.fn() }
  const { service, registry, registered, keys, persist } = batch({ callbacks })
  await service.read()
  registry.unregister.mockImplementationOnce(() => {
    throw Error('private')
  })
  registry.unregister.mockImplementationOnce(() => {
    throw Error('private')
  })
  persist.mockRejectedValueOnce(Error('private'))
  expect(await service.applySettings({ quickPopup: replacement }, persist)).toEqual({
    kind: 'error',
    code: 'CLEANUP_PENDING',
  })
  registered.get(replacement)!()
  expect(callbacks.quickPopup).not.toHaveBeenCalled()
  registered.get(first)!()
  expect(callbacks.quickPopup).toHaveBeenCalledOnce()
  expect(keys).toEqual({ quickPopup: first, note: second })
  await vi.advanceTimersByTimeAsync(1000)
  expect([...registered.keys()]).toEqual([first, second])
  await service.close()
})

test('drains an in-flight batch on shutdown without activating its callbacks', async () => {
  const callbacks = { quickPopup: vi.fn(), note: vi.fn() }
  const { service, registered, persist, keys } = batch({ callbacks })
  let finish!: () => void
  persist.mockImplementationOnce(
    (patch) =>
      new Promise<void>((resolve) => {
        finish = () => {
          Object.assign(keys, patch)
          resolve()
        }
      }),
  )
  const saving = service.applySettings({ quickPopup: replacement }, persist)
  await vi.waitFor(() => expect(persist).toHaveBeenCalledOnce())
  const reserved = registered.get(replacement)!
  const closed = vi.fn()
  const closing = service.close().then(closed)
  expect(registered.size).toBe(0)
  expect(closed).not.toHaveBeenCalled()
  finish()
  expect(await saving).toMatchObject({
    kind: 'ok',
    shortcuts: { quickPopup: replacement, active: [] },
  })
  await closing
  reserved()
  expect(callbacks.quickPopup).not.toHaveBeenCalled()
  expect(await service.applySettings({}, persist)).toEqual({ kind: 'error', code: 'INTERNAL' })
  expect(persist).toHaveBeenCalledOnce()
})
