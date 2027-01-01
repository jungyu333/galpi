import { mkdtemp, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, inject, test } from 'vitest'
import profileSql from '../../prisma/migrations/0001_profile/migration.sql?raw'
import firstLaunchSql from '../../prisma/migrations/0002_first_launch/migration.sql?raw'
import projectSql from '../../prisma/migrations/0003_project/migration.sql?raw'
import noteSql from '../../prisma/migrations/0004_note/migration.sql?raw'
import { openDatabase } from '../../src/main/infrastructure/database'
import { migrate } from '../../src/main/infrastructure/database/migrate'
import {
  createLaunchRepository,
  saveProfileSettings,
} from '../../src/main/modules/launcher/repository'
import { createProjectRepository } from '../../src/main/modules/projects/repository'
import { createShortcutRepository } from '../../src/main/modules/shortcuts/repository'

const m2 = [
  { version: 1, sql: profileSql },
  { version: 2, sql: firstLaunchSql },
  { version: 3, sql: projectSql },
  { version: 4, sql: noteSql },
]

const editor = {
  id: 'pycharm',
  kind: 'editor',
  executable: '/tools/PyCharm',
  args: [],
} as const
const terminal = {
  id: 'terminal',
  kind: 'terminal',
  executable: '/tools/Terminal',
  args: [],
} as const

function withDatabase<T>(path: string, action: (db: DatabaseSync) => T) {
  const db = new DatabaseSync(path)
  try {
    return action(db)
  } finally {
    db.close()
  }
}

test('upgrades an M2 database without changing existing settings, project, or note data', async () => {
  const directory = await mkdtemp(join(inject('projectStorageRoot'), 'm3-upgrade-'))
  const path = await migrate(directory, m2)
  withDatabase(path, (db) => {
    db.exec(`
      UPDATE ProfileSettings SET theme = 'dark';
      INSERT INTO Project (id, workspaceId, name, path, normalizedPath, updatedAt)
        SELECT 'project', id, 'Work', '/work', '/work', CURRENT_TIMESTAMP FROM Workspace;
      INSERT INTO Note (id, projectId, content, updatedAt)
        VALUES ('note', 'project', 'Continue testing', CURRENT_TIMESTAMP);
    `)
  })
  const storage = await openDatabase(directory)
  await storage.close()
  withDatabase(path, (db) => {
    expect(db.prepare('PRAGMA user_version').get()?.user_version).toBe(5)
    expect(
      db.prepare('SELECT theme, defaultEditorId, defaultTerminalId FROM ProfileSettings').get(),
    ).toEqual({ theme: 'dark', defaultEditorId: null, defaultTerminalId: null })
    expect(db.prepare('SELECT path, lastOpenedAt FROM Project').get()).toEqual({
      path: '/work',
      lastOpenedAt: null,
    })
    expect(db.prepare('SELECT content FROM Note').get()).toEqual({ content: 'Continue testing' })
  })
  const backups = join(directory, 'database', 'backups')
  const [backup] = (await readdir(backups)).filter((file) => file.endsWith('.sqlite'))
  withDatabase(join(backups, backup), (db) => {
    expect(db.prepare('PRAGMA user_version').get()?.user_version).toBe(4)
    expect(db.prepare('SELECT content FROM Note').get()).toEqual({ content: 'Continue testing' })
  })
})

test('rolls back a failed M3 upgrade while retaining the M2 backup', async () => {
  const directory = await mkdtemp(join(inject('projectStorageRoot'), 'm3-rollback-'))
  const path = await migrate(directory, m2)
  withDatabase(path, (db) => {
    db.exec(`
      UPDATE ProfileSettings SET theme = 'light';
      ALTER TABLE ProfileSettings ADD COLUMN defaultTerminalId TEXT;
    `)
  })

  await expect(openDatabase(directory)).rejects.toThrow(/duplicate column name/i)
  withDatabase(path, (db) => {
    expect(db.prepare('PRAGMA user_version').get()?.user_version).toBe(4)
    expect(
      db.prepare("SELECT name FROM sqlite_schema WHERE name = 'LaunchTool'").get(),
    ).toBeUndefined()
    expect(db.prepare('SELECT theme FROM ProfileSettings').get()).toEqual({ theme: 'light' })
  })
  const backups = join(directory, 'database', 'backups')
  expect((await readdir(backups)).filter((file) => file.endsWith('.sqlite'))).toHaveLength(1)
})

test('persists separate defaults and clears a deleted tool reference', async () => {
  const directory = await mkdtemp(join(inject('projectStorageRoot'), 'm3-defaults-'))
  const storage = await openDatabase(directory)
  try {
    const repository = createLaunchRepository(storage.client)
    expect(await repository.defaults()).toEqual({ editor: null, terminal: null })
    await expect(repository.save('terminal', { ...editor, args: [] })).rejects.toThrow()
    await repository.save('editor', { ...editor, args: [] })
    await repository.save('terminal', { ...terminal, args: [] })
  } finally {
    await storage.close()
  }

  const reopened = await openDatabase(directory)
  try {
    const repository = createLaunchRepository(reopened.client)
    expect(await repository.defaults()).toEqual({ editor: 'pycharm', terminal: 'terminal' })
    await reopened.client.launchTool.deleteMany({ where: { key: editor.id } })
    expect(await repository.defaults()).toEqual({ editor: null, terminal: 'terminal' })
  } finally {
    await reopened.close()
  }
})

test('persists launch defaults and explicit shortcut opt-outs together across reopen', async () => {
  const directory = await mkdtemp(join(inject('projectStorageRoot'), 'settings-save-'))
  const storage = await openDatabase(directory)
  try {
    await saveProfileSettings(
      storage.client,
      { editor: { ...editor, args: [] }, terminal: { ...terminal, args: [] } },
      { quickPopup: null },
    )
    await saveProfileSettings(storage.client, {}, { note: 'Control+Alt+N' })
  } finally {
    await storage.close()
  }

  const reopened = await openDatabase(directory)
  try {
    expect(await createLaunchRepository(reopened.client).defaults()).toEqual({
      editor: 'pycharm',
      terminal: 'terminal',
    })
    expect(await createShortcutRepository(reopened.client, 'win32').read()).toEqual({
      quickPopup: null,
      note: 'Control+Alt+N',
    })
  } finally {
    await reopened.close()
  }
})

test('rolls back tool inserts and metadata changes when the settings row write fails', async () => {
  const directory = await mkdtemp(join(inject('projectStorageRoot'), 'settings-rollback-'))
  const storage = await openDatabase(directory)
  try {
    const repository = createLaunchRepository(storage.client)
    await repository.save('editor', { ...editor, args: [] })
    await storage.client.$executeRaw`
      CREATE TRIGGER reject_settings_test BEFORE UPDATE OF noteShortcut ON ProfileSettings
        BEGIN SELECT RAISE(ABORT, 'test write failure'); END
    `
    const write = () =>
      saveProfileSettings(
        storage.client,
        {
          editor: { ...editor, executable: '/tools/Replacement', args: [] },
          terminal: { ...terminal, args: [] },
        },
        { note: null },
      )
    await expect(write()).rejects.toThrow()
    expect(await repository.defaults()).toEqual({ editor: 'pycharm', terminal: null })
    expect(
      await storage.client.launchTool.findMany({ select: { key: true, executable: true } }),
    ).toEqual([{ key: editor.id, executable: editor.executable }])
    expect(await createShortcutRepository(storage.client, 'win32').read()).toEqual({
      quickPopup: 'Control+Shift+K',
      note: 'Control+Shift+J',
    })
    await storage.client.$executeRaw`DROP TRIGGER reject_settings_test`
    await write()
    expect(await repository.defaults()).toEqual({ editor: 'pycharm', terminal: 'terminal' })
    expect(await storage.client.profileSettings.findFirstOrThrow()).toMatchObject({
      quickPopupShortcut: null,
      noteShortcut: '',
    })
  } finally {
    await storage.close()
  }
})

test('SQLite rejects defaults of a different profile or tool type', async () => {
  const directory = await mkdtemp(join(inject('projectStorageRoot'), 'm3-default-scope-'))
  const storage = await openDatabase(directory)
  try {
    const repository = createLaunchRepository(storage.client)
    await repository.save('editor', { ...editor, args: [] })
    await repository.save('terminal', { ...terminal, args: [] })
  } finally {
    await storage.close()
  }
  withDatabase(join(directory, 'database', 'galpi.sqlite'), (db) => {
    db.exec(`
      INSERT INTO Profile (id, updatedAt) VALUES ('other-profile', CURRENT_TIMESTAMP);
      INSERT INTO ProfileSettings (id, profileId, updatedAt)
        VALUES ('other-settings', 'other-profile', CURRENT_TIMESTAMP);
    `)
    expect(() =>
      db.exec(`
        UPDATE ProfileSettings SET defaultTerminalId = (SELECT id FROM LaunchTool WHERE key = 'pycharm')
        WHERE profileId <> 'other-profile';
      `),
    ).toThrow(/invalid launch tool/i)
    expect(() =>
      db.exec(`
        UPDATE ProfileSettings SET defaultEditorId = (SELECT id FROM LaunchTool WHERE key = 'pycharm')
        WHERE profileId = 'other-profile';
      `),
    ).toThrow(/invalid launch tool/i)
  })
})

test('returns only owned active roots and records success without moving time backward', async () => {
  const directory = await mkdtemp(join(inject('projectStorageRoot'), 'm3-record-'))
  const { client, close } = await openDatabase(directory)
  try {
    const projects = createProjectRepository(client)
    const repository = createLaunchRepository(client)
    const path = join(directory, 'selected')
    const { project } = await projects.register({ path, normalizedPath: path })
    const otherProfile = await client.profile.create({ data: {} })
    const workspace = await client.workspace.create({
      data: { profileId: otherProfile.id, name: 'Other' },
    })
    const otherPath = join(directory, 'other')
    const other = await client.project.create({
      data: {
        workspaceId: workspace.id,
        name: 'Other',
        path: otherPath,
        normalizedPath: otherPath,
      },
    })

    expect(await repository.projectRoot(project.id)).toEqual({ path, normalizedPath: path })
    expect(await repository.projectRoot(other.id)).toBeNull()
    const now = Date.now()
    await expect(repository.record(other.id, now)).rejects.toThrow()
    expect(await client.project.findUniqueOrThrow({ where: { id: other.id } })).toMatchObject({
      lastOpenedAt: null,
    })
    await repository.record(project.id, now)
    await repository.record(project.id, now - 1)
    expect(await projects.list()).toContainEqual({ ...project, lastOpenedAt: now })

    await client.project.update({ where: { id: project.id }, data: { deletedAt: new Date() } })
    expect(await repository.projectRoot(project.id)).toBeNull()
    await expect(repository.record(project.id, now + 1)).rejects.toThrow()
  } finally {
    await close()
  }
})
