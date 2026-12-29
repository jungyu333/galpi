import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { expect, test, vi } from 'vitest'
import { installProjects } from './projects'
import { channels } from '../../shared/channels'
import type { ProjectResult } from '../../shared/projects'

const showOpenDialog = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({ dialog: { showOpenDialog } }))

const url = 'file:///app/index.html'
const id = '01952809-4267-7000-8000-000000000001'
const project = { id, name: 'example', path: '/example', workspaceId: id, lastOpenedAt: null }
const invalid = { kind: 'error', code: 'INVALID_REQUEST' }
const cancelled = { kind: 'cancelled' }

function setup() {
  showOpenDialog.mockReset()
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => Promise<ProjectResult>>()
  const contents = Object.assign(new EventEmitter(), {
    mainFrame: { url },
    isDestroyed: () => false,
    send: vi.fn(),
    ipc: {
      handle: (
        channel: string,
        handler: (event: unknown, ...args: unknown[]) => Promise<ProjectResult>,
      ) => handlers.set(channel, handler),
      removeHandler: (channel: string) => handlers.delete(channel),
    },
  })
  const window = Object.assign(new EventEmitter(), {
    webContents: contents,
    isDestroyed: () => false,
  })
  const service = {
    register: vi.fn(async (path: string | null): Promise<ProjectResult> =>
      path === null ? { kind: 'cancelled' } : { kind: 'registered', project },
    ),
    confirm: vi.fn(async (): Promise<ProjectResult> => ({ kind: 'duplicate', project })),
    cancel: vi.fn(async (): Promise<ProjectResult> => ({ kind: 'cancelled' })),
    list: vi.fn(async (): Promise<ProjectResult> => ({ kind: 'list', projects: [] })),
    clear: vi.fn(),
  }
  const dispose = installProjects(window as unknown as BrowserWindow, url, service)
  const event = { sender: contents, senderFrame: contents.mainFrame }
  const invoke = (channel: string, ...args: unknown[]) => handlers.get(channel)!(event, ...args)
  return { window, contents, handlers, service, invoke, event, dispose }
}

test('rejects other windows, child frames, detached frames and navigated documents', async () => {
  const { handlers, event, service, contents } = setup()
  const list = handlers.get(channels.list)!
  for (const request of [
    { ...event, sender: {} },
    { ...event, senderFrame: { url } },
    { ...event, senderFrame: null },
  ]) {
    expect(await list(request)).toEqual(invalid)
  }
  contents.mainFrame.url = url + '?other'
  expect(await list(event)).toEqual(invalid)
  expect(service.list).not.toHaveBeenCalled()
})

test('blocks arbitrary paths, workspace IDs, malformed tokens and extra arguments', async () => {
  const { invoke, service } = setup()
  expect(await invoke(channels.register, '/example')).toEqual(invalid)
  expect(await invoke(channels.list, { workspaceId: id })).toEqual(invalid)
  expect(await invoke(channels.confirm, 'not-a-token')).toEqual(invalid)
  expect(await invoke(channels.cancel, id, 'extra')).toEqual(invalid)
  expect(showOpenDialog).not.toHaveBeenCalled()
  expect(service.list).not.toHaveBeenCalled()
  expect(service.confirm).not.toHaveBeenCalled()
  expect(service.cancel).not.toHaveBeenCalled()
})

test('only accepts the directory picked by the user and notifies on successful writes', async () => {
  const { invoke, window, service, contents } = setup()
  showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] })
  expect(await invoke(channels.register)).toEqual(cancelled)
  expect(service.register).toHaveBeenCalledWith(null)
  expect(contents.send).not.toHaveBeenCalled()
  showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [project.path] })
  expect(await invoke(channels.register)).toEqual({ kind: 'registered', project })
  expect(showOpenDialog).toHaveBeenLastCalledWith(window, { properties: ['openDirectory'] })
  expect(service.register).toHaveBeenLastCalledWith(project.path)
  expect(await invoke(channels.confirm, id)).toEqual({ kind: 'duplicate', project })
  expect(await invoke(channels.cancel, id)).toEqual(cancelled)
  expect(await invoke(channels.list)).toEqual({ kind: 'list', projects: [] })
  expect(contents.send).toHaveBeenCalledTimes(1)
  expect(contents.send).toHaveBeenCalledWith(channels.changed, id)
})

test('discards late folder selections after navigation or closure and removes handlers', async () => {
  const { invoke, service, contents, window, handlers, dispose } = setup()
  for (const close of [false, true]) {
    let resolve!: (value: { canceled: boolean; filePaths: string[] }) => void
    showOpenDialog.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done
      }),
    )
    const result = invoke(channels.register)
    expect(await invoke(channels.register)).toEqual(invalid)
    if (close) window.emit('closed')
    else contents.emit('did-start-navigation', { isMainFrame: true })
    resolve({ canceled: false, filePaths: [project.path] })
    expect(await result).toEqual(cancelled)
  }
  dispose()
  expect(service.clear).toHaveBeenCalledTimes(2)
  expect(service.register).not.toHaveBeenCalled()
  expect(handlers.size).toBe(0)
  expect(contents.listenerCount('did-start-navigation')).toBe(0)
})

test('returns a generic error for exceptions and invalid service responses', async () => {
  const { invoke, service } = setup()
  const error = { kind: 'error', code: 'INTERNAL' }
  service.list.mockRejectedValueOnce(new Error('private path'))
  expect(await invoke(channels.list)).toEqual(error)
  service.list.mockResolvedValueOnce({ kind: 'list', projects: [project] })
  expect(await invoke(channels.list)).toEqual({ kind: 'list', projects: [project] })
  service.list.mockResolvedValueOnce({ kind: 'list', projects: [{ ...project, id: 'invalid' }] })
  expect(await invoke(channels.list)).toEqual(error)
})
