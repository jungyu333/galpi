import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { checkGitMetadata } from '../../src/main/infrastructure/git/metadata'

let root: string
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'galpi metadata-')))
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 3 })
})

test.each([
  [String.raw`\\server\share\git`, 'UNSUPPORTED_PATH'],
  ['//server/share/git', 'UNSUPPORTED_PATH'],
  [String.raw`\\wsl$\Ubuntu\git`, 'WSL'],
])('rejects parent gitdir %s before Git runs', async (target, code) => {
  const child = join(root, 'src')
  await mkdir(child)
  await writeFile(join(root, '.git'), 'gitdir: ' + target + '\r\n')
  await expect(checkGitMetadata(child)).rejects.toMatchObject({ code })
})

test('validates a relative gitdir and rejects a remote commondir', async () => {
  const metadata = join(root, 'metadata')
  await mkdir(metadata)
  await writeFile(join(root, '.git'), 'gitdir: metadata\n')
  await writeFile(join(metadata, 'commondir'), '//server/share/git\n')
  await expect(checkGitMetadata(root)).rejects.toMatchObject({ code: 'UNSUPPORTED_PATH' })
})

test('follows a local metadata link and checks its commondir', async () => {
  const metadata = join(root, 'metadata')
  await mkdir(metadata)
  await symlink(metadata, join(root, '.git'), process.platform === 'win32' ? 'junction' : 'dir')
  await writeFile(join(metadata, 'commondir'), String.raw`\\server\share\git`)
  await expect(checkGitMetadata(root)).rejects.toMatchObject({ code: 'UNSUPPORTED_PATH' })
})

test('allows a local linked worktree with a relative common directory', async () => {
  const metadata = join(root, 'common', 'worktrees', 'linked')
  await mkdir(metadata, { recursive: true })
  await writeFile(join(root, '.git'), 'gitdir: common/worktrees/linked\n')
  await writeFile(join(metadata, 'commondir'), '../..\n')
  await mkdir(join(root, 'common', 'objects'))
  await mkdir(join(root, 'common', 'refs'))
  await writeFile(join(metadata, 'HEAD'), 'ref: refs/heads/main\n')
  expect(await checkGitMetadata(root)).toBe(root)
})
