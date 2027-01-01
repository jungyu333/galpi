import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { expect, test, vi } from 'vitest'
import { settingsChannels, shortcutChannels } from '../../shared/channels'
import { installShortcuts, shortcutRegistry } from './shortcuts'

const globalShortcut = vi.hoisted(() => ({ register: vi.fn(), unregister: vi.fn() }))
vi.mock('electron', () => ({ globalShortcut }))

function setup() {
  const url = 'file:///app/index.html'
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => Promise<unknown>>()
  const contents = {
    isDestroyed: vi.fn(() => false),
    mainFrame: { url },
    ipc: { handle: handlers.set.bind(handlers), removeHandler: handlers.delete.bind(handlers) },
  }
  const window = Object.assign(new EventEmitter(), {
    webContents: contents,
    isDestroyed: vi.fn(() => false),
  })
  const event = { sender: contents, senderFrame: contents.mainFrame }
  const result = {
    kind: 'ok',
    settings: {
      quickPopup: null,
      note: null,
      mode: 'disabled',
      platform: 'win32',
      active: [],
      conflicts: [],
    },
  }
  const api = { read: vi.fn().mockResolvedValue(result), save: vi.fn().mockResolvedValue(result) }
  const settings = { save: vi.fn() }
  const dispose = installShortcuts(window as unknown as BrowserWindow, url, 'win32', api, settings)
  return { result, event, contents, window, handlers, api, dispose, settings }
}

test('limits combined saves to validated changes from the trusted main frame', async () => {
  const { event, contents, handlers, settings, dispose, result } = setup()
  const save = handlers.get(settingsChannels.save)!
  const patch = { editor: 'vscode', note: null, quickPopup: 'Control+Alt+K' }
  const invalid = { kind: 'error', code: 'INVALID_REQUEST' }
  for (const args of [
    [],
    [{}],
    [null],
    [patch, 'extra'],
    [{ editor: 'terminal' }],
    [{ terminal: 'pycharm' }],
    [{ ...patch, executable: 'custom' }],
    [{ editor: undefined }],
    [{ note: '' }],
    [{ quickPopup: 'Command+Shift+K' }],
    [{ note: 'Control+K' }],
    [{ ...patch, args: [] }],
  ])
    expect(await save(event, ...args)).toEqual(invalid)
  expect(await save({ ...event, senderFrame: { ...contents.mainFrame } }, patch)).toEqual(invalid)
  expect(await save({ ...event, sender: {} }, patch)).toEqual(invalid)
  expect(settings.save).not.toHaveBeenCalled()
  const ok = { kind: 'ok', shortcuts: result.settings, cleanupPending: false }
  settings.save.mockResolvedValueOnce(ok)
  expect(await save(event, patch)).toEqual(ok)
  expect(settings.save).toHaveBeenCalledExactlyOnceWith(patch)
  settings.save.mockResolvedValueOnce({ ...ok, raw: 'private' })
  expect(await save(event, patch)).toEqual({ kind: 'error', code: 'INTERNAL' })
  settings.save.mockRejectedValueOnce(new Error('private'))
  expect(await save(event, patch)).toEqual({ kind: 'error', code: 'INTERNAL' })
  dispose()
  expect(await save(event, patch)).toEqual(invalid)
  expect(handlers.size).toBe(0)
})

test('accepts only exact requests from the trusted main frame', async () => {
  const { event, contents, handlers, api, result, dispose } = setup()
  const read = handlers.get(shortcutChannels.read)!
  const save = handlers.get(shortcutChannels.save)!
  const invalid = { kind: 'error', code: 'INVALID_REQUEST' }
  for (const sender of [
    { ...event, sender: {} },
    { ...event, senderFrame: null },
    { ...event, senderFrame: { url: contents.mainFrame.url } },
  ])
    expect(await read(sender)).toEqual(invalid)
  expect(await read(event, 'extra')).toEqual(invalid)
  for (const args of [
    ['other', null],
    ['note'],
    ['note', 'Control+K'],
    ['quickPopup', 'Command+Shift+K'],
    ['quickPopup', null, 'extra'],
  ])
    expect(await save(event, ...args)).toEqual(invalid)
  expect(api.save).not.toHaveBeenCalled()
  expect(api.read).not.toHaveBeenCalled()
  expect(await read(event)).toEqual(result)
  expect(await save(event, 'quickPopup', null)).toEqual(result)
  expect(api.save).toHaveBeenCalledExactlyOnceWith('quickPopup', null)
  contents.mainFrame.url += '?other'
  expect(await read(event)).toEqual(invalid)
  dispose()
  expect(handlers.size).toBe(0)
  expect(await read(event)).toEqual(invalid)
})

test('rejects invalid service results and hides exceptions', async () => {
  const { event, handlers, api, window } = setup()
  const read = handlers.get(shortcutChannels.read)!
  const error = { kind: 'error', code: 'INTERNAL' }
  api.read.mockResolvedValueOnce({ kind: 'ok', settings: { raw: 'private' } })
  expect(await read(event)).toEqual(error)
  api.read.mockRejectedValueOnce(Error('private'))
  expect(await read(event)).toEqual(error)
  window.emit('closed')
  expect(handlers.size).toBe(0)
})

test('forwards exact registration and release to Electron without clearing unrelated shortcuts', () => {
  const callback = vi.fn()
  globalShortcut.register.mockReturnValueOnce(true)
  expect(shortcutRegistry.register('Control+Alt+K', callback)).toBe(true)
  expect(globalShortcut.register).toHaveBeenCalledExactlyOnceWith('Control+Alt+K', callback)
  shortcutRegistry.unregister('Control+Alt+K')
  expect(globalShortcut.unregister).toHaveBeenCalledExactlyOnceWith('Control+Alt+K')
})
