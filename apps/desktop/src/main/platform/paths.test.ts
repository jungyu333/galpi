import { lstat, readlink, realpath } from 'node:fs/promises'
import { resolve } from 'node:path'
import { beforeEach, expect, test, vi } from 'vitest'
import { resolveDirectory, resolveLocalPath } from './paths'

vi.mock('node:fs/promises', () => ({
  lstat: vi.fn(),
  readlink: vi.fn(),
  realpath: vi.fn(),
  stat: vi.fn(),
  access: vi.fn(),
}))

const alias = resolve('alias')
const nested = resolve('folder', 'nested')
const file = resolve('file')
const links = new Map<string, string>()

beforeEach(() => {
  vi.resetAllMocks()
  links.clear()
  vi.mocked(lstat).mockImplementation(
    async (path) =>
      ({
        isSymbolicLink: () => links.has(String(path)),
        isDirectory: () => path !== file,
      }) as Awaited<ReturnType<typeof lstat>>,
  )
  vi.mocked(readlink).mockImplementation(async (path) => links.get(String(path))!)
  vi.mocked(realpath).mockImplementation(async (path) => String(path))
})

test.each([
  ['\\\\wsl$\\Ubuntu\\home', 'WSL'],
  ['\\\\?\\UNC\\server\\share', 'UNSUPPORTED_PATH'],
  ['//server/share', 'UNSUPPORTED_PATH'],
])('rejects a remote link target before following it: %s', async (target, code) => {
  links.set(alias, 'folder/nested')
  links.set(nested, target)
  await expect(resolveDirectory(resolve(alias, 'child'))).rejects.toMatchObject({ code })
  expect(readlink).toHaveBeenCalledWith(nested)
  expect(realpath).not.toHaveBeenCalled()
  expect(lstat).not.toHaveBeenCalledWith(resolve(alias, 'child'))
  expect(lstat).not.toHaveBeenCalledWith(target)
})

test('resolves a chain of absolute and relative links to a file', async () => {
  links.set(alias, nested)
  links.set(nested, '../file')
  expect(await resolveLocalPath(alias)).toBe(file)
  expect(realpath).toHaveBeenCalledWith(file)
})

test.runIf(process.platform === 'win32')('allows an extended local drive target', async () => {
  const extended = '\\\\?\\C:\\folder\\file'
  links.set(alias, extended)
  expect(await resolveLocalPath(alias)).toBe(extended)
  expect(lstat).toHaveBeenCalledWith(extended)
})

test('rejects a cyclic link without calling realpath', async () => {
  links.set(alias, 'alias')
  await expect(resolveLocalPath(alias)).rejects.toMatchObject({ code: 'GIT_FAILED' })
  expect(realpath).not.toHaveBeenCalled()
})

test('reports a missing target without following a broken link', async () => {
  links.set(alias, file)
  vi.mocked(lstat).mockImplementation(async (path) => {
    if (path === file) throw Object.assign(new Error(), { code: 'ENOENT' })
    return { isSymbolicLink: () => path === alias, isDirectory: () => true } as Awaited<
      ReturnType<typeof lstat>
    >
  })
  await expect(resolveLocalPath(alias)).rejects.toMatchObject({ code: 'MISSING' })
  expect(realpath).not.toHaveBeenCalled()
})

test('rejects a mapped drive before inspecting its first component', async () => {
  const { checkDrive } = await import('./drives')
  vi.mocked(checkDrive).mockRejectedValueOnce(new Error('UNSUPPORTED_PATH'))
  await expect(resolveLocalPath(alias)).rejects.toMatchObject({ code: 'UNSUPPORTED_PATH' })
  expect(lstat).not.toHaveBeenCalled()
})

vi.mock('./drives', () => ({
  checkDrive: vi.fn(),
  withDriveChecks: (run: () => Promise<unknown>) => run(),
}))

test('marks a metadata link through a regular file as dangling', async () => {
  links.set(alias, file + '/child')
  await expect(resolveLocalPath(alias)).rejects.toMatchObject({ code: 'MISSING', dangling: true })
})
