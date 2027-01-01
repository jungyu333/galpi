import { EventEmitter } from 'node:events'
import type { BrowserWindow, MenuItemConstructorOptions } from 'electron'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createWindowManager } from './window'

const electron = vi.hoisted(() => ({
  app: { quit: vi.fn() },
  createTray: vi.fn(),
  menu: vi.fn((items: MenuItemConstructorOptions[]) => items),
  image: { isEmpty: vi.fn(() => false), setTemplateImage: vi.fn() },
  createFromPath: vi.fn(),
  theme: { shouldUseDarkColorsForSystemIntegratedUI: false, on: vi.fn(), off: vi.fn() },
  displays: vi.fn(),
  workArea: { x: -1200, y: 30, width: 1200, height: 800 },
}))

vi.mock('electron', () => ({
  app: electron.app,
  Tray: electron.createTray,
  Menu: { buildFromTemplate: electron.menu },
  nativeImage: { createFromPath: electron.createFromPath },
  nativeTheme: electron.theme,
  screen: {
    getAllDisplays: electron.displays,
    getDisplayMatching: () => ({ workArea: electron.workArea }),
  },
}))

beforeEach(() => {
  vi.clearAllMocks()
  electron.createFromPath.mockReturnValue(electron.image)
  electron.displays.mockReturnValue([{ workArea: electron.workArea }])
  electron.theme.shouldUseDarkColorsForSystemIntegratedUI = false
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function setup(visible = true) {
  const tray = Object.assign(new EventEmitter(), {
    setToolTip: vi.fn(),
    setImage: vi.fn(),
    setContextMenu: vi.fn(),
    destroy: vi.fn(),
  })
  electron.createTray.mockImplementation(function () {
    return tray
  })
  const window = Object.assign(new EventEmitter(), {
    isDestroyed: vi.fn(() => false),
    isMinimized: vi.fn(() => false),
    isMaximized: vi.fn(() => false),
    isFullScreen: vi.fn(() => false),
    getBounds: vi.fn(() => ({ x: -1000, y: 60, width: 960, height: 640 })),
    setBounds: vi.fn(),
    hide: vi.fn(),
    show: vi.fn(),
    restore: vi.fn(),
    focus: vi.fn(),
  })
  const manager = createWindowManager(visible)
  const attach = () =>
    manager.attach(window as unknown as BrowserWindow, 'Galpi', 'black.png', 'white.png')
  const close = () => {
    const event = { preventDefault: vi.fn() }
    window.emit('close', event)
    return event.preventDefault
  }
  return { window, tray, manager, attach, close }
}

test('hides on close and reopens the same window from the tray', () => {
  const { window, tray, attach, close } = setup()
  attach()
  expect(close()).toHaveBeenCalledOnce()
  expect(window.hide).toHaveBeenCalledOnce()
  expect(tray.setToolTip).toHaveBeenCalledWith('Galpi')
  const [open, quit] = electron.menu.mock.calls[0][0]
  open.click?.({} as never, {} as never, {} as never)
  expect(window.show).toHaveBeenCalledOnce()
  expect(window.focus).toHaveBeenCalledOnce()
  expect(window.setBounds).not.toHaveBeenCalled()
  quit.click?.({} as never, {} as never, {} as never)
  expect(electron.app.quit).toHaveBeenCalledOnce()
})

test('restores a minimized window and fits an absent display inside the current work area', () => {
  const { window, manager, attach } = setup()
  attach()
  window.isMinimized.mockReturnValue(true)
  window.getBounds.mockReturnValue({ x: 1900, y: -400, width: 1400, height: 900 })
  manager.activate()
  expect(window.restore).toHaveBeenCalledOnce()
  expect(window.setBounds).toHaveBeenCalledWith(electron.workArea)
  expect(window.focus).toHaveBeenCalledOnce()
})

test('preserves a window spanning two displays until one is disconnected', () => {
  const { window, manager, attach } = setup()
  const other = { x: 0, y: 30, width: 1200, height: 800 }
  electron.displays.mockReturnValueOnce([{ workArea: electron.workArea }, { workArea: other }])
  window.getBounds.mockReturnValue({ x: -600, y: 60, width: 960, height: 640 })
  attach()
  manager.activate()
  expect(window.setBounds).not.toHaveBeenCalled()
  manager.activate()
  expect(window.setBounds).toHaveBeenCalledExactlyOnceWith({
    x: -960,
    y: 60,
    width: 960,
    height: 640,
  })
})

test('uses a macOS template image for the menu bar', () => {
  vi.stubGlobal('process', { ...process, platform: 'darwin' })
  const { attach } = setup()
  attach()
  expect(electron.createFromPath).toHaveBeenCalledExactlyOnceWith('black.png')
  expect(electron.image.setTemplateImage).toHaveBeenCalledExactlyOnceWith(true)
  expect(electron.createTray).toHaveBeenCalledExactlyOnceWith(electron.image)
})

test('switches Windows tray contrast with the system theme and unsubscribes on disposal', () => {
  vi.stubGlobal('process', { ...process, platform: 'win32' })
  const { attach, manager, tray } = setup()
  const dark = { isEmpty: () => false }
  electron.createFromPath.mockReturnValueOnce(electron.image).mockReturnValueOnce(dark)
  attach()
  expect(electron.createTray).toHaveBeenCalledExactlyOnceWith(electron.image)
  electron.theme.shouldUseDarkColorsForSystemIntegratedUI = true
  const [event, update] = electron.theme.on.mock.calls[0]
  expect(event).toBe('updated')
  update()
  expect(tray.setImage).toHaveBeenCalledExactlyOnceWith(dark)
  manager.dispose()
  expect(electron.theme.off).toHaveBeenCalledExactlyOnceWith('updated', update)
})

test('keeps maximized and fullscreen windows intact', () => {
  const { window, manager, attach } = setup()
  attach()
  window.isMaximized.mockReturnValueOnce(true)
  window.isFullScreen.mockReturnValueOnce(true)
  manager.activate()
  manager.activate()
  expect(window.getBounds).not.toHaveBeenCalled()
  expect(window.show).toHaveBeenCalledTimes(2)
})

test('coalesces activation requests during startup until the window is attached', () => {
  const { window, manager, attach } = setup()
  manager.activate()
  manager.activate()
  expect(window.show).not.toHaveBeenCalled()
  attach()
  expect(window.show).toHaveBeenCalledOnce()
  expect(window.focus).toHaveBeenCalledOnce()
})

test('ignores activation after disposal and for destroyed windows', () => {
  const { window, manager, tray, attach, close } = setup()
  attach()
  window.isDestroyed.mockReturnValueOnce(true)
  manager.activate()
  manager.dispose()
  manager.dispose()
  manager.activate()
  expect(window.show).not.toHaveBeenCalled()
  expect(tray.destroy).toHaveBeenCalledOnce()
  expect(close()).not.toHaveBeenCalled()
})

test('keeps automated windows hidden across close and activation', () => {
  const { window, manager, attach, close } = setup(false)
  attach()
  manager.activate()
  expect(electron.createTray).not.toHaveBeenCalled()
  expect(window.show).not.toHaveBeenCalled()
  expect(close()).toHaveBeenCalledOnce()
  expect(window.hide).toHaveBeenCalledOnce()
  manager.dispose()
  expect(close()).not.toHaveBeenCalled()
})

test('allows normal close if the tray cannot be created or configured', () => {
  const first = setup()
  electron.createTray.mockImplementationOnce(() => {
    throw Error('Unavailable')
  })
  first.attach()
  expect(first.close()).not.toHaveBeenCalled()
  first.window.emit('closed')
  expect(electron.app.quit).toHaveBeenCalledOnce()
  const second = setup()
  second.tray.setContextMenu.mockImplementationOnce(() => {
    throw Error('Unavailable')
  })
  second.attach()
  expect(second.tray.destroy).toHaveBeenCalledOnce()
  expect(second.close()).not.toHaveBeenCalled()
})
