import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setImmediate } from 'node:timers/promises'
import { afterEach, beforeEach, expect, test } from 'vitest'
import profileSql from '../../prisma/migrations/0001_profile/migration.sql?raw'
import { openDatabase } from '../../src/main/infrastructure/database'
import { migrate } from '../../src/main/infrastructure/database/migrate'

let root: string
let path: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'galpi first launch-'))
  path = join(root, 'database', 'galpi.sqlite')
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 3 })
})

async function launch() {
  if (!global.gc) throw new Error('Run integration tests with --execArgv=--expose-gc')
  try {
    const { close } = await openDatabase(root)
    await close()
  } finally {
    await setImmediate()
    global.gc()
    await setImmediate()
  }
}

function withDatabase<T>(file: string, action: (db: DatabaseSync) => T) {
  const db = new DatabaseSync(file, { enableForeignKeyConstraints: true })
  try {
    return action(db)
  } finally {
    db.close()
  }
}

function readDatabase(file: string) {
  return withDatabase(file, (db) => ({
    version: db.prepare('PRAGMA user_version').get()?.user_version,
    profiles: db.prepare('SELECT * FROM Profile').all(),
  }))
}

function readDefaults() {
  return withDatabase(path, (db) => ({
    profiles: db.prepare('SELECT * FROM Profile').all(),
    workspaces: db.prepare('SELECT * FROM Workspace').all(),
    settings: db.prepare('SELECT * FROM ProfileSettings').all(),
  }))
}

function expectDefaults() {
  const { profiles, workspaces, settings } = readDefaults()
  expect(profiles).toHaveLength(1)
  const profileId = profiles[0].id
  expect(workspaces).toMatchObject([
    { profileId, name: '기본', color: null, isDefault: 1, sortOrder: 0 },
  ])
  expect(settings).toMatchObject([
    {
      profileId,
      autoLaunch: 0,
      refreshInterval: 30,
      scanDepth: 3,
      theme: 'system',
      quickPopupShortcut: null,
      noteShortcut: null,
    },
  ])
  for (const row of [profiles[0], workspaces[0], settings[0]]) {
    expect(row.id).toMatch(/^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i)
  }
}

async function createVersionOne() {
  await migrate(root, [{ version: 1, sql: profileSql }])
}

test('upgrades an empty version 1 database and initializes the local profile once', async () => {
  await createVersionOne()
  expect(readDatabase(path)).toEqual({ version: 1, profiles: [] })
  await launch()
  expect(readDatabase(path).version).toBe(2)
  expectDefaults()
  const first = readDefaults()
  await launch()
  expect(readDefaults()).toEqual(first)
})

test('preserves the existing version 1 profile and backs it up before upgrading', async () => {
  await createVersionOne()
  withDatabase(path, (db) =>
    db.exec(`INSERT INTO Profile (id, displayName, createdAt, updatedAt)
      VALUES ('0190a000-0000-7000-8000-000000000001', '기존 프로필', '2026-01-01', '2026-02-01')`),
  )
  const original = readDatabase(path)
  await launch()
  expectDefaults()
  expect(readDatabase(path)).toEqual({ ...original, version: 2 })
  const backupDirectory = join(root, 'database', 'backups')
  const backups = (await readdir(backupDirectory)).filter((file) => file.endsWith('.sqlite'))
  expect(backups).toHaveLength(1)
  expect(readDatabase(join(backupDirectory, backups[0]))).toEqual(original)
})

test('preserves multiple version 1 profiles and initializes each profile independently', async () => {
  await createVersionOne()
  withDatabase(path, (db) =>
    db.exec(`INSERT INTO Profile (id, displayName, createdAt, updatedAt) VALUES
      ('0190a000-0000-7000-8000-000000000001', '첫 번째', '2026-01-01', '2026-02-01'),
      ('0190a000-0000-7000-8000-000000000002', NULL, '2026-01-02', '2026-02-02')`),
  )
  const original = readDatabase(path)
  await launch()
  expect(readDatabase(path)).toEqual({ ...original, version: 2 })
  const first = readDefaults()
  expect(first.workspaces).toHaveLength(2)
  expect(first.settings).toHaveLength(2)
  for (const { id } of original.profiles) {
    expect(first.workspaces.filter((row) => row.profileId === id)).toMatchObject([
      { name: '기본', isDefault: 1 },
    ])
    expect(first.settings.filter((row) => row.profileId === id)).toMatchObject([
      { autoLaunch: 0, refreshInterval: 30, scanDepth: 3 },
    ])
  }
  await launch()
  expect(readDefaults()).toEqual(first)
})

test('keeps identifiers, edits and additional workspaces when the app restarts', async () => {
  await launch()
  expectDefaults()
  withDatabase(path, (db) =>
    db.exec(`
      UPDATE Profile SET displayName = '사용자';
      UPDATE Workspace SET name = '업무', color = '#123456';
      UPDATE ProfileSettings SET autoLaunch = 1, scanDepth = 5, refreshInterval = 60, theme = 'dark';
      INSERT INTO Workspace (id, profileId, name, isDefault, sortOrder, createdAt, updatedAt)
      SELECT '0190a000-0000-7000-8000-000000000002', id, '개인', 0, 1, createdAt, updatedAt FROM Profile;
    `),
  )
  const edited = readDefaults()
  await launch()
  expect(readDefaults()).toEqual(edited)
})

test('rolls back failed initialization and allows a clean retry', async () => {
  await createVersionOne()
  withDatabase(path, (db) =>
    db.exec(`CREATE TRIGGER reject_profile BEFORE INSERT ON Profile
      BEGIN SELECT RAISE(ABORT, 'Profile creation blocked'); END`),
  )
  await expect(launch()).rejects.toThrow()
  expect(readDatabase(path)).toEqual({ version: 1, profiles: [] })
  withDatabase(path, (db) => {
    expect(
      db
        .prepare("SELECT name FROM sqlite_schema WHERE name IN ('Workspace', 'ProfileSettings')")
        .all(),
    ).toEqual([])
    db.exec('DROP TRIGGER reject_profile')
  })
  await launch()
  expectDefaults()
})

test('enforces one default workspace and one settings row per profile in SQLite', async () => {
  await launch()
  expectDefaults()
  withDatabase(path, (db) => {
    expect(() =>
      db.exec(`INSERT INTO Workspace (id, profileId, name, isDefault, sortOrder, createdAt, updatedAt)
        SELECT 'another-workspace', id, '다른 공간', 1, 1, createdAt, updatedAt FROM Profile`),
    ).toThrow(/UNIQUE constraint failed/)
    expect(() =>
      db.exec(`INSERT INTO ProfileSettings
        (id, profileId, autoLaunch, refreshInterval, scanDepth, theme, createdAt, updatedAt)
        SELECT 'another-settings', id, 0, 30, 3, 'system', createdAt, updatedAt FROM Profile`),
    ).toThrow(/UNIQUE constraint failed/)
  })
})
