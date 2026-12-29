import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createGitExecutor } from '../../src/main/infrastructure/git'

// These fixtures must never resolve a network share, even when the guard regresses.
vi.mock('node:child_process', () => ({
  execFile: vi.fn(() => {
    throw Error('Unexpected Git invocation')
  }),
}))
let root: string
let metadata: string
let git: ReturnType<typeof createGitExecutor>
beforeEach(async () => {
  vi.clearAllMocks()
  git = createGitExecutor()
  root = await realpath(await mkdtemp(join(tmpdir(), 'galpi-boundary-')))
  metadata = join(root, 'nested', '.git')
  await mkdir(join(metadata, 'objects'), { recursive: true })
  await mkdir(join(metadata, 'refs'))
  await writeFile(join(metadata, 'HEAD'), 'ref: refs/heads/main\n')
})
afterEach(async () => {
  git.close()
  await rm(root, { recursive: true, force: true, maxRetries: 3 })
})

test.each(['', 'broken', 'ref: '])(
  'does not fall through an invalid HEAD (%s) to a parent',
  async (head) => {
    await writeFile(join(root, '.git'), 'gitdir: //server/share/metadata\n')
    await writeFile(join(metadata, 'HEAD'), head)
    expect(await git.inspect(join(root, 'nested'))).toMatchObject({ kind: 'error' })
    expect(execFile).not.toHaveBeenCalled()
  },
)

test.each([
  ['config', '[include]\n path = //server/share/config'],
  ['config.worktree', '\ufeff  [InCludEIf "gitdir:**"]\r\n Path = //server/share/config'],
  ['config', '[includeIf.gitdir:sample]\npath = ../other'],
  ['config', '[include] path = local'],
  ['config', '[core][include] path = //server/share/config'],
  ['config', '[core]\n worktree = //server/share/project'],
])('blocks unverified configuration in %s (%s)', async (file, config) => {
  await writeFile(join(metadata, file), config + '\n')
  expect(await git.inspect(join(root, 'nested'))).toEqual({
    kind: 'error',
    code: 'UNSUPPORTED_PATH',
  })
  expect(execFile).not.toHaveBeenCalled()
})

vi.mock('../../src/main/platform/drives', () => ({
  checkDrive: vi.fn(),
  withDriveChecks: (run: () => Promise<unknown>) => run(),
}))

test.each(['REF: refs/heads/main', 'ref: REFS/heads/main', 'ref: refs/heads/main'])(
  'checks both discovery candidates at the root (%s)',
  async (head) => {
    await writeFile(join(metadata, 'HEAD'), head + '\n')
    await writeFile(join(root, 'nested', 'HEAD'), 'ref: refs/heads/main\n')
    await writeFile(join(root, 'nested', 'commondir'), '//server/share/metadata\n')
    expect(await git.inspect(join(root, 'nested'))).toMatchObject({ kind: 'error' })
    expect(execFile).not.toHaveBeenCalled()
  },
)

test('a trailing backslash in a comment cannot hide the end of an alias section', async () => {
  await writeFile(
    join(metadata, 'config'),
    '[alias]\n# note \\\n[core]\nworktree = //server/share/project\n',
  )
  expect(await git.inspect(join(root, 'nested'))).toMatchObject({
    kind: 'error',
    code: 'UNSUPPORTED_PATH',
  })
  expect(execFile).not.toHaveBeenCalled()
})
