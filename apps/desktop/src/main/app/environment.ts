import { randomUUID } from 'node:crypto'
import { mkdtempSync, mkdirSync, lstatSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'

const modeSchema = z.enum(['development', 'test', 'production'])
const applicationId = 'io.github.jungyu333.galpi'

export function shouldShowWindow(mode: string, showTestWindow: string | undefined) {
  return mode !== 'test' || showTestWindow === '1'
}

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

export function prepareDirectories(paths: string[], report: (message: string) => void) {
  try {
    for (const path of paths) {
      mkdirSync(path, { recursive: true, mode: 0o700 })
      if (!lstatSync(path).isDirectory()) throw new Error('Invalid environment directory')
    }
  } catch {
    report(
      '앱 데이터 폴더를 준비할 수 없습니다. 원본을 삭제하거나 덮어쓰지 말고 폴더 권한, 같은 이름의 파일과 연결 설정을 확인하세요.',
    )
    throw new Error('Could not prepare environment directories')
  }
}
