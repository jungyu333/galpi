import { execFileSync } from 'node:child_process'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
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
      await page.waitForFunction(
        async () => (await window.galpi.launcher.launchSettings(false)).editor === 'pycharm',
      )
      await settings.getByRole('combobox', { name: '기본 터미널' }).selectOption('terminal')
      await page.waitForFunction(
        async () => (await window.galpi.launcher.launchSettings(false)).terminal === 'terminal',
      )
      await settings.getByRole('button', { name: '닫기' }).click()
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
