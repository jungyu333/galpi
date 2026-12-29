import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, inject, test } from 'vitest'
import profileSql from '../../prisma/migrations/0001_profile/migration.sql?raw'
import firstLaunchSql from '../../prisma/migrations/0002_first_launch/migration.sql?raw'
import projectSql from '../../prisma/migrations/0003_project/migration.sql?raw'
import noteSql from '../../prisma/migrations/0004_note/migration.sql?raw'
import launchToolSql from '../../prisma/migrations/0005_launch_tool/migration.sql?raw'
import { openDatabase } from '../../src/main/infrastructure/database'
import { migrate } from '../../src/main/infrastructure/database/migrate'
import { createNoteRepository } from '../../src/main/modules/notes/repository'
import { createNoteService } from '../../src/main/modules/notes/service'
import type { NoteCommand } from '../../src/shared/notes'
import { createProjectRepository } from '../../src/main/modules/projects/repository'

let directory: string
let storage: Awaited<ReturnType<typeof openDatabase>>
let service: ReturnType<typeof createNoteService>
let projectId: string

async function connect() {
  storage = await openDatabase(directory)
  service = createNoteService(createNoteRepository(storage.client))
}

async function execute(command: NoteCommand) {
  const result = await service.execute(command)
  if (result.kind !== 'notes') throw new Error(result.code)
  return result.notes
}

async function expectInvalid(command: NoteCommand) {
  expect(await service.execute(command)).toEqual({ kind: 'error', code: 'INVALID_REQUEST' })
}

async function register(path: string) {
  const result = await createProjectRepository(storage.client).register({
    path,
    normalizedPath: path,
  })
  expect(result.kind).toBe('registered')
  return result.project.id
}

beforeEach(async () => {
  directory = await mkdtemp(join(inject('projectStorageRoot'), 'notes-'))
  await connect()
  projectId = await register(join(directory, 'project'))
})

afterEach(async () => {
  await storage.close()
})

test('rejects blank or multiline input, missing projects and foreign notes without changing either list', async () => {
  const other = await register(join(directory, 'other'))
  for (const content of ['', ' \t ', 'first\nsecond', 'a\0b', 'a\u2028b', 'a\u2029b']) {
    await expectInvalid({ action: 'create', projectId, content })
  }
  const [note] = await execute({ action: 'create', projectId, content: '테스트 실행' })
  expect(note).toMatchObject({
    projectId,
    content: '테스트 실행',
    isPinned: false,
    isCompleted: false,
    completedAt: null,
  })
  expect(note.id).toMatch(/^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i)
  await expectInvalid({ action: 'list', projectId: randomUUID() })
  const target = { projectId: other, id: note.id }
  await expectInvalid({ action: 'update', ...target, content: 'wrong' })
  await expectInvalid({ action: 'setPinned', ...target, value: true })
  await expectInvalid({ action: 'setCompleted', ...target, value: true })
  await expectInvalid({ action: 'update', projectId, id: note.id, content: ' ' })
  expect(await execute({ action: 'list', projectId })).toEqual([note])
  expect(await execute({ action: 'list', projectId: other })).toEqual([])
  await storage.client.project.update({ where: { id: projectId }, data: { deletedAt: new Date() } })
  await expectInvalid({ action: 'create', projectId, content: 'deleted' })
  await expectInvalid({ action: 'list', projectId })
  expect(await storage.client.note.count()).toBe(1)
})

test('orders pins, open notes by creation and completed notes by completion even after edits', async () => {
  const ids = Array.from({ length: 4 }, () => randomUUID())
  const [a, b, c, d] = ids
  for (const [index, id] of ids.entries()) {
    await storage.client.note.create({
      data: { id, projectId, content: id, createdAt: new Date(1000 + index) },
    })
  }
  const pin = (id: string, value = true) => execute({ action: 'setPinned', projectId, id, value })
  const complete = (id: string, value = true) =>
    execute({ action: 'setCompleted', projectId, id, value })
  const order = (notes: Awaited<ReturnType<typeof execute>>) => notes.map((note) => note.id)
  expect(order(await pin(a))).toEqual([a, d, c, b])
  expect(order(await pin(b))).toEqual([b, d, c, a])
  expect(order(await pin(b, false))).toEqual([d, c, b, a])
  await pin(b)
  const completed = await complete(b)
  expect(order(completed)).toEqual([d, c, a, b])
  expect(completed[3]).toMatchObject({
    isPinned: false,
    isCompleted: true,
    completedAt: expect.any(Number),
  })
  await expectInvalid({ action: 'setPinned', projectId, id: b, value: true })
  expect(await complete(b)).toEqual(completed)
  await storage.client.note.update({ where: { id: b }, data: { completedAt: new Date(1000) } })
  expect(order(await complete(a))).toEqual([d, c, a, b])
  expect(order(await execute({ action: 'update', projectId, id: c, content: 'edited' }))).toEqual([
    d,
    c,
    a,
    b,
  ])
  expect(order(await execute({ action: 'update', projectId, id: b, content: 'edited' }))).toEqual([
    d,
    c,
    a,
    b,
  ])
  const reopened = await complete(b, false)
  expect(order(reopened)).toEqual([d, c, b, a])
  expect(reopened[2]).toMatchObject({ isPinned: false, isCompleted: false, completedAt: null })
  await storage.client.note.update({ where: { id: c }, data: { deletedAt: new Date() } })
  expect(order(await execute({ action: 'list', projectId }))).toEqual([d, b, a])
  await expectInvalid({ action: 'setPinned', projectId, id: c, value: true })
})

test('serializes competing pins and rolls back the original pin if the replacement fails', async () => {
  const [first] = await execute({ action: 'create', projectId, content: 'first' })
  const second = (await execute({ action: 'create', projectId, content: 'second' })).find(
    (note) => note.id !== first.id,
  )!
  const pin = (id: string) => execute({ action: 'setPinned', projectId, id, value: true })
  await Promise.all([pin(first.id), pin(second.id), pin(first.id)])
  const before = await execute({ action: 'list', projectId })
  expect(before.filter((note) => note.isPinned)).toHaveLength(1)
  const replacement = before[1].id
  await storage.client
    .$executeRawUnsafe(`CREATE TRIGGER reject_pin BEFORE UPDATE OF isPinned ON Note
    WHEN NEW.isPinned = 1 BEGIN SELECT RAISE(ABORT, 'Pin rejected'); END`)
  await expect(pin(replacement)).rejects.toThrow()
  expect(await execute({ action: 'list', projectId })).toEqual(before)
})

test('keeps linked worktree notes separate across branch changes, database reopen and a later upgrade', async () => {
  const root = join(directory, '한글 폴더 #')
  const linked = join(directory, 'linked')
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)))
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: directory,
      env: { ...env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(directory, 'config') },
    })
  git('init', '-q', root)
  git(
    '-C',
    root,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '--allow-empty',
    '-qm',
    'initial',
  )
  git('-C', root, 'worktree', 'add', '-q', '--detach', linked)
  const left = await register(root)
  const right = await register(linked)
  const save = async (projectId: string, content: string) => {
    const [note] = await execute({ action: 'create', projectId, content })
    return execute({ action: 'setPinned', projectId, id: note.id, value: true })
  }
  const leftNotes = await save(left, '수정 작업')
  const rightNotes = await save(right, '테스트 작업')
  git('-C', root, 'checkout', '-qb', 'next')
  await storage.close()
  await connect()
  expect(await execute({ action: 'list', projectId: left })).toEqual(leftNotes)
  expect(await execute({ action: 'list', projectId: right })).toEqual(rightNotes)
  expect(await storage.client.project.count({ where: { lastOpenedAt: null } })).toBe(3)
  const [, note] = await execute({ action: 'create', projectId: right, content: '완료한 작업' })
  expect(note.content).toBe('완료한 작업')
  await execute({ action: 'setCompleted', projectId: right, id: note.id, value: true })
  await storage.close()
  const readNotes = (file: string) => {
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      return db.prepare('SELECT * FROM Note ORDER BY id').all()
    } finally {
      db.close()
    }
  }
  const original = readNotes(join(directory, 'database', 'galpi.sqlite'))
  expect(original).toHaveLength(3)
  const path = await migrate(directory, [
    { version: 1, sql: profileSql },
    { version: 2, sql: firstLaunchSql },
    { version: 3, sql: projectSql },
    { version: 4, sql: noteSql },
    { version: 5, sql: launchToolSql },
    { version: 6, sql: 'CREATE TABLE FutureFeature (id TEXT PRIMARY KEY)' },
  ])
  const backups = join(directory, 'database', 'backups')
  const files = await readdir(backups)
  expect(files).toHaveLength(1)
  for (const file of [path, join(backups, files[0])]) {
    expect(readNotes(file)).toEqual(original)
  }
})

test.each([
  { id: 'malformed', content: 'previous note' },
  { id: randomUUID(), content: 'invalid\nline' },
])('rolls back creation when a stored note cannot cross IPC ($id)', async (row) => {
  const previous = await storage.client.note.create({ data: { ...row, projectId } })
  await expect(execute({ action: 'create', projectId, content: 'retry safely' })).rejects.toThrow()
  expect(await storage.client.note.findMany()).toEqual([previous])
})
