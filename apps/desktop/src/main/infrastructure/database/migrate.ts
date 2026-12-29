import { randomUUID } from 'node:crypto'
import {
  chmodSync,
  closeSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  openSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { backup, constants, DatabaseSync } from 'node:sqlite'

// SQLite application_id spells GALP and distinguishes our files from unrelated schemas.
const applicationId = 0x47414c50

export type Migration = {
  version: number
  sql: string
  validate?: (db: DatabaseSync) => void
}

function verify(db: DatabaseSync) {
  if (db.prepare('PRAGMA application_id').get()?.application_id !== applicationId) {
    throw new Error('Unrecognized database')
  }
  if (
    db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
    db.prepare('PRAGMA foreign_key_check').get()
  ) {
    throw new Error('Database integrity check failed')
  }
  return Number(db.prepare('PRAGMA user_version').get()?.user_version)
}

function inspect(path: string) {
  const file = lstatSync(path)
  if (!file.isFile() || file.nlink !== 1 || !file.size) throw new Error('Invalid database file')
  for (const suffix of ['-wal', '-shm', '-journal']) {
    const sidecar = lstatSync(path + suffix, { throwIfNoEntry: false })
    if (sidecar && (!sidecar.isFile() || sidecar.nlink !== 1))
      throw new Error('Invalid database sidecar')
  }
  const reader = new DatabaseSync(path, { readOnly: true })
  try {
    return verify(reader)
  } finally {
    reader.close()
  }
}

function privateDirectory(directory: string) {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  if (!lstatSync(directory).isDirectory()) throw new Error('Invalid storage directory')
  if (process.platform !== 'win32') chmodSync(directory, 0o700)
}

async function snapshot(path: string, directory: string, version: number, walOnly: boolean) {
  privateDirectory(directory)
  const older = readdirSync(directory, { withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && /^before-\d{13}-[0-9a-f-]{36}(-wal)?\.sqlite$/.test(entry.name),
    )
    .map((entry) => entry.name)
    .sort()
    .reverse()
  const latest = older.length ? Number(older[0].slice(7, 20)) : 0
  const name =
    'before-' +
    Math.max(Date.now(), latest + 1) +
    '-' +
    randomUUID() +
    (walOnly ? '-wal.sqlite' : '.sqlite')
  const target = join(directory, name)
  const staging = mkdtempSync(join(directory, '.snapshot-'))
  const pending = join(staging, name + '.partial')
  // The writer holds BEGIN IMMEDIATE. A separate connection sees all committed WAL frames.
  try {
    const reader = new DatabaseSync(path, { readOnly: true })
    try {
      await backup(reader, pending)
    } finally {
      reader.close()
    }
    if (process.platform !== 'win32') chmodSync(pending, 0o600)
    // A retained snapshot must be usable without accompanying WAL or SHM files.
    const copy = new DatabaseSync(pending)
    try {
      copy.exec('PRAGMA journal_mode = DELETE')
      if (verify(copy) !== version) throw new Error('Backup version mismatch')
    } finally {
      copy.close()
    }
    renameSync(pending, target)
  } finally {
    rmSync(staging, { recursive: true, force: true, maxRetries: 3 })
  }
  // Count verified snapshots even when the subsequent upgrade is rolled back.
  // Repeated WAL recovery must not displace the preceding schema backup.
  let kept = 0
  for (const old of older) {
    if ((walOnly && old.endsWith('-wal.sqlite')) || kept >= 2) unlinkSync(join(directory, old))
    else kept++
  }
}

function applySql(db: DatabaseSync, sql: string) {
  // Only the runner may change transaction boundaries, version or attached files.
  const restricted: number[] = [
    constants.SQLITE_TRANSACTION,
    constants.SQLITE_SAVEPOINT,
    constants.SQLITE_ATTACH,
    constants.SQLITE_DETACH,
    constants.SQLITE_PRAGMA,
  ]
  db.setAuthorizer((action) =>
    restricted.includes(action) ? constants.SQLITE_DENY : constants.SQLITE_OK,
  )
  try {
    db.exec(sql)
  } finally {
    db.setAuthorizer(null)
  }
}

export async function migrate(root: string, migrations: readonly Migration[]): Promise<string> {
  if (
    !migrations.length ||
    migrations.some((step, i) => step.version !== i + 1 || !step.sql.trim())
  ) {
    throw new Error('Expected consecutive SQL migrations starting at version 1')
  }
  mkdirSync(root, { recursive: true, mode: 0o700 })
  if (!lstatSync(root).isDirectory()) throw new Error('Invalid environment directory')
  const directory = join(root, 'database')
  const path = join(directory, 'galpi.sqlite')
  const backups = join(directory, 'backups')
  const marker = join(root, '.galpi-storage')
  const existing = lstatSync(directory, { throwIfNoEntry: false })
  const initialized = lstatSync(marker, { throwIfNoEntry: false })
  if ((existing && !existing.isDirectory()) || (initialized && !initialized.isFile())) {
    throw new Error('Invalid database location')
  }

  // The environment root also exists on pre-database builds. The dedicated directory does not.
  const fresh = !existing && !initialized
  const version = fresh ? 0 : inspect(path)
  if (!fresh && (version < 1 || version > migrations.length)) {
    throw new Error('Unsupported database version')
  }

  if (fresh) {
    // Publish only a complete, closed database. A crash leaves no live empty database.
    const staging = mkdtempSync(join(root, '.initial-'))
    try {
      const pending = join(staging, 'galpi.sqlite')
      closeSync(openSync(pending, 'wx', 0o600))
      await upgrade(pending, backups, version, migrations)
      if (inspect(pending) !== migrations.length) throw new Error('Initial database incomplete')
      if (lstatSync(directory, { throwIfNoEntry: false })) throw new Error('Storage already exists')
      renameSync(staging, directory)
    } catch (error) {
      rmSync(staging, { recursive: true, force: true, maxRetries: 3 })
      throw error
    }
  } else {
    privateDirectory(directory)
    if (process.platform !== 'win32') chmodSync(path, 0o600)
    await upgrade(path, backups, version, migrations)
  }
  if (!initialized) writeFileSync(marker, '1\n', { flag: 'wx', mode: 0o600 })
  return path
}

async function upgrade(
  path: string,
  backups: string,
  version: number,
  migrations: readonly Migration[],
) {
  const fresh = version === 0
  const db = new DatabaseSync(path, { enableForeignKeyConstraints: true })
  try {
    const needsWal = db.prepare('PRAGMA journal_mode').get()?.journal_mode !== 'wal'
    if (version < migrations.length || needsWal) {
      db.exec('BEGIN IMMEDIATE')
      if (fresh) db.exec('PRAGMA application_id = ' + applicationId)
      if (verify(db) !== version) throw new Error('Database version changed')
      if (!fresh) migrations[version - 1].validate?.(db)
      if (!fresh) await snapshot(path, backups, version, version === migrations.length)
      for (const step of migrations.slice(version)) {
        applySql(db, step.sql)
        step.validate?.(db)
        db.exec('PRAGMA user_version = ' + step.version)
      }
      if (verify(db) !== migrations.length) throw new Error('Migration incomplete')
      db.exec('COMMIT')
      if (needsWal && db.prepare('PRAGMA journal_mode = WAL').get()?.journal_mode !== 'wal') {
        throw new Error('Could not enable WAL')
      }
    }
  } finally {
    // Closing the connection rolls back any uncommitted migration.
    db.close()
  }
}
