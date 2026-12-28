import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { resolveEnvironment } from './environment'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'galpi-환경 '))
})
afterEach(() => rmSync(root, { recursive: true }))

it('rejects unknown modes before touching production storage', () => {
  for (const mode of ['', 'prod', 'preview', 'Production']) {
    expect(() => resolveEnvironment(mode, root)).toThrow()
  }
  expect(readdirSync(root)).toEqual([])
})

it('keeps stable, distinct identities for development and production', () => {
  expect(resolveEnvironment('production', root)).toEqual({
    name: 'Galpi',
    id: 'io.github.jungyu333.galpi',
    directory: join(root, 'Galpi'),
  })
  expect(resolveEnvironment('development', root)).toEqual({
    name: 'Galpi Dev',
    id: 'io.github.jungyu333.galpi.dev',
    directory: join(root, 'Galpi Dev'),
  })
})

it('allocates independent test directories and identities', () => {
  const a = resolveEnvironment('test', root, root)
  const b = resolveEnvironment('test', root, root)
  expect(a.directory).not.toBe(b.directory)
  expect(a.id).not.toBe(b.id)
  expect(readdirSync(root)).toHaveLength(2)
})
