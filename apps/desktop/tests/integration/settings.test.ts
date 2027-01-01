import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { expect, test } from 'vitest'
import type {} from '../../src/renderer/src/shared/api/api'

async function getMain(desktop: ElectronApplication) {
  const page = await desktop.firstWindow({ timeout: 10000 })
  await page.getByRole('heading', { level: 1, name: '갈피' }).waitFor({ timeout: 10000 })
  return page
}

async function readSettings(page: Page) {
  return page.evaluate(async () => {
    const shortcuts = await window.galpi.shortcuts.read()
    if (shortcuts.kind !== 'ok') throw new Error('Cannot read shortcut settings')
    const { editor, terminal } = await window.galpi.launcher.launchSettings(false)
    return { editor, terminal, shortcuts: shortcuts.settings }
  })
}

async function observeHidden(desktop: ElectronApplication) {
  await desktop.evaluate(({ app, BrowserWindow }) => {
    const observe = (window: Electron.BrowserWindow) => {
      if (window.isVisible()) throw new Error('Expected a hidden window')
      window.on('show', () => Reflect.set(window, 'wasShown', true))
    }
    BrowserWindow.getAllWindows().forEach(observe)
    app.on('browser-window-created', (_, window) => observe(window))
  })
}

async function verifyHidden(desktop: ElectronApplication) {
  expect(
    await desktop.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().every(
        (window) => !window.isVisible() && !Reflect.get(window, 'wasShown'),
      ),
    ),
  ).toBe(true)
}

test('saves settings together, rejects conflicts without partial writes and retains changes after restart', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'galpi-settings-')))
  const entry = resolve('out/test/main/index.js')
  const env = {
    ...process.env,
    TMP: root,
    TEMP: root,
    TMPDIR: root,
    GALPI_SHOW_TEST_WINDOW: '0',
  }
  const launch = (script: string) => electron.launch({ args: [script], env, timeout: 15000 })
  try {
    const desktop = await launch(entry)
    let data: string
    try {
      await observeHidden(desktop)
      const main = await getMain(desktop)
      data = await realpath(await desktop.evaluate(({ app }) => app.getPath('userData')))
      expect(dirname(data)).toBe(root)
      const before = await readSettings(main)
      const save = (patch: Record<string, unknown>) =>
        main.evaluate((patch) => {
          if (!window.galpi.settings) throw new Error('Missing main window settings API')
          return Reflect.apply(window.galpi.settings.save, null, [patch])
        }, patch)

      const first = { editor: 'pycharm', terminal: 'terminal', quickPopup: 'Control+Alt+L' }
      expect(await save(first)).toMatchObject({
        kind: 'ok',
        cleanupPending: false,
        shortcuts: { ...before.shortcuts, quickPopup: first.quickPopup },
      })
      const original = await readSettings(main)
      expect(original).toEqual({
        editor: first.editor,
        terminal: first.terminal,
        shortcuts: { ...before.shortcuts, quickPopup: first.quickPopup },
      })

      for (const [patch, error] of [
        [{ editor: 'vscode', note: first.quickPopup }, { code: 'DUPLICATE' }],
        [
          { editor: 'vscode', terminal: 'powershell', note: 'Control+Alt+M' },
          { code: 'TOOL_UNAVAILABLE', field: 'terminal' },
        ],
        [{ editor: 'terminal', note: 'Control+Alt+M' }, { code: 'INVALID_REQUEST' }],
        [{ editor: 'vscode', note: 'Control+L' }, { code: 'INVALID_REQUEST' }],
        [{ editor: 'vscode', unexpected: true }, { code: 'INVALID_REQUEST' }],
      ] as const) {
        expect(await save(patch)).toMatchObject({ kind: 'error', ...error })
        expect(await readSettings(main)).toEqual(original)
      }

      const swapped = { quickPopup: original.shortcuts.note, note: original.shortcuts.quickPopup }
      expect(await save({ editor: 'vscode', ...swapped })).toMatchObject({
        kind: 'ok',
        cleanupPending: false,
        shortcuts: { ...original.shortcuts, ...swapped },
      })
      expect(await readSettings(main)).toEqual({
        editor: 'vscode',
        terminal: original.terminal,
        shortcuts: { ...original.shortcuts, ...swapped },
      })
      expect(await save({ quickPopup: null })).toMatchObject({
        kind: 'ok',
        shortcuts: { quickPopup: null, note: swapped.note },
      })
      await expect.poll(() => desktop.windows().length, { timeout: 10000 }).toBe(2)
      const popup = desktop.windows().find((page) => page !== main)!
      await popup.waitForFunction(() => window.galpi?.popup.isPopup === true, null, {
        timeout: 10000,
      })
      expect(await popup.evaluate(() => 'settings' in window.galpi)).toBe(false)

      const [capture] = await Promise.all([
        desktop.waitForEvent('window', { timeout: 10000 }),
        main.evaluate(() => window.galpi.capture.open()),
      ])
      await capture.waitForFunction(() => window.galpi?.capture.isCapture === true, null, {
        timeout: 10000,
      })
      expect(await capture.evaluate(() => 'settings' in window.galpi)).toBe(false)
      await verifyHidden(desktop)
    } finally {
      await desktop.close()
    }

    // Test builds create a new profile on each launch. Reopen a copy of the isolated database.
    const restart = join(root, 'restart.cjs')
    await writeFile(
      restart,
      [
        "const { app } = require('electron')",
        "const fs = require('node:fs')",
        "const path = require('node:path')",
        "app.once('ready', () => {",
        "  const data = app.getPath('userData')",
        "  if (fs.realpathSync(path.dirname(data)) !== fs.realpathSync(__dirname) || !path.basename(data).startsWith('galpi-test-')) {",
        "    throw Error('Unexpected test path')",
        '  }',
        '  fs.cpSync(' +
          JSON.stringify(join(data, 'database')) +
          ", path.join(data, 'database'), {",
        '    recursive: true, force: false, errorOnExist: true',
        '  })',
        '})',
        'require(' + JSON.stringify(entry) + ')',
      ].join('\n'),
    )
    const restarted = await launch(restart)
    try {
      await observeHidden(restarted)
      expect(await readSettings(await getMain(restarted))).toMatchObject({
        editor: 'vscode',
        terminal: 'terminal',
        shortcuts: { quickPopup: null, note: 'Control+Alt+L' },
      })
      await verifyHidden(restarted)
    } finally {
      await restarted.close()
    }
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
}, 60000)
