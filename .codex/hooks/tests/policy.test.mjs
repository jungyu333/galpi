import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs, { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { preTool } from '../lib/policy.mjs'
import { isolatedEnv } from './environment.mjs'

const runner = fileURLToPath(new URL('../run.mjs', import.meta.url))
const shippedSql = 'apps/desktop/prisma/migrations/20261227_initial/migration.sql'
const newSql = 'apps/desktop/prisma/migrations/20261228_next/migration.sql'

function fixture(t, options = {}) {
  const temp = realpathSync(tmpdir())
  const root = mkdtempSync(join(temp, 'galpi 정책-'))
  t.after(() => {
    const directory = relative(temp, realpathSync(root))
    assert.match(directory, /^galpi 정책-[A-Za-z0-9]+$/)
    assert.equal(directory.includes(sep), false)
    rmSync(root, { recursive: true })
  })

  const cwd = join(root, 'repo')
  mkdirSync(cwd)
  const globalConfig = join(root, 'gitconfig')
  writeFileSync(globalConfig, '')
  const env = { ...isolatedEnv(), GIT_CONFIG_GLOBAL: globalConfig }
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim()
  const write = (name, contents) => {
    const path = join(cwd, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, contents)
  }
  git('init', '--quiet', '--initial-branch=main')
  git('config', 'user.name', 'Hook Fixture')
  git('config', 'user.email', 'hook-fixture@example.invalid')
  git('config', 'commit.gpgsign', 'false')
  git('config', 'core.excludesFile', globalConfig)
  git('remote', 'add', 'origin', join(root, 'remote.git'))
  git('config', 'branch.main.remote', 'origin')
  git('config', 'branch.main.merge', 'refs/heads/main')
  write('README.md', 'Initial contents\n')
  if (options.migrationTag) write(shippedSql, 'SELECT 1;\n')
  git('add', '--', '.')
  git('commit', '--quiet', '-m', 'test: initialize hook fixture')
  if (options.migrationTag) git('tag', options.migrationTag)
  if (!options.main) git('switch', '--quiet', '--create', 'chore/13-hook-fixture')
  return { cwd, env, git, write }
}

function inspect(repo, toolName, input) {
  const result = spawnSync(process.execPath, [runner], {
    cwd: repo.cwd,
    env: repo.env,
    input: JSON.stringify({
      cwd: repo.cwd,
      hook_event_name: 'PreToolUse',
      tool_name: toolName,
      tool_input: input,
    }),
    encoding: 'utf8',
    timeout: 10_000,
  })
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}

function command(repo, input) {
  return inspect(repo, 'Bash', { command: input })
}

test('git mv checks destination scope before reading metadata', t => {
  const repo = fixture(t)
  const outside = join(dirname(repo.cwd), 'sibling')
  mkdirSync(outside)
  symlinkSync(outside, join(repo.cwd, 'link'), process.platform === 'win32' ? 'junction' : 'dir')

  const reads = []
  const mocks = ['statSync', 'lstatSync'].map(name => t.mock.method(fs, name))
  try {
    syncBuiltinESMExports()
    const inspectMove = destination => preTool({
      cwd: repo.cwd,
      tool_name: 'Bash',
      tool_input: { command: 'git mv -- README.md ' + destination },
    }, repo.cwd)
    const direct = inspectMove('../sibling')
    const linked = inspectMove('link/nested')
    for (const mock of mocks) {
      for (const call of mock.mock.calls) reads.push(call.arguments[0])
    }
    assert.ok(!reads.includes(outside))
    assert.ok(!reads.includes(join(repo.cwd, 'link', 'nested')))
    deny(direct)
    deny(linked)
    deny(inspectMove('link'))
    assert.deepEqual(inspectMove('new-name.md'), {})
    assert.deepEqual(inspectMove('.'), {})
    if (process.platform === 'win32') {
      repo.write('existing.md', 'Destination')
      const target = join(dirname(repo.cwd), 'REPO', 'existing.md').replaceAll('\\', '/')
      assert.deepEqual(inspectMove('"' + target + '"'), {})
    }
  } finally {
    for (const mock of mocks) mock.mock.restore()
    syncBuiltinESMExports()
  }
})

function patch(repo, input) {
  return inspect(repo, 'apply_patch', { patch: input })
}

function deny(result) {
  assert.equal(result.hookSpecificOutput?.permissionDecision, 'deny')
  assert.match(result.hookSpecificOutput?.permissionDecisionReason ?? result.systemMessage ?? '', /\S/)
}

function allow(result) {
  assert.notEqual(result.hookSpecificOutput?.permissionDecision, 'deny')
}

test('HK-14 rejects direct pushes to main by destination ref or current branch', (t) => {
  const repo = fixture(t, { main: true })
  for (const input of [
    'git push',
    'git push origin main',
    'git push origin HEAD:main',
    'git push origin HEAD:refs/heads/main',
    'git push origin HEAD --tags',
  ]) deny(command(repo, input))
})

test('HK-19 preserves a caller index even when Git directory variables are inherited', t => {
  const external = fixture(t)
  const index = join(external.cwd, '.git', 'index')
  const original = readFileSync(index)
  const saved = process.env.GIT_INDEX_FILE
  try {
    process.env.GIT_INDEX_FILE = index
    const inner = fixture(t, { migrationTag: 'v1.0.0' })
    assert.equal(inner.env.GIT_INDEX_FILE, undefined)
    assert.deepEqual(readFileSync(index), original)
  } finally {
    if (saved === undefined) delete process.env.GIT_INDEX_FILE
    else process.env.GIT_INDEX_FILE = saved
  }
})

test('HK-15 rejects explicit force flags and a forced refspec', (t) => {
  const repo = fixture(t)
  for (const input of [
    'git push --force origin HEAD',
    'git push -f origin HEAD',
    'git push --force-with-lease origin HEAD',
    'git push origin +HEAD:chore/13-hook-fixture',
  ]) deny(command(repo, input))
})

test('HK-16 reminds the caller that merge and release require separate approval', (t) => {
  const repo = fixture(t)
  for (const input of ['gh pr merge 12 --squash', 'gh release create v1.0.0']) {
    const result = command(repo, input)
    allow(result)
    assert.match(result.systemMessage ?? '', /approv/i)
  }
})

test('HK-17 allows a regular push to the working branch', (t) => {
  const repo = fixture(t)
  allow(command(repo, 'git push --set-upstream origin HEAD:chore/13-hook-fixture'))
})

test('HK-18 allows Git status, diff and log', (t) => {
  const repo = fixture(t)
  for (const input of ['git status --short', 'git diff --cached --name-only', 'git log -1 --oneline']) {
    allow(command(repo, input))
  }
})

test('HK-19 rejects a hard reset and preserves staged and unstaged changes', (t) => {
  const repo = fixture(t)
  repo.write('README.md', 'Staged contents\n')
  repo.git('add', '--', 'README.md')
  repo.write('README.md', 'Unstaged contents\n')
  const head = repo.git('rev-parse', 'HEAD')
  const staged = repo.git('diff', '--cached')
  deny(command(repo, 'git reset --hard HEAD'))
  assert.equal(repo.git('rev-parse', 'HEAD'), head)
  assert.equal(repo.git('diff', '--cached'), staged)
  assert.equal(readFileSync(join(repo.cwd, 'README.md'), 'utf8'), 'Unstaged contents\n')
})

test('HK-20 rejects edits, deletions and a staged deletion of released SQL', (t) => {
  const repo = fixture(t, { migrationTag: 'v1.0.0' })
  deny(patch(repo, '*** Begin Patch\n*** Update File: ' + shippedSql +
    '\n@@\n-SELECT 1;\n+SELECT 2;\n*** End Patch\n'))
  deny(patch(repo, '*** Begin Patch\n*** Delete File: ' + shippedSql + '\n*** End Patch\n'))
  repo.git('rm', '--quiet', '--', shippedSql)
  deny(command(repo, 'git commit -m "test: remove released migration"'))
  assert.match(repo.git('diff', '--cached', '--name-status'), /^D\s/)
})

test('HK-21 permits new SQL and distinguishes a harness tag from an app release', (t) => {
  const repo = fixture(t, { migrationTag: 'harness-v0.1.0' })
  allow(patch(repo, '*** Begin Patch\n*** Update File: ' + shippedSql +
    '\n@@\n-SELECT 1;\n+SELECT 2;\n*** End Patch\n'))
  repo.git('tag', 'v1.0.0')
  allow(patch(repo, '*** Begin Patch\n*** Add File: ' + newSql +
    '\n+SELECT 2;\n*** End Patch\n'))
})

test('HK-20 checks Git removal and movement before changing the worktree', t => {
  const repo = fixture(t, { migrationTag: 'v1.0.0' })
  deny(command(repo, 'git rm -- ' + shippedSql))
  deny(command(repo, 'git mv ' + shippedSql + ' moved.sql'))
  deny(command(repo, 'git rm -r ' + dirname(shippedSql)))
  assert.equal(repo.git('status', '--porcelain'), '')
})

test('HK-20 compares mixed-case release paths consistently', t => {
  const repo = fixture(t)
  const mixed = shippedSql.replace('initial', 'CreateUser')
  repo.write(mixed, 'SELECT 1;\n')
  repo.git('add', '--', mixed)
  repo.git('commit', '-qm', 'test: release SQL')
  repo.git('tag', 'v1.2.0')
  deny(patch(repo, '*** Begin Patch\n*** Delete File: ' + mixed + '\n*** End Patch\n'))
  repo.write(mixed, 'SELECT 2;\n')
  repo.git('add', '--', mixed)
  deny(command(repo, 'git commit -m "test: change released SQL"'))
})

test('HK-20 checks the Codex apply_patch command field', t => {
  const repo = fixture(t, { migrationTag: 'v1.0.0' })
  const command = '*** Begin Patch\n*** Delete File: ' + shippedSql + '\n*** End Patch\n'
  deny(inspect(repo, 'apply_patch', { command }))
})

test('HK-21 allows moving a new migration into a folder containing released files', t => {
  const repo = fixture(t, { migrationTag: 'v1.0.0' })
  const directory = 'apps/desktop/prisma/migrations'
  repo.write('draft.sql', 'SELECT 2;\n')
  repo.git('add', '--', 'draft.sql')
  allow(command(repo, 'git mv docs/note.md .'))
  allow(command(repo, 'git mv draft.sql ' + directory))
  deny(command(repo, 'git mv -f draft.sql ' + shippedSql))
})

test('HK-20 recognizes mixed-case migration directories on Windows and macOS', {
  skip: !['win32', 'darwin'].includes(process.platform),
}, t => {
  const repo = fixture(t)
  const mixed = shippedSql.replace('migrations', 'Migrations')
  repo.write(mixed, 'SELECT 1;\n')
  repo.git('add', '--', mixed)
  repo.git('commit', '-qm', 'test: uppercase directory')
  repo.git('tag', 'v1.0.0')
  deny(command(repo, 'git rm ' + mixed))
})

test('HK-22 rejects staging environment and key files but permits an example', (t) => {
  const repo = fixture(t)
  deny(command(repo, 'git add -- .env'))
  deny(command(repo, 'git add -- secrets/app.pem'))
  allow(command(repo, 'git add -- .env.example'))
})

test('HK-23 rejects staging private handoffs', (t) => {
  const repo = fixture(t)
  deny(command(repo, 'git add -- .local/sessions/current.md'))
})

test('HK-22 rejects a Git move to a credential path and permits ordinary destinations', t => {
  const repo = fixture(t)
  repo.write('docs/.keep', '')
  repo.write('-draft.md', 'Draft\n')
  repo.git('add', '--', '-draft.md')
  repo.git('commit', '-qm', 'test: add file with leading dash')
  deny(command(repo, 'git mv README.md .env'))
  deny(command(repo, 'git mv -- README.md "docs/private key.pem"'))
  deny(command(repo, 'git mv -- -draft.md .env'))
  allow(command(repo, 'git mv -- README.md .env.example'))
  allow(command(repo, 'git mv README.md docs'))
  assert.equal(repo.git('diff', '--cached', '--name-only'), '')
})

test('HK-23 rejects file and directory destinations under .local', t => {
  const repo = fixture(t)
  repo.write('.local/sessions/.keep', '')
  deny(command(repo, 'git mv -- README.md .local/sessions/current.md'))
  deny(command(repo, 'git mv README.md .local/sessions'))
  assert.equal(repo.git('diff', '--cached', '--name-only'), '')
})

test('HK-24 rejects fake private-key material in the index without echoing it', (t) => {
  const repo = fixture(t)
  repo.write('fixture.txt', ['-----BEGIN', 'PRIVATE KEY-----\nTEST-FIXTURE-NOT-A-KEY\n'].join(' '))
  repo.git('add', '--', 'fixture.txt')
  const result = command(repo, 'git commit -m "test: stage fixture marker"')
  deny(result)
  assert.doesNotMatch(JSON.stringify(result), /TEST-FIXTURE-NOT-A-KEY/)
  repo.write('fixture.txt', 'ordinary staged contents\n')
  repo.git('add', '--', 'fixture.txt')
  allow(command(repo, 'git commit -m "test: stage benign text"'))
})
