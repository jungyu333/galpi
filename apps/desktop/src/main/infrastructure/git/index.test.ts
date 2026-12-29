import { execFile } from 'node:child_process'
import { access, lstat, readlink, realpath, stat } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { checkGitMetadata } from './metadata'
import { createGitExecutor } from './index'

vi.mock('node:os', async (original) => ({
  ...(await original<typeof import('node:os')>()),
  devNull: '\\\\.\\nul',
}))
vi.mock('./metadata', () => ({
  checkGitMetadata: vi.fn(),
  readStatusMetadata: async () => ({ operation: null, head: 'ref: refs/heads/main' }),
}))
vi.mock('node:child_process', () => ({ execFile: vi.fn() }))
vi.mock('node:fs/promises', () => ({
  access: vi.fn(),
  lstat: vi.fn(),
  readlink: vi.fn(),
  realpath: vi.fn(),
  stat: vi.fn(),
}))

const root = resolve('root')
const invoke = vi.mocked(execFile)
let git: ReturnType<typeof createGitExecutor>

beforeEach(() => {
  vi.resetAllMocks()
  git = createGitExecutor()
  vi.mocked(checkGitMetadata).mockResolvedValue(root)
  vi.mocked(realpath).mockResolvedValue(root)
  vi.mocked(lstat).mockResolvedValue({
    isDirectory: () => true,
    isSymbolicLink: () => false,
  } as Awaited<ReturnType<typeof lstat>>)
  vi.mocked(stat).mockResolvedValue({ isDirectory: () => true } as Awaited<ReturnType<typeof stat>>)
})

afterEach(() => {
  git.close()
  vi.unstubAllEnvs()
})

test.each([
  '\\\\wsl.localhost\\Ubuntu\\home',
  '\\\\wsl$\\Ubuntu\\home',
  '\\\\?\\UNC\\WSL$\\Ubuntu\\home',
  '//WSL.LOCALHOST/Ubuntu/home',
])('blocks WSL before filesystem and Git access for %s', async (path) => {
  expect(await git.inspect(path)).toEqual({ kind: 'error', code: 'WSL' })
  expect(realpath).not.toHaveBeenCalled()
  expect(stat).not.toHaveBeenCalled()
  expect(access).not.toHaveBeenCalled()
  expect(invoke).not.toHaveBeenCalled()
})

test('distinguishes denied access before invoking Git', async () => {
  vi.mocked(access).mockRejectedValueOnce(Object.assign(new Error(), { code: 'EACCES' }))
  expect(await git.inspect(root)).toEqual({ kind: 'error', code: 'DENIED' })
  expect(invoke).not.toHaveBeenCalled()
})

test('ignores Git environment overrides and preserves the selected folder as one argument', async () => {
  vi.stubEnv('GIT_DIR', 'elsewhere')
  vi.stubEnv('GIT_WORK_TREE', 'elsewhere')
  git.close()
  git = createGitExecutor()
  invoke.mockImplementationOnce((_file, _args, _options, callback) => {
    callback?.(null, 'true\n' + root + '\n', '')
    return {} as ReturnType<typeof execFile>
  })
  expect(await git.inspect(root)).toMatchObject({ kind: 'root', path: root })
  const [, args, options] = invoke.mock.calls[0]
  expect(args).toEqual([
    '--no-optional-locks',
    '-C',
    root,
    'rev-parse',
    '--is-inside-work-tree',
    '--show-toplevel',
  ])
  expect(options?.env).toMatchObject({
    GIT_CEILING_DIRECTORIES: dirname(root),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
  })
  expect(options?.env).not.toHaveProperty('GIT_DIR')
  expect(options?.env).not.toHaveProperty('GIT_WORK_TREE')
})

test.each([
  [{ code: 'ENOENT' }, 'GIT_UNAVAILABLE'],
  [{ killed: true }, 'TIMEOUT'],
  [{ code: 128 }, 'GIT_FAILED'],
])('maps execution failures without leaking diagnostic text', async (failure, code) => {
  invoke.mockImplementationOnce((_file, _args, _options, callback) => {
    callback?.(Object.assign(new Error('private details'), failure), '', 'private details')
    return {} as ReturnType<typeof execFile>
  })
  expect(await git.inspect(root)).toEqual({ kind: 'error', code })
  expect(invoke).toHaveBeenCalledWith(
    'git',
    expect.arrayContaining(['--no-optional-locks', '-C', root]),
    expect.objectContaining({ shell: false, timeout: 5000, killSignal: 'SIGKILL' }),
    expect.any(Function),
  )
})

test('rejects malformed and non-worktree Git output', async () => {
  for (const output of ['true\nrelative\n', 'true\n', 'false\n']) {
    invoke.mockImplementationOnce((_file, _args, _options, callback) => {
      callback?.(null, output, '')
      return {} as ReturnType<typeof execFile>
    })
    expect(await git.inspect(root)).toEqual({
      kind: 'error',
      code: output.startsWith('true') ? 'GIT_FAILED' : 'NOT_WORKTREE',
    })
  }
})

test('limits concurrent commands and cancels active and waiting work on shutdown', async () => {
  invoke.mockImplementation((_file, _args, options, callback) => {
    options?.signal?.addEventListener('abort', () => callback?.(new Error('closed'), '', ''))
    return {} as ReturnType<typeof execFile>
  })
  const pending = Array.from({ length: 6 }, () => git.inspect(root))
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(4))
  git.close()
  expect(await Promise.all(pending)).toEqual(Array(6).fill({ kind: 'error', code: 'GIT_FAILED' }))
  expect(invoke).toHaveBeenCalledTimes(4)
})

test('releases a slot for the next command after a failure', async () => {
  const finish: (() => void)[] = []
  invoke.mockImplementation((_file, _args, _options, callback) => {
    finish.push(() => callback?.(new Error('failed'), '', ''))
    return {} as ReturnType<typeof execFile>
  })
  const pending = Array.from({ length: 5 }, () => git.inspect(root))
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(4))
  finish[0]()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(5))
  for (const complete of finish.slice(1)) complete()
  expect(await Promise.all(pending)).toEqual(Array(5).fill({ kind: 'error', code: 'GIT_FAILED' }))
})

test.each(['//server/share', '\\\\?\\UNC\\server\\share', '\\\\server\\share'])(
  'rejects network paths before access: %s',
  async (path) => {
    expect(await git.inspect(path)).toEqual({ kind: 'error', code: 'UNSUPPORTED_PATH' })
    expect(realpath).not.toHaveBeenCalled()
    expect(invoke).not.toHaveBeenCalled()
  },
)

test('blocks remote targets after resolving a local alias', async () => {
  vi.mocked(lstat).mockResolvedValueOnce({
    isSymbolicLink: () => true,
  } as Awaited<ReturnType<typeof lstat>>)
  vi.mocked(readlink).mockResolvedValueOnce('//server/share')
  expect(await git.inspect(root)).toEqual({ kind: 'error', code: 'UNSUPPORTED_PATH' })
  expect(realpath).not.toHaveBeenCalled()
  expect(stat).not.toHaveBeenCalled()
  expect(invoke).not.toHaveBeenCalled()
})

vi.mock('../../platform/drives', () => ({
  checkDrive: vi.fn(),
  withDriveChecks: (run: () => Promise<unknown>) => run(),
}))

test('rejects unrepresentable discovery ceilings before invoking Git', async () => {
  const { delimiter } = await import('node:path')
  vi.mocked(checkGitMetadata).mockResolvedValueOnce(resolve('folder' + delimiter + 'other', 'repo'))
  expect(await git.inspect(root)).toEqual({ kind: 'error', code: 'UNSUPPORTED_PATH' })
  expect(invoke).not.toHaveBeenCalled()
})

test('handles CRLF records without trimming spaces in a worktree path', async () => {
  const spaced = root + ' '
  vi.mocked(realpath).mockResolvedValue(spaced)
  vi.mocked(checkGitMetadata).mockResolvedValue(spaced)
  invoke.mockImplementationOnce((_file, _args, _opts, callback) => {
    callback?.(null, 'true\r\n' + spaced + '\r\n', '')
    return {} as ReturnType<typeof execFile>
  })
  expect(await git.inspect(spaced)).toMatchObject({ kind: 'root', path: spaced })
  expect(realpath).toHaveBeenLastCalledWith(spaced)
})

test('disables mailmap lookup for commit subjects, even when a local mailmap is configured', async () => {
  const oid = 'a'.repeat(40)
  const replies = [
    'true\n' + root + '\n',
    'mailmap.file\0',
    '',
    '# branch.oid ' + oid + '\0# branch.head main\0',
    '123\0title\0',
  ]
  invoke.mockImplementation((_file, _args, _options, callback) => {
    callback?.(null, replies.shift()!, '')
    return {} as ReturnType<typeof execFile>
  })
  expect((await git.readStatus(root)).lastCommit?.title).toBe('title')
  expect(invoke.mock.calls.at(-1)?.[1]).toContain('--no-use-mailmap')
})

test('queries history with the same local-only Git safeguards as status', async () => {
  const oid = 'a'.repeat(40)
  const replies = ['true\n' + root + '\n', oid + '\n', oid + '\0' + '123\0title\0']
  invoke.mockImplementation((_file, _args, _options, callback) => {
    callback?.(null, replies.shift()!, '')
    return {} as ReturnType<typeof execFile>
  })
  expect(await git.readHistory(root)).toEqual([{ oid, title: 'title', time: 123000 }])
  for (const [, args, options] of invoke.mock.calls.slice(1)) {
    expect(args).toEqual(
      expect.arrayContaining(['--no-optional-locks', '--no-lazy-fetch', '-C', root]),
    )
    expect(options).toMatchObject({
      shell: false,
      timeout: 5000,
      maxBuffer: 8 * 1024 * 1024,
      env: {
        GIT_CEILING_DIRECTORIES: dirname(root),
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
      },
    })
  }
  expect(invoke.mock.calls.at(-1)?.[1]).toEqual(
    expect.arrayContaining(['-20', '--no-use-mailmap', '--no-show-signature', '--no-notes', oid]),
  )
})
