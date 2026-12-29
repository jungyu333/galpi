import type { GitStatus, StatusError, StatusSnapshot } from '../../../shared/status'
import { GitError } from '../../infrastructure/git/runner'
import { PathError } from '../../platform/paths'

type Project = { id: string; path: string }
type Entry = { path: string; snapshot: StatusSnapshot; requestedAt: number }

const refreshInterval = 30_000
const maxConcurrentReads = 4

function errorCode(error: unknown): StatusError {
  if (error instanceof GitError || error instanceof PathError) return error.code
  return 'GIT_FAILED'
}

export function createStatusService(
  read: (path: string) => Promise<GitStatus>,
  send: (id: string) => void,
) {
  const entries = new Map<string, Entry>()
  // Only feed a bounded number of reads to the shared Git runner so waiting
  // projects can still move up when the selection or viewport changes.
  const queued = new Map<Entry, boolean>()
  let active = 0
  let selected: string | null = null
  let visible = new Set<string>()
  let timer: ReturnType<typeof setInterval> | undefined
  let closed = false

  function notify(id: string) {
    try {
      send(id)
    } catch {
      // A frame can disappear during delivery. Readers can still pull the cached snapshot.
    }
  }

  function priority(entry: Entry) {
    if (queued.get(entry)) return 0
    if (entry.snapshot.id === selected) return 1
    return visible.has(entry.snapshot.id) ? 2 : 3
  }

  function drain() {
    while (active < maxConcurrentReads && queued.size) {
      const [next] = [...queued.keys()].sort((a, b) => priority(a) - priority(b))
      queued.delete(next)
      active++
      void update(next)
    }
  }

  async function update(entry: Entry) {
    const { id } = entry.snapshot
    let result: StatusSnapshot
    try {
      const status = await read(entry.path)
      result = { id, status, updatedAt: Date.now(), refreshing: false, error: null }
    } catch (error) {
      result = { ...entry.snapshot, refreshing: false, error: errorCode(error) }
    }
    active--
    // The same ID can be registered with a different path while a read is running.
    if (entries.get(id) === entry) {
      entry.snapshot = result
      notify(id)
    }
    drain()
  }

  function enqueue(entry: Entry, manual: boolean, requestedAt = Date.now()) {
    if (entry.snapshot.refreshing) {
      if (manual && queued.has(entry)) queued.set(entry, true)
      return
    }
    entry.requestedAt = requestedAt
    entry.snapshot = { ...entry.snapshot, refreshing: true }
    queued.set(entry, manual)
    notify(entry.snapshot.id)
  }

  function refreshAll(force: boolean) {
    const now = Date.now()
    for (const entry of entries.values()) {
      // Measure from the request so a slow read does not skip every other tick.
      if (force || entry.snapshot.error || now - entry.requestedAt >= refreshInterval) {
        enqueue(entry, false, now)
      }
    }
    drain()
  }

  function add({ id, path }: Project) {
    const previous = entries.get(id)
    if (previous?.path === path) return previous
    if (previous) queued.delete(previous)
    const entry: Entry = {
      path,
      requestedAt: 0,
      snapshot: { id, status: null, updatedAt: null, refreshing: false, error: null },
    }
    entries.set(id, entry)
    return entry
  }

  return {
    sync(projects: Project[]) {
      if (closed) return
      const ids = new Set(projects.map(({ id }) => id))
      for (const [id, entry] of entries) {
        if (!ids.has(id)) {
          queued.delete(entry)
          entries.delete(id)
        }
      }
      for (const project of projects) {
        if (entries.get(project.id)?.path === project.path) continue
        const entry = add(project)
        if (timer) enqueue(entry, false)
      }
      drain()
    },
    register(project: Project) {
      if (closed) return
      enqueue(add(project), true)
      drain()
    },
    get(id: string) {
      return entries.get(id)?.snapshot
    },
    refresh(id: string) {
      const entry = entries.get(id)
      if (entry) {
        enqueue(entry, true)
        drain()
      }
    },
    prioritize(id: string | null, ids: string[]) {
      selected = id
      visible = new Set(ids)
    },
    setVisible(show: boolean) {
      if (closed || show === Boolean(timer)) return
      if (show) {
        timer = setInterval(() => refreshAll(false), refreshInterval)
        refreshAll(true)
        return
      }
      clearInterval(timer)
      timer = undefined
      for (const [entry, manual] of queued) {
        if (manual) continue
        queued.delete(entry)
        entry.snapshot = { ...entry.snapshot, refreshing: false }
        notify(entry.snapshot.id)
      }
    },
    close() {
      closed = true
      clearInterval(timer)
      queued.clear()
      entries.clear()
    },
  }
}
