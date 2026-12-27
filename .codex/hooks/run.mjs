import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

const warning = { systemMessage: 'Galpi hook check unavailable. Verify manually before continuing.' }

function git(cwd, ...args) {
  return execFileSync('git', ['--no-optional-locks', ...args], {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 1500, maxBuffer: 65536,
  }).trim()
}

function checkpoint(root) {
  let path = root
  for (const name of ['.local', 'sessions', 'current.md']) {
    path = join(path, name)
    const info = lstatSync(path, { throwIfNoEntry: false })
    if (!info) return null
    if (info.isSymbolicLink()) throw Error()
    if (name === 'current.md' && (!info.isFile() || info.size > 65536)) throw Error()
  }
  return readFileSync(path, 'utf8')
}

function context(root) {
  const record = checkpoint(root)
  const status = git(root, 'status', '--porcelain=v2', '--branch', '--untracked-files=normal')
  const head = /^# branch\.oid ([a-f0-9]{40,64})$/m.exec(status)?.[1]
  const branch = /^# branch\.head (.+)$/m.exec(status)?.[1]
  const dirty = /^(?:1 |2 |u |\? )/m.test(status)
  const expected = record?.match(/(?:^|\n)- 현재 HEAD:[ \t]*`?([a-f0-9]{7,64})\b/i)?.[1]
    ?? record?.match(/\bHEAD[:\s]+`?([a-f0-9]{7,64})\b/i)?.[1]
  const savedBranch = record?.match(/^- 브랜치:[ \t]*`?([^`\s]+)/m)?.[1]
  const state = record?.match(/^- 상태:[ \t]*(PLANNED|IN_PROGRESS|IMPLEMENTED|VERIFIED|IN_REVIEW|DONE|BLOCKED)\s*$/m)?.[1]
  const stale = expected && !head?.startsWith(expected.toLowerCase())
  const summary = [
    'Galpi: reconcile Git, issue, PR and authorization before resuming. Never infer approval.',
    'HEAD ' + (head?.slice(0, 12) ?? 'unborn or unknown'),
    branch === 'main' ? 'main' : branch === '(detached)' ? 'detached' : 'working branch',
    dirty ? 'local changes present' : 'clean',
    record === null ? 'No checkpoint. See docs/harness/cross-device.md.'
      : 'Check .local/sessions/current.md against the current branch and HEAD.',
    stale ? 'Possible stale checkpoint: HEAD mismatch.' : '',
    savedBranch && savedBranch !== branch ? 'Checkpoint branch mismatch.' : '',
    state ? 'Recorded state (unverified): ' + state : '',
  ]
  return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: summary.filter(Boolean).join(' ') } }
}

async function handle(event) {
  const name = event.hook_event_name
  switch (name) {
    case 'SessionStart':
    case 'PreToolUse': {
      if (realpathSync(event.cwd) !== realpathSync(process.cwd())) return warning
      const root = git(event.cwd, 'rev-parse', '--show-toplevel')
      if (name === 'SessionStart') return context(root)
      const rawPatch = event.tool_name === 'apply_patch' && typeof event.tool_input === 'string'
      if (!event.tool_input || (!rawPatch && typeof event.tool_input !== 'object')) return warning
      const { preTool } = await import('./lib/policy.mjs')
      return preTool(event, root)
    }
    case 'PostToolUse': {
      const command = event.tool_input?.command
      if (event.tool_name === 'Bash' && !/\bgit\s+(add|commit|push|switch|merge|restore)\b/i.test(command)) return {}
      return { hookSpecificOutput: { hookEventName: name,
        additionalContext: 'Check the changed paths and Git state. Use verify-changes before publication.' } }
    }
    case 'PreCompact':
      return { systemMessage: 'Galpi: confirm the latest authorized checkpoint. No automatic save.' }
    case 'Stop':
    case 'SubagentStop':
      if (event.stop_hook_active || !event.last_assistant_message) return {}
      return { systemMessage: name === 'Stop'
        ? 'Galpi: check evidence and any required authorized handoff before claiming completion.'
        : 'Galpi: confirm the delegated result and any checks not run.' }
    // SessionStart(compact) supplies the context. SessionEnd cannot request another turn.
    default: return {}
  }
}

async function main() {
  const chunks = []
  let size = 0
  for await (const chunk of process.stdin) {
    size += chunk.length
    if (size > 4 * 1024 * 1024) return warning
    chunks.push(chunk)
  }
  return handle(JSON.parse(Buffer.concat(chunks).toString('utf8')))
}

process.stdout.write(JSON.stringify(await main().catch(() => warning)) + '\n')
