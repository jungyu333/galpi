import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { createGitExecutor } from '../../src/main/infrastructure/git'

let directory: string
let git: ReturnType<typeof createGitExecutor>

function run(...args: string[]) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)))
  return execFileSync('git', args, {
    cwd: directory,
    env: { ...env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(directory, 'config') },
    encoding: 'utf8',
  })
}

beforeEach(async () => {
  directory = await realpath(await mkdtemp(join(tmpdir(), 'galpi git-')))
  git = createGitExecutor()
})

afterEach(async () => {
  git.close()
  await rm(directory, { recursive: true, force: true, maxRetries: 3 })
})

test('resolves an empty worktree and requests confirmation only for a child folder', async () => {
  const root = join(directory, '한글 폴더 & $() # %')
  run('init', '-q', root)
  const child = join(root, 'src')
  await mkdir(child)
  expect(await git.checkVersion()).toBe(true)
  expect(await git.inspect(root)).toEqual({
    kind: 'root',
    path: root,
    normalizedPath: root,
    needsConfirmation: false,
  })
  expect(await git.inspect(child)).toEqual({
    kind: 'root',
    path: root,
    normalizedPath: root,
    needsConfirmation: true,
  })
  expect(await git.inspect(join(root, '.git'))).toEqual({ kind: 'error', code: 'NOT_WORKTREE' })
})

test('rejects missing, ordinary and bare directories', async () => {
  const bare = join(directory, 'bare')
  run('init', '-q', '--bare', bare)
  expect(await git.inspect(join(directory, 'missing'))).toEqual({ kind: 'error', code: 'MISSING' })
  for (const path of [directory, bare]) {
    expect(await git.inspect(path)).toEqual({ kind: 'error', code: 'NOT_WORKTREE' })
  }
})

test('resolves a directory link or Windows junction to the same root', async () => {
  const root = join(directory, 'root')
  const alias = join(directory, 'alias')
  run('init', '-q', root)
  await symlink(root, alias, process.platform === 'win32' ? 'junction' : 'dir')
  expect(await git.inspect(alias)).toEqual(await git.inspect(root))
  expect(await git.inspect(alias)).toMatchObject({ kind: 'root', needsConfirmation: false })
})

test('distinguishes linked worktrees and preserves HEAD, index and working files', async () => {
  const root = join(directory, 'root')
  const linked = join(directory, 'linked')
  run('init', '-q', root)
  const file = join(root, 'file.txt')
  await writeFile(file, 'initial')
  run('-C', root, 'add', 'file.txt')
  run(
    '-C',
    root,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '-qm',
    'initial',
  )
  run('-C', root, 'worktree', 'add', '-q', '--detach', linked)
  await writeFile(file, 'modified')
  const paths = [
    join(root, '.git', 'HEAD'),
    join(root, '.git', 'index'),
    file,
    join(linked, '.git'),
  ]
  const before = await Promise.all(paths.map((path) => readFile(path)))
  expect(await git.inspect(root)).toMatchObject({ kind: 'root', normalizedPath: root })
  expect(await git.inspect(linked)).toMatchObject({ kind: 'root', normalizedPath: linked })
  expect(await Promise.all(paths.map((path) => readFile(path)))).toEqual(before)
})

test('respects the filesystem case rules for root identity', async () => {
  const root = join(directory, 'Case')
  const other = join(directory, 'case')
  run('init', '-q', root)
  const alias = await git.inspect(other)
  if (alias.kind === 'error') {
    expect(alias.code).toBe('MISSING')
    run('init', '-q', other)
    expect(await git.inspect(other)).toMatchObject({ kind: 'root', normalizedPath: other })
  } else {
    expect(alias.normalizedPath).toBe(root)
  }
})

test('refuses a worktree pointing at remote metadata before starting Git', async () => {
  // The missing executable makes an accidental Git invocation observable without contacting a share.
  const { vi } = await import('vitest')
  git.close()
  vi.stubEnv('PATH', directory)
  try {
    git = createGitExecutor()
    await writeFile(join(directory, '.git'), 'gitdir: //server/share/metadata\n')
    expect(await git.inspect(directory)).toEqual({ kind: 'error', code: 'UNSUPPORTED_PATH' })
  } finally {
    vi.unstubAllEnvs()
  }
})

test.each(['.', 'sub'])(
  'blocks a remote common directory in an administrative ancestor of %s before Git',
  async (selected) => {
    const { vi } = await import('vitest')
    git.close()
    vi.stubEnv('PATH', directory)
    try {
      git = createGitExecutor()
      await mkdir(join(directory, 'sub'))
      await writeFile(join(directory, 'HEAD'), 'ref: refs/heads/main\n')
      await writeFile(join(directory, 'commondir'), '//server/share/metadata\n')
      expect(await git.inspect(join(directory, selected))).toEqual({
        kind: 'error',
        code: 'UNSUPPORTED_PATH',
      })
    } finally {
      vi.unstubAllEnvs()
    }
  },
)

test('accepts Unicode spacing in refs and harmless include text', async () => {
  const root = join(directory, 'workspace')
  run('init', '-q', root)
  run('-C', root, 'symbolic-ref', 'HEAD', 'refs/heads/한글　브랜치')
  expect(await git.inspect(root)).toMatchObject({ kind: 'root' })
  await writeFile(join(root, '.git', 'config'), '# [include]\n[custom]\n label = "[include]"\n')
  expect(await git.inspect(root)).toMatchObject({ kind: 'root' })
})

test('never registers the parent through a dangling .git link', async () => {
  run('init', '-q', directory)
  const child = join(directory, 'child')
  await mkdir(child)
  await symlink(
    join(directory, 'missing'),
    join(child, '.git'),
    process.platform === 'win32' ? 'junction' : 'dir',
  )
  expect(await git.inspect(child)).toMatchObject({ kind: 'error' })
})

test('keeps a worktree alias distinct from core.worktree', async () => {
  run('init', '-q', directory)
  run('-C', directory, 'config', 'alias.worktree', 'status')
  expect(await git.inspect(directory)).toMatchObject({ kind: 'root', path: directory })
})

test('does not read an ordinary config directory next to a project HEAD file', async () => {
  run('init', '-q', directory)
  await writeFile(join(directory, 'HEAD'), 'plain text')
  await mkdir(join(directory, 'config'))
  expect(await git.inspect(directory)).toMatchObject({ kind: 'root', path: directory })
})
