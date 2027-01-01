import type {} from '../../src/renderer/src/shared/api/api'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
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
    git('init', '-q', '-b', 'main', repo)
    await mkdir(child)
    const desktop = await electron.launch({
      args: [resolve('out/test/main/index.js')],
      env: { ...env, TMPDIR: root, TEMP: root, TMP: root, GALPI_SHOW_TEST_WINDOW: '0' },
      timeout: 15000,
    })
    try {
      const page = await desktop.firstWindow({ timeout: 10000 })
      await page.getByRole('heading', { name: '갈피' }).waitFor()
      const isVisible = () =>
        desktop.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().some((window) => window.isVisible()),
        )
      expect(await isVisible()).toBe(false)
      // Replace only the native chooser, retaining the real sender, Git and storage.
      await desktop.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
      }, child)
      const choose = () => page.evaluate(() => window.galpi.projects.register())
      const list = () => page.evaluate(() => window.galpi.projects.list())
      const getStatus = (id: string) => page.evaluate((id) => window.galpi.status.get(id), id)
      const waitForStatus = (id: string) => expect.poll(() => getStatus(id), { timeout: 10000 })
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
      const id = result.project.id
      await waitForStatus(id).toMatchObject({
        kind: 'snapshot',
        snapshot: {
          id,
          status: { branch: 'main', unborn: true, lastCommit: null },
          history: { commits: [], refreshing: false, error: null },
          updatedAt: expect.any(Number),
          refreshing: false,
          error: null,
        },
      })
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
      const data = await desktop.evaluate(({ app }) => app.getPath('userData'))
      const db = new DatabaseSync(join(data, 'database', 'galpi.sqlite'), { readOnly: true })
      try {
        // Changes from the app's separate connection would advance this version.
        const version = db.prepare('PRAGMA data_version')
        const before = version.get()
        const refresh = await page.evaluate(async (id) => {
          const { status } = window.galpi
          const removed: string[] = []
          const unsubscribe = status.onChanged((changedId) => removed.push(changedId))
          unsubscribe()
          const notified = new Promise<string>((resolve) => {
            const off = status.onChanged((changedId) => {
              off()
              resolve(changedId)
            })
          })
          const request = await status.refresh(id)
          if (request.kind !== 'snapshot') throw Error('Refresh was rejected')
          return { request, notified: await notified, removed }
        }, id)
        expect(refresh).toMatchObject({
          request: { kind: 'snapshot', snapshot: { id } },
          notified: id,
          removed: [],
        })
        // Status and history finish independently. Snapshot both before moving the other worktree.
        await waitForStatus(id).toMatchObject({
          kind: 'snapshot',
          snapshot: {
            id,
            status: { branch: 'changed', unborn: false, lastCommit: { title: 'initial' } },
            history: { commits: [{ title: 'initial' }], refreshing: false, error: null },
            refreshing: false,
            error: null,
          },
        })
        expect(version.get()).toEqual(before)
      } finally {
        db.close()
      }
      const firstStatus = await getStatus(id)
      const linked = join(root, 'linked')
      git('-C', repo, 'worktree', 'add', '-q', '--detach', linked)
      await desktop.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
      }, linked)
      const second = await choose()
      if (second.kind !== 'registered') throw Error('Missing linked project')
      expect(second.project.id).not.toBe(result.project.id)
      const linkedId = second.project.id
      await waitForStatus(linkedId).toMatchObject({
        kind: 'snapshot',
        snapshot: {
          id: linkedId,
          status: { branch: null, unborn: false, lastCommit: { title: 'initial' } },
          refreshing: false,
          error: null,
        },
      })
      const beforeMove = await getStatus(linkedId)
      if (beforeMove.kind !== 'snapshot') throw Error('Missing linked status')
      await rename(linked, join(root, 'moved'))
      await page.evaluate((id) => window.galpi.status.refresh(id), linkedId)
      await waitForStatus(linkedId).toEqual({
        kind: 'snapshot',
        snapshot: { ...beforeMove.snapshot, error: 'MISSING' },
      })
      expect(await getStatus(id)).toEqual(firstStatus)
      expect(await isVisible()).toBe(false)
      expect(await choose()).toEqual({ kind: 'error', code: 'MISSING' })
      expect(await list()).toEqual({ kind: 'list', projects: [result.project, second.project] })
    } finally {
      await desktop.close()
    }
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
}, 60000)
