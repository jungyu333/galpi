import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { _electron as electron, type ElectronApplication } from 'playwright'
import { expect, test } from 'vitest'
import type {} from '../../src/renderer/src/shared/api/api'

test('captures a note in the intended project and preserves it across a hidden restart', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'galpi-capture-')))
  const first = '모아 서점'
  const second = '모아 주문 내역과 결제 결과를 검토하는 테스트 프로젝트'
  const firstRoot = join(root, first)
  const secondRoot = join(root, second)
  const entry = resolve('out/test/main/index.js')
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key))),
    TMPDIR: root,
    TEMP: root,
    TMP: root,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
    GALPI_SHOW_TEST_WINDOW: '0',
    GALPI_TEST_EXPECTED_ROOT: secondRoot,
  }
  const launch = (file: string) => electron.launch({ args: [file], env, timeout: 15000 })
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, env, encoding: 'utf8' })
  const draft = '새로 확인한 주문 처리 흐름'
  const saved = '배송 오류 로그 확인'
  const concurrent = '중복 요청에서도 한 건만 저장'

  async function verifyHidden(desktop: ElectronApplication) {
    expect(
      await desktop.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().every(
          (window) => !window.isVisible() && !Reflect.get(window, 'wasShown'),
        ),
      ),
    ).toBe(true)
  }

  try {
    for (const directory of [firstRoot, secondRoot]) {
      git('init', '-q', '-b', 'main', directory)
      git(
        '-C',
        directory,
        '-c',
        'user.name=Tester',
        '-c',
        'user.email=capture@example.invalid',
        'commit',
        '--allow-empty',
        '-qm',
        'Initial state',
      )
    }
    const beforeGit = [firstRoot, secondRoot].map((path) =>
      git('-C', path, 'status', '--porcelain=v2', '--branch'),
    )
    const desktop = await launch(entry)
    let databaseDirectory: string
    let firstId: string
    let secondId: string
    try {
      const main = await desktop.firstWindow({ timeout: 10000 })
      main.setDefaultTimeout(10000)
      await main.getByRole('heading', { level: 1, name: '갈피' }).waitFor()
      await expect.poll(() => desktop.windows().length, { timeout: 10000 }).toBe(2)
      const popup = desktop.windows().find((page) => page !== main)!
      await popup.waitForFunction(() => window.galpi.popup.isPopup)
      expect(await main.evaluate(() => window.galpi.capture.isCapture)).toBe(false)
      await desktop.evaluate(({ app, BrowserWindow }) => {
        const observe = (window: Electron.BrowserWindow) => {
          if (window.isVisible()) throw Error('A test window is visible')
          window.on('show', () => Reflect.set(window, 'wasShown', true))
        }
        BrowserWindow.getAllWindows().forEach(observe)
        app.on('browser-window-created', (_, window) => observe(window))
      })
      const data = await desktop.evaluate(({ app }) => app.getPath('userData'))
      databaseDirectory = join(data, 'database')
      expect(await realpath(join(data, '..'))).toBe(root)
      const noteChanges = (page: typeof main) =>
        page.evaluate(() => {
          const changes: string[] = []
          Reflect.set(window, 'captureNoteChanges', changes)
          window.galpi.notes.onChanged((id) => changes.push(id))
        })
      await Promise.all([noteChanges(main), noteChanges(popup)])

      const open = main.getByRole('button', { name: '빠른 갈피 꽂기' })
      const captureWindow = desktop.waitForEvent('window', { timeout: 10000 })
      await open.press('Enter')
      const capture = await captureWindow
      capture.setDefaultTimeout(10000)
      expect(await capture.evaluate(() => window.galpi.capture.isCapture)).toBe(true)
      await capture.getByRole('heading', { name: '갈피 꽂기' }).waitFor()
      await capture.evaluate(() => {
        window.galpi.capture.onActive((active) => Reflect.set(window, 'captureActive', active))
      })
      const active = (value: boolean) =>
        capture.waitForFunction(
          (expected) => Reflect.get(window, 'captureActive') === expected,
          value,
        )
      const input = capture.getByRole('textbox', { name: '갈피 내용' })
      const target = capture.getByRole('combobox', { name: '저장 대상 프로젝트' })
      const save = capture.getByRole('button', { name: '저장', exact: true })
      async function openCapture() {
        await open.press('Enter')
        await active(true)
      }
      async function register(path: string) {
        await desktop.evaluate(({ dialog }, directory) => {
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] })
        }, path)
        const result = await main.evaluate(() => window.galpi.projects.register())
        expect(result).toMatchObject({ kind: 'registered' })
        if (result.kind !== 'registered') throw Error('Missing test worktree')
        return result.project.id
      }
      const notes = (id: string) => main.evaluate((id) => window.galpi.notes.list(id), id)
      const noNotes = { kind: 'notes', notes: [] }

      await capture.getByText(/등록된 프로젝트가 없습니다/).waitFor()
      expect(await save.isDisabled()).toBe(true)
      await expect(main.evaluate(() => window.galpi.capture.cancel())).rejects.toThrow()
      await expect(popup.evaluate(() => window.galpi.capture.open())).rejects.toThrow()
      await expect(capture.evaluate(() => window.galpi.capture.open())).rejects.toThrow()
      await expect(capture.evaluate(() => window.galpi.projects.register())).rejects.toThrow()
      await capture.getByRole('button', { name: '취소', exact: true }).press('Enter')
      await active(false)

      firstId = await register(firstRoot)
      await openCapture()
      await expect.poll(() => target.inputValue(), { timeout: 10000 }).toBe(firstId)
      await expect(capture.evaluate((id) => window.galpi.notes.list(id), firstId)).rejects.toThrow()
      await expect(
        main.evaluate((id) => window.galpi.capture.save(id, 'Wrong window'), firstId),
      ).rejects.toThrow()
      await input.fill(draft)
      for (const key of ['Enter', 'Escape']) {
        await input.dispatchEvent('keydown', {
          key,
          isComposing: true,
          bubbles: true,
          cancelable: true,
        })
      }
      expect(await notes(firstId)).toEqual(noNotes)
      expect(await input.inputValue()).toBe(draft)
      await input.press('Escape')
      await active(false)
      await openCapture()
      await expect.poll(() => input.inputValue(), { timeout: 10000 }).toBe('')
      await input.press('Escape')
      await active(false)

      secondId = await register(secondRoot)
      await openCapture()
      await target.locator('option').filter({ hasText: second }).waitFor({ state: 'attached' })
      expect(await target.inputValue()).toBe('')
      await input.fill(draft)
      expect(await save.isDisabled()).toBe(true)
      await input.press('Enter')
      expect(await notes(firstId)).toEqual(noNotes)
      expect(await notes(secondId)).toEqual(noNotes)
      await target.selectOption(firstId)
      const native = await desktop.browserWindow(capture)
      await native.evaluate((window) => window.emit('blur'))
      await active(false)
      await openCapture()
      expect(await input.inputValue()).toBe(draft)
      expect(await target.inputValue()).toBe(firstId)
      await native.evaluate((window) => window.close())
      await active(false)
      await openCapture()
      expect(await input.inputValue()).toBe(draft)
      await input.press('Escape')
      await active(false)

      const launchResult = await main.evaluate(async (id) => {
        await window.galpi.launcher.saveTool('editor', 'pycharm')
        return window.galpi.launcher.launchProject(id, 'editor')
      }, secondId)
      expect(launchResult.ok).toBe(true)
      expect(
        await desktop.evaluate(
          ({ globalShortcut }, accelerator) => globalShortcut.isRegistered(accelerator),
          process.platform === 'darwin' ? 'Command+Shift+J' : 'Control+Shift+J',
        ),
      ).toBe(false)
      await openCapture()
      await expect.poll(() => target.inputValue(), { timeout: 10000 }).toBe(secondId)
      expect(await input.inputValue()).toBe('')
      const originalViewport = await capture.evaluate(() => ({
        width: window.innerWidth,
        height: window.innerHeight,
      }))
      const cancel = capture.getByRole('button', { name: '취소', exact: true })
      const path = capture.getByText(secondRoot, { exact: true })
      await path.waitFor()
      expect(await target.getAttribute('aria-describedby')).toBe(await path.getAttribute('id'))
      for (const viewport of [originalViewport, { width: 360, height: 300 }]) {
        await capture.setViewportSize(viewport)
        expect(await capture.evaluate(() => document.documentElement.scrollWidth)).toBe(
          viewport.width,
        )
        expect(
          await capture
            .locator('.capture-fields')
            .evaluate((pane) => pane.scrollWidth - pane.clientWidth),
        ).toBe(0)
        await expect
          .poll(() => input.evaluate((element) => element === document.activeElement))
          .toBe(true)
        expect(await target.evaluate((element) => element instanceof HTMLSelectElement)).toBe(true)
        for (const [control, height] of [
          [target, 40],
          [input, 44],
        ] as const) {
          const geometry = await control.evaluate((element) => {
            if (!(element instanceof HTMLSelectElement || element instanceof HTMLInputElement))
              throw new Error('Expected a native form control')
            const label = element.labels?.[0]
            if (!label) throw new Error('Expected an associated label')
            const fieldBox = element.getBoundingClientRect()
            const labelBox = label.getBoundingClientRect()
            return {
              height: fieldBox.height,
              verticalGap: fieldBox.top - labelBox.bottom,
              leftOffset: fieldBox.left - labelBox.left,
            }
          })
          expect(geometry.height).toBe(height)
          expect(geometry.verticalGap).toBeGreaterThanOrEqual(0)
          expect(geometry.leftOffset).toBeCloseTo(0, 0)
        }
        for (const control of [target, path, input, save, cancel]) {
          expect(
            await control.evaluate((element) => {
              const box = element.getBoundingClientRect()
              return element.contains(
                document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2),
              )
            }),
          ).toBe(true)
        }
      }
      await capture.setViewportSize(originalViewport)
      for (const invalid of [
        { id: randomUUID(), text: 'Unknown project' },
        { id: secondId, text: '  ' },
        { id: secondId, text: 'Second\nline' },
      ]) {
        expect(
          await capture.evaluate(({ id, text }) => window.galpi.capture.save(id, text), invalid),
        ).toEqual({ kind: 'error', code: 'INVALID_REQUEST' })
      }
      expect(
        await capture.evaluate(
          (id) =>
            Reflect.apply(window.galpi.capture.save, window.galpi.capture, [
              id,
              'Unexpected',
              true,
            ]),
          secondId,
        ),
      ).toEqual({ kind: 'error', code: 'INVALID_REQUEST' })

      // Exercise failure with an isolated storage constraint and verify retrying the same draft.
      function alterFixture(sql: string) {
        const db = new DatabaseSync(join(databaseDirectory, 'galpi.sqlite'))
        try {
          db.exec(sql)
        } finally {
          db.close()
        }
      }
      alterFixture(
        "CREATE TRIGGER block_capture BEFORE INSERT ON Note BEGIN SELECT RAISE(ABORT, 'test fixture'); END",
      )
      try {
        await input.fill(saved)
        await input.press('Enter')
        await capture.getByRole('alert').waitFor()
        expect(await input.inputValue()).toBe(saved)
        expect(await target.inputValue()).toBe(secondId)
        expect(await notes(secondId)).toEqual(noNotes)
      } finally {
        alterFixture('DROP TRIGGER block_capture')
      }
      await input.press('Enter')
      await active(false)
      expect(await notes(secondId)).toMatchObject({
        kind: 'notes',
        notes: [{ projectId: secondId, content: saved }],
      })
      expect(await notes(firstId)).toEqual(noNotes)
      for (const page of [main, popup]) {
        await expect
          .poll(() => page.evaluate(() => Reflect.get(window, 'captureNoteChanges')), {
            timeout: 10000,
          })
          .toEqual([secondId])
      }

      await openCapture()
      await expect.poll(() => input.inputValue(), { timeout: 10000 }).toBe('')
      await target.selectOption(firstId)
      const results = await capture.evaluate(
        async ({ id, content }) => {
          return Promise.all(
            [1, 2].map(async () => {
              try {
                return await window.galpi.capture.save(id, content)
              } catch {
                return { kind: 'rejected' }
              }
            }),
          )
        },
        { id: firstId, content: concurrent },
      )
      expect(results.filter(({ kind }) => kind === 'saved')).toHaveLength(1)
      await active(false)
      expect(await notes(firstId)).toMatchObject({
        kind: 'notes',
        notes: [{ projectId: firstId, content: concurrent }],
      })
      await verifyHidden(desktop)
      expect(desktop.windows()).toHaveLength(3)
    } finally {
      await desktop.close()
    }

    // A test restart allocates fresh storage. Seed only that verified directory before app startup.
    const restart = join(root, 'restart.cjs')
    await writeFile(
      restart,
      `
const { app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
app.once('ready', () => {
  const data = app.getPath('userData')
  if (fs.realpathSync(path.dirname(data)) !== fs.realpathSync(__dirname) || !path.basename(data).startsWith('galpi-test-')) {
    throw Error('Unexpected test path')
  }
  fs.cpSync(${JSON.stringify(databaseDirectory)}, path.join(data, 'database'), {
    recursive: true, force: false, errorOnExist: true
  })
})
require(${JSON.stringify(entry)})
`,
    )
    const restarted = await launch(restart)
    try {
      const main = await restarted.firstWindow({ timeout: 10000 })
      await main.getByRole('heading', { level: 1, name: '갈피' }).waitFor({ timeout: 10000 })
      for (const [id, content] of [
        [firstId, concurrent],
        [secondId, saved],
      ]) {
        expect(await main.evaluate((id) => window.galpi.notes.list(id), id)).toMatchObject({
          kind: 'notes',
          notes: [{ projectId: id, content }],
        })
      }
      await expect.poll(() => restarted.windows().length, { timeout: 10000 }).toBe(2)
      await verifyHidden(restarted)
    } finally {
      await restarted.close()
    }
    expect(
      [firstRoot, secondRoot].map((path) =>
        git('-C', path, 'status', '--porcelain=v2', '--branch'),
      ),
    ).toEqual(beforeGit)
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
}, 60000)
