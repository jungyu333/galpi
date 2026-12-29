import type { DatabaseSync } from 'node:sqlite'
import { PrismaLibSql } from '@prisma/adapter-libsql'
import { PrismaClient } from '../../generated/prisma/client'
import profile from '../../../../prisma/migrations/0001_profile/migration.sql?raw'
import firstLaunch from '../../../../prisma/migrations/0002_first_launch/migration.sql?raw'
import project from '../../../../prisma/migrations/0003_project/migration.sql?raw'
import note from '../../../../prisma/migrations/0004_note/migration.sql?raw'
import launchTool from '../../../../prisma/migrations/0005_launch_tool/migration.sql?raw'
import { migrate } from './migrate'

function validateProfiles(db: DatabaseSync) {
  const incomplete = db
    .prepare(
      `
    SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM Profile)
    OR EXISTS (
      SELECT 1 FROM Profile p
      WHERE (SELECT COUNT(*) FROM ProfileSettings WHERE profileId = p.id) <> 1
      OR (SELECT COUNT(*) FROM Workspace WHERE profileId = p.id AND isDefault = 1) <> 1
    )
  `,
    )
    .get()
  if (incomplete) throw new Error('Incomplete local profile')
}

const migrations = [
  { version: 1, sql: profile },
  { version: 2, sql: firstLaunch, validate: validateProfiles },
  { version: 3, sql: project, validate: validateProfiles },
  { version: 4, sql: note, validate: validateProfiles },
  { version: 5, sql: launchTool, validate: validateProfiles },
]

export async function openDatabase(environmentDirectory: string) {
  const path = await migrate(environmentDirectory, migrations)
  // libSQL decodes the URI path once. Preserve native drive letters and special characters.
  const adapter = new PrismaLibSql({ url: 'file:' + encodeURIComponent(path) })
  const client = new PrismaClient({ adapter })
  const close = () => client.$disconnect()
  try {
    await client.$executeRaw`PRAGMA foreign_keys = ON`
    // A completed migration must never be mistaken for a fresh installation.
    const profiles = await client.profile.findMany({
      select: {
        settings: { select: { id: true } },
        workspaces: { where: { isDefault: true }, select: { id: true } },
      },
    })
    if (!profiles.length || profiles.some((p) => !p.settings || p.workspaces.length !== 1)) {
      throw new Error('Incomplete local profile')
    }
    return { client, close }
  } catch (error) {
    await close()
    throw error
  }
}
