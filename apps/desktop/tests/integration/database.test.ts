import { existsSync } from 'node:fs'
import {
  mkdir,
  symlink,
  readdir,
  link,
  mkdtemp,
  readFile,
  rm,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setImmediate } from 'node:timers/promises'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { openDatabase } from '../../src/main/infrastructure/database'

let directory: string
let databasePath: string

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'galpi database-'))
  databasePath = join(directory, 'database', 'galpi.sqlite')
})

// libSQL releases native handles during finalization. Simulate process teardown
// before changing files on Windows, where open handles block deletion.
async function finalizeHandles() {
  await setImmediate()
  if (!global.gc) throw new Error('Run integration tests with --execArgv=--expose-gc')
  global.gc()
  await setImmediate()
}

afterEach(async () => {
  await finalizeHandles()
  await rm(directory, { recursive: true, force: true, maxRetries: 3 })
})

test('initializes an empty database with WAL and foreign keys enabled on the Prisma connection', async () => {
  const { client, close } = await openDatabase(directory)
  try {
    expect(existsSync(databasePath)).toBe(true)
    expect(await client.profile.findMany()).toEqual([])
    expect(await client.$queryRaw`PRAGMA journal_mode`).toEqual([{ journal_mode: 'wal' }])
    expect(await client.$queryRaw`PRAGMA foreign_keys`).toEqual([{ foreign_keys: 1 }])
    await client.$transaction(async (tx) => {
      expect(await tx.$queryRaw`PRAGMA foreign_keys`).toEqual([{ foreign_keys: 1 }])
      await tx.profile.create({ data: {} })
    })
    expect(await client.$queryRaw`PRAGMA foreign_keys`).toEqual([{ foreign_keys: 1 }])
  } finally {
    await close()
  }
})

test('allows repeated close calls', async () => {
  const { close } = await openDatabase(directory)
  await close()
  await close()
})

test('preserves a profile across reopen in a path containing spaces, Korean text, # and %', async () => {
  const environment = join(directory, '한글 profile # 100%')
  const first = await openDatabase(environment)
  const profile = await first.client.profile
    .create({ data: { displayName: '갈피' } })
    .finally(first.close)
  expect(profile.id).toMatch(/^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i)
  expect(profile.createdAt).toBeInstanceOf(Date)
  expect(profile.updatedAt).toBeInstanceOf(Date)
  expect(existsSync(join(environment, 'database', 'galpi.sqlite'))).toBe(true)

  await finalizeHandles()
  const second = await openDatabase(environment)
  try {
    expect(await second.client.profile.findMany()).toEqual([profile])
  } finally {
    await second.close()
  }
})

test('refuses to recreate a missing database after successful initialization', async () => {
  const database = await openDatabase(directory)
  await database.close()
  await finalizeHandles()
  await unlink(databasePath)

  await expect(openDatabase(directory)).rejects.toThrow()
  expect(existsSync(databasePath)).toBe(false)
})

test('refuses to recreate a missing database directory after successful initialization', async () => {
  const database = await openDatabase(directory)
  await database.close()
  await finalizeHandles()
  const storage = join(directory, 'database')
  await rm(storage, { recursive: true })

  await expect(openDatabase(directory)).rejects.toThrow()
  expect(existsSync(storage)).toBe(false)
})

test('rejects a newer database without changing its bytes', async () => {
  const database = await openDatabase(directory)
  await database.close()
  await finalizeHandles()
  const sqlite = new DatabaseSync(databasePath)
  try {
    sqlite.exec('PRAGMA user_version = 999')
  } finally {
    sqlite.close()
  }
  const original = await readFile(databasePath)

  await expect(openDatabase(directory)).rejects.toThrow()
  expect(await readFile(databasePath)).toEqual(original)
})

test.each([
  { kind: 'corrupt', contents: Buffer.from('invalid SQLite header') },
  { kind: 'zero-byte', contents: Buffer.alloc(0) },
])('rejects a $kind database without replacing its contents', async ({ contents }) => {
  const database = await openDatabase(directory)
  await database.close()
  await finalizeHandles()
  await writeFile(databasePath, contents)

  await expect(openDatabase(directory)).rejects.toThrow()
  expect(await readFile(databasePath)).toEqual(contents)
})

test('does not reach another environment through a linked application directory', async () => {
  const linked = join(directory, 'Galpi Dev')
  const target = join(directory, 'Galpi')
  await mkdir(target)
  await symlink(target, linked, process.platform === 'win32' ? 'junction' : 'dir')
  await expect(openDatabase(linked).then((db) => db.close())).rejects.toThrow()
  expect(await readdir(target)).toEqual([])
})

test('does not open a database with a second hard link', async () => {
  const db = await openDatabase(directory)
  await db.close()
  await finalizeHandles()
  await link(databasePath, join(directory, 'alias.sqlite'))
  await expect(openDatabase(directory).then((db) => db.close())).rejects.toThrow()
})
