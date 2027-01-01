import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { _electron as electron } from 'playwright'
import { expect, test } from 'vitest'

test('registers, searches and refreshes worktrees through the hidden desktop UI', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'galpi projects-')))
  const first = '모아 서점 & 작업'
  const second = '모아 주문 관리'
  const repo = join(root, first)
  const other = join(root, second)
  const child = join(repo, 'src')
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)))
  const git = (dir: string, args: string[], date?: string) =>
    execFileSync('git', args, {
      cwd: dir,
      env: {
        ...env,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: join(root, 'config'),
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_DATE: date,
      },
    })
  const commit = (dir: string, title: string, date: string) =>
    git(
      dir,
      [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.invalid',
        'commit',
        '--allow-empty',
        '-qm',
        title,
      ],
      date,
    )
  try {
    git(root, ['init', '-q', '-b', 'main', repo])
    git(root, ['init', '-q', '-b', 'feature/' + 'long-branch-'.repeat(10) + 'end', other])
    await mkdir(child)
    commit(repo, '서점 첫 커밋', '2026-01-01T12:00:00Z')
    commit(other, '주문 첫 커밋', '2026-01-02T12:00:00Z')
    const desktop = await electron.launch({
      args: [resolve('out/test/main/index.js')],
      env: { ...env, TMPDIR: root, TEMP: root, TMP: root, GALPI_SHOW_TEST_WINDOW: '0' },
      timeout: 15000,
    })
    try {
      const page = await desktop.firstWindow({ timeout: 10000 })
      page.setDefaultTimeout(10000)
      await desktop.evaluate(({ BrowserWindow }) => {
        for (const window of BrowserWindow.getAllWindows()) {
          if (window.isVisible()) throw Error('Expected a hidden window at startup')
          window.once('show', () => Reflect.set(window, 'wasShown', true))
        }
      })
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const add = button('프로젝트 추가')
      const rows = page.getByRole('option')
      const heading = (name: string) => page.getByRole('heading', { level: 2, name, exact: true })
      const search = page.getByRole('searchbox', { name: '프로젝트 검색' })
      const dialog = page.getByRole('dialog')
      const choose = async (path: string) => {
        await desktop.evaluate(({ dialog }, path) => {
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
        }, path)
        await add.click()
      }

      await choose(child)
      await dialog.waitFor()
      expect(await dialog.innerText()).toContain(repo)
      await button('취소').click()
      await dialog.waitFor({ state: 'hidden' })
      expect(await rows.count()).toBe(0)
      await expect.poll(() => add.evaluate((el) => el === document.activeElement)).toBe(true)

      await choose(child)
      await button('등록').click()
      await heading(first).waitFor()
      await page.getByText('서점 첫 커밋', { exact: true }).waitFor()
      await choose(other)
      await heading(second).waitFor()
      await page.getByText('주문 첫 커밋', { exact: true }).waitFor()
      await expect
        .poll(() => rows.allTextContents())
        .toEqual([expect.stringContaining(second), expect.stringContaining(first)])

      await choose(repo)
      await heading(first).waitFor()
      await page
        .getByText(/이미 등록/)
        .first()
        .waitFor()
      expect(await rows.count()).toBe(2)
      await search.fill('서점')
      await expect.poll(() => rows.allTextContents()).toEqual([expect.stringContaining(first)])
      await search.fill('없음')
      await page.getByText('검색 결과가 없습니다').waitFor()
      expect(await rows.count()).toBe(0)
      await button('검색 초기화').click()
      await expect.poll(() => rows.count()).toBe(2)
      await rows.filter({ hasText: second }).click()
      await heading(second).waitFor()
      await search.fill('모아')
      await search.press('ArrowDown')
      await search.press('Enter')
      await heading(first).waitFor()
      expect(await search.inputValue()).toBe('모아')
      await rows.filter({ hasText: second }).click()
      await heading(second).waitFor()

      commit(other, '수동 갱신 후 커밋', '2026-01-03T12:00:00Z')
      await button('새로고침').focus()
      await button('새로고침').press('Enter')
      await page.getByText('수동 갱신 후 커밋', { exact: true }).waitFor()
      expect(await button('새로고침').evaluate((el) => el === document.activeElement)).toBe(true)
      // A history response can arrive before the concurrent status process releases its cwd.
      await page.waitForFunction(async (name) => {
        const result = await window.galpi.projects.list()
        if (result.kind !== 'list') return false
        const project = result.projects.find((row) => row.name === name)
        if (!project) return false
        const state = await window.galpi.status.get(project.id)
        return (
          state.kind === 'snapshot' &&
          !state.snapshot.refreshing &&
          !state.snapshot.history?.refreshing &&
          state.snapshot.status?.lastCommit?.title === '수동 갱신 후 커밋'
        )
      }, second)
      const moved = join(root, 'moved')
      // Windows can retain a Git process's working-directory handle briefly after completion.
      for (let attempt = 0; ; attempt++) {
        try {
          await rename(other, moved)
          break
        } catch (error) {
          if (
            process.platform !== 'win32' ||
            (error as NodeJS.ErrnoException).code !== 'EBUSY' ||
            attempt === 8
          )
            throw error
          await delay(100)
        }
      }
      await button('새로고침').click()
      await page
        .getByText(/폴더 없음/)
        .first()
        .waitFor()
      await heading(second).waitFor()
      await rename(moved, other)
      await button('새로고침').click()
      await page
        .getByText(/폴더 없음/)
        .first()
        .waitFor({ state: 'hidden' })

      await page.reload()
      await expect.poll(() => rows.count()).toBe(2)
      await rows.filter({ hasText: second }).click()
      await heading(second).waitFor()
      for (const colorScheme of ['dark', 'light'] as const) {
        await page.emulateMedia({ colorScheme })
        for (const width of [960, 770, 620, 554, 360]) {
          await page.setViewportSize({ width, height: 640 })
          await expect
            .poll(() =>
              page.evaluate(() => ({
                width: window.innerWidth,
                overflow: document.documentElement.scrollWidth > window.innerWidth,
              })),
            )
            .toEqual({ width, overflow: false })
          await heading(second).waitFor()
        }
        await button('목록으로').click()
        await search.waitFor()
        await rows.filter({ hasText: second }).click()
        await heading(second).waitFor()
      }
      expect(
        await desktop.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().some(
            (window) => window.isVisible() || Reflect.get(window, 'wasShown') === true,
          ),
        ),
      ).toBe(false)
    } finally {
      await desktop.close()
    }
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
}, 60000)
