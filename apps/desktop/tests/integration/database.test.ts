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
import profileSql from '../../prisma/migrations/0001_profile/migration.sql?raw'
import firstLaunchSql from '../../prisma/migrations/0002_first_launch/migration.sql?raw'
import projectSql from '../../prisma/migrations/0003_project/migration.sql?raw'
import { migrate } from '../../src/main/infrastructure/database/migrate'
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

test('initializes a local profile with WAL and foreign keys enabled on the Prisma connection', async () => {
  const { client, close } = await openDatabase(directory)
  try {
    expect(existsSync(databasePath)).toBe(true)
    const profiles = await client.profile.findMany({
      include: { workspaces: true, settings: true },
    })
    expect(profiles).toHaveLength(1)
    const [profile] = profiles
    expect(profile.displayName).toBeNull()
    expect(profile.workspaces).toHaveLength(1)
    const [workspace] = profile.workspaces
    expect(workspace).toMatchObject({
      name: '기본',
      profileId: profile.id,
      isDefault: true,
      sortOrder: 0,
      color: null,
    })
    expect(profile.settings).toMatchObject({
      profileId: profile.id,
      autoLaunch: false,
      refreshInterval: 30,
      scanDepth: 3,
      theme: 'system',
      quickPopupShortcut: null,
      noteShortcut: null,
    })
    const rows = [profile, workspace, profile.settings]
    expect(new Set(rows.map((row) => row?.id)).size).toBe(3)
    for (const row of rows) {
      expect(row?.id).toMatch(/^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i)
      expect(row?.createdAt).toBeInstanceOf(Date)
      expect(row?.updatedAt).toBeInstanceOf(Date)
      if (row) {
        const timestamp = Number.parseInt(row.id.replaceAll('-', '').slice(0, 12), 16)
        expect(Math.abs(timestamp - row.createdAt.getTime())).toBeLessThanOrEqual(1)
      }
    }
    expect(await client.$queryRaw`PRAGMA journal_mode`).toEqual([{ journal_mode: 'wal' }])
    expect(await client.$queryRaw`PRAGMA foreign_keys`).toEqual([{ foreign_keys: 1 }])
    await client.$transaction(async (tx) => {
      expect(await tx.$queryRaw`PRAGMA foreign_keys`).toEqual([{ foreign_keys: 1 }])
      await tx.workspace.create({ data: { name: 'Second', profileId: profile.id } })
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
  const profile = await first.client
    .$transaction(async (tx) => {
      const existing = await tx.profile.findFirstOrThrow()
      return tx.profile.update({ where: { id: existing.id }, data: { displayName: '갈피' } })
    })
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

function readStorageState() {
  const db = new DatabaseSync(databasePath, { readOnly: true })
  try {
    return {
      version: db.prepare('PRAGMA user_version').get()?.user_version,
      profiles: db.prepare('SELECT * FROM Profile ORDER BY id').all(),
      workspaces: db.prepare('SELECT * FROM Workspace ORDER BY id').all(),
      settings: db.prepare('SELECT * FROM ProfileSettings ORDER BY id').all(),
    }
  } finally {
    db.close()
  }
}

test.each([
  ['missing settings', 'DELETE FROM ProfileSettings'],
  ['no profiles', 'DELETE FROM ProfileSettings; DELETE FROM Workspace; DELETE FROM Profile'],
  ['only a regular workspace', 'UPDATE Workspace SET isDefault = 0'],
  [
    'a second profile without defaults',
    `INSERT INTO Profile (id, updatedAt)
    VALUES ('0190a000-0000-7000-8000-000000000001', CURRENT_TIMESTAMP)`,
  ],
])('rejects incomplete version 2 storage twice without resetting data (%s)', async (_, sql) => {
  await migrate(directory, [
    { version: 1, sql: profileSql },
    { version: 2, sql: firstLaunchSql },
  ])
  const sqlite = new DatabaseSync(databasePath)
  try {
    sqlite.exec(sql)
  } finally {
    sqlite.close()
  }
  const original = await readFile(databasePath)
  const state = readStorageState()
  expect(state.version).toBe(2)
  for (let attempt = 0; attempt < 2; attempt++) {
    await expect(openDatabase(directory).then((db) => db.close())).rejects.toThrow(
      'Incomplete local profile',
    )
    await finalizeHandles()
    expect(readStorageState()).toEqual(state)
    expect(await readFile(databasePath)).toEqual(original)
  }
})

test('upgrades version 2 with a WAL backup and preserves all existing profile data', async () => {
  await migrate(directory, [
    { version: 1, sql: profileSql },
    { version: 2, sql: firstLaunchSql },
  ])
  const writer = new DatabaseSync(databasePath)
  try {
    writer.exec(`
      UPDATE Profile SET displayName = '사용자';
      UPDATE Workspace SET name = '업무';
      UPDATE ProfileSettings SET theme = 'dark', scanDepth = 5;
    `)
    const original = readStorageState()
    const storage = await openDatabase(directory)
    await storage.close()
    await finalizeHandles()
    expect(readStorageState()).toEqual({
      ...original,
      version: 5,
      settings: original.settings.map((row) => ({
        ...row,
        defaultEditorId: null,
        defaultTerminalId: null,
      })),
    })
    const backups = join(directory, 'database', 'backups')
    const files = await readdir(backups)
    expect(files).toHaveLength(1)
    const copy = new DatabaseSync(join(backups, files[0]), { readOnly: true })
    try {
      expect(copy.prepare('PRAGMA user_version').get()?.user_version).toBe(2)
      expect(copy.prepare('SELECT * FROM ProfileSettings').all()).toEqual(original.settings)
      expect(copy.prepare('SELECT * FROM Profile').all()).toEqual(original.profiles)
      expect(copy.prepare('SELECT * FROM Workspace').all()).toEqual(original.workspaces)
    } finally {
      copy.close()
    }
  } finally {
    writer.close()
  }
})

async function createVersionThree() {
  await migrate(directory, [
    { version: 1, sql: profileSql },
    { version: 2, sql: firstLaunchSql },
    { version: 3, sql: projectSql },
  ])
}

test('upgrades version 3 with a WAL backup and preserves registered projects', async () => {
  await createVersionThree()
  const writer = new DatabaseSync(databasePath)
  try {
    writer.exec(`
      PRAGMA wal_autocheckpoint = 0;
      INSERT INTO Project (id, workspaceId, name, path, normalizedPath, updatedAt)
      SELECT '0190a000-0000-7000-8000-000000000001', id, '업무', '/root', '/root', CURRENT_TIMESTAMP
      FROM Workspace;
    `)
    const projects = writer.prepare('SELECT * FROM Project').all()
    const original = readStorageState()
    const storage = await openDatabase(directory)
    try {
      expect(readStorageState()).toEqual({
        ...original,
        version: 5,
        settings: original.settings.map((row) => ({
          ...row,
          defaultEditorId: null,
          defaultTerminalId: null,
        })),
      })
      expect(writer.prepare('SELECT * FROM Project').all()).toEqual(projects)
      expect(writer.prepare('SELECT * FROM Note').all()).toEqual([])
    } finally {
      await storage.close()
    }
    const backups = join(directory, 'database', 'backups')
    const files = await readdir(backups)
    expect(files).toHaveLength(1)
    const copy = new DatabaseSync(join(backups, files[0]), { readOnly: true })
    try {
      expect(copy.prepare('PRAGMA user_version').get()?.user_version).toBe(3)
      expect(copy.prepare('SELECT * FROM Project').all()).toEqual(projects)
    } finally {
      copy.close()
    }
  } finally {
    writer.close()
  }
})

test.each(['blocked backup', 'index conflict'])(
  'preserves the version 3 project and rolls back the note migration after a %s',
  async (failure) => {
    await createVersionThree()
    const db = new DatabaseSync(databasePath)
    try {
      db.exec(`
        INSERT INTO Project (id, workspaceId, name, path, normalizedPath, updatedAt)
        SELECT 'p', id, 'work', '/root', '/root', CURRENT_TIMESTAMP FROM Workspace;
      `)
      const original = db.prepare('SELECT * FROM Project').all()
      const state = readStorageState()
      if (failure === 'blocked backup') {
        await writeFile(join(directory, 'database', 'backups'), 'blocked')
      } else {
        // Fail after CREATE TABLE Note within the real migration.
        db.exec('CREATE INDEX Note_active_pin ON Project(name)')
      }
      await expect(openDatabase(directory)).rejects.toThrow()
      expect(readStorageState()).toEqual(state)
      expect(db.prepare('SELECT * FROM Project').all()).toEqual(original)
      expect(db.prepare("SELECT name FROM sqlite_schema WHERE name = 'Note'").get()).toBeUndefined()
    } finally {
      db.close()
    }
  },
)

test('enforces note ownership, completion consistency and one live pin per project in SQLite', async () => {
  const storage = await openDatabase(directory)
  await storage.close()
  await finalizeHandles()
  const db = new DatabaseSync(databasePath, { enableForeignKeyConstraints: true })
  try {
    db.exec(`
      INSERT INTO Project (id, workspaceId, name, path, normalizedPath, updatedAt)
      SELECT 'p', id, 'work', '/root', '/root', CURRENT_TIMESTAMP FROM Workspace;
      INSERT INTO Note (id, projectId, content, isPinned, updatedAt)
      VALUES ('first', 'p', 'one', 1, CURRENT_TIMESTAMP);
    `)
    const add = db.prepare(`
      INSERT INTO Note (id, projectId, content, isPinned, updatedAt)
      VALUES ('second', ?, 'two', 1, CURRENT_TIMESTAMP)
    `)
    expect(() => add.run('missing')).toThrow(/FOREIGN KEY constraint failed/)
    expect(() => add.run('p')).toThrow(/UNIQUE constraint failed/)
    expect(() =>
      db.exec('UPDATE Note SET isCompleted = 1, completedAt = CURRENT_TIMESTAMP'),
    ).toThrow(/CHECK constraint failed/)
    expect(() => db.exec('UPDATE Note SET isPinned = 0, isCompleted = 1')).toThrow(
      /CHECK constraint failed/,
    )
    expect(() => db.exec('UPDATE Note SET completedAt = CURRENT_TIMESTAMP')).toThrow(
      /CHECK constraint failed/,
    )
    db.exec('UPDATE Note SET deletedAt = CURRENT_TIMESTAMP')
    add.run('p')
  } finally {
    db.close()
  }
})

test.each(['blocked backup', 'failed SQL'])(
  'preserves version 2 after a %s during the project upgrade',
  async (failure) => {
    const existing = [
      { version: 1, sql: profileSql },
      { version: 2, sql: firstLaunchSql },
    ]
    await migrate(directory, existing)
    const before = readStorageState()
    if (failure === 'blocked backup') {
      await writeFile(join(directory, 'database', 'backups'), 'blocked')
      await expect(openDatabase(directory)).rejects.toThrow()
    } else {
      const sql = projectSql + '\nSELECT * FROM missing_after_project;'
      await expect(migrate(directory, [...existing, { version: 3, sql }])).rejects.toThrow(
        /missing_after_project/,
      )
    }
    expect(readStorageState()).toEqual(before)
    const db = new DatabaseSync(databasePath, { readOnly: true })
    try {
      expect(
        db.prepare("SELECT name FROM sqlite_schema WHERE name = 'Project'").get(),
      ).toBeUndefined()
    } finally {
      db.close()
    }
  },
)

test.each([false, true])(
  'rolls back a failure after seeding all three records with existing storage = %s',
  async (existing) => {
    const v1 = { version: 1, sql: profileSql }
    if (existing) await migrate(directory, [v1])
    await expect(
      migrate(directory, [
        v1,
        { version: 2, sql: firstLaunchSql + '\nSELECT * FROM missing_after_seed;' },
      ]),
    ).rejects.toThrow(/missing_after_seed/)
    expect(existsSync(databasePath)).toBe(existing)
    if (existing) {
      const db = new DatabaseSync(databasePath, { readOnly: true })
      try {
        expect(db.prepare('PRAGMA user_version').get()?.user_version).toBe(1)
        expect(db.prepare('SELECT * FROM Profile').all()).toEqual([])
        expect(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all()).toEqual([
          { name: 'Profile' },
        ])
      } finally {
        db.close()
      }
    }
    const storage = await openDatabase(directory)
    try {
      expect(await storage.client.profile.count()).toBe(1)
      expect(await storage.client.workspace.count()).toBe(1)
      expect(await storage.client.profileSettings.count()).toBe(1)
    } finally {
      await storage.close()
    }
  },
)
