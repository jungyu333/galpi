import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { test, expect, vi } from 'vitest'
import { installCapture } from './capture'
import { captureChannels as channels } from '../../shared/channels'
import type { NoteResult } from '../../shared/notes'

const url = 'file:///index.html'
const id = '01952809-4267-7000-8000-000000000001'
function fake() {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
  const contents = Object.assign(new EventEmitter(), {
    mainFrame: { url },
    getURL: () => url,
    send: vi.fn(),
    isDestroyed: () => false,
    ipc: { handle: handlers.set.bind(handlers), removeHandler: handlers.delete.bind(handlers) },
  })
  const window = Object.assign(new EventEmitter(), {
    webContents: contents,
    isDestroyed: () => false,
    isFocused: () => true,
    show: vi.fn(),
    focus: vi.fn(),
    hide: vi.fn(),
    loadURL: vi.fn().mockResolvedValue(undefined),
    destroy: vi.fn(),
  })
  const event = { sender: contents, senderFrame: contents.mainFrame }
  return {
    window: window as unknown as BrowserWindow,
    contents,
    event,
    handlers,
    invoke: (channel: string, ...args: unknown[]) => handlers.get(channel)!(event, ...args),
  }
}
function setup(visible = false) {
  const main = fake(),
    capture = fake(),
    create = vi.fn(() => capture.window)
  const execute = vi.fn<() => Promise<NoteResult>>().mockResolvedValue({ kind: 'notes', notes: [] })
  const changed = vi.fn(),
    restore = vi.fn()
  const controller = installCapture({
    main: main.window,
    create,
    execute,
    changed,
    restore,
    url,
    visible,
  })
  return { main, capture, create, execute, changed, restore, controller }
}
test('creates lazily, waits for the subscriber and reuses the same hidden window', async () => {
  const { main, capture, create, controller } = setup()
  expect(create).not.toHaveBeenCalled()
  const opening = Promise.all([main.invoke(channels.open), controller.open()])
  expect(create).toHaveBeenCalledOnce()
  expect(capture.contents.send).not.toHaveBeenCalled()
  capture.invoke(channels.ready)
  await opening
  expect(capture.contents.send).toHaveBeenCalledWith(channels.active, true)
  capture.window.emit('blur')
  expect(capture.contents.send).toHaveBeenLastCalledWith(channels.active, false)
  await controller.open()
  expect(create).toHaveBeenCalledOnce()
  expect(capture.window.show).not.toHaveBeenCalled()
  await controller.close()
  expect(main.handlers.size + capture.handlers.size).toBe(0)
})
test('discards a crashed renderer and creates a new one on demand', async () => {
  const { capture, controller, create } = setup()
  const opening = controller.open()
  capture.invoke(channels.ready)
  await opening
  capture.contents.emit('render-process-gone')
  expect(capture.window.destroy).toHaveBeenCalledOnce()
  const next = fake()
  create.mockReturnValueOnce(next.window)
  const retry = controller.open()
  next.invoke(channels.ready)
  await retry
  expect(next.contents.send).toHaveBeenCalledWith(channels.active, true)
})

test('rejects a missing ready signal and allows retry', async () => {
  vi.useFakeTimers()
  try {
    const { capture, controller, create } = setup()
    const opening = controller.open()
    const rejected = expect(opening).rejects.toThrow('Could not open note capture')
    await vi.advanceTimersByTimeAsync(10000)
    await rejected
    expect(capture.window.destroy).toHaveBeenCalledOnce()
    const next = fake()
    create.mockReturnValueOnce(next.window)
    const retry = controller.open()
    next.invoke(channels.ready)
    await retry
    expect(next.contents.send).toHaveBeenCalledWith(channels.active, true)
  } finally {
    vi.useRealTimers()
  }
})

test('sanitizes creation failures and retries on the next request', async () => {
  const { main, create, capture } = setup()
  create.mockImplementationOnce(() => {
    throw Error('private details')
  })
  await expect(main.invoke(channels.open)).rejects.toThrow('Could not open note capture')
  vi.mocked(capture.window.loadURL).mockRejectedValueOnce(Error('private details'))
  await expect(main.invoke(channels.open)).rejects.toThrow('Could not open note capture')
  expect(capture.window.destroy).toHaveBeenCalledOnce()
  const opening = main.invoke(channels.open)
  capture.invoke(channels.ready)
  await opening
  expect(capture.contents.send).toHaveBeenCalledWith(channels.active, true)
})

test('an earlier save does not dismiss a reopened capture', async () => {
  const { controller, capture, execute, restore } = setup(true)
  const opening = controller.open()
  capture.invoke(channels.ready)
  await opening
  let finish!: (result: NoteResult) => void
  execute.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve
    }),
  )
  const saved = capture.invoke(channels.save, id, 'previous')
  capture.window.emit('blur')
  await controller.open()
  finish({ kind: 'notes', notes: [] })
  expect(await saved).toEqual({ kind: 'saved' })
  expect(capture.contents.send).toHaveBeenLastCalledWith(channels.active, true)
  expect(restore).not.toHaveBeenCalled()
})

test('validates sender, frame, payload and active state before saving', async () => {
  const { main, capture, execute, controller } = setup()
  const opening = controller.open()
  const save = capture.handlers.get(channels.save)!
  expect(() => save(main.event, id, 'x')).toThrow()
  expect(() => save({ ...capture.event, senderFrame: { url } }, id, 'x')).toThrow()
  const invalid = { kind: 'error', code: 'INVALID_REQUEST' }
  expect(await capture.invoke(channels.save, id, 'test')).toEqual(invalid)
  capture.invoke(channels.ready)
  await opening
  for (const args of [
    ['bad', 'hello'],
    [id, ' '],
    [id, 'two\nlines'],
    [id, 'x', 1],
  ]) {
    expect(await capture.invoke(channels.save, ...args)).toEqual(invalid)
  }
  expect(execute).not.toHaveBeenCalled()
  execute.mockRejectedValueOnce(Error('storage'))
  expect(await capture.invoke(channels.save, id, 'retry')).toEqual({
    kind: 'error',
    code: 'INTERNAL',
  })
  expect(capture.contents.send).toHaveBeenLastCalledWith(channels.active, true)
  expect(await capture.invoke(channels.save, id, 'retry')).toEqual({ kind: 'saved' })
  expect(execute).toHaveBeenLastCalledWith({ action: 'create', projectId: id, content: 'retry' })
})
test('serializes saves, rejects cancel during a write, drains before shutdown', async () => {
  const { capture, execute, controller } = setup()
  const opening = controller.open()
  capture.invoke(channels.ready)
  await opening
  let resolve!: (result: NoteResult) => void
  execute.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done
    }),
  )
  const first = capture.invoke(channels.save, id, 'one')
  expect(await capture.invoke(channels.save, id, 'two')).toMatchObject({ kind: 'error' })
  expect(() => capture.invoke(channels.cancel)).toThrow()
  const closed = vi.fn()
  const closing = controller.close().then(closed)
  await Promise.resolve()
  expect(closed).not.toHaveBeenCalled()
  resolve({ kind: 'notes', notes: [] })
  await closing
  expect(await first).toEqual({ kind: 'saved' })
  expect(execute).toHaveBeenCalledOnce()
})
test('restores focus on cancel and never reports a committed note as failed if a peer closes', async () => {
  const { controller, capture, restore, changed } = setup(true)
  const opening = controller.open()
  capture.invoke(channels.ready)
  await opening
  capture.invoke(channels.cancel)
  expect(restore).toHaveBeenCalledWith(true)
  await controller.open()
  changed.mockImplementation(() => {
    throw Error('gone')
  })
  expect(await capture.invoke(channels.save, id, 'note')).toEqual({ kind: 'saved' })
  expect(changed).toHaveBeenCalledWith(id)
  expect(capture.window.hide).toHaveBeenCalledTimes(2)
})
