import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { isolatedEnv } from './environment.mjs'

const runner = fileURLToPath(new URL('../run.mjs', import.meta.url))
const config = JSON.parse(readFileSync(new URL('./launcher.fixture.json', import.meta.url), 'utf8'))

test('the project does not register automatic hooks', () => {
  assert.equal(existsSync(new URL('../../hooks.json', import.meta.url)), false)
})

test('HK-29: fixture commands report root failures without leaking diagnostics', t => {
  const cwd = mkdtempSync(join(realpathSync(tmpdir()), 'galpi PRIVATE_MARKER-'))
  t.after(() => rmSync(cwd, { recursive: true }))
  const commands = Object.values(config.hooks).map(group => group[0].hooks[0].command)
  assert.equal(new Set(commands).size, 1)
  const result = spawnSync(commands[0], {
    cwd, shell: true, input: '{}', encoding: 'utf8', timeout: 5000,
    env: { ...isolatedEnv(), GIT_DIR: join(cwd, 'missing') },
  })
  assert.equal(result.stderr, '')
  assert.equal(result.status, 0)
  assert.match(JSON.parse(result.stdout).systemMessage, /manual/i)
  assert.doesNotMatch(result.stdout, /PRIVATE_MARKER/)
})

function fixture(t) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'galpi 훅-'))
  t.after(() => rmSync(root, { recursive: true }))
  const cwd = join(root, 'nested folder')
  mkdirSync(cwd)
  const env = isolatedEnv()
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: root, env })
  function run(name, extra = {}) {
    const input = name ? JSON.stringify({ hook_event_name: name, cwd, ...extra }) : '{'
    const result = spawnSync(process.execPath, [runner], { cwd, env, input, encoding: 'utf8', timeout: 5000 })
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stderr, '')
    assert.doesNotMatch(result.stdout, /PRIVATE_MARKER|current\.md contents/)
    return JSON.parse(result.stdout)
  }
  return { root, run }
}

test('HK-29: inherited repository selectors cannot load a different checkout', t => {
  const local = fixture(t)
  const other = fixture(t)
  for (const [repo, value] of [[local, 'local'], [other, 'other']]) {
    const dir = join(repo.root, '.codex', 'hooks')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'run.mjs'), `console.log(JSON.stringify({loaded:'${value}'}))`)
  }
  const commands = Object.values(config.hooks).map(group => group[0].hooks[0].command)
  assert.equal(commands.length, 8)
  assert.equal(new Set(commands).size, 1)
  function launch(overrides) {
    const result = spawnSync(commands[0], {
      cwd: join(local.root, 'nested folder'), shell: true, input: '{}', encoding: 'utf8',
      env: { ...isolatedEnv(), ...overrides }, timeout: 5000,
    })
    assert.ifError(result.error)
    assert.equal(result.status, 0)
    assert.equal(result.stderr, '')
    return JSON.parse(result.stdout)
  }
  assert.deepEqual(launch({}), { loaded: 'local' })
  const selectors = { GIT_DIR: join(other.root, '.git'), GIT_WORK_TREE: other.root }
  for (const env of [selectors, { GIT_DIR: selectors.GIT_DIR }, { GIT_WORK_TREE: other.root }]) {
    const result = launch(env)
    assert.equal(result.loaded, undefined)
    assert.match(result.systemMessage, /manual/i)
  }
})

test('HK-04..09: missing checkpoint and stale metadata in a nested directory', t => {
  const { root, run } = fixture(t)
  assert.match(run('SessionStart', { source: 'startup' }).hookSpecificOutput.additionalContext, /cross-device/)
  const dir = join(root, '.local', 'sessions')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'current.md')
  writeFileSync(file, 'PRIVATE_MARKER\nHEAD deadbee\n')
  const context = run('SessionStart', { source: 'resume' }).hookSpecificOutput.additionalContext
  assert.match(context, /current\.md/)
  assert.match(context, /mismatch|stale/i)
  assert.match(context, /unborn|unknown/i)
  writeFileSync(file, '- 브랜치: other\n- 상태: IN_PROGRESS\nPRIVATE_MARKER')
  const other = run('SessionStart', { source: 'resume' }).hookSpecificOutput.additionalContext
  assert.match(other, /branch mismatch/i)
  assert.match(other, /IN_PROGRESS/)
})

test('HK-10..13: preserve private notes and restore only once per compact sequence', t => {
  const { root, run } = fixture(t)
  const file = join(root, '.local', 'sessions', 'current.md')
  mkdirSync(join(root, '.local', 'sessions'), { recursive: true })
  const original = 'PRIVATE_MARKER\n'
  writeFileSync(file, original)
  for (const trigger of ['manual', 'auto']) {
    assert.match(run('PreCompact', { trigger }).systemMessage, /checkpoint/i)
    assert.deepEqual(run('PostCompact', { trigger }), {})
    assert.match(run('SessionStart', { source: 'compact' }).hookSpecificOutput.additionalContext, /current\.md/)
  }
  assert.equal(readFileSync(file, 'utf8'), original)
})

test('HK-25..28: follow-up hints never demand another turn or echo tool input', t => {
  const { run } = fixture(t)
  const patch = { tool_name: 'apply_patch', tool_input: { patch: 'PRIVATE_MARKER' } }
  assert.match(run('PostToolUse', patch).hookSpecificOutput.additionalContext, /verify-changes/)
  assert.deepEqual(run('PostToolUse', { tool_name: 'Bash', tool_input: { command: 'git status' } }), {})
  assert.deepEqual(run('SessionEnd'), {})
  assert.deepEqual(run('Stop', { stop_hook_active: true }), {})
  assert.deepEqual(run('SubagentStop', { stop_hook_active: true }), {})
  assert.deepEqual(run('Stop'), {})
  for (const name of ['Stop', 'SubagentStop']) {
    const hint = run(name, { last_assistant_message: 'PRIVATE_MARKER' })
    assert.ok(hint.systemMessage)
    assert.equal(hint.decision, undefined)
  }
})

test('HK-29..31: invalid requests disclose no paths or tool arguments', t => {
  const { run } = fixture(t)
  assert.ok(run(null).systemMessage)
  assert.deepEqual(run('UnknownEvent'), {})
  assert.ok(run('PreToolUse', { tool_name: 'Bash', tool_input: null }).systemMessage)
})
