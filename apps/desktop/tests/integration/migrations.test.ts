import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { migrate } from '../../src/main/infrastructure/database/migrate'

const migrations = [
  { version: 1, sql: "CREATE TABLE notes (content TEXT); INSERT INTO notes VALUES ('original')" },
  { version: 2, sql: 'ALTER TABLE notes ADD COLUMN pinned INTEGER DEFAULT 0' },
  { version: 3, sql: 'UPDATE notes SET pinned = 1' },
  { version: 4, sql: 'CREATE INDEX pinned_notes ON notes (pinned)' },
  { version: 5, sql: 'ALTER TABLE notes ADD COLUMN title TEXT' },
]

let directory: string
let databasePath: string
let backupDirectory: string

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'galpi migrations-'))
  databasePath = join(directory, 'database', 'galpi.sqlite')
  backupDirectory = join(directory, 'database', 'backups')
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true, maxRetries: 3 })
})

function backups() {
  if (!existsSync(backupDirectory)) return []
  return readdirSync(backupDirectory)
    .filter((name) => name.endsWith('.sqlite'))
    .map((name) => join(backupDirectory, name))
}

function createVersionOne() {
  mkdirSync(join(directory, 'database'))
  const db = new DatabaseSync(databasePath)
  try {
    db.exec(migrations[0].sql)
    db.exec('PRAGMA application_id = 0x47414c50; PRAGMA user_version = 1')
  } finally {
    db.close()
  }
}

function readState(path: string) {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    expect(db.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' })
    return {
      version: db.prepare('PRAGMA user_version').get()?.user_version,
      note: db.prepare('SELECT * FROM notes').get(),
    }
  } finally {
    db.close()
  }
}

test('upgrades across skipped releases in order and backs up the original version once', async () => {
  expect(await migrate(directory, migrations.slice(0, 1))).toBe(databasePath)
  expect(backups()).toHaveLength(0)

  await migrate(directory, migrations.slice(0, 3))

  expect(readState(databasePath)).toEqual({ version: 3, note: { content: 'original', pinned: 1 } })
  expect(backups()).toHaveLength(1)
  expect(readState(backups()[0])).toEqual({ version: 1, note: { content: 'original' } })
})

test('rolls back all pending schema and data changes when a middle migration fails', async () => {
  createVersionOne()
  const original = readState(databasePath)
  const broken = [
    ...migrations.slice(0, 2),
    { version: 3, sql: "UPDATE notes SET content = 'changed'; INSERT INTO missing VALUES (1)" },
    migrations[3],
  ]

  await expect(migrate(directory, broken)).rejects.toThrow()

  expect(readState(databasePath)).toEqual(original)
  expect(backups()).toHaveLength(1)
  expect(readState(backups()[0])).toEqual(original)
})

test('includes committed WAL changes in the backup while a connection stays open', async () => {
  createVersionOne()
  const writer = new DatabaseSync(databasePath)
  try {
    writer.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0')
    writer.exec("UPDATE notes SET content = 'in WAL'")
    // A copy without the WAL must still show the old value for this test to be meaningful.
    const mainFileOnly = join(directory, 'main-file-only.sqlite')
    copyFileSync(databasePath, mainFileOnly)
    expect(readState(mainFileOnly).note).toEqual({ content: 'original' })

    await migrate(directory, migrations.slice(0, 2))
    expect(backups()).toHaveLength(1)
    const restored = join(directory, 'restored.sqlite')
    copyFileSync(backups()[0], restored)
    expect(readState(restored)).toEqual({ version: 1, note: { content: 'in WAL' } })
    expect(readState(databasePath)).toEqual({ version: 2, note: { content: 'in WAL', pinned: 0 } })
  } finally {
    writer.close()
  }
})

test('stops before applying SQL if the backup directory is blocked by a file', async () => {
  createVersionOne()
  const original = readState(databasePath)
  writeFileSync(backupDirectory, 'blocked')

  await expect(migrate(directory, migrations.slice(0, 2))).rejects.toThrow()
  expect(readState(databasePath)).toEqual(original)

  unlinkSync(backupDirectory)
  await migrate(directory, migrations.slice(0, 2))
  expect(readState(databasePath).version).toBe(2)
})

test('retains the three latest pre-upgrade backups', async () => {
  for (let version = 1; version <= migrations.length; version++) {
    await migrate(directory, migrations.slice(0, version))
  }

  expect(
    backups()
      .map((path) => readState(path).version)
      .sort(),
  ).toEqual([2, 3, 4])
})

test('skips SQL and backup at the current version', async () => {
  await migrate(directory, migrations.slice(0, 1))
  await migrate(directory, migrations.slice(0, 1))
  expect(backups()).toHaveLength(0)
  expect(readState(databasePath)).toEqual({ version: 1, note: { content: 'original' } })
})

test('leaves the database unchanged when another connection holds the write lock', async () => {
  createVersionOne()
  const original = readState(databasePath)
  const writer = new DatabaseSync(databasePath)
  try {
    writer.exec('BEGIN IMMEDIATE')
    await expect(migrate(directory, migrations.slice(0, 2))).rejects.toThrow()
  } finally {
    writer.close()
  }
  expect(readState(databasePath)).toEqual(original)
  await migrate(directory, migrations.slice(0, 2))
  expect(readState(databasePath).version).toBe(2)
}, 15000)

test('prevents a migration from committing partial changes outside the runner', async () => {
  createVersionOne()
  const original = readState(databasePath)
  await expect(
    migrate(directory, [
      migrations[0],
      {
        version: 2,
        sql: "UPDATE notes SET content = 'partial'; COMMIT; INSERT INTO missing VALUES (1)",
      },
    ]),
  ).rejects.toThrow()
  expect(readState(databasePath)).toEqual(original)
})

test('refuses an invalid migration list before accessing storage', async () => {
  await expect(migrate(directory, [migrations[1]])).rejects.toThrow()
  expect(readdirSync(directory)).toEqual([])
})

test('keeps WAL enabled on an upgraded database', async () => {
  createVersionOne()
  await migrate(directory, migrations.slice(0, 2))
  const db = new DatabaseSync(databasePath, { readOnly: true })
  try {
    expect(db.prepare('PRAGMA journal_mode').get()?.journal_mode).toBe('wal')
  } finally {
    db.close()
  }
})

test('limits backups across failed retries and preserves unrelated files', async () => {
  createVersionOne()
  mkdirSync(backupDirectory)
  const unrelated = join(backupDirectory, 'manual.sqlite')
  writeFileSync(unrelated, 'preserve')
  for (let attempt = 0; attempt < 4; attempt++) {
    await expect(
      migrate(directory, [migrations[0], { version: 2, sql: 'INSERT INTO missing VALUES (1)' }]),
    ).rejects.toThrow()
  }
  expect(existsSync(unrelated)).toBe(true)
  expect(backups().filter((path) => path !== unrelated)).toHaveLength(3)
})

test('does not migrate an unrelated SQLite file with the same version number', async () => {
  createVersionOne()
  const db = new DatabaseSync(databasePath)
  try {
    db.exec('PRAGMA application_id = 12345')
  } finally {
    db.close()
  }
  const original = readState(databasePath)
  await expect(migrate(directory, migrations.slice(0, 2))).rejects.toThrow()
  expect(readState(databasePath)).toEqual(original)
  expect(backups()).toHaveLength(0)
})

test('can retry a failed initial migration without publishing partial data', async () => {
  await expect(
    migrate(directory, [{ version: 1, sql: 'CREATE TABLE notes(id); INVALID SQL' }]),
  ).rejects.toThrow()
  expect(existsSync(join(directory, 'database'))).toBe(false)
  expect(existsSync(join(directory, '.galpi-storage'))).toBe(false)
  await migrate(directory, migrations.slice(0, 1))
  expect(readState(databasePath).version).toBe(1)
})

test('retains the pre-upgrade schema across repeated WAL-only recovery attempts', async () => {
  createVersionOne()
  const original = readState(databasePath)
  const steps = migrations.slice(0, 2)
  await migrate(directory, steps)
  for (let i = 0; i < 4; i++) {
    const db = new DatabaseSync(databasePath)
    try {
      db.exec('PRAGMA journal_mode = DELETE')
    } finally {
      db.close()
    }
    await migrate(directory, steps)
  }
  expect(backups().map(readState)).toContainEqual(original)
  expect(backups().length).toBeLessThanOrEqual(3)
})
