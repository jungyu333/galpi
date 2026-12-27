import { randomUUID } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'

const modeSchema = z.enum(['development', 'test', 'production'])
const applicationId = 'io.github.jungyu333.galpi'

export function resolveEnvironment(mode: string, appData: string, temp = tmpdir()) {
  switch (modeSchema.parse(mode)) {
    case 'test':
      return {
        name: 'Galpi Test',
        id: applicationId + '.test.' + randomUUID(),
        directory: mkdtempSync(join(temp, 'galpi-test-')),
      }
    case 'development':
      return {
        name: 'Galpi Dev',
        id: applicationId + '.dev',
        directory: join(appData, 'Galpi Dev'),
      }
    case 'production':
      return { name: 'Galpi', id: applicationId, directory: join(appData, 'Galpi') }
  }
}
