import { PrismaLibSql } from '@prisma/adapter-libsql'
import { PrismaClient } from '../../generated/prisma/client'
import profile from '../../../../prisma/migrations/0001_profile/migration.sql?raw'
import { migrate } from './migrate'

const migrations = [{ version: 1, sql: profile }]

export async function openDatabase(environmentDirectory: string) {
  const path = await migrate(environmentDirectory, migrations)
  // libSQL decodes the URI path once. Preserve native drive letters and special characters.
  const adapter = new PrismaLibSql({ url: 'file:' + encodeURIComponent(path) })
  const client = new PrismaClient({ adapter })
  const close = () => client.$disconnect()
  try {
    await client.$executeRaw`PRAGMA foreign_keys = ON`
    await client.profile.count()
    return { client, close }
  } catch (error) {
    await close()
    throw error
  }
}
