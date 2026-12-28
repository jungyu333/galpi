import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { migrate } from '../../src/main/infrastructure/database/migrate'

const failures = vi.hoisted(() => ({ backup: false, marker: false }))
vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return {
    ...fs,
    renameSync(from: string, to: string) {
      if (failures.backup && from.endsWith('.partial')) throw new Error('Backup publication failed')
      fs.renameSync(from, to)
    },
    writeFileSync(file: string, data: string, options: Parameters<typeof fs.writeFileSync>[2]) {
      if (failures.marker && file.endsWith('.galpi-storage')) throw new Error('Marker write failed')
      fs.writeFileSync(file, data, options)
    },
  }
})

let root: string
const migrations = [
  { version: 1, sql: 'CREATE TABLE example(value TEXT)' },
  { version: 2, sql: 'ALTER TABLE example ADD COLUMN extra INTEGER' },
]

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'galpi-failure-'))
})
afterEach(async () => {
  failures.marker = false
  failures.backup = false
  await rm(root, { recursive: true, force: true, maxRetries: 3 })
})

test('cleans failed backup attempts and keeps the existing version', async () => {
  const path = await migrate(root, migrations.slice(0, 1))
  failures.backup = true
  for (let i = 0; i < 2; i++)
    await expect(migrate(root, migrations)).rejects.toThrow('Backup publication failed')
  expect(await readdir(join(root, 'database', 'backups'))).toEqual([])
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    expect(db.prepare('PRAGMA user_version').get()?.user_version).toBe(1)
  } finally {
    db.close()
  }
})

test('resumes after a marker failure without rerunning committed SQL', async () => {
  failures.marker = true
  await expect(migrate(root, migrations)).rejects.toThrow('Marker write failed')
  failures.marker = false
  await migrate(root, migrations)
  expect(await readdir(root)).toContain('.galpi-storage')
})
