import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { expect, test, vi } from 'vitest'
import { installPopup } from './popup'
import { popupChannels as channels } from '../../shared/channels'

const url = 'file:///index.html'
const id = '01952809-4267-7000-8000-000000000001'
function fakeWindow() {
  const handlers = new Map<string, (...args: unknown[]) => void>()
  const contents = Object.assign(new EventEmitter(), {
    ipc: { handle: handlers.set.bind(handlers), removeHandler: handlers.delete.bind(handlers) },
    mainFrame: { url },
    getURL: () => url,
    send: vi.fn(),
    isDestroyed: () => false,
  })
  const window = Object.assign(new EventEmitter(), {
    webContents: contents,
    isDestroyed: () => false,
    isFocused: () => false,
    show: vi.fn(),
    focus: vi.fn(),
    hide: vi.fn(),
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
function setup(visible = true) {
  const main = fakeWindow(),
    popup = fakeWindow(),
    activate = vi.fn()
  const controller = installPopup(
    main.window,
    popup.window,
    url,
    visible,
    activate,
    (key) => key === id,
  )
  return { main, popup, controller, activate }
}
test('waits for the popup subscriber and dismisses on blur without activating main', () => {
  const { main, popup, activate } = setup()
  main.invoke(channels.open)
  expect(popup.window.show).not.toHaveBeenCalled()
  popup.invoke(channels.ready)
  expect(popup.window.show).toHaveBeenCalledOnce()
  expect(popup.contents.send).toHaveBeenCalledWith(channels.active, true)
  popup.window.emit('blur')
  expect(popup.window.hide).toHaveBeenCalledOnce()
  expect(activate).not.toHaveBeenCalled()
})
test('rejects foreign senders, subframes, unknown projects and malformed arguments', () => {
  const { main, popup, activate, controller } = setup(false)
  popup.invoke(channels.ready)
  const open = main.handlers.get(channels.open)!
  expect(() => open(popup.event)).toThrow()
  expect(() => open({ ...main.event, senderFrame: { url } })).toThrow()
  expect(() => main.invoke(channels.open, 1)).toThrow()
  main.invoke(channels.open)
  expect(popup.window.show).not.toHaveBeenCalled()
  expect(() => popup.invoke(channels.dashboard, '01952809-4267-7000-8000-000000000002')).toThrow()
  expect(() => popup.invoke(channels.dashboard, id, 'other')).toThrow()
  expect(activate).not.toHaveBeenCalled()
  popup.invoke(channels.dashboard, id, 'editor')
  expect(main.contents.send).toHaveBeenCalledWith(channels.navigate, id, 'editor')
  expect(activate).toHaveBeenCalledOnce()
  controller.dispose()
  expect(main.handlers.size + popup.handlers.size).toBe(0)
})
