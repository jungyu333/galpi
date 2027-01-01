import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, type ElectronApplication } from 'playwright'
import { expect, test } from 'vitest'
import type {} from '../../src/renderer/src/shared/api/api'

function launchHidden(root: string) {
  return electron.launch({
    args: [resolve('out/test/main/index.js')],
    env: { ...process.env, GALPI_SHOW_TEST_WINDOW: '0', TMPDIR: root, TEMP: root, TMP: root },
    timeout: 15000,
  })
}

test('keeps the hidden main window on close and activation until explicit quit', async () => {
  const root = await mkdtemp(join(tmpdir(), 'galpi integration-'))
  let desktop: ElectronApplication | undefined
  try {
    desktop = await launchHidden(root)
    const page = await desktop.firstWindow({ timeout: 10000 })
    await page.getByRole('heading', { name: '갈피' }).waitFor({ timeout: 5000 })
    await expect.poll(() => desktop?.windows().length, { timeout: 10000 }).toBe(2)
    const main = await desktop.browserWindow(page)
    const mainId = await main.evaluate((window) => window.id)
    const initialSize = await desktop.evaluate(({ BrowserWindow, screen }, id) => {
      const window = BrowserWindow.fromId(id)
      const { width, height } = screen.getPrimaryDisplay().workAreaSize
      return { actual: window?.getSize(), expected: [Math.min(1100, width), Math.min(780, height)] }
    }, mainId)
    expect(initialSize.actual).toEqual(initialSize.expected)
    const initial = await desktop.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .map((window) => ({ id: window.id, visible: window.isVisible() }))
        .sort((a, b) => a.id - b.id),
    )
    expect(initial).toHaveLength(2)
    expect(initial.every((window) => !window.visible)).toBe(true)
    for (const action of ['close', 'activate', 'second-instance']) {
      const state = await desktop.evaluate(
        async ({ app, BrowserWindow }, { action, mainId }) => {
          if (action === 'close') {
            const window = BrowserWindow.fromId(mainId)
            if (!window) throw new Error('Missing main window')
            const closed = new Promise<boolean>((resolve) => {
              window.once('close', (event) => resolve(event.defaultPrevented))
            })
            window.close()
            if (!(await closed)) return []
          }
          if (action === 'activate') app.emit('activate', {}, false)
          if (action === 'second-instance') app.emit('second-instance', {}, [], '', {})
          return BrowserWindow.getAllWindows()
            .map((window) => ({ id: window.id, visible: window.isVisible() }))
            .sort((a, b) => a.id - b.id)
        },
        { action, mainId },
      )
      expect(state, action).toEqual(initial)
      expect(desktop.windows()).toContain(page)
      expect(desktop.windows()).toHaveLength(2)
    }
    const exited = once(desktop.process(), 'exit')
    await desktop.close()
    expect(await exited).toEqual([0, null])
  } finally {
    await desktop?.close()
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
}, 60000)

test('isolates concurrent windows and exposes no system bridge', async () => {
  const root = await mkdtemp(join(tmpdir(), 'galpi integration-'))
  const running: ElectronApplication[] = []
  async function launch() {
    const desktop = await launchHidden(root)
    running.push(desktop)
    const page = await desktop.firstWindow({ timeout: 10000 })
    await page.getByRole('heading', { name: '갈피' }).waitFor({ timeout: 5000 })
    const paths = await desktop.evaluate(({ app }) => ({
      name: app.name,
      data: app.getPath('userData'),
      session: app.getPath('sessionData'),
      logs: app.getPath('logs'),
    }))
    expect(paths.name).toBe('Galpi Test')
    await expect.poll(() => desktop.windows().length, { timeout: 10000 }).toBe(2)
    expect(
      await desktop.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().every((window) => !window.isVisible()),
      ),
    ).toBe(true)
    expect(await realpath(join(paths.data, '..'))).toBe(await realpath(root))
    expect(await realpath(paths.session)).toBe(await realpath(join(paths.data, 'session')))
    expect(await realpath(paths.logs)).toBe(await realpath(join(paths.data, 'logs')))
    const db = new DatabaseSync(join(paths.data, 'database', 'galpi.sqlite'), { readOnly: true })
    try {
      expect(db.prepare('SELECT COUNT(*) AS total FROM Profile').get()?.total).toBe(1)
      expect(
        db
          .prepare(
            `SELECT COUNT(*) AS total FROM Profile p
        JOIN Workspace w ON w.profileId = p.id AND w.isDefault = 1
        JOIN ProfileSettings s ON s.profileId = p.id`,
          )
          .get()?.total,
      ).toBe(1)
      expect(db.prepare('PRAGMA journal_mode').get()?.journal_mode).toBe('wal')
    } finally {
      db.close()
    }
    return { page, data: paths.data }
  }

  try {
    const first = await launch()
    const second = await launch()
    expect(first.data).not.toBe(second.data)
    const page = first.page
    expect(await page.evaluate(() => Object.keys(window.galpi).sort())).toEqual([
      'capture',
      'launcher',
      'notes',
      'popup',
      'projects',
      'settings',
      'shortcuts',
      'status',
    ])
    expect(await page.evaluate(() => Object.keys(window.galpi.settings ?? {}))).toEqual(['save'])
    expect(await page.evaluate(() => Object.keys(window.galpi.capture).sort())).toEqual([
      'cancel',
      'isCapture',
      'onActive',
      'open',
      'save',
    ])
    expect(await page.evaluate(() => Object.keys(window.galpi.shortcuts).sort())).toEqual([
      'read',
      'save',
    ])
    const disabled = {
      mode: 'disabled',
      platform: process.platform,
      active: [],
      conflicts: [],
    }
    const initialShortcuts = await page.evaluate(() => window.galpi.shortcuts.read())
    const modifier = process.platform === 'darwin' ? 'Command' : 'Control'
    expect(initialShortcuts).toEqual({
      kind: 'ok',
      settings: { ...disabled, quickPopup: modifier + '+Shift+K', note: modifier + '+Shift+J' },
    })
    const otherShortcuts = await second.page.evaluate(() => window.galpi.shortcuts.read())
    const savedShortcuts = await page.evaluate(async () => {
      const shortcuts = window.galpi.shortcuts
      await shortcuts.save('note', null)
      return shortcuts.save('quickPopup', 'Control+Alt+P')
    })
    expect(savedShortcuts).toEqual({
      kind: 'ok',
      settings: { ...disabled, quickPopup: 'Control+Alt+P', note: null },
    })
    const rejected = await page.evaluate(async () => {
      const shortcuts = window.galpi.shortcuts
      return [
        await Reflect.apply(shortcuts.save, shortcuts, ['unknown', 'Control+Alt+N']),
        await shortcuts.save('note', 'Control+Alt+P'),
        await shortcuts.save('note', 'Control+Alt+P+N'),
        await Reflect.apply(shortcuts.read, shortcuts, ['extra']),
      ]
    })
    expect(rejected).toEqual([
      { kind: 'error', code: 'INVALID_REQUEST' },
      { kind: 'error', code: 'DUPLICATE' },
      { kind: 'error', code: 'INVALID_REQUEST' },
      { kind: 'error', code: 'INVALID_REQUEST' },
    ])
    expect(await page.evaluate(() => window.galpi.shortcuts.read())).toEqual(savedShortcuts)
    expect(await second.page.evaluate(() => window.galpi.shortcuts.read())).toEqual(otherShortcuts)
    expect(
      await running[0].evaluate(({ globalShortcut }) =>
        globalShortcut.isRegistered('Control+Alt+P'),
      ),
    ).toBe(false)
    expect(await page.evaluate(() => Object.keys(window.galpi.launcher).sort())).toEqual([
      'launchProject',
      'launchSettings',
      'saveTool',
    ])
    expect(await page.evaluate(() => Object.keys(window.galpi.notes).sort())).toEqual([
      'create',
      'list',
      'onChanged',
      'setCompleted',
      'setPinned',
      'update',
    ])
    expect(await page.evaluate(() => window.galpi.notes.list('bad'))).toEqual({
      kind: 'error',
      code: 'INVALID_REQUEST',
    })
    expect(await page.evaluate(() => Object.keys(window.galpi.projects).sort())).toEqual([
      'cancel',
      'confirm',
      'list',
      'onChanged',
      'register',
    ])
    expect(await page.evaluate(() => window.galpi.projects.list())).toEqual({
      kind: 'list',
      projects: [],
    })
    expect(await page.evaluate(() => window.galpi.projects.confirm('invalid'))).toEqual({
      kind: 'error',
      code: 'INVALID_REQUEST',
    })
    expect(
      await page.evaluate(() =>
        ['require', 'process', 'electron', 'api'].filter((key) => key in window),
      ),
    ).toEqual([])
    expect(
      await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content'),
    ).toContain("connect-src 'none'")
    expect(await page.evaluate(() => window.open('about:blank') === null)).toBe(true)
    // Use a live loopback endpoint so an offline machine cannot mask a missing block.
    let requests = 0
    const server = createServer((_request, response) => {
      requests++
      response.end('unexpected')
    })
    server.listen(0, '127.0.0.1')
    try {
      await once(server, 'listening')
      const address = server.address()
      if (!address || typeof address === 'string') throw new Error('Expected a TCP port')
      const target = 'http://127.0.0.1:' + address.port
      const result = await running[0].evaluate(async ({ session }, url) => {
        try {
          await session.defaultSession.fetch(url)
          return 'allowed'
        } catch (error) {
          return String(error)
        }
      }, target)
      expect(result).toContain('ERR_BLOCKED_BY_CLIENT')
      expect(requests).toBe(0)
    } finally {
      server.close()
    }

    const initial = page.url()
    // Observe the navigation outcome in Main before checking the visible document.
    const main = await running[0].browserWindow(page)
    const outcome = await main.evaluate(async (window) => {
      const contents = window.webContents as Electron.WebContents
      const completed = new Promise<string>((resolve) => {
        contents.once('will-frame-navigate', (event) => {
          if (event.defaultPrevented) resolve('blocked')
        })
        contents.on('did-finish-load', () => {
          if (contents.getURL() !== 'about:blank') resolve('restored')
        })
      })
      await contents.executeJavaScript("location.href = 'about:blank'")
      return completed
    })
    expect(['blocked', 'restored']).toContain(outcome)
    await page.getByRole('heading', { name: '갈피' }).waitFor({ timeout: 3000 })
    expect(page.url()).toBe(initial)
    expect(running[0].windows()).toHaveLength(2)
  } finally {
    await Promise.all(running.map((desktop) => desktop.close()))
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
}, 60000)
