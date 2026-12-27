import { execFileSync } from 'node:child_process'

const migrationDirectory = 'apps/desktop/prisma/migrations'
const releaseTag = /^v[0-9]+\.[0-9]+\.[0-9]+$/

export function gitRead(root, args) {
  try {
    return execFileSync('git', ['--no-optional-locks', '--no-pager', ...args], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 2 * 1024 * 1024,
      timeout: 1500,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch {
    return null
  }
}

export function pathKey(path) {
  return process.platform === 'win32' || process.platform === 'darwin' ? path.toLowerCase() : path
}

export function isMigration(path) {
  const key = pathKey(path)
  return key.startsWith(migrationDirectory + '/') && key.endsWith('.sql')
}

export function overlapsMigrations(path) {
  const key = pathKey(path)
  return !key || key === migrationDirectory || migrationDirectory.startsWith(key + '/') ||
    key.startsWith(migrationDirectory + '/')
}

export function releasedMigrations(root) {
  const output = gitRead(root, ['tag', '--list', 'v[0-9]*'])
  if (output === null) return null
  const tags = output.split(/\r?\n/).filter(tag => releaseTag.test(tag))
  const paths = new Set()
  for (const tag of tags) {
    // Git tree path filters are case-sensitive even on a case-insensitive checkout.
    const names = gitRead(root, ['ls-tree', '-r', '-z', '--name-only', 'refs/tags/' + tag])
    if (names === null) return null
    for (const path of names.split('\0')) {
      if (isMigration(path)) paths.add(pathKey(path))
    }
  }
  return paths
}

export function stagedChanges(root) {
  const changes = gitRead(root, ['diff', '--cached', '--name-status', '--no-renames', '-z'])
  if (changes === null) return null
  const records = changes.split('\0')
  const result = []
  for (let i = 0; i + 1 < records.length; i += 2) {
    result.push({ status: records[i], path: records[i + 1] })
  }
  return result
}

export function stagedTextContainsSecret(root) {
  const diff = gitRead(root, ['diff', '--cached', '--no-ext-diff', '--no-textconv', '--no-color', '--unified=0', '--no-renames'])
  if (diff === null) return null
  const secret = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----|\bgh[pousr]_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}\b|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/
  return diff.split(/\r?\n/).some(line =>
    line.startsWith('+') && !line.startsWith('+++ ') && secret.test(line.slice(1)))
}
