import { PrismaLibSql } from '@prisma/adapter-libsql'
import { PrismaClient } from '../../generated/prisma/client'
import profile from '../../../../prisma/migrations/0001_profile/migration.sql?raw'
import firstLaunch from '../../../../prisma/migrations/0002_first_launch/migration.sql?raw'
import { migrate } from './migrate'

const migrations = [
  { version: 1, sql: profile },
  { version: 2, sql: firstLaunch },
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
