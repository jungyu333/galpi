import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { GitStatus } from '../../../shared/status'
import { GitError } from '../../infrastructure/git/runner'
import { PathError } from '../../platform/paths'
import { createStatusService } from './service'

const status: GitStatus = {
  branch: 'main',
  detached: false,
  unborn: false,
  operation: null,
  ahead: 0,
  changes: { added: 0, modified: 0, deleted: 0, conflicted: 0, total: 0 },
  lastCommit: { title: 'Initial', time: 1000 },
}
const projects = Array.from({ length: 50 }, (_, index) => ({
  id: String(index),
  path: '/repo/' + index,
}))

function pendingRead() {
  let resolve!: (value: GitStatus) => void
  let reject!: (error: Error) => void
  const promise = new Promise<GitStatus>((success, failure) => {
    resolve = success
    reject = failure
  })
  return { promise, resolve, reject }
}

it('refreshes on a second window opening and polls until both windows hide', async () => {
  const read = vi.fn(async () => status)
  const service = createStatusService(read, vi.fn())
  service.sync(projects.slice(0, 1))
  service.setVisible(true)
  await vi.advanceTimersByTimeAsync(1000)
  service.setVisible(true, 'popup')
  await vi.advanceTimersByTimeAsync(0)
  expect(read).toHaveBeenCalledTimes(2)
  service.setVisible(false)
  await vi.advanceTimersByTimeAsync(30000)
  expect(read).toHaveBeenCalledTimes(3)
  service.setVisible(false, 'popup')
  await vi.advanceTimersByTimeAsync(60000)
  expect(read).toHaveBeenCalledTimes(3)
  service.close()
})

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

it('refreshes on open and every 30 seconds only while visible, keeping cached results', async () => {
  const read = vi.fn(async () => status)
  const service = createStatusService(read, vi.fn())
  service.sync(projects)
  await vi.advanceTimersByTimeAsync(60000)
  expect(read).not.toHaveBeenCalled()
  service.setVisible(true)
  await vi.advanceTimersByTimeAsync(0)
  expect(read).toHaveBeenCalledTimes(50)
  const updatedAt = Date.now()
  expect(service.get('0')).toEqual({ id: '0', status, updatedAt, refreshing: false, error: null })
  service.setVisible(true)
  await vi.advanceTimersByTimeAsync(29999)
  expect(read).toHaveBeenCalledTimes(50)
  await vi.advanceTimersByTimeAsync(1)
  expect(read).toHaveBeenCalledTimes(100)
  service.setVisible(false)
  await vi.advanceTimersByTimeAsync(90000)
  expect(read).toHaveBeenCalledTimes(100)
  service.setVisible(true)
  expect(service.get('0')).toMatchObject({ status, refreshing: true })
  await vi.advanceTimersByTimeAsync(0)
  expect(read).toHaveBeenCalledTimes(150)
  service.close()
  expect(vi.getTimerCount()).toBe(0)
})

it('skips fresh results on a periodic tick and retries failures immediately on the next tick', async () => {
  const read = vi.fn(async () => status)
  const service = createStatusService(read, vi.fn())
  service.sync(projects.slice(0, 2))
  service.setVisible(true)
  await vi.advanceTimersByTimeAsync(29_000)
  service.refresh('0')
  read.mockRejectedValueOnce(new GitError('TIMEOUT'))
  service.refresh('1')
  await vi.advanceTimersByTimeAsync(1000)
  expect(read).toHaveBeenCalledTimes(5)
  expect(read).toHaveBeenLastCalledWith('/repo/1')
  expect(service.get('1')?.error).toBeNull()
  await vi.advanceTimersByTimeAsync(30_000)
  expect(read).toHaveBeenCalledTimes(7)
  service.close()
})

it('keeps a 30 second cadence when a read completes after its request time', async () => {
  const read = vi.fn(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100))
    return status
  })
  const service = createStatusService(read, vi.fn())
  service.sync(projects.slice(0, 1))
  service.setVisible(true)
  await vi.advanceTimersByTimeAsync(60_100)
  expect(read).toHaveBeenCalledTimes(3)
  expect(service.get('0')?.updatedAt).toBe(Date.now())
  service.close()
})

it('delivers independent results and reprioritizes queued reads across 50 projects', async () => {
  const slow = pendingRead()
  const read = vi.fn(async (path: string) => (path === projects[0].path ? slow.promise : status))
  const notify = vi.fn()
  const service = createStatusService(read, notify)
  service.sync(projects)
  service.setVisible(true)
  service.prioritize('49', ['48'])
  service.refresh('47')
  service.refresh('47')
  service.refresh('0')
  await vi.advanceTimersByTimeAsync(0)
  expect(read.mock.calls.slice(4, 7)).toEqual([['/repo/47'], ['/repo/49'], ['/repo/48']])
  expect(read).toHaveBeenCalledTimes(50)
  expect(service.get('0')).toMatchObject({ refreshing: true, status: null })
  expect(service.get('49')).toMatchObject({ refreshing: false, status })
  expect(notify).toHaveBeenCalledWith('49')
  slow.reject(new GitError('TIMEOUT'))
  await vi.advanceTimersByTimeAsync(0)
  expect(service.get('0')).toMatchObject({ refreshing: false, error: 'TIMEOUT' })
  service.close()
})

it('refreshes on registration and manual request, retains the last success on failure and retries', async () => {
  const read = vi.fn(async () => status)
  const service = createStatusService(read, vi.fn())
  service.register(projects[0])
  await vi.advanceTimersByTimeAsync(0)
  const updatedAt = Date.now()
  await vi.advanceTimersByTimeAsync(1)
  read.mockRejectedValueOnce(new PathError('MISSING'))
  service.refresh('0')
  await vi.advanceTimersByTimeAsync(0)
  expect(service.get('0')).toMatchObject({ status, updatedAt, error: 'MISSING' })
  read.mockRejectedValueOnce(new PathError('DENIED'))
  service.refresh('0')
  await vi.advanceTimersByTimeAsync(0)
  expect(service.get('0')).toMatchObject({ status, updatedAt, error: 'DENIED' })
  service.refresh('0')
  await vi.advanceTimersByTimeAsync(0)
  expect(service.get('0')).toMatchObject({ status, updatedAt: Date.now(), error: null })
  expect(read).toHaveBeenCalledTimes(4)
  service.close()
})

it('discards stale results and removed projects, including reads still queued', async () => {
  const old = pendingRead()
  const read = vi.fn(async (path: string) => (path === projects[0].path ? old.promise : status))
  const service = createStatusService(read, vi.fn())
  service.sync(projects)
  service.setVisible(true)
  service.sync([{ id: '0', path: '/other' }])
  await vi.advanceTimersByTimeAsync(0)
  expect(service.get('1')).toBeUndefined()
  expect(read).toHaveBeenCalledTimes(5)
  expect(service.get('0')).toMatchObject({ status, refreshing: false })
  old.resolve({ ...status, branch: 'old' })
  await vi.advanceTimersByTimeAsync(0)
  expect(service.get('0')?.status?.branch).toBe('main')
  service.close()
})

it('stops queued work on hide and drops pending results on close', async () => {
  const gate = pendingRead()
  const read = vi.fn(() => gate.promise)
  const notify = vi.fn()
  const service = createStatusService(read, notify)
  service.sync(projects)
  service.setVisible(true)
  service.refresh('49')
  service.setVisible(false)
  expect(service.get('48')?.refreshing).toBe(false)
  service.close()
  notify.mockClear()
  gate.resolve(status)
  await vi.advanceTimersByTimeAsync(0)
  expect(read).toHaveBeenCalledTimes(4)
  expect(notify).not.toHaveBeenCalled()
  expect(service.get('0')).toBeUndefined()
})

it('keeps a manual request queued on hide and suppresses unexpected error details', async () => {
  const gate = pendingRead()
  const read = vi.fn(() => gate.promise)
  const service = createStatusService(read, vi.fn())
  service.sync(projects)
  service.setVisible(true)
  service.refresh('49')
  service.setVisible(false)
  gate.reject(new Error('private details'))
  await vi.advanceTimersByTimeAsync(0)
  expect(read).toHaveBeenCalledTimes(5)
  expect(read).toHaveBeenLastCalledWith('/repo/49')
  expect(service.get('49')).toEqual({
    id: '49',
    status: null,
    updatedAt: null,
    refreshing: false,
    error: 'GIT_FAILED',
  })
  service.close()
})

it('continues draining when a renderer disappears during notification', async () => {
  const read = vi.fn(async () => status)
  const service = createStatusService(read, () => {
    throw new Error('Render frame was disposed')
  })
  service.sync(projects)
  service.setVisible(true)
  await vi.advanceTimersByTimeAsync(0)
  expect(read).toHaveBeenCalledTimes(50)
  expect(service.get('49')?.status).toEqual(status)
  service.close()
})

it('uses a common timestamp even when notifications take time within one batch', async () => {
  const read = vi.fn(async () => status)
  let now = 1000
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
  const service = createStatusService(read, () => {
    now++
  })
  try {
    service.sync(projects)
    service.setVisible(true)
    await vi.advanceTimersByTimeAsync(0)
    now = 31000
    await vi.advanceTimersByTimeAsync(30000)
    expect(read).toHaveBeenCalledTimes(100)
  } finally {
    service.close()
    clock.mockRestore()
  }
})

const commits = [{ oid: 'a'.repeat(40), title: 'First', time: 1000 }]

it('loads history only for the selection and refreshes explicitly while hidden', async () => {
  const readHistory = vi.fn(async () => commits)
  const service = createStatusService(async () => status, vi.fn(), readHistory)
  service.sync(projects)
  service.prioritize('0', ['0', '1'])
  expect(service.get('0')?.history?.refreshing).toBe(true)
  await vi.advanceTimersByTimeAsync(90_000)
  expect(readHistory).toHaveBeenCalledTimes(1)
  expect(service.get('0')?.history).toMatchObject({ commits, error: null, refreshing: false })
  expect(service.get('1')?.history).toBeUndefined()
  service.refresh('0')
  service.refresh('1')
  await vi.advanceTimersByTimeAsync(0)
  expect(readHistory).toHaveBeenCalledTimes(2)
  expect(service.get('1')?.history).toBeUndefined()
  service.close()
})

it('keeps status and history failures independent and preserves the previous list', async () => {
  const read = vi.fn(async () => status)
  const history = vi.fn(async () => commits)
  const service = createStatusService(read, vi.fn(), history)
  service.sync(projects)
  service.prioritize('0', [])
  await vi.advanceTimersByTimeAsync(0)
  const updatedAt = Date.now()
  history.mockRejectedValueOnce(new GitError('TIMEOUT'))
  service.refresh('0')
  await vi.advanceTimersByTimeAsync(0)
  expect(service.get('0')).toMatchObject({
    status,
    error: null,
    history: { commits, updatedAt, error: 'TIMEOUT' },
  })
  read.mockRejectedValueOnce(new GitError('GIT_FAILED'))
  history.mockResolvedValueOnce([])
  service.refresh('0')
  await vi.advanceTimersByTimeAsync(0)
  expect(service.get('0')).toMatchObject({
    error: 'GIT_FAILED',
    history: { commits: [], error: null },
  })
  service.close()
})

it('discards obsolete history after a path change and isolates a new selection', async () => {
  let finish!: (value: typeof commits) => void
  const old = new Promise<typeof commits>((resolve) => {
    finish = resolve
  })
  const history = vi.fn(async (path: string) => (path === '/repo/0' ? old : []))
  const service = createStatusService(async () => status, vi.fn(), history)
  service.sync(projects)
  service.prioritize('0', [])
  service.prioritize('1', [])
  service.sync([{ id: '0', path: '/other' }, projects[1]])
  service.prioritize('0', [])
  await vi.advanceTimersByTimeAsync(0)
  finish(commits)
  await vi.advanceTimersByTimeAsync(0)
  expect(service.get('1')?.history?.commits).toEqual([])
  expect(service.get('0')?.history?.commits).toEqual([])
  service.close()
})

it('shares four slots with status reads and drops superseded queued history', async () => {
  const gate = pendingRead()
  const read = vi.fn(() => gate.promise)
  const history = vi.fn(async () => commits)
  const service = createStatusService(read, vi.fn(), history)
  service.sync(projects)
  service.setVisible(true)
  service.prioritize('0', [])
  service.prioritize('1', [])
  expect(read).toHaveBeenCalledTimes(4)
  expect(history).not.toHaveBeenCalled()
  expect(service.get('0')?.history?.refreshing).toBe(false)
  gate.resolve(status)
  await vi.advanceTimersByTimeAsync(0)
  expect(history).toHaveBeenCalledTimes(1)
  expect(history).toHaveBeenCalledWith('/repo/1')
  service.close()
})

it('reuses recent history on selection and refreshes it only while visible', async () => {
  const history = vi.fn(async () => commits)
  const service = createStatusService(async () => status, vi.fn(), history)
  service.sync(projects.slice(0, 2))
  service.setVisible(true)
  service.prioritize('0', [])
  await vi.advanceTimersByTimeAsync(30_000)
  service.prioritize('1', [])
  service.prioritize('0', [])
  await vi.advanceTimersByTimeAsync(0)
  expect(history).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(30_000)
  expect(history).toHaveBeenCalledTimes(3)
  service.setVisible(false)
  await vi.advanceTimersByTimeAsync(90_000)
  expect(history).toHaveBeenCalledTimes(3)
  service.close()
})

it('invalidates a recent history after HEAD changes even if title and time match', async () => {
  const next = { ...commits[0], oid: 'b'.repeat(40) }
  const read = vi.fn(async () => ({ ...status, lastCommit: commits[0] }))
  const history = vi.fn(async () => commits)
  const service = createStatusService(read, vi.fn(), history)
  service.sync(projects.slice(0, 1))
  service.setVisible(true)
  service.prioritize('0', [])
  await vi.advanceTimersByTimeAsync(0)
  read.mockResolvedValueOnce({ ...status, lastCommit: next })
  history.mockResolvedValueOnce([next, ...commits])
  await vi.advanceTimersByTimeAsync(30_000)
  expect(service.get('0')?.history?.commits).toEqual([next, ...commits])
  service.close()
})

it('retries a history that started before the selected HEAD changed', async () => {
  const next = { ...commits[0], oid: 'b'.repeat(40) }
  let finish!: (value: typeof commits) => void
  const old = new Promise<typeof commits>((resolve) => {
    finish = resolve
  })
  const read = vi.fn(async () => ({ ...status, lastCommit: commits[0] }))
  const history = vi.fn(async () => commits)
  const service = createStatusService(read, vi.fn(), history)
  service.sync(projects.slice(0, 1))
  service.setVisible(true)
  service.prioritize('0', [])
  await vi.advanceTimersByTimeAsync(0)
  read.mockResolvedValueOnce({ ...status, lastCommit: next })
  history.mockImplementationOnce(() => old).mockResolvedValueOnce([next, ...commits])
  service.refresh('0')
  await vi.advanceTimersByTimeAsync(0)
  finish(commits)
  await vi.advanceTimersByTimeAsync(0)
  expect(service.get('0')?.history?.commits).toEqual([next, ...commits])
  service.close()
})

it('reconciles stale branch status when selection loads a different HEAD', async () => {
  const next = { ...commits[0], oid: 'b'.repeat(40) }
  const read = vi.fn(async () => ({ ...status, lastCommit: commits[0] }))
  const history = vi.fn(async () => [next, ...commits])
  const service = createStatusService(read, vi.fn(), history)
  service.register(projects[0])
  await vi.advanceTimersByTimeAsync(0)
  read.mockResolvedValueOnce({ ...status, branch: 'feature', lastCommit: next })
  service.prioritize('0', [])
  await vi.advanceTimersByTimeAsync(0)
  expect(service.get('0')).toMatchObject({
    status: { branch: 'feature', lastCommit: next },
    history: { commits: [next, ...commits] },
  })
  expect(read).toHaveBeenCalledTimes(2)
  expect(history).toHaveBeenCalledTimes(1)
  service.close()
})

it('bounds reconciliation when status and history continue to disagree', async () => {
  const read = vi.fn(async () => ({ ...status, lastCommit: commits[0] }))
  const history = vi.fn(async () => [{ ...commits[0], oid: 'b'.repeat(40) }])
  const service = createStatusService(read, vi.fn(), history)
  service.register(projects[0])
  await vi.advanceTimersByTimeAsync(0)
  service.prioritize('0', [])
  await vi.advanceTimersByTimeAsync(0)
  expect(read).toHaveBeenCalledTimes(2)
  expect(history).toHaveBeenCalledTimes(1)
  service.close()
})

it('reconciles once when new history precedes an in-flight response from the old branch', async () => {
  const original = { ...status, lastCommit: commits[0] }
  const next = { ...commits[0], oid: 'b'.repeat(40) }
  const read = vi.fn(async () => original)
  const history = vi.fn(async () => [next])
  const service = createStatusService(read, vi.fn(), history)
  service.register(projects[0])
  await vi.advanceTimersByTimeAsync(0)
  let finish!: (value: typeof original) => void
  const pending = new Promise<typeof original>((resolve) => {
    finish = resolve
  })
  read
    .mockImplementationOnce(() => pending)
    .mockResolvedValueOnce({ ...original, branch: 'feature', lastCommit: next })
  service.refresh('0')
  service.prioritize('0', [])
  await vi.advanceTimersByTimeAsync(0)
  expect(service.get('0')?.history?.commits).toEqual([next])
  expect(service.get('0')?.refreshing).toBe(true)
  finish(original)
  await vi.advanceTimersByTimeAsync(0)
  expect(service.get('0')?.status?.branch).toBe('feature')
  expect(read).toHaveBeenCalledTimes(3)
  expect(history).toHaveBeenCalledTimes(1)
  service.close()
})
