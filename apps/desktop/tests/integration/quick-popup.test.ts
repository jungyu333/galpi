import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright'
import { expect, test } from 'vitest'
import type {} from '../../src/renderer/src/shared/api/api'

test('searches, resumes and dismisses a project using the hidden quick popup', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'galpi-popup-')))
  const first = '모아 서점'
  const second = '모아 주문'
  const firstRoot = join(root, first)
  const secondRoot = join(root, second)
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key))),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
    TMPDIR: root,
    TEMP: root,
    TMP: root,
    GALPI_SHOW_TEST_WINDOW: '0',
    GALPI_TEST_EXPECTED_ROOT: firstRoot,
  }
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, env }).toString()
  function seedRepos() {
    for (const [directory, branch, message] of [
      [firstRoot, 'bookstore', '서점 카탈로그 수정'],
      [secondRoot, 'orders', '주문 내역 수정'],
    ]) {
      git('init', '-q', '-b', branch, directory)
      git(
        '-C',
        directory,
        '-c',
        'user.name=Tester',
        '-c',
        'user.email=popup@example.invalid',
        'commit',
        '--allow-empty',
        '-qm',
        message,
      )
    }
  }
  const notesText = {
    old: '기존 미완료 갈피',
    pinned: '고정 미완료 갈피',
    recent: '최신 미완료 갈피',
  }

  try {
    seedRepos()
    const gitBefore = git('-C', firstRoot, 'status', '--porcelain=v2', '--branch')
    const desktop = await electron.launch({
      args: [resolve('out/test/main/index.js')],
      env,
      timeout: 15000,
    })
    try {
      const main = await desktop.firstWindow({ timeout: 10000 })
      main.setDefaultTimeout(10000)
      await main.getByRole('heading', { level: 1, name: '갈피' }).waitFor()
      await expect.poll(() => desktop.windows().length, { timeout: 10000 }).toBe(2)
      const popup = desktop.windows().find((page) => page !== main)!
      popup.setDefaultTimeout(10000)
      await popup.waitForFunction(() => window.galpi?.popup?.isPopup === true)
      expect(await main.evaluate(() => window.galpi.popup.isPopup)).toBe(false)
      const initial = await desktop.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
          .map((window) => {
            if (window.isVisible()) throw new Error('Expected hidden windows')
            window.on('show', () => Reflect.set(window, 'wasShown', true))
            return window.id
          })
          .sort(),
      )
      expect(initial).toHaveLength(2)

      for (const directory of [firstRoot, secondRoot]) {
        await desktop.evaluate(({ dialog }, path) => {
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
        }, directory)
        expect(await main.evaluate(() => window.galpi.projects.register())).toMatchObject({
          kind: 'registered',
        })
      }
      const { project, recentId, pinnedId, oldId } = await main.evaluate(
        async ({ first, notesText }) => {
          const projects = await window.galpi.projects.list()
          if (projects.kind !== 'list') throw new Error('Cannot list projects')
          const project = projects.projects.find((entry) => entry.name === first)
          if (!project) throw new Error('Missing seeded project')
          const projectId = project.id
          const notes = window.galpi.notes
          async function add(content: string) {
            const result = await notes.create(projectId, content)
            if (result.kind !== 'notes') throw new Error('Cannot create note')
            const note = result.notes.find((entry) => entry.content === content)
            if (!note) throw new Error('Missing seeded note')
            return note.id
          }
          const oldId = await add(notesText.old)
          const pinnedId = await add(notesText.pinned)
          await notes.setPinned(project.id, pinnedId, true)
          const recentId = await add(notesText.recent)
          return { project, oldId, pinnedId, recentId }
        },
        { first, notesText },
      )
      expect(project.lastOpenedAt).toBeNull()

      const open = main.getByRole('button', { name: '빠른 팝업' })
      const search = popup.getByRole('combobox', { name: '프로젝트 검색' })
      const searchField = popup.locator('.utility-field').filter({ has: search })
      const close = searchField.getByRole('button', { name: '닫기', exact: true })
      const clear = searchField.getByRole('button', { name: '검색 초기화', exact: true })
      const actions = [
        popup.getByRole('button', { name: '에디터 열기', exact: true }),
        popup.getByRole('button', { name: '터미널 열기', exact: true }),
        popup.getByRole('button', { name: '대시보드 열기', exact: true }),
      ]
      const rows = popup.getByRole('option')
      const selected = popup.getByRole('option', { selected: true })
      const preview = popup.getByRole('region', { name: '선택한 프로젝트' })
      const note = popup.getByRole('region', { name: '이어서 할 일' })
      await popup.evaluate(() => {
        Reflect.set(window, 'popupActive', false)
        window.galpi.popup.onActive((active) => Reflect.set(window, 'popupActive', active))
      })
      const active = (value: boolean) =>
        popup.waitForFunction((expected) => Reflect.get(window, 'popupActive') === expected, value)
      async function openPopup() {
        await open.press('Enter')
        await active(true)
      }

      await expect(main.evaluate(() => window.galpi.popup.dismiss())).rejects.toThrow()
      await expect(popup.evaluate(() => window.galpi.popup.open())).rejects.toThrow()
      await expect(popup.evaluate(() => window.galpi.projects.register())).rejects.toThrow()
      await expect(
        popup.evaluate((id) => window.galpi.notes.create(id, 'Unexpected note'), project.id),
      ).rejects.toThrow()
      await expect(
        popup.evaluate(() => window.galpi.launcher.saveTool('editor', 'pycharm')),
      ).rejects.toThrow()
      await expect(
        main.evaluate(() => Reflect.apply(window.galpi.popup.open, window.galpi.popup, ['extra'])),
      ).rejects.toThrow('Invalid popup arguments')
      await expect(
        main.evaluate((id) => window.galpi.popup.dashboard(id), project.id),
      ).rejects.toThrow()
      await expect(
        popup.evaluate((id) => window.galpi.popup.dashboard(id), project.id),
      ).rejects.toThrow('Invalid dashboard target')

      await openPopup()
      await expect
        .poll(() => search.evaluate((input) => input === document.activeElement))
        .toBe(true)
      await search.fill('모아')
      await expect.poll(() => rows.count()).toBe(2)
      const startingSelection = await selected.innerText()
      await search.press('ArrowDown')
      expect(await selected.innerText()).not.toBe(startingSelection)
      await search.press('ArrowUp')
      expect(await selected.innerText()).toBe(startingSelection)

      await search.fill('서점')
      await expect.poll(() => rows.count()).toBe(1)
      await expect.poll(() => selected.innerText()).toContain(first)
      for (const invalidId of ['not-a-uuid', randomUUID()]) {
        await expect(
          popup.evaluate((id) => window.galpi.popup.dashboard(id), invalidId),
        ).rejects.toThrow('Invalid dashboard target')
      }
      await expect(
        popup.evaluate(
          (id) => Reflect.apply(window.galpi.popup.dashboard, window.galpi.popup, [id, 'unknown']),
          project.id,
        ),
      ).rejects.toThrow('Invalid dashboard target')
      expect(await search.inputValue()).toBe('서점')
      await preview.getByText('bookstore', { exact: true }).waitFor()
      await preview.getByText('서점 카탈로그 수정', { exact: true }).waitFor()
      await preview.getByText('미전송 비교 불가', { exact: true }).waitFor()
      await note.getByText(notesText.pinned, { exact: true }).waitFor()
      expect(await note.getByText(notesText.recent, { exact: true }).count()).toBe(0)
      expect(await close.getAttribute('aria-keyshortcuts')).toBe('Escape')
      const originalViewport = await popup.evaluate(() => ({
        width: window.innerWidth,
        height: window.innerHeight,
      }))
      for (const viewport of [originalViewport, { width: 360, height: 420 }]) {
        await popup.setViewportSize(viewport)
        expect(await popup.evaluate(() => document.documentElement.scrollWidth)).toBe(
          viewport.width,
        )
        expect(await preview.evaluate((pane) => pane.scrollWidth - pane.clientWidth)).toBe(0)
        expect(await searchField.evaluate((field) => field.getBoundingClientRect().height)).toBe(40)
        const controls = [search, selected, close, clear, ...actions]
        for (const control of controls) {
          expect(
            await control.evaluate((element) => {
              const box = element.getBoundingClientRect()
              return element.contains(
                document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2),
              )
            }),
          ).toBe(true)
        }
        for (const action of actions) expect(await action.locator('svg').isVisible()).toBe(true)
        expect(await search.evaluate((input) => input === document.activeElement)).toBe(true)
      }
      await popup.setViewportSize(originalViewport)
      async function complete(id: string) {
        const result = await main.evaluate(
          ({ projectId, noteId }) => window.galpi.notes.setCompleted(projectId, noteId, true),
          { projectId: project.id, noteId: id },
        )
        expect(result.kind).toBe('notes')
      }
      await complete(pinnedId)
      await note.getByText(notesText.recent, { exact: true }).waitFor()
      await complete(recentId)
      await note.getByText(notesText.old, { exact: true }).waitFor()
      await complete(oldId)
      await note.waitFor({ state: 'hidden' })

      // A composition-confirming Enter must not attempt an unconfigured editor launch.
      await search.dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })
      expect(await popup.getByRole('alert').count()).toBe(0)
      await search.press('Enter')
      await popup.getByRole('alert').waitFor()
      expect(await search.inputValue()).toBe('서점')
      const lastOpened = async () =>
        main.evaluate(async (id) => {
          const result = await window.galpi.projects.list()
          if (result.kind !== 'list') throw new Error('Cannot list projects')
          return result.projects.find((entry) => entry.id === id)?.lastOpenedAt
        }, project.id)
      expect(await lastOpened()).toBeNull()

      await search.press('Escape')
      await active(false)
      await openPopup()
      await expect.poll(() => search.inputValue()).toBe('')
      expect(await popup.getByRole('alert').count()).toBe(0)
      await search.fill('서점')
      await close.click()
      await active(false)
      await openPopup()
      await expect.poll(() => search.inputValue()).toBe('')

      await search.fill('주문')
      await search.press('Alt+Enter')
      await active(false)
      await main.getByRole('heading', { level: 2, name: second }).waitFor()
      expect(await lastOpened()).toBeNull()

      expect(
        await main.evaluate(() => window.galpi.settings?.save({ editor: 'vscode' })),
      ).toMatchObject({ kind: 'ok' })
      await openPopup()
      await actions[0].focus()
      await popup.getByRole('tooltip', { name: 'VS Code' }).waitFor()
      expect(
        await main.evaluate(() =>
          window.galpi.settings?.save({ editor: 'pycharm', terminal: 'terminal' }),
        ),
      ).toMatchObject({ kind: 'ok' })
      await popup.getByRole('tooltip', { name: 'PyCharm' }).waitFor()
      await search.press('Escape')
      await active(false)
      for (const shortcut of ['Enter', 'Shift+Enter']) {
        const before = await lastOpened()
        await openPopup()
        await search.fill('서점')
        await expect.poll(() => selected.innerText()).toContain(first)
        await search.press(shortcut)
        await active(false)
        await expect.poll(lastOpened).toEqual(expect.any(Number))
        if (before != null) await expect.poll(lastOpened).toBeGreaterThan(before)
      }

      expect(git('-C', firstRoot, 'status', '--porcelain=v2', '--branch')).toBe(gitBefore)
      expect(
        await desktop.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()
            .map((window) => {
              if (window.isVisible() || Reflect.get(window, 'wasShown')) {
                throw new Error('A test window became visible')
              }
              return window.id
            })
            .sort(),
        ),
      ).toEqual(initial)
    } finally {
      await desktop.close()
    }
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
}, 60000)
