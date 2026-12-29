import type { GitStatus, RecentCommit } from '../../../shared/status'
import { GitError } from './runner'

type Change = 'added' | 'modified' | 'deleted' | 'conflicted'

function invalid(): never {
  throw new GitError('GIT_FAILED')
}

function parseEntry(record: string) {
  if (record.startsWith('? ') && record.length > 2) {
    return { path: record.slice(2), change: 'added' as const }
  }
  const type = record[0]
  if (!['1', '2', 'u'].includes(type)) invalid()
  // The path may contain spaces or newlines. Only the fixed fields use spaces.
  const fields = type === '1' ? 8 : type === '2' ? 9 : 10
  let end = 0
  for (let i = 0; i < fields; i++) {
    end = record.indexOf(' ', end) + 1
    if (!end) invalid()
  }
  const path = record.slice(end)
  const xy = record.slice(2, 4)
  if (!path || !/^[.MADRCUT]{2}$/.test(xy) || xy === '..') invalid()
  let change: Change = 'modified'
  if (type === 'u') change = 'conflicted'
  else if (xy.includes('R')) change = 'modified'
  else if (xy.includes('D')) change = 'deleted'
  else if (xy.includes('A')) change = 'added'
  return { path, change }
}

export function parseStatus(output: string, headPointer?: string) {
  const records = output.split('\0')
  if (records.pop() !== '') invalid()
  const oid = records[0]?.match(/^# branch\.oid (\(initial\)|[a-f0-9]{40}|[a-f0-9]{64})$/)?.[1]
  const head = records[1]?.match(/^# branch\.head (.+)$/)?.[1]
  if (!oid || !head) invalid()
  // Porcelain also prints this marker for a real branch with the same name.
  const detached =
    head === '(detached)' && !/^ref:[ \t]*refs\/heads\/\(detached\)$/.test(headPointer ?? '')
  const unborn = oid === '(initial)'
  let ahead: number | null = null
  const files = new Map<string, Change>()
  for (let i = 2; i < records.length; i++) {
    const record = records[i]
    if (record.startsWith('# branch.upstream ')) continue
    if (record.startsWith('# branch.ab ')) {
      const match = /^# branch\.ab \+(\d+) -\d+$/.exec(record)
      if (!match || ahead !== null) invalid()
      ahead = Number(match[1])
      if (!Number.isSafeInteger(ahead)) invalid()
      continue
    }
    const { path, change } = parseEntry(record)
    // A rename has a second NUL-terminated path, even if it looks like a record.
    if (record[0] === '2' && !records[++i]) invalid()
    const previous = files.get(path)
    if (previous === 'conflicted' || change === 'conflicted') files.set(path, 'conflicted')
    else if (previous && previous !== change) files.set(path, 'modified')
    else files.set(path, change)
  }
  const changes = { added: 0, modified: 0, deleted: 0, conflicted: 0, total: files.size }
  for (const change of files.values()) changes[change]++
  return {
    oid: unborn ? null : oid,
    branch: detached ? null : head,
    detached,
    unborn,
    ahead,
    changes,
  }
}

function commitFields(seconds: string, title: string) {
  if (!/^\d+$/.test(seconds)) invalid()
  const time = Number(seconds) * 1000
  if (!Number.isSafeInteger(time)) invalid()
  return { title, time }
}

export function parseCommit(output: string): NonNullable<GitStatus['lastCommit']> {
  const match = /^(\d+)\0([^\0]*)\0$/.exec(output)
  if (!match) invalid()
  return commitFields(match[1], match[2])
}

export function parseHistory(output: string): RecentCommit[] {
  const fields = output.split('\0')
  if (fields.pop() !== '' || fields.length % 3 !== 0 || fields.length > 60) invalid()
  const commits: RecentCommit[] = []
  for (let i = 0; i < fields.length; i += 3) {
    const [oid, seconds, title] = fields.slice(i, i + 3)
    if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(oid)) invalid()
    commits.push({ oid, ...commitFields(seconds, title) })
  }
  return commits
}
