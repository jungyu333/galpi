import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { openDatabase } from '../../src/main/infrastructure/database'
import { PathError } from '../../src/main/platform/paths'
import { createProjectRepository } from '../../src/main/modules/projects/repository'

let directory: string

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'galpi projects-'))
})

afterEach(async () => {
  // Release captured Prisma promises and let libSQL finalize after the test stack
  // unwinds. Windows cannot unlink a database while native handles remain open.
  vi.clearAllMocks()
  vi.restoreAllMocks()
  await setImmediate()
  if (!global.gc) throw new Error('Run integration tests with --execArgv=--expose-gc')
  global.gc()
  await setImmediate()
  await rm(directory, { recursive: true, force: true, maxRetries: 3 })
})

async function withStorage(
  run: (storage: Awaited<ReturnType<typeof openDatabase>>, directory: string) => Promise<void>,
) {
  const storage = await openDatabase(directory)
  try {
    await run(storage, directory)
  } finally {
    await storage.close()
  }
}

test('persists a root in the default workspace across reopen and returns the original ID for aliases', async () => {
  await withStorage(async ({ client, close }, directory) => {
    const repository = createProjectRepository(client)
    const root = { path: join(directory, '한글 # 100%'), normalizedPath: join(directory, 'actual') }
    const workspace = await client.workspace.findFirstOrThrow({ where: { isDefault: true } })
    expect(await repository.list()).toEqual([])
    const result = await repository.register(root)
    expect(result.kind).toBe('registered')
    expect(result.project).toEqual({
      id: expect.stringMatching(
        /^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
      ),
      name: '한글 # 100%',
      path: root.path,
      workspaceId: workspace.id,
    })
    const stored = await client.project.findFirstOrThrow()
    expect(stored).toMatchObject({ ...root, lastOpenedAt: null, deletedAt: null, isPinned: false })
    await close()
    const reopened = await openDatabase(directory)
    try {
      const next = createProjectRepository(reopened.client)
      expect(await next.list()).toEqual([result.project])
      expect(await next.register({ ...root, path: join(directory, 'alias') })).toEqual({
        kind: 'duplicate',
        project: result.project,
      })
      expect(await reopened.client.project.findFirstOrThrow()).toEqual(stored)
    } finally {
      await reopened.close()
    }
  })
})

test('concurrent registrations return a single persistent project', async () => {
  await withStorage(async ({ client }, directory) => {
    const repository = createProjectRepository(client)
    const root = { path: directory, normalizedPath: directory }
    const create = vi.spyOn(client.project, 'create')
    const results = await Promise.all(Array.from({ length: 8 }, () => repository.register(root)))
    expect(create).toHaveBeenCalledTimes(1)
    expect(results.filter((result) => result.kind === 'registered')).toHaveLength(1)
    expect(new Set(results.map((result) => result.project.id)).size).toBe(1)
    expect(await repository.list()).toEqual([results[0].project])
  })
})

test('enforces active root uniqueness across workspaces and keeps distinct same-name roots', async () => {
  await withStorage(async ({ client }, directory) => {
    const repository = createProjectRepository(client)
    const profile = await client.profile.findFirstOrThrow()
    const other = await client.workspace.create({ data: { name: 'Other', profileId: profile.id } })
    const path = join(directory, 'first', 'project')
    const original = await client.project.create({
      data: { workspaceId: other.id, path, normalizedPath: path, name: 'project' },
    })
    expect(await repository.register({ path, normalizedPath: path })).toMatchObject({
      kind: 'duplicate',
      project: { id: original.id, workspaceId: other.id },
    })
    const second = join(directory, 'second', 'project')
    expect(await repository.register({ path: second, normalizedPath: second })).toMatchObject({
      kind: 'registered',
      project: { name: 'project' },
    })
    expect(await repository.list()).toHaveLength(2)
    await client.project.update({ where: { id: original.id }, data: { deletedAt: new Date() } })
    expect(await repository.list()).toHaveLength(1)
    expect(await repository.register({ path, normalizedPath: path })).toMatchObject({
      kind: 'registered',
    })
    expect(await client.project.count()).toBe(3)
  })
})

test('refuses to register when multiple profiles have default workspaces', async () => {
  await withStorage(async ({ client }, directory) => {
    const profile = await client.profile.create({ data: {} })
    await client.workspace.create({
      data: { name: 'Other', isDefault: true, profileId: profile.id },
    })
    const repository = createProjectRepository(client)
    await expect(
      repository.register({ path: directory, normalizedPath: directory }),
    ).rejects.toThrow('NO_DEFAULT_WORKSPACE')
    expect(await repository.list()).toEqual([])
  })
})

test('rechecks live aliases after a case-only rename without conflating distinct roots', async () => {
  await withStorage(async ({ client }, directory) => {
    const { mkdir, rename, realpath } = await import('node:fs/promises')
    const repository = createProjectRepository(client)
    const lower = join(await realpath(directory), 'project')
    const upper = join(await realpath(directory), 'Project')
    await mkdir(lower)
    const first = await repository.register({ path: lower, normalizedPath: lower })
    await rename(lower, upper)
    const same = await realpath(lower).then(
      () => true,
      () => false,
    )
    if (!same) await mkdir(lower)
    const second = await repository.register({ path: upper, normalizedPath: upper })
    if (same) expect(second).toEqual({ kind: 'duplicate', project: first.project })
    else expect(second.project.id).not.toBe(first.project.id)
  })
})

test.each(['same', 'denied'])('checks Unicode aliases before inserting (%s)', async (scenario) => {
  await withStorage(async ({ client }, directory) => {
    const previous = join(directory, 'ΟΣ')
    const current = join(directory, 'Οσ')
    const repository = createProjectRepository(client, async (path) => {
      expect(path).toBe(previous)
      if (scenario === 'denied') throw new PathError('DENIED')
      return current
    })
    const first = await repository.register({ path: previous, normalizedPath: previous })
    const second = repository.register({ path: current, normalizedPath: current })
    if (scenario === 'denied') await expect(second).rejects.toThrow('DENIED')
    else expect(await second).toEqual({ kind: 'duplicate', project: first.project })
    expect(await repository.list()).toEqual([first.project])
  })
})

test('recovers the winning ID when another repository inserts after the duplicate check', async () => {
  await withStorage(async ({ client }, directory) => {
    const first = createProjectRepository(client)
    const other = createProjectRepository(client)
    const root = { path: directory, normalizedPath: directory }
    const winner = await first.register(root)
    // Reproduce a stale read deterministically while exercising the real SQLite constraint.
    vi.spyOn(client.project, 'findMany').mockResolvedValueOnce([])
    const create = vi.spyOn(client.project, 'create')
    expect(await other.register(root)).toEqual({ kind: 'duplicate', project: winner.project })
    expect(create).toHaveBeenCalledOnce()
    expect(await other.list()).toEqual([winner.project])
  })
})
