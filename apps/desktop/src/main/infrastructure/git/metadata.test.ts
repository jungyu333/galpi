import { join, resolve, sep } from 'node:path'
import { expect, test, vi } from 'vitest'
import { PathError, resolveLocalPath } from '../../platform/paths'
import { checkGitMetadata } from './metadata'

const readFile = vi.hoisted(() => vi.fn())
vi.mock('node:fs/promises', () => ({
  readFile,
  stat: () => ({ isDirectory: () => false, isFile: () => true }),
}))
vi.mock('../../platform/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/paths')>()),
  resolveLocalPath: vi.fn(),
}))

test('checks the original gitdir before resolving it against the worktree', async () => {
  const root = resolve('root')
  const remote = String.raw`\\server\share\metadata`
  vi.mocked(resolveLocalPath).mockImplementation(async (path) => {
    if (path === remote) throw new PathError('UNSUPPORTED_PATH')
    return path
  })
  readFile.mockResolvedValue('gitdir: ' + remote + '\r\n')
  await expect(checkGitMetadata(root)).rejects.toMatchObject({ code: 'UNSUPPORTED_PATH' })
  expect(resolveLocalPath).toHaveBeenCalledWith(join(root, '.git'))
  expect(resolveLocalPath).toHaveBeenCalledWith(remote)
})

test('does not read metadata when the path resolver rejects a link', async () => {
  readFile.mockClear()
  vi.mocked(resolveLocalPath).mockRejectedValueOnce(new PathError('UNSUPPORTED_PATH'))
  await expect(checkGitMetadata(resolve('root'))).rejects.toMatchObject({
    code: 'UNSUPPORTED_PATH',
  })
  expect(readFile).not.toHaveBeenCalled()
})

test('checks intermediate links before processing parent segments', async () => {
  const root = resolve('root')
  const path = [root, 'link', '..', 'metadata'].join(sep)
  readFile.mockResolvedValue('gitdir: link/../metadata\n')
  vi.mocked(resolveLocalPath).mockImplementation(async (candidate) => {
    if (candidate.replaceAll('/', sep) === path) throw new PathError('UNSUPPORTED_PATH')
    if (candidate.endsWith('commondir')) throw new PathError('MISSING')
    return candidate
  })
  await expect(checkGitMetadata(root)).rejects.toMatchObject({ code: 'UNSUPPORTED_PATH' })
})

test('checks intermediate links before reducing a relative parent component', async () => {
  const root = resolve('root')
  vi.mocked(resolveLocalPath).mockImplementation(async (path) => {
    if (path.includes('alias')) throw new PathError('UNSUPPORTED_PATH')
    return path
  })
  readFile.mockResolvedValue('gitdir: alias/../metadata\n')
  await expect(checkGitMetadata(root)).rejects.toMatchObject({ code: 'UNSUPPORTED_PATH' })
})

test.each(['EACCES', 'EPERM'])(
  'maps metadata read failures to denied access (%s)',
  async (code) => {
    vi.mocked(resolveLocalPath).mockImplementation(async (path) => path)
    readFile.mockRejectedValueOnce(Object.assign(new Error('private'), { code }))
    await expect(checkGitMetadata(resolve('root'))).rejects.toMatchObject({ code: 'DENIED' })
  },
)
