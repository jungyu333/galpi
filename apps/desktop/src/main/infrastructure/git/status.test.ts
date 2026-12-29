import { execFileSync } from 'node:child_process'
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { createGitExecutor } from './index'
import { parseCommit, parseHistory, parseStatus } from './status'

let directory: string
let root: string
let git: ReturnType<typeof createGitExecutor>

function run(...args: string[]) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)))
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: 'pipe',
    env: { ...env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(directory, 'config') },
  })
}

async function commit(title = '첫 커밋') {
  await writeFile(join(root, 'edit'), 'initial')
  await writeFile(join(root, 'delete'), 'initial')
  await writeFile(join(root, 'old'), 'initial')
  run('add', '.')
  run('commit', '-qm', title)
}

beforeEach(async () => {
  directory = await realpath(await mkdtemp(join(tmpdir(), 'galpi status-')))
  root = join(directory, '한글 & $()')
  await mkdir(root)
  run('init', '-q', '-b', 'main')
  run('config', 'user.name', 'Test')
  run('config', 'user.email', 'test@example.invalid')
  git = createGitExecutor()
})

afterEach(async () => {
  git.close()
  await rm(directory, { recursive: true, force: true, maxRetries: 3 })
})

test('reports the unborn branch and counts individual untracked files', async () => {
  await mkdir(join(root, 'folder'))
  await writeFile(join(root, 'folder', 'one'), '')
  await writeFile(join(root, 'folder', 'two'), '')
  expect(await git.readStatus(root)).toEqual({
    branch: 'main',
    detached: false,
    unborn: true,
    operation: null,
    ahead: null,
    lastCommit: null,
    changes: { added: 2, deleted: 0, modified: 0, conflicted: 0, total: 2 },
  })
})

test('counts each changed file once and preserves Git metadata and worktree contents', async () => {
  await commit()
  const time = Number(run('log', '-1', '--format=%ct')) * 1000
  await writeFile(join(root, 'edit'), 'staged')
  run('add', 'edit')
  await writeFile(join(root, 'edit'), 'changed again')
  run('mv', 'old', 'new')
  await unlink(join(root, 'delete'))
  await writeFile(join(root, '.git', 'info', 'exclude'), 'ignored\n')
  await writeFile(join(root, 'ignored'), '')
  await writeFile(join(root, 'untracked'), '')
  const paths = ['.git/HEAD', '.git/index', '.git/config', 'edit', 'new', 'untracked']
  const snapshot = () => Promise.all(paths.map((path) => readFile(join(root, path))))
  const before = await snapshot()
  expect(await git.readStatus(root)).toMatchObject({
    branch: 'main',
    ahead: null,
    lastCommit: { title: '첫 커밋', time, oid: run('rev-parse', 'HEAD').trim() },
    changes: { added: 1, modified: 2, deleted: 1, conflicted: 0, total: 4 },
  })
  expect(await snapshot()).toEqual(before)
})

test('reads linked worktrees separately and reports detached HEAD', async () => {
  await commit()
  const linked = join(directory, 'linked')
  run('worktree', 'add', '-q', '--detach', linked)
  await writeFile(join(linked, 'edit'), 'changed')
  expect(await git.readStatus(linked)).toMatchObject({
    branch: null,
    detached: true,
    changes: { total: 1 },
    ahead: null,
  })
  expect(await git.readStatus(root)).toMatchObject({ branch: 'main', changes: { total: 0 } })
})

test('distinguishes a missing folder from a nested directory', async () => {
  await expect(git.readStatus(join(root, 'missing'))).rejects.toMatchObject({ code: 'MISSING' })
  await mkdir(join(root, 'child'))
  await expect(git.readStatus(join(root, 'child'))).rejects.toMatchObject({ code: 'NOT_WORKTREE' })
})

test('does not run configured clean filters or fsmonitor hooks', async () => {
  await commit()
  run('config', 'filter.external.clean', 'touch executed')
  run('config', 'core.fsmonitor', 'touch executed')
  await writeFile(join(root, '.gitattributes'), 'edit filter=external\n')
  await writeFile(join(root, 'edit'), 'changed')
  await expect(git.readStatus(root)).rejects.toMatchObject({ code: 'GIT_FAILED' })
  await expect(readFile(join(root, 'executed'))).rejects.toMatchObject({ code: 'ENOENT' })
})

test('reports ahead relative to the local remote-tracking ref without fetching', async () => {
  await commit()
  run('remote', 'add', 'origin', 'https://example.invalid/repo')
  run('update-ref', 'refs/remotes/origin/main', 'HEAD')
  run('branch', '--set-upstream-to=origin/main')
  expect((await git.readStatus(root)).ahead).toBe(0)
  run('commit', '--allow-empty', '-qm', 'next')
  expect((await git.readStatus(root)).ahead).toBe(1)
  run('update-ref', '-d', 'refs/remotes/origin/main')
  expect((await git.readStatus(root)).ahead).toBeNull()
})

test.each(['merge', 'rebase'] as const)('recognizes conflicts during %s', async (operation) => {
  await commit()
  run('checkout', '-qb', 'other')
  await writeFile(join(root, 'edit'), 'other')
  run('commit', '-qam', 'other')
  run('checkout', '-q', 'main')
  await writeFile(join(root, 'edit'), 'main')
  run('commit', '-qam', 'main')
  expect(() => run(operation, 'other')).toThrow()
  expect(await git.readStatus(root)).toMatchObject({
    operation,
    changes: { conflicted: 1, total: 1 },
  })
})

test('counts a staged deletion and a recreated file at one path only once', async () => {
  await commit()
  run('rm', '-q', 'edit')
  await writeFile(join(root, 'edit'), 'recreated')
  expect((await git.readStatus(root)).changes).toEqual({
    added: 0,
    deleted: 0,
    modified: 1,
    conflicted: 0,
    total: 1,
  })
})

test('blocks a changed worktree root before reading status', async () => {
  const alias = join(directory, 'alias')
  await symlink(root, alias, process.platform === 'win32' ? 'junction' : 'dir')
  await expect(git.readStatus(alias)).rejects.toMatchObject({
    code: 'NOT_WORKTREE',
  })
})

test('skips fsmonitor hooks even when the worktree has no external filter', async () => {
  await commit()
  run('config', 'core.fsmonitor', 'touch executed')
  expect((await git.readStatus(root)).changes.total).toBe(0)
  await expect(readFile(join(root, 'executed'))).rejects.toMatchObject({ code: 'ENOENT' })
})

test('fails closed on a missing promised object without invoking the remote helper', async () => {
  await commit()
  run('config', 'remote.origin.url', 'ext::touch executed')
  run('config', 'remote.origin.promisor', 'true')
  run('config', 'protocol.ext.allow', 'always')
  const oid = run('rev-parse', 'HEAD').trim()
  await unlink(join(root, '.git', 'objects', oid.slice(0, 2), oid.slice(2)))
  await expect(git.readStatus(root)).rejects.toMatchObject({ code: 'GIT_FAILED' })
  await expect(readFile(join(root, 'executed'))).rejects.toMatchObject({ code: 'ENOENT' })
})

test('rejects a configured network ignore file before Git status', async () => {
  run('config', 'core.excludesFile', '//server/share/ignore')
  await expect(git.readStatus(root)).rejects.toMatchObject({ code: 'UNSUPPORTED_PATH' })
})

test('refuses an alternate object store before Git can follow it', async () => {
  await writeFile(join(root, '.git', 'objects', 'info', 'alternates'), '../outside\n')
  await expect(git.readStatus(root)).rejects.toMatchObject({ code: 'UNSUPPORTED_PATH' })
})

test('rejects a gitlink instead of reporting a potentially dirty submodule as clean', async () => {
  await commit()
  const oid = run('rev-parse', 'HEAD').trim()
  run('update-index', '--add', '--cacheinfo', '160000,' + oid + ',nested')
  await expect(git.readStatus(root)).rejects.toMatchObject({ code: 'UNSUPPORTED_PATH' })
})

test('does not include stash headers when status.showStash is enabled', async () => {
  await commit()
  await writeFile(join(root, 'edit'), 'stash')
  run('stash', 'push', '-q')
  run('config', 'status.showStash', 'true')
  expect((await git.readStatus(root)).changes.total).toBe(0)
})

test('rejects incomplete branch headers, malformed records and truncated commit output', () => {
  const header = '# branch.oid (initial)\0# branch.head main\0'
  for (const output of [
    '',
    header.slice(0, -1),
    header + '1 M. incomplete\0',
    header + '? \0',
    header + '# branch.ab +invalid -0\0',
    header + '2 R. N... 100644 100644 100644 a b R100 name\0',
  ]) {
    expect(() => parseStatus(output)).toThrow('GIT_FAILED')
  }
  for (const output of ['bad\0title\0', '123\0title', '123\0title\0extra\0']) {
    expect(() => parseCommit(output)).toThrow('GIT_FAILED')
  }
})

test('allows missing optional configuration files without misreporting a missing worktree', async () => {
  run('config', 'core.excludesFile', 'absent-ignore')
  run('config', 'core.attributesFile', 'absent-attributes')
  expect((await git.readStatus(root)).changes.total).toBe(0)
})

test('counts a staged rename whose destination was then deleted as one modification', async () => {
  await commit()
  run('mv', 'old', 'new')
  await unlink(join(root, 'new'))
  expect((await git.readStatus(root)).changes).toEqual({
    added: 0,
    deleted: 0,
    modified: 1,
    conflicted: 0,
    total: 1,
  })
})

test('reads a commit larger than the default child process buffer', async () => {
  const title = 'x'.repeat(1024 * 1024 + 1)
  const message = join(directory, 'message')
  await writeFile(message, title)
  run('commit', '--allow-empty', '-qF', message)
  expect((await git.readStatus(root)).lastCommit?.title.length).toBe(title.length)
})

test('always reads the commit subject as UTF-8', async () => {
  await commit()
  run('config', 'i18n.logOutputEncoding', 'UTF-16LE')
  expect((await git.readStatus(root)).lastCommit?.title).toBe('첫 커밋')
})

test('does not mistake an apply mailbox session for a rebase', async () => {
  await commit()
  const state = join(root, '.git', 'rebase-apply')
  await mkdir(state)
  await writeFile(join(state, 'applying'), '')
  expect((await git.readStatus(root)).operation).toBeNull()
  await unlink(join(state, 'applying'))
  await writeFile(join(state, 'rebasing'), '')
  expect((await git.readStatus(root)).operation).toBe('rebase')
})

test('distinguishes a branch named like the detached marker from a detached checkout', async () => {
  run('symbolic-ref', 'HEAD', 'refs/heads/(detached)')
  expect(await git.readStatus(root)).toMatchObject({
    branch: '(detached)',
    detached: false,
    unborn: true,
  })
  await commit()
  expect(await git.readStatus(root)).toMatchObject({
    branch: '(detached)',
    detached: false,
    unborn: false,
  })
  run('checkout', '--detach', '-q')
  expect(await git.readStatus(root)).toMatchObject({ branch: null, detached: true, unborn: false })
})

test.each([0, 1, 20, 21])('reads at most 20 recent commits from a history of %i', async (count) => {
  for (let i = 0; i < count; i++) {
    run(
      'commit',
      '--allow-empty',
      '--author',
      'Author ' + i + ' <test' + i + '@example.invalid>',
      '-qm',
      '갈피 | ' + i,
    )
  }
  if (count) run('checkout', '--detach', '-q')
  const expected = count
    ? run('log', '-20', '--format=%H %ct')
        .trim()
        .split(/\r?\n/)
        .map((line, index) => {
          const [oid, seconds] = line.split(' ')
          return { oid, title: '갈피 | ' + (count - index - 1), time: Number(seconds) * 1000 }
        })
    : []
  const head = await readFile(join(root, '.git', 'HEAD'))
  expect(await git.readHistory(root)).toEqual(expected)
  expect(await readFile(join(root, '.git', 'HEAD'))).toEqual(head)
})

test('rejects invalid history instead of returning a partial list', () => {
  const record = 'a'.repeat(40) + '\0' + '123\0제목\0'
  for (const output of [
    record.slice(0, -1),
    record + 'abc\0',
    record.repeat(21),
    record.replace('123', 'invalid'),
  ]) {
    expect(() => parseHistory(output)).toThrow('GIT_FAILED')
  }
})

test('rejects a history read outside the registered root and blocks alternate object stores', async () => {
  await expect(git.readHistory(join(root, '.git'))).rejects.toMatchObject({ code: 'NOT_WORKTREE' })
  await writeFile(join(root, '.git', 'objects', 'info', 'alternates'), 'elsewhere')
  await expect(git.readHistory(root)).rejects.toMatchObject({ code: 'UNSUPPORTED_PATH' })
})

test('reads only the current worktree history without modifying the index or files', async () => {
  await commit()
  const linked = join(directory, 'linked')
  run('worktree', 'add', '-q', '-b', 'linked', linked)
  run('commit', '--allow-empty', '-qm', 'Main only')
  const paths = ['.git/HEAD', '.git/index', 'edit', 'old']
  const snapshot = () => Promise.all(paths.map((path) => readFile(join(root, path))))
  const before = await snapshot()
  expect((await git.readHistory(linked)).map(({ title }) => title)).toEqual(['첫 커밋'])
  expect((await git.readHistory(root)).map(({ title }) => title)).toEqual(['Main only', '첫 커밋'])
  expect(await snapshot()).toEqual(before)
})
