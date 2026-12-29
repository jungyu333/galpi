import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { expect, test, vi } from 'vitest'
import { installNotes } from './notes'
import { noteChannels } from '../../shared/channels'
import type { NoteResult } from '../../shared/notes'

const projectId = '01952809-4267-7000-8000-000000000001'
const id = '01952809-4267-7000-8000-000000000002'
const url = 'file:///app/index.html'
const invalid = { kind: 'error', code: 'INVALID_REQUEST' }
function setup() {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => Promise<unknown>>()
  const contents = {
    isDestroyed: () => false,
    mainFrame: { url },
    send: vi.fn(),
    ipc: { handle: handlers.set.bind(handlers), removeHandler: handlers.delete.bind(handlers) },
  }
  const window = Object.assign(new EventEmitter(), {
    webContents: contents,
    isDestroyed: () => false,
  })
  const event = { sender: contents, senderFrame: contents.mainFrame }
  const execute = vi.fn(async (): Promise<NoteResult> => ({ kind: 'notes', notes: [] }))
  const dispose = installNotes(window as unknown as BrowserWindow, url, { execute })
  const invoke = (key: keyof typeof noteChannels, ...args: unknown[]) =>
    handlers.get(noteChannels[key])!(event, ...args)
  return { handlers, contents, event, execute, dispose, invoke }
}
test('rejects forged senders, malformed commands and extra arguments before storage', async () => {
  const { handlers, event, execute, invoke } = setup()
  for (const sender of [
    { ...event, sender: {} },
    { ...event, senderFrame: null },
    { ...event, senderFrame: { url } },
  ])
    expect(await handlers.get(noteChannels.create)!(sender, projectId, 'draft')).toEqual(invalid)
  for (const args of [
    [projectId, ' '],
    [projectId, 'one\ntwo'],
    ['path', 'ok'],
    [projectId, 'ok', id],
    [projectId, 'bad\0text'],
  ])
    expect(await invoke('create', ...args)).toEqual(invalid)
  expect(await invoke('update', projectId, 'bad', 'content')).toEqual(invalid)
  expect(await invoke('setPinned', projectId, id, 1)).toEqual(invalid)
  expect(await invoke('list', projectId, {})).toEqual(invalid)
  event.senderFrame.url += '?other'
  expect(await invoke('list', projectId)).toEqual(invalid)
  expect(execute).not.toHaveBeenCalled()
})
test('dispatches typed commands, publishes only changed project IDs and cleans up', async () => {
  const { invoke, execute, contents, handlers, dispose } = setup()
  expect(await invoke('list', projectId)).toEqual({ kind: 'notes', notes: [] })
  expect(contents.send).not.toHaveBeenCalled()
  await invoke('create', projectId, '한 줄')
  await invoke('update', projectId, id, '수정')
  await invoke('setPinned', projectId, id, true)
  await invoke('setCompleted', projectId, id, false)
  expect(execute.mock.calls).toEqual([
    [{ action: 'list', projectId }],
    [{ action: 'create', projectId, content: '한 줄' }],
    [{ action: 'update', projectId, id, content: '수정' }],
    [{ action: 'setPinned', projectId, id, value: true }],
    [{ action: 'setCompleted', projectId, id, value: false }],
  ])
  expect(contents.send.mock.calls).toEqual(Array(4).fill([noteChannels.changed, projectId]))
  dispose()
  expect(handlers.size).toBe(0)
})
test('does not expose storage failures or results belonging to other projects', async () => {
  const { invoke, execute, contents } = setup()
  const error = { kind: 'error', code: 'INTERNAL' }
  execute.mockRejectedValueOnce(Error('private'))
  expect(await invoke('create', projectId, 'test')).toEqual(error)
  execute.mockResolvedValueOnce({ kind: 'error', code: 'INVALID_REQUEST' })
  expect(await invoke('setPinned', projectId, id, true)).toEqual(invalid)
  execute.mockResolvedValueOnce({
    kind: 'notes',
    notes: [
      {
        id,
        projectId: id,
        content: 'private',
        createdAt: 1,
        updatedAt: 1,
        isCompleted: false,
        completedAt: null,
        isPinned: false,
      },
    ],
  })
  expect(await invoke('list', projectId)).toEqual(error)
  expect(contents.send).not.toHaveBeenCalled()
})

test('does not invite a duplicate save if notification delivery fails after commit', async () => {
  const { invoke, contents } = setup()
  contents.send.mockImplementation(() => {
    throw Error('Frame closed')
  })
  expect(await invoke('create', projectId, '한 줄')).toEqual({ kind: 'notes', notes: [] })
})
