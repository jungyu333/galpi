import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { expect, test, vi } from 'vitest'
import { installStatus } from './status'
import { statusChannels } from '../../shared/channels'

const id = '01952809-4267-7000-8000-000000000001'
const unknown = '01952809-4267-7000-8000-000000000002'
const url = 'file:///app/index.html'
const invalid = { kind: 'error', code: 'INVALID_REQUEST' }

function setup() {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
  const contents = {
    isDestroyed: () => false,
    mainFrame: { url },
    send: vi.fn(),
    ipc: { handle: handlers.set.bind(handlers), removeHandler: handlers.delete.bind(handlers) },
  }
  let visible = false
  let minimized = false
  const window = Object.assign(new EventEmitter(), {
    webContents: contents,
    isDestroyed: () => false,
    isVisible: () => visible,
    isMinimized: () => minimized,
  })
  const event = { sender: contents, senderFrame: contents.mainFrame }
  const snapshot = { id, status: null, updatedAt: null, refreshing: false, error: null }
  const service = {
    get: vi.fn((key: string) => (key === id ? snapshot : undefined)),
    refresh: vi.fn(),
    prioritize: vi.fn(),
    setVisible: vi.fn(),
  }
  const dispose = installStatus(window as unknown as BrowserWindow, url, service)
  const invoke = (key: keyof typeof statusChannels, ...args: unknown[]) =>
    handlers.get(statusChannels[key])!(event, ...args)
  return {
    invoke,
    handlers,
    event,
    service,
    snapshot,
    dispose,
    show: (shown: boolean, mini = false) => {
      visible = shown
      minimized = mini
      window.emit(!shown ? 'hide' : mini ? 'minimize' : 'show')
    },
  }
}

test('accepts only registered IDs from the trusted main frame', () => {
  const { invoke, event, handlers, service, snapshot } = setup()
  const refresh = handlers.get(statusChannels.refresh)!
  for (const sender of [
    { ...event, sender: {} },
    { ...event, senderFrame: { url } },
    { ...event, senderFrame: null },
  ]) {
    expect(refresh(sender, id)).toEqual(invalid)
  }
  for (const args of [[], ['/repo'], [id, 'extra'], [unknown]])
    expect(invoke('refresh', ...args)).toEqual(invalid)
  expect(service.refresh).not.toHaveBeenCalled()
  expect(invoke('get', id)).toEqual({ kind: 'snapshot', snapshot })
  expect(invoke('refresh', id)).toEqual({ kind: 'snapshot', snapshot })
  expect(service.refresh).toHaveBeenCalledExactlyOnceWith(id)
  for (const args of [
    [unknown, []],
    [null, [unknown]],
    [id, ['/path']],
  ])
    expect(invoke('prioritize', ...args)).toEqual(invalid)
  expect(service.prioritize).not.toHaveBeenCalled()
  expect(invoke('prioritize', null, [id])).toEqual({ kind: 'ok' })
  event.senderFrame.url += '?other'
  expect(invoke('get', id)).toEqual(invalid)
})

test('keeps unvalidated output and exceptions out of the bridge', () => {
  const { invoke, service, snapshot } = setup()
  const internal = { kind: 'error', code: 'INTERNAL' }
  Object.assign(snapshot, { raw: 'private' })
  expect(invoke('get', id)).toEqual(internal)
  service.get.mockImplementation(() => {
    throw Error('private')
  })
  expect(invoke('get', id)).toEqual(internal)
})

test('tracks actual visibility and stops on disposal', () => {
  const { show, service, handlers, dispose } = setup()
  show(true)
  show(true, true)
  show(true)
  show(false)
  expect(service.setVisible.mock.calls.flat()).toEqual([false, true, false, true, false])
  dispose()
  expect(handlers.size).toBe(0)
  service.setVisible.mockClear()
  show(true)
  expect(service.setVisible).not.toHaveBeenCalled()
})
