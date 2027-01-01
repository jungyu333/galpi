import {
  app,
  Menu,
  nativeImage,
  nativeTheme,
  screen,
  Tray,
  type BrowserWindow,
  type Event,
} from 'electron'

function fitToDisplay(window: BrowserWindow) {
  if (window.isMaximized() || window.isFullScreen()) return
  const bounds = window.getBounds()
  const areas = screen.getAllDisplays().map((display) => display.workArea)
  // A window can span displays without any of its corners being off screen.
  const visible = [bounds.x, bounds.x + bounds.width - 1].every((x) =>
    [bounds.y, bounds.y + bounds.height - 1].every((y) =>
      areas.some(
        (area) => x >= area.x && x < area.x + area.width && y >= area.y && y < area.y + area.height,
      ),
    ),
  )
  if (visible) return
  const area = screen.getDisplayMatching(bounds).workArea
  const width = Math.min(bounds.width, area.width)
  const height = Math.min(bounds.height, area.height)
  const x = Math.max(area.x, Math.min(bounds.x, area.x + area.width - width))
  const y = Math.max(area.y, Math.min(bounds.y, area.y + area.height - height))
  if (x !== bounds.x || y !== bounds.y || width !== bounds.width || height !== bounds.height) {
    window.setBounds({ x, y, width, height })
  }
}

export function createWindowManager(visible: boolean) {
  let window: BrowserWindow | undefined
  let tray: Tray | undefined
  let updateTheme: (() => void) | undefined
  let pendingActivation = false
  let disposed = false

  function activate() {
    if (!visible || disposed) return
    if (!window) {
      pendingActivation = true
      return
    }
    if (window.isDestroyed()) return
    if (window.isMinimized()) window.restore()
    fitToDisplay(window)
    window.show()
    window.focus()
  }

  function hide(event: Event) {
    event.preventDefault()
    window?.hide()
  }

  function attach(main: BrowserWindow, title: string, blackIcon: string, whiteIcon: string) {
    if (disposed) return
    window = main
    if (pendingActivation) {
      pendingActivation = false
      activate()
    }
    if (visible) {
      try {
        const black = nativeImage.createFromPath(blackIcon)
        if (black.isEmpty()) throw new Error('Missing tray icon')
        if (process.platform === 'darwin') black.setTemplateImage(true)
        if (process.platform === 'win32') {
          const white = nativeImage.createFromPath(whiteIcon)
          if (white.isEmpty()) throw new Error('Missing tray icon')
          const current = () =>
            nativeTheme.shouldUseDarkColorsForSystemIntegratedUI ? white : black
          tray = new Tray(current())
          updateTheme = () => tray?.setImage(current())
          nativeTheme.on('updated', updateTheme)
        } else {
          tray = new Tray(black)
        }
        tray.setToolTip(title)
        tray.setContextMenu(
          Menu.buildFromTemplate([
            { label: '창 열기', click: activate },
            { label: '종료', click: () => app.quit() },
          ]),
        )
        if (process.platform === 'win32') tray.on('click', activate)
      } catch {
        disposeTray()
        // A hidden popup keeps window-all-closed from firing after the main window closes.
        main.once('closed', quitWithoutTray)
        console.warn('Galpi could not initialize the tray.')
        return
      }
    }
    main.on('close', hide)
  }

  function quitWithoutTray() {
    app.quit()
  }

  function disposeTray() {
    if (updateTheme) nativeTheme.off('updated', updateTheme)
    updateTheme = undefined
    tray?.destroy()
    tray = undefined
  }

  return {
    activate,
    attach,
    dispose() {
      disposed = true
      window?.off('close', hide)
      window?.off('closed', quitWithoutTray)
      window = undefined
      disposeTray()
    },
  }
}
