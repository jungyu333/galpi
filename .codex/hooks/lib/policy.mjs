import { lstatSync } from 'node:fs'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import {
  gitRead, isMigration, overlapsMigrations, pathKey, releasedMigrations, stagedChanges, stagedTextContainsSecret,
} from './git-policy.mjs'

const reviewApproval = 'Confirm the separate approval required by AGENTS.md before publishing, merging, or releasing.'
const incompleteScan = 'The hook could not complete this check. Review the operation against AGENTS.md before proceeding.'

function deny(reason) {
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }
}

function warn(reason) {
  return { systemMessage: reason }
}

function repositoryPath(root, cwd, supplied) {
  const normalized = supplied.replaceAll('\\', '/')
  const path = relative(root, resolve(cwd, normalized)).replaceAll('\\', '/')
  if (path === '..' || path.startsWith('../') || isAbsolute(path)) return null
  return pathKey(path)
}

function privatePath(path) {
  if (!path) return false
  const file = path.split('/').at(-1)
  return path === '.local' || path.startsWith('.local/') ||
    (/^\.env(?:\.|$)/i.test(file) && file.toLowerCase() !== '.env.example') ||
    /\.(?:pem|key|p12|pfx)$/i.test(file)
}

// Recognize literal commands without evaluating shell substitutions or scripts.
function commandSegments(command) {
  const segments = []
  let words = []
  let token = ''
  let quote = ''
  let started = false
  function finishToken() {
    if (started) words.push(token)
    token = ''
    started = false
  }
  function finishSegment() {
    finishToken()
    if (words.length) segments.push(words)
    words = []
  }
  for (let i = 0; i < command.length; i++) {
    const char = command[i]
    if (quote) {
      if (char === quote) quote = ''
      else token += char
    } else if (char === '"' || char === "'") {
      started = true
      quote = char
    } else if (';&|\r\n'.includes(char)) {
      finishSegment()
    } else if (/\s/.test(char)) {
      finishToken()
    } else if (char === '#' && !started) {
      while (i + 1 < command.length && command[i + 1] !== '\n') i++
    } else {
      started = true
      token += char
    }
  }
  finishSegment()
  return segments
}

function gitOperation(words) {
  let i = 1
  while (words[i]?.startsWith('-')) {
    if (words[i] === '-c' || words[i] === '-C' ||
        ['--git-dir', '--work-tree', '--namespace', '--config-env'].includes(words[i])) {
      i += 2
    } else {
      i++
    }
  }
  return { operation: words[i], args: words.slice(i + 1), options: words.slice(1, i) }
}

function checkPush(root, args) {
  if (args.some(arg => /^(?:--force(?:-with-lease|-if-includes)?(?:=.*)?$|-[^-]*f[^-]*$|--(?:mirror|all|branches)$|\+)/.test(arg))) {
    return deny('Bulk or forced pushes require the separate review procedure in AGENTS.md.')
  }
  const positional = []
  let explicitRepository
  let deleteRefs = false
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--repo') {
      explicitRepository = args[++i]
    } else if (arg.startsWith('--repo=')) {
      explicitRepository = arg.slice('--repo='.length)
    } else if (arg === '--delete' || arg === '-d') {
      deleteRefs = true
    } else if (['--receive-pack', '--exec', '--push-option', '-o'].includes(arg)) {
      i++
    } else if (!arg.startsWith('-')) {
      positional.push(arg)
    }
  }
  const refspecs = explicitRepository ? positional : positional.slice(1)
  const protectedDestination = refspec => /^(?:refs\/heads\/)?main$/.test(refspec.split(':').at(-1))
  if (refspecs.some(spec => spec === ':' || protectedDestination(spec))) {
    return deny('Direct pushes to main are prohibited.')
  }
  if (deleteRefs) return warn('Check the branch deletion approval and reviewed ref in AGENTS.md.')
  const branch = gitRead(root, ['symbolic-ref', '--quiet', '--short', 'HEAD'])?.trim()
  if (branch === 'main' && refspecs.includes('HEAD')) return deny('Direct pushes to main are prohibited.')
  if (args.includes('--tags')) return warn(reviewApproval)
  if (refspecs.length) {
    return {}
  }
  if (branch === 'main') return deny('Direct pushes to main are prohibited.')
  const remote = explicitRepository || positional[0] ||
    (branch && gitRead(root, ['config', '--get', 'branch.' + branch + '.pushRemote'])?.trim()) ||
    gitRead(root, ['config', '--get', 'remote.pushDefault'])?.trim() ||
    (branch && gitRead(root, ['config', '--get', 'branch.' + branch + '.remote'])?.trim()) || 'origin'
  const configured = gitRead(root, ['config', '--get-all', 'remote.' + remote + '.push'])
  const mergeTarget = branch && gitRead(root, ['config', '--get-all', 'branch.' + branch + '.merge'])
  if (configured?.split(/\r?\n/).some(spec => spec.startsWith('+') || spec === ':' || protectedDestination(spec)) ||
      mergeTarget?.split(/\r?\n/).includes('refs/heads/main')) {
    return deny('The Git push configuration can update main or force a push. Use an explicit working branch destination.')
  }
  const defaultPush = gitRead(root, ['config', '--get', 'push.default'])?.trim()
  if (defaultPush === 'matching') return deny('Matching pushes can update main. Use an explicit working branch destination.')
  return branch ? {} : warn(incompleteScan)
}

function checkCommit(root, args) {
  const changes = stagedChanges(root)
  if (changes === null) return warn(incompleteScan)
  if (changes.some(({ status, path }) => status !== 'D' && privatePath(path))) {
    return deny('Remove local records or credential files from the changes to be committed.')
  }
  if (changes.some(({ path }) => isMigration(path))) {
    const released = releasedMigrations(root)
    if (released === null) return warn(incompleteScan)
    if (changes.some(({ path }) => released.has(pathKey(path)))) {
      return deny('Released SQL migrations are immutable. Add a new ordered migration.')
    }
  }
  const hasSecret = stagedTextContainsSecret(root)
  if (hasSecret === true) return deny('Remove the credential material from the staged changes before committing.')
  if (hasSecret === null) return warn(incompleteScan)
  if (args.some(arg => arg === '--all' || arg === '--include' || arg === '--only' || /^-[aio]$/.test(arg) || arg === '--')) {
    return warn('This command can commit files outside the inspected index. Review and stage the intended changes first.')
  }
  return {}
}

// Walk from the trusted root without following links or junctions.
function moveTargetKind(root, target) {
  const path = relative(root, target)
  if (!path) return 'directory'
  if (isAbsolute(path) || path === '..' || path.startsWith('..' + sep)) return null

  let current = root
  try {
    const parts = path.split(sep)
    for (const [index, part] of parts.entries()) {
      current = join(current, part)
      const entry = lstatSync(current, { throwIfNoEntry: false })
      if (!entry) return 'missing'
      if (entry.isSymbolicLink()) return null
      if (!entry.isDirectory()) return index === parts.length - 1 ? 'file' : null
    }
    return 'directory'
  } catch {
    return null
  }
}

function checkGit(words, root, cwd) {
  const { operation, args, options } = gitOperation(words)
  if (options.some(option => option.startsWith('-C') || /^--(?:git-dir|work-tree)(?:=|$)/.test(option))) {
    return ['push', 'add', 'commit'].includes(operation) ? warn(incompleteScan) : {}
  }
  if (operation === 'push') {
    const result = checkPush(root, args)
    if (result.hookSpecificOutput || result.systemMessage) return result
    if (options.some(option => option === '-c' || option.startsWith('--config-env'))) {
      return warn('Review command-specific Git configuration before pushing.')
    }
    return result
  }
  if (operation === 'reset' && args.includes('--hard')) return deny('A hard reset can discard user changes.')
  if (operation === 'clean' && !args.some(arg => arg === '--dry-run' || /^-[^-]*n/.test(arg))) {
    return deny('Git clean can discard untracked user files.')
  }
  if (['checkout', 'switch'].includes(operation) && args.some(arg => ['--force', '-f', '--discard-changes'].includes(arg))) {
    return deny('A forced branch switch can discard user changes.')
  }
  if ((operation === 'restore' && (!args.includes('--staged') || args.includes('--worktree'))) ||
      (operation === 'checkout' && args.includes('--'))) {
    return warn('Confirm approval before replacing user changes in the working tree.')
  }
  if (operation === 'add') {
    if (args.some(arg => privatePath(repositoryPath(root, cwd, arg)))) {
      return deny('Keep local records and credential files out of the index.')
    }
    if (args.some(arg => arg === '--force' || /^-[^-]*f/.test(arg))) {
      return warn('Check staged files for private records and credentials after overriding Git ignore rules.')
    }
  }
  if (operation === 'rm' || operation === 'mv') {
    const separator = args.indexOf('--')
    const optionsAndPaths = separator === -1 ? args : args.slice(0, separator)
    const paths = optionsAndPaths.filter(arg => !arg.startsWith('-'))
    if (separator !== -1) paths.push(...args.slice(separator + 1))
    if (operation === 'mv' && paths.length >= 2) {
      const target = resolve(cwd, paths.pop())
      const kind = moveTargetKind(root, target)
      if (!kind) return deny('Use a verifiable move destination inside the repository without links.')
      // A directory argument is a container, not itself a path being replaced.
      const destinations = kind === 'directory'
        ? paths.map(source => resolve(target, basename(source))) : [target]
      if (destinations.some(path => privatePath(repositoryPath(root, cwd, path)))) {
        return deny('Keep local records and credential files out of the index.')
      }
      paths.push(...destinations)
    }
    return checkMigrationPaths(root, cwd, paths, true)
  }
  if (operation === 'commit') return checkCommit(root, args)
  return {}
}

function checkMigrationPaths(root, cwd, candidates, directories = false) {
  const paths = candidates.map(candidate => repositoryPath(root, cwd, candidate))
    .filter(path => path !== null && (directories ? overlapsMigrations(path) : isMigration(path)))
  if (!paths.length) return {}
  const released = releasedMigrations(root)
  if (released === null) return warn(incompleteScan)
  if (paths.some(path => released.has(path) ||
    (directories && [...released].some(file => !path || file.startsWith(path + '/'))))) {
    return deny('Released SQL migrations are immutable. Add a new ordered migration.')
  }
  return {}
}

function checkPatch(root, cwd, patch) {
  const paths = [...patch.matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)\r?$/gm)]
    .map(match => match[1].trimEnd())
  return checkMigrationPaths(root, cwd, paths)
}

const shellFileChanges = new Set([
  'rm', 'mv', 'touch', 'del', 'ren',
  'remove-item', 'move-item', 'rename-item', 'set-content', 'add-content', 'clear-content',
  'out-file', 'tee', 'tee-object',
])

export function preTool(event, root) {
  const input = event.tool_input
  if (!input) return {}
  const cwd = event.cwd || root
  if (['apply_patch', 'Edit', 'Write'].includes(event.tool_name)) {
    const patch = typeof input === 'string' ? input : input.command ?? input.patch
    return typeof patch === 'string' ? checkPatch(root, cwd, patch) : warn(incompleteScan)
  }
  if (!['Bash', 'exec_command', 'shell_command'].includes(event.tool_name)) return {}
  if (typeof input !== 'object') return {}
  const command = input.command ?? input.cmd
  if (typeof command !== 'string') return {}
  const workdir = typeof input.workdir === 'string' ? resolve(cwd, input.workdir) : cwd
  if (repositoryPath(root, root, workdir) === null) return {}
  let result = {}
  for (const words of commandSegments(command)) {
    const executable = words[0].split(/[\\/]/).at(-1).toLowerCase().replace(/\.(?:exe|cmd)$/, '')
    if (executable === 'git') {
      const next = checkGit(words, root, workdir)
      if (next.hookSpecificOutput) return next
      if (next.systemMessage) result = next
    } else if (executable === 'gh' && (
      words[1] === 'pr' && words[2] === 'merge' ||
      words[1] === 'release' && ['create', 'edit', 'delete', 'upload'].includes(words[2])
    )) {
      result = warn(reviewApproval)
    } else if (shellFileChanges.has(executable)) {
      const next = checkMigrationPaths(root, workdir, words.slice(1))
      if (next.hookSpecificOutput) return next
      if (next.systemMessage) result = next
    }
  }
  return result
}
