import { mkdirSync } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { app, BrowserWindow, Menu, session } from 'electron'
import { resolveEnvironment } from './app/environment'
import devIcon from './electron/dev-icon.png?asset'

const mode = import.meta.env.MODE
const isDevelopment = mode === 'development'
const developmentOrigin = 'http://127.0.0.1:5173'
const hotReloadOrigin = 'ws://127.0.0.1:5173'
const rendererDirectory = join(__dirname, '../renderer')
const rendererIndex = join(rendererDirectory, 'index.html')
const rendererUrl = isDevelopment ? `${developmentOrigin}/` : pathToFileURL(rendererIndex).href

function isAllowedRequest(requestUrl: string): boolean {
  try {
    const url = new URL(requestUrl)
    if (isDevelopment) {
      return url.origin === developmentOrigin || url.origin === hotReloadOrigin
    }

    if (url.protocol !== 'file:' || url.host !== '') {
      return false
    }

    const path = relative(rendererDirectory, fileURLToPath(url))
    return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path)
  } catch {
    return false
  }
}

function createMainWindow(title: string): BrowserWindow {
  const window = new BrowserWindow({
    width: 960,
    height: 640,
    backgroundColor: '#f8f5ed',
    title,
    icon: isDevelopment ? devIcon : undefined,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      devTools: isDevelopment,
    },
  })

  window.on('page-title-updated', (event) => event.preventDefault())
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  // Chromium can commit a blank document without a cancellable navigation event.
  window.webContents.on('did-navigate', (_event, url) => {
    if (url !== 'about:blank' || window.isDestroyed()) return
    void window.loadURL(rendererUrl).catch(() => {
      if (!window.isDestroyed()) {
        console.error('Galpi could not restore the main window.')
        window.close()
      }
    })
  })
  window.webContents.on('will-redirect', (event) => event.preventDefault())
  window.webContents.on('will-frame-navigate', (event) => {
    if (!event.isMainFrame || event.url !== rendererUrl) {
      event.preventDefault()
    }
  })

  return window
}

async function start(): Promise<void> {
  const environment = resolveEnvironment(mode, app.getPath('appData'))
  app.setName(environment.name)
  if (process.platform === 'win32') {
    app.setAppUserModelId(environment.id)
  }
  app.commandLine.appendSwitch('disable-background-networking')

  const paths = {
    userData: environment.directory,
    sessionData: join(environment.directory, 'session'),
    logs: join(environment.directory, 'logs'),
    crashDumps: join(environment.directory, 'crash-dumps'),
  } as const

  for (const path of Object.values(paths)) {
    mkdirSync(path, { recursive: true })
  }
  app.setPath('userData', paths.userData)
  app.setPath('sessionData', paths.sessionData)
  app.setAppLogsPath(paths.logs)
  app.setPath('crashDumps', paths.crashDumps)

  if (!app.requestSingleInstanceLock()) {
    app.quit()
    return
  }

  app.on('second-instance', () => {
    const [window] = BrowserWindow.getAllWindows()
    if (window && !window.isDestroyed()) {
      if (window.isMinimized()) {
        window.restore()
      }
      window.show()
      window.focus()
    }
  })
  app.on('window-all-closed', () => app.quit())

  await app.whenReady()
  const rendererSession = session.defaultSession
  rendererSession.webRequest.onBeforeRequest(({ url }, callback) => {
    callback({ cancel: !isAllowedRequest(url) })
  })
  rendererSession.setPermissionCheckHandler(() => false)
  rendererSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  await rendererSession.setProxy({ mode: 'direct' })

  if (isDevelopment) {
    app.dock?.setIcon(devIcon)
  }
  Menu.setApplicationMenu(
    process.platform === 'darwin'
      ? Menu.buildFromTemplate([{ label: environment.name, submenu: [{ role: 'quit' }] }])
      : null,
  )

  const window = createMainWindow(environment.name)
  if (isDevelopment) {
    await window.loadURL(rendererUrl)
  } else {
    await window.loadFile(rendererIndex)
  }
}

void start().catch(() => {
  console.error('Galpi could not initialize.')
  app.exit(1)
})
