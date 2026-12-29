import {
  lstatSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
  mkdtempSync,
  readdirSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { prepareDirectories, resolveEnvironment } from './environment'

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

it('reports directory preparation failures without changing conflicting files or dangling links', () => {
  const path = join(root, 'Galpi')
  writeFileSync(path, 'preserve')
  const errors: string[] = []
  const report = (message: string) => errors.push(message)
  expect(() => prepareDirectories([path], report)).toThrow()
  expect(readFileSync(path, 'utf8')).toBe('preserve')
  const broken = join(root, 'Galpi Dev')
  symlinkSync(join(root, 'missing'), broken, process.platform === 'win32' ? 'junction' : 'dir')
  expect(() => prepareDirectories([broken], report)).toThrow()
  expect(lstatSync(broken).isSymbolicLink()).toBe(true)
  expect(errors).toHaveLength(2)
  expect(errors.join('')).not.toContain(root)
})

it('hides only automated test windows unless explicitly requested', async () => {
  const { shouldShowWindow } = await import('./environment')
  expect(shouldShowWindow('test', undefined)).toBe(false)
  expect(shouldShowWindow('test', '0')).toBe(false)
  expect(shouldShowWindow('test', '1')).toBe(true)
  for (const mode of ['development', 'production'])
    expect(shouldShowWindow(mode, undefined)).toBe(true)
})
