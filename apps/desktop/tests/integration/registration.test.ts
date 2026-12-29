import type {} from '../../src/renderer/src/shared/api/api'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright'
import { expect, test } from 'vitest'

test('registers only a confirmed root through the isolated desktop bridge and preserves it after a move', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'galpi registration-')))
  const repo = join(root, '작업 & test')
  const child = join(repo, 'src')
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)))
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: root,
      env: { ...env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'config') },
    })
  try {
    git('init', '-q', repo)
    await mkdir(child)
    const desktop = await electron.launch({
      args: [resolve('out/test/main/index.js')],
      env: { ...env, TMPDIR: root, TEMP: root, TMP: root },
      timeout: 15000,
    })
    try {
      const page = await desktop.firstWindow({ timeout: 10000 })
      await page.getByRole('heading', { name: '갈피' }).waitFor()
      // Replace only the native chooser, retaining the real sender, Git and storage.
      await desktop.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
      }, child)
      const choose = () => page.evaluate(() => window.galpi.projects.register())
      const list = () => page.evaluate(() => window.galpi.projects.list())
      const pending = await choose()
      expect(pending).toMatchObject({ kind: 'confirmation', path: repo })
      if (pending.kind !== 'confirmation') throw Error('Missing confirmation')
      expect(await list()).toEqual({ kind: 'list', projects: [] })
      const { result, changed } = await page.evaluate(async (token) => {
        const changed = new Promise<string>((resolve) => {
          const off = window.galpi.projects.onChanged((id) => {
            off()
            resolve(id)
          })
        })
        const result = await window.galpi.projects.confirm(token)
        return { result, changed: result.kind === 'registered' ? await changed : null }
      }, pending.token)
      expect(result).toMatchObject({ kind: 'registered', project: { path: repo } })
      if (result.kind !== 'registered') throw Error('Missing project')
      expect(changed).toBe(result.project.id)
      git('-C', repo, 'symbolic-ref', 'HEAD', 'refs/heads/changed')
      const repeated = await choose()
      if (repeated.kind !== 'confirmation') throw Error('Missing confirmation')
      expect(
        await page.evaluate((token) => window.galpi.projects.confirm(token), repeated.token),
      ).toEqual({ kind: 'duplicate', project: result.project })
      git(
        '-C',
        repo,
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.invalid',
        'commit',
        '--allow-empty',
        '-qm',
        'initial',
      )
      const linked = join(root, 'linked')
      git('-C', repo, 'worktree', 'add', '-q', '--detach', linked)
      await desktop.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
      }, linked)
      const second = await choose()
      if (second.kind !== 'registered') throw Error('Missing linked project')
      expect(second.project.id).not.toBe(result.project.id)
      await rename(linked, join(root, 'moved'))
      expect(await choose()).toEqual({ kind: 'error', code: 'MISSING' })
      expect(await list()).toEqual({ kind: 'list', projects: [result.project, second.project] })
    } finally {
      await desktop.close()
    }
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
}, 60000)
