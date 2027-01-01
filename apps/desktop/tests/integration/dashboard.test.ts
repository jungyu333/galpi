import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cp, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, type ElectronApplication } from 'playwright'
import { expect, test } from 'vitest'
import type {} from '../../src/renderer/src/shared/api/api'

test('keeps notes with their worktree across a branch change and hidden Electron restart', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'galpi-m2-')))
  const main = resolve('out/test/main/index.js')
  const original = join(root, '서점')
  const linked = join(root, '주문 # & ;')
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)))
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: root,
      env: { ...env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'config') },
    })
  async function launch(entry: string) {
    return electron.launch({
      args: [entry],
      env: {
        ...env,
        TMPDIR: root,
        TEMP: root,
        TMP: root,
        GALPI_SHOW_TEST_WINDOW: '0',
        GALPI_TEST_EXPECTED_ROOT: linked,
      },
      timeout: 15000,
    })
  }
  async function dashboard(desktop: ElectronApplication) {
    const page = await desktop.firstWindow({ timeout: 10000 })
    page.setDefaultTimeout(10000)
    await desktop.evaluate(({ BrowserWindow }) => {
      for (const window of BrowserWindow.getAllWindows()) {
        if (window.isVisible()) throw Error('Visible window')
        window.once('show', () => Reflect.set(window, 'wasShown', true))
      }
    })
    await page.getByRole('heading', { name: '갈피', level: 1 }).waitFor()
    return page
  }
  async function hidden(desktop: ElectronApplication) {
    expect(
      await desktop.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().some(
          (window) => window.isVisible() || Reflect.get(window, 'wasShown') === true,
        ),
      ),
    ).toBe(false)
  }
  try {
    git('init', '-q', '-b', 'main', original)
    for (const title of ['첫 번째', '두 번째'])
      git(
        '-C',
        original,
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.invalid',
        'commit',
        '--allow-empty',
        '-qm',
        title,
      )
    git('-C', original, 'worktree', 'add', '-q', '--detach', linked)
    const first = await launch(main)
    let data: string
    try {
      const page = await dashboard(first)
      const choose = async (path: string) => {
        await first.evaluate(({ dialog }, path) => {
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
        }, path)
        await page.getByRole('button', { name: '프로젝트 추가' }).click()
        await page
          .getByRole('heading', { level: 2, name: path === original ? '서점' : '주문 # & ;' })
          .waitFor()
      }
      const input = page.getByRole('textbox', { name: '갈피 내용' })
      const add = async (text: string) => {
        await page.getByRole('button', { name: '갈피 꽂기', exact: true }).click()
        await input.fill(text)
        await input.press('Enter')
        await page.getByText(text, { exact: true }).waitFor()
      }
      await choose(original)
      await page.getByText('첫 번째', { exact: true }).waitFor()
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      const fontPolicy = await page.evaluate(() => {
        const protocols = Array.from(document.styleSheets).flatMap((sheet) =>
          Array.from(sheet.cssRules).flatMap((rule) => {
            if (!(rule instanceof CSSFontFaceRule)) return []
            const src = rule.style.getPropertyValue('src')
            return Array.from(
              src.matchAll(/url\("([^"]+)"\)/g),
              (match) => new URL(match[1], sheet.href ?? document.baseURI).protocol,
            )
          }),
        )
        const policy = document
          .querySelector('meta[http-equiv="Content-Security-Policy"]')
          ?.getAttribute('content')
        return {
          protocols: [...new Set(protocols)],
          directives: policy?.split(';').map((d) => d.trim()),
        }
      })
      expect(fontPolicy.protocols).toEqual(['file:'])
      expect(fontPolicy.directives).toContain("font-src 'self'")
      const cdp = await page.context().newCDPSession(page)
      try {
        await cdp.send('DOM.enable')
        await cdp.send('CSS.enable')
        const { root: documentNode } = await cdp.send('DOM.getDocument')
        for (const selector of ['.detail-title h2', '.detail .path']) {
          const { nodeId } = await cdp.send('DOM.querySelector', {
            nodeId: documentNode.nodeId,
            selector,
          })
          const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId })
          expect(
            fonts.filter((font) => font.glyphCount > 0),
            selector,
          ).toContainEqual(
            expect.objectContaining({
              familyName: expect.stringMatching(/^Pretendard\b/),
              isCustomFont: true,
            }),
          )
        }
      } finally {
        await cdp.detach()
      }
      await add('주문 확인')
      await page.getByRole('button', { name: /고정/ }).click()
      await page.getByRole('button', { name: /고정 해제/ }).waitFor()
      await page.getByRole('button', { name: /수정/ }).click()
      await input.fill('주문 검증')
      await input.press('Enter')
      await page.getByText('주문 검증', { exact: true }).waitFor()
      await choose(linked)
      await add('결제 테스트')
      expect(await page.getByText('주문 검증', { exact: true }).count()).toBe(0)
      const result = await page.evaluate(async () => {
        const list = await window.galpi.projects.list()
        if (list.kind !== 'list') throw Error('Missing projects')
        const a = list.projects.find((p) => p.name === '서점')!
        const b = list.projects.find((p) => p.name === '주문 # & ;')!
        const notes = await window.galpi.notes.list(a.id)
        if (notes.kind !== 'notes') throw Error('Missing notes')
        return window.galpi.notes.update(b.id, notes.notes[0].id, 'wrong worktree')
      })
      expect(result.kind).toBe('error')
      const editor = page.getByRole('button', { name: '에디터 열기' })
      const terminal = page.getByRole('button', { name: '터미널 열기' })
      await page.getByText('미설정', { exact: true }).first().waitFor()
      await editor.click()
      await page.getByRole('button', { name: '도구 설정으로 이동' }).click()
      const settings = page.getByRole('dialog', { name: '환경 설정' })
      await settings.getByRole('combobox', { name: '기본 에디터' }).selectOption('pycharm')
      await settings.getByRole('combobox', { name: '기본 터미널' }).selectOption('terminal')
      const originalViewport = await page.evaluate(() => ({
        width: window.innerWidth,
        height: window.innerHeight,
      }))
      await page.setViewportSize({ width: 360, height: 360 })
      const closeSettings = settings.getByRole('button', { name: '닫기' })
      await settings.getByRole('region', { name: '실행 도구' }).waitFor()
      const shortcuts = settings.getByRole('region', { name: '전역 단축키' })
      const modifier = shortcuts.getByRole('combobox', { name: '빠른 팝업 단축키 보조 키' })
      const shortcutKey = shortcuts.getByRole('combobox', {
        name: '빠른 팝업 단축키 문자 또는 숫자',
      })
      const save = settings.getByRole('button', { name: '변경사항 저장' })
      const savePosition = await save.boundingBox()
      expect(savePosition).not.toBeNull()
      await modifier.waitFor()
      const body = settings.locator('.settings-body')
      expect(await body.evaluate((panel) => panel.scrollWidth - panel.clientWidth)).toBe(0)
      const savedModifier = await modifier.inputValue()
      const conflictingModifier = await shortcuts
        .getByRole('combobox', { name: '갈피 꽂기 단축키 보조 키' })
        .inputValue()
      const conflictingKey = await shortcuts
        .getByRole('combobox', { name: '갈피 꽂기 단축키 문자 또는 숫자' })
        .inputValue()
      await modifier.selectOption(conflictingModifier)
      await shortcutKey.selectOption(conflictingKey)
      expect(await save.isDisabled()).toBe(true)
      const conflict = shortcuts.getByRole('alert').filter({ hasText: /다른 동작에 지정한 단축키/ })
      await conflict.waitFor()
      expect(
        await conflict.evaluate((element) => {
          const panel = element.closest('.settings-body')!.getBoundingClientRect()
          const box = element.getBoundingClientRect()
          return box.top >= panel.top && box.bottom <= panel.bottom
        }),
      ).toBe(true)
      expect(await modifier.inputValue()).toBe(conflictingModifier)
      expect(await shortcutKey.inputValue()).toBe(conflictingKey)
      const unchanged = await page.evaluate(() => window.galpi.launcher.launchSettings(false))
      expect(unchanged.editor).not.toBe('pycharm')
      expect(unchanged.terminal).not.toBe('terminal')
      await modifier.selectOption(savedModifier)
      await shortcutKey.selectOption('Z')
      const closePosition = await closeSettings.boundingBox()
      expect(closePosition).not.toBeNull()
      await body.evaluate((panel) => (panel.scrollTop = panel.scrollHeight))
      expect(await body.evaluate((panel) => panel.scrollTop)).toBeGreaterThan(0)
      expect(await closeSettings.boundingBox()).toEqual(closePosition)
      expect(await save.boundingBox()).toEqual(savePosition)
      // Resize dismisses open tooltips. Restore the layout before focus returns to the editor.
      await page.setViewportSize(originalViewport)
      await settings.getByRole('button', { name: '취소' }).focus()
      await page.keyboard.press('Tab')
      expect(await save.evaluate((button) => button === document.activeElement)).toBe(true)
      await page.keyboard.press('Enter')
      await settings.waitFor({ state: 'hidden' })
      const committed = await page.evaluate(() => window.galpi.launcher.launchSettings(false))
      expect(committed).toMatchObject({ editor: 'pycharm', terminal: 'terminal' })
      expect(await page.evaluate(() => window.galpi.shortcuts.read())).toMatchObject({
        kind: 'ok',
        settings: { quickPopup: savedModifier + '+Z' },
      })
      await expect
        .poll(() => editor.evaluate((button) => button === document.activeElement))
        .toBe(true)
      expect(await editor.innerText()).toBe('에디터')
      expect(await terminal.innerText()).toBe('터미널')
      const editorTooltip = page.getByRole('tooltip').filter({ hasText: /^PyCharm$/ })
      await editorTooltip.waitFor()
      expect(await editor.getAttribute('aria-describedby')).toBe(
        await editorTooltip.getAttribute('id'),
      )
      await page.keyboard.press('Escape')
      await editorTooltip.waitFor({ state: 'hidden' })
      expect(await editor.evaluate((button) => button === document.activeElement)).toBe(true)
      expect(
        await page.getByText('PyCharm', { exact: true }).filter({ visible: true }).count(),
      ).toBe(0)
      await terminal.hover()
      const terminalTooltip = page.getByRole('tooltip').filter({ hasText: /^Terminal$/ })
      await terminalTooltip.waitFor()
      await page.getByRole('heading', { level: 2, name: '주문 # & ;' }).hover()
      await terminalTooltip.waitFor({ state: 'hidden' })
      await editor.blur()
      await editor.focus()
      await editorTooltip.waitFor()
      await editor.press('Enter')
      await page.getByText('에디터에 열기 요청을 보냈습니다.').waitFor()
      expect(await editorTooltip.isVisible()).toBe(false)
      await terminal.click()
      await page.getByText('터미널에 열기 요청을 보냈습니다.').waitFor()
      await page.getByRole('option').filter({ hasText: '서점' }).click()
      await editor.click()
      await page.getByText(/도구를 열지 못했습니다/).waitFor()
      const savedShortcuts = await page.evaluate(async () => {
        const shortcuts = window.galpi.shortcuts
        await shortcuts.save('quickPopup', null)
        return shortcuts.save('note', 'Control+Alt+N')
      })
      expect(savedShortcuts).toMatchObject({
        kind: 'ok',
        settings: { quickPopup: null, note: 'Control+Alt+N', mode: 'disabled', active: [] },
      })
      await hidden(first)
      data = await first.evaluate(({ app }) => app.getPath('userData'))
    } finally {
      await first.close()
    }
    git('-C', original, 'switch', '-qc', 'feature')
    // Each launch allocates fresh test storage. Seed only that new directory before Main opens SQLite.
    const entry = join(root, 'restart.cjs')
    await writeFile(
      entry,
      `
 const {app}=require('electron')
 const fs=require('node:fs')
 const path=require('node:path')
 app.once('ready',()=>{
 const data=app.getPath('userData')
 if(fs.realpathSync(path.dirname(data))!==fs.realpathSync(__dirname)||!path.basename(data).startsWith('galpi-test-'))throw Error('Unexpected test path')
 fs.cpSync(${JSON.stringify(join(data, 'database'))},path.join(data,'database'),{recursive:true,force:false,errorOnExist:true})
 })
 require(${JSON.stringify(main)})
 `,
    )
    const second = await launch(entry)
    try {
      const page = await dashboard(second)
      const persisted = await page.evaluate(async () => {
        const projects = await window.galpi.projects.list()
        if (projects.kind !== 'list') throw Error('Missing projects')
        return {
          settings: await window.galpi.launcher.launchSettings(true),
          times: projects.projects.map((p) => p.lastOpenedAt),
        }
      })
      expect(persisted.settings).toMatchObject({ editor: 'pycharm', terminal: 'terminal' })
      expect(persisted.times).toEqual([null, expect.any(Number)])
      expect(await page.evaluate(() => window.galpi.shortcuts.read())).toEqual({
        kind: 'ok',
        settings: {
          quickPopup: null,
          note: 'Control+Alt+N',
          mode: 'disabled',
          platform: process.platform,
          active: [],
          conflicts: [],
        },
      })
      await page.getByRole('option').filter({ hasText: '서점' }).click()
      await page.getByText('주문 검증', { exact: true }).waitFor()
      await page.getByRole('button', { name: /고정 해제/ }).waitFor()
      await page.getByRole('button', { name: '새로고침' }).click()
      await page.getByText('feature', { exact: true }).first().waitFor()
      await page.getByRole('option').filter({ hasText: '주문' }).click()
      await page.getByText('결제 테스트', { exact: true }).waitFor()
      expect(await page.getByText('주문 검증', { exact: true }).count()).toBe(0)
      await hidden(second)
    } finally {
      await second.close()
    }
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
}, 60000)

test('aligns the independent scroll areas and keeps dashboard controls fixed with 50 projects', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'galpi-dashboard-')))
  const main = resolve('out/test/main/index.js')
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key))),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(root, 'config'),
    TMPDIR: root,
    TEMP: root,
    TMP: root,
    GALPI_SHOW_TEST_WINDOW: '0',
  }
  const launch = (entry: string) => electron.launch({ args: [entry], env, timeout: 15000 })
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, env })
  const names = Array.from({ length: 50 }, (_, index) => `검수 프로젝트 ${index + 1}`)
  const repo = join(root, names[0])
  try {
    git('init', '-q', '-b', 'main', repo)
    for (let index = 1; index <= 20; index++)
      git(
        '-C',
        repo,
        '-c',
        'user.name=Tester',
        '-c',
        'user.email=test@example.invalid',
        'commit',
        '--allow-empty',
        '-qm',
        `Dashboard commit ${index}`,
      )
    for (const name of names.slice(1)) await cp(repo, join(root, name), { recursive: true })

    const seed = await launch(main)
    let profile: string
    try {
      const page = await seed.firstWindow({ timeout: 10000 })
      await page.getByRole('heading', { name: '갈피', level: 1 }).waitFor({ timeout: 10000 })
      const state = await seed.evaluate(({ app, BrowserWindow }) => ({
        profile: app.getPath('userData'),
        visible: BrowserWindow.getAllWindows().some((window) => window.isVisible()),
      }))
      expect(state.visible).toBe(false)
      profile = await realpath(state.profile)
      expect(resolve(profile, '..')).toBe(root)
    } finally {
      await seed.close()
    }
    const database = join(profile, 'database')
    const db = new DatabaseSync(join(database, 'galpi.sqlite'))
    try {
      const workspace = db.prepare('SELECT id FROM Workspace WHERE isDefault = 1').get()
      if (typeof workspace?.id !== 'string') throw new Error('Missing default workspace')
      const insert = db.prepare(`
        INSERT INTO Project (id, workspaceId, name, path, normalizedPath, lastOpenedAt, updatedAt)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      for (const [index, name] of names.entries()) {
        const path = join(root, name)
        insert.run(
          randomUUID(),
          workspace.id,
          name,
          path,
          path,
          index === 0 ? Date.now() : null,
          Date.now(),
        )
      }
    } finally {
      db.close()
    }

    const entry = join(root, 'dashboard-fixture.cjs')
    await writeFile(
      entry,
      `
const { app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
app.once('ready', () => {
  const data = app.getPath('userData')
  if (fs.realpathSync(path.dirname(data)) !== fs.realpathSync(__dirname) || !path.basename(data).startsWith('galpi-test-')) {
    throw new Error('Expected a fresh test profile')
  }
  fs.cpSync(${JSON.stringify(database)}, path.join(data, 'database'), { recursive: true, force: false, errorOnExist: true })
})
require(${JSON.stringify(main)})
`,
    )

    const desktop = await launch(entry)
    try {
      const page = await desktop.firstWindow({ timeout: 10000 })
      page.setDefaultTimeout(10000)
      await desktop.evaluate(({ BrowserWindow }) => {
        for (const window of BrowserWindow.getAllWindows()) {
          if (window.isVisible()) throw Error('Expected a hidden window at startup')
          window.once('show', () => Reflect.set(window, 'wasShown', true))
        }
      })
      await page.setViewportSize({ width: 1084, height: 741 })
      const search = page.getByRole('searchbox', { name: '프로젝트 검색' })
      const list = page.getByRole('listbox', { name: '프로젝트 목록' })
      const detail = page.locator('.detail-feed')
      await list.waitFor({ state: 'visible' })
      await expect.poll(() => list.getByRole('option').count()).toBe(names.length)
      await page.getByRole('heading', { level: 2, name: names[0], exact: true }).waitFor()
      await detail.getByText('Dashboard commit 20', { exact: true }).waitFor()
      // Hidden windows do not poll Git until a user requests a refresh.
      await page.getByRole('button', { name: '새로고침', exact: true }).click()
      await page
        .getByRole('region', { name: 'Git 상태' })
        .getByText('미전송 비교 불가', { exact: true })
        .waitFor()
      await page.evaluate(() => document.fonts.ready.then(() => undefined))

      const top = async () =>
        page.evaluate(() =>
          ['.search', '.project-head', '.detail-title h2', '.detail .path', 'footer'].map(
            (selector) => document.querySelector(selector)?.getBoundingClientRect().top,
          ),
        )
      const start = await top()
      const listBounds = await list.boundingBox()
      const detailBounds = await detail.boundingBox()
      expect(listBounds?.y).toBeCloseTo(detailBounds?.y ?? -1, 0)
      expect(await list.evaluate((el) => el.scrollHeight)).toBeGreaterThan(
        await list.evaluate((el) => el.clientHeight),
      )
      expect(await detail.evaluate((el) => el.scrollHeight)).toBeGreaterThan(
        await detail.evaluate((el) => el.clientHeight),
      )
      await list.evaluate((el) => (el.scrollTop = el.scrollHeight))
      expect(await list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
      expect(await detail.evaluate((el) => el.scrollTop)).toBe(0)
      expect(await top()).toEqual(start)
      const listScroll = await list.evaluate((el) => el.scrollTop)

      await detail.focus()
      await page.keyboard.press('PageDown')
      await expect.poll(() => detail.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
      expect(await detail.evaluate((el) => el === document.activeElement)).toBe(true)
      expect(await list.evaluate((el) => el.scrollTop)).toBe(listScroll)
      expect(await top()).toEqual(start)

      await search.fill(names.at(-1)!)
      await expect.poll(() => list.getByRole('option').count()).toBe(1)
      expect(await list.getByRole('option').first().innerText()).toContain(names.at(-1)!)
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
