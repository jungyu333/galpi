import { createLaunchRepository, saveProfileSettings } from './modules/launcher/repository'
import { createLauncher } from './modules/launcher/service'
import { installLauncher } from './electron/launcher'
import { discoverTools, openTool } from './platform/launcher'
import { toolKinds, type LaunchTool } from '../shared/launcher'
import { installNotes } from './electron/notes'
import { createNoteRepository } from './modules/notes/repository'
import { createNoteService } from './modules/notes/service'
import { isAbsolute, join, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { app, BrowserWindow, Menu, session, dialog, shell, screen } from 'electron'
import { prepareDirectories, resolveEnvironment, shouldShowWindow } from './app/environment'
import { openDatabase } from './infrastructure/database'
import { createGitExecutor } from './infrastructure/git'
import { createProjectService } from './modules/projects/service'
import { createProjectRepository } from './modules/projects/repository'
import { installStatus } from './electron/status'
import { installCapture } from './electron/capture'
import { installPopup } from './electron/popup'
import { channels, noteChannels, popupChannels, statusChannels } from '../shared/channels'
import { createStatusService } from './modules/status/service'
import { installProjects } from './electron/projects'
import { createWindowManager } from './electron/window'
import { createShortcutRepository } from './modules/shortcuts/repository'
import { createShortcutService } from './modules/shortcuts/service'
import { installShortcuts, shortcutRegistry } from './electron/shortcuts'
import devIcon from './electron/dev-icon.png?asset'
import blackTrayIcon from './electron/tray-black.png?asset'
import whiteTrayIcon from './electron/tray-white.png?asset'

const mode = import.meta.env.MODE
const showWindow = shouldShowWindow(mode, process.env.GALPI_SHOW_TEST_WINDOW)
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

function createAppWindow(
  title: string,
  role: 'main' | 'popup' | 'capture' = 'main',
): BrowserWindow {
  const compact = role !== 'main'
  const workArea = screen.getPrimaryDisplay().workArea
  const size = {
    main: { width: Math.min(1100, workArea.width), height: Math.min(780, workArea.height) },
    popup: { width: 680, height: 480 },
    capture: { width: 560, height: 340 },
  }
  const window = new BrowserWindow({
    show: !compact && showWindow,
    ...size[role],
    frame: !compact,
    resizable: !compact,
    skipTaskbar: compact,
    alwaysOnTop: compact,
    backgroundColor: '#f8f5ed',
    title,
    icon: isDevelopment ? devIcon : undefined,
    webPreferences: {
      additionalArguments: compact ? ['--galpi-' + role] : [],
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
        app.quit()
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
  if (!showWindow && process.platform === 'darwin') app.setActivationPolicy('accessory')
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

  prepareDirectories(Object.values(paths), (message) =>
    dialog.showErrorBox(environment.name, message),
  )
  app.setPath('userData', paths.userData)
  app.setPath('sessionData', paths.sessionData)
  app.setAppLogsPath(paths.logs)
  app.setPath('crashDumps', paths.crashDumps)

  if (!app.requestSingleInstanceLock()) {
    app.quit()
    return
  }

  const windows = createWindowManager(showWindow)
  app.on('second-instance', windows.activate)
  app.on('activate', windows.activate)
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

  // Keep the single-instance lock until database shutdown finishes.
  const storage = openDatabase(environment.directory)
  const git = createGitExecutor()
  let drainLauncher: () => Promise<void> = () => Promise.resolve()
  let drainCapture: () => Promise<void> = () => Promise.resolve()
  let drainShortcuts: () => Promise<void> = () => Promise.resolve()
  let shuttingDown = false
  let closed = false
  app.on('before-quit', (event) => {
    if (closed) return
    event.preventDefault()
    if (shuttingDown) return
    shuttingDown = true
    windows.dispose()
    git.close()
    const shortcutsClosed = drainShortcuts()
    const captureClosed = drainCapture()
    void storage
      .then(
        async (database) => {
          await Promise.all([drainLauncher(), shortcutsClosed, captureClosed])
          await database.close()
        },
        () => undefined,
      )
      .catch(() => {
        console.error('Could not close local storage.')
      })
      .finally(() => {
        closed = true
        app.quit()
      })
  })

  let database
  try {
    database = await storage
  } catch {
    if (shuttingDown) return
    if (mode !== 'test') {
      const { response } = await dialog.showMessageBox({
        type: 'error',
        title: environment.name,
        message: '로컬 데이터베이스를 열 수 없습니다.',
        detail:
          '다른 실행 중인 앱을 종료하고 최신 버전으로 다시 시도하세요. 문제가 계속되면 데이터 폴더 전체를 복사해 보관하고 database/backups에서 호환되는 백업을 확인하세요. 원본 파일을 삭제하거나 덮어쓰지 마세요.',
        buttons: ['종료', '데이터 폴더 열고 종료'],
        cancelId: 0,
      })
      if (response === 1) await shell.openPath(environment.directory)
    }
    throw new Error('Local storage initialization failed')
  }
  if (shuttingDown) return
  const repository = createProjectRepository(database.client)
  const registered = await repository.list()
  if (shuttingDown) return
  const window = createAppWindow(environment.name)
  const previews = new Set<BrowserWindow>()
  const projectListeners = new Set<BrowserWindow>()
  function projectChanged(id: string) {
    for (const target of projectListeners) notify(target, channels.changed, id)
  }
  let openPending = false
  let openPopup = () => {
    openPending = true
  }
  function notify(target: BrowserWindow, channel: string, ...args: [] | [id: string]) {
    if (target.isDestroyed()) return
    const contents = target.webContents
    if (!contents.isDestroyed() && contents.getURL() === rendererUrl)
      contents.send(channel, ...args)
  }
  windows.attach(window, environment.name, blackTrayIcon, whiteTrayIcon)
  // Test builds must never start a real editor or terminal.
  const launcher = createLauncher(
    createLaunchRepository(database.client),
    git.inspect,
    mode === 'test'
      ? async (): Promise<LaunchTool[]> =>
          (['pycharm', 'vscode', 'terminal'] as const).map((id) => ({
            id,
            kind: toolKinds[id],
            executable: 'test-' + id,
            args: [],
          }))
      : discoverTools,
    mode === 'test'
      ? async (_, root) => {
          if (root !== process.env.GALPI_TEST_EXPECTED_ROOT) throw Error('Unexpected test target')
        }
      : openTool,
  )
  drainLauncher = launcher.close
  app.once(
    'before-quit',
    installLauncher(window, rendererUrl, launcher, {
      changed: projectChanged,
    }),
  )
  const statuses = createStatusService(
    git.readStatus,
    (id) => {
      notify(window, statusChannels.changed, id)
      for (const preview of previews) notify(preview, statusChannels.changed, id)
    },
    git.readHistory,
  )
  const notes = createNoteService(createNoteRepository(database.client))
  app.once(
    'before-quit',
    installNotes(window, rendererUrl, notes, {
      changed: (id) => previews.forEach((preview) => notify(preview, noteChannels.changed, id)),
    }),
  )
  statuses.sync(registered)
  const disposeStatus = installStatus(window, rendererUrl, statuses)
  app.once('before-quit', () => {
    disposeStatus()
    statuses.close()
  })
  // Registration reports unavailable Git without blocking access to saved projects.
  void git.checkVersion().then((available) => {
    if (!available && !shuttingDown) console.warn('Local Git is unavailable.')
  })
  const projects = createProjectService(repository, git.inspect, statuses.register)
  const capture = installCapture({
    main: window,
    url: rendererUrl,
    visible: showWindow,
    create() {
      const input = createAppWindow(environment.name, 'capture')
      const detachProjects = installProjects(input, rendererUrl, projects, { readOnly: true })
      app.once('before-quit', detachProjects)
      input.once('closed', () => app.off('before-quit', detachProjects))
      projectListeners.add(input)
      input.once('closed', () => projectListeners.delete(input))
      return input
    },
    execute: notes.execute,
    changed(id) {
      notify(window, noteChannels.changed, id)
      previews.forEach((preview) => notify(preview, noteChannels.changed, id))
    },
    restore(fromMain) {
      if (fromMain) windows.activate()
      else if (process.platform === 'darwin' && !window.isVisible()) app.hide()
    },
  })
  drainCapture = capture.close
  const platform = process.platform
  if (platform === 'darwin' || platform === 'win32') {
    const shortcuts = createShortcutService(createShortcutRepository(database.client, platform), {
      mode: mode === 'production' ? 'production' : 'disabled',
      platform,
      registry: shortcutRegistry,
      callbacks: {
        quickPopup: () => openPopup(),
        note: () => {
          void capture.open().catch(() => console.warn('Could not open note capture.'))
        },
      },
    })
    drainShortcuts = shortcuts.close
    app.once(
      'before-quit',
      installShortcuts(window, rendererUrl, platform, shortcuts, {
        async save({ editor, terminal, ...keys }) {
          const tools = { ...(editor && { editor }), ...(terminal && { terminal }) }
          const result = await launcher.withSettings(tools, (resolved) =>
            shortcuts.applySettings(keys, (changes) =>
              saveProfileSettings(database.client, resolved, changes),
            ),
          )
          if (result.kind === 'ok' && (editor || terminal)) {
            for (const preview of previews) {
              try {
                notify(preview, popupChannels.toolsChanged)
              } catch {
                // A closing popup cannot undo the committed settings.
              }
            }
          }
          return result
        },
      }),
    )
  }
  app.once(
    'before-quit',
    installProjects(window, rendererUrl, projects, {
      changed: projectChanged,
    }),
  )
  if (isDevelopment) {
    await window.loadURL(rendererUrl)
  } else {
    await window.loadFile(rendererIndex)
  }
  if (shuttingDown) return
  const popup = createAppWindow(environment.name, 'popup')
  previews.add(popup)
  projectListeners.add(popup)
  const controller = installPopup(
    window,
    popup,
    rendererUrl,
    showWindow,
    windows.activate,
    (id) => Boolean(statuses.get(id)),
    () => {
      if (process.platform === 'darwin' && !window.isVisible()) app.hide()
    },
  )
  openPopup = controller.open
  if (openPending) openPopup()
  const disposePopup = [
    controller.dispose,
    installProjects(popup, rendererUrl, projects, { readOnly: true }),
    installNotes(popup, rendererUrl, notes, { readOnly: true }),
    installLauncher(popup, rendererUrl, launcher, {
      popup: true,
      changed: (id) => {
        notify(window, channels.changed, id)
        projectChanged(id)
      },
    }),
    installStatus(popup, rendererUrl, {
      get: statuses.get,
      refresh: statuses.refresh,
      prioritize: statuses.prioritizePopup,
      setVisible: (show) => statuses.setVisible(show, 'popup'),
    }),
  ]
  app.once('before-quit', () => {
    for (const dispose of disposePopup) dispose()
  })
  await popup.loadURL(rendererUrl)
}

void start().catch(() => {
  console.error('Galpi could not initialize.')
  process.exitCode = 1
  app.quit()
})
