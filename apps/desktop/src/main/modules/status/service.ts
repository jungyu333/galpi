import type { GitStatus, RecentCommit, StatusError, StatusSnapshot } from '../../../shared/status'
import { GitError } from '../../infrastructure/git/runner'
import { PathError } from '../../platform/paths'

type Project = { id: string; path: string }
type Entry = { path: string; snapshot: StatusSnapshot; requestedAt: number }

type Job = { entry: Entry; kind: 'status' | 'history' | 'reconcile'; manual: boolean }

const historyInterval = 60_000
const refreshInterval = 30_000
const maxConcurrentReads = 4

function errorCode(error: unknown): StatusError {
  if (error instanceof GitError || error instanceof PathError) return error.code
  return 'GIT_FAILED'
}

export function createStatusService(
  read: (path: string) => Promise<GitStatus>,
  send: (id: string) => void,
  readHistory?: (path: string) => Promise<RecentCommit[]>,
) {
  const entries = new Map<string, Entry>()
  // Only feed a bounded number of reads to the shared Git runner so waiting
  // projects can still move up when the selection or viewport changes.
  const queued = new Set<Job>()
  const windows = new Set<'main' | 'popup'>()
  let popupSelection: string | null = null
  let popupResults = new Set<string>()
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

  function priority({ entry, manual }: Job) {
    if (manual) return 0
    if (entry.snapshot.id === popupSelection) return 1
    if (entry.snapshot.id === selected || popupResults.has(entry.snapshot.id)) return 2
    return visible.has(entry.snapshot.id) ? 3 : 4
  }

  function drain() {
    while (active < maxConcurrentReads && queued.size) {
      const [next] = [...queued].sort((a, b) => priority(a) - priority(b))
      queued.delete(next)
      active++
      void update(next)
    }
  }

  function head(snapshot: StatusSnapshot) {
    return snapshot.status?.unborn ? null : snapshot.status?.lastCommit?.oid
  }

  function historyIsStale(snapshot: StatusSnapshot) {
    const oid = head(snapshot)
    return (
      oid !== undefined &&
      snapshot.history?.updatedAt != null &&
      oid !== (snapshot.history.commits[0]?.oid ?? null)
    )
  }

  async function update({ entry, kind, manual }: Job) {
    const { id } = entry.snapshot
    const previousHead = head(entry.snapshot)
    const previousCommits = entry.snapshot.history?.commits
    const wasVisible = Boolean(timer)
    try {
      if (kind === 'history' && readHistory) {
        const commits = await readHistory(entry.path)
        entry.snapshot = {
          ...entry.snapshot,
          history: { commits, updatedAt: Date.now(), refreshing: false, error: null },
        }
      } else {
        const status = await read(entry.path)
        entry.snapshot = {
          ...entry.snapshot,
          status,
          updatedAt: Date.now(),
          refreshing: false,
          error: null,
        }
      }
    } catch (error) {
      const failure = { refreshing: false, error: errorCode(error) }
      if (kind === 'history' && entry.snapshot.history) {
        entry.snapshot = { ...entry.snapshot, history: { ...entry.snapshot.history, ...failure } }
      } else {
        entry.snapshot = { ...entry.snapshot, ...failure }
      }
    } finally {
      active--
      // A registration can be removed or replaced while a read is running.
      if (entries.get(id) === entry) {
        // A reconciliation is a single follow-up, even if HEAD keeps moving.
        if (kind !== 'reconcile' && id === selected && historyIsStale(entry.snapshot)) {
          if (previousHead !== head(entry.snapshot) && (timer || manual)) {
            refreshHistory(entry, true, manual)
          } else if (
            // An in-flight status request coalesces a reconciliation. Recheck on
            // completion if a different list arrived while that request was running.
            (kind === 'history' ||
              (!entry.snapshot.error && previousCommits !== entry.snapshot.history?.commits)) &&
            !entry.snapshot.history?.refreshing &&
            !entry.snapshot.history?.error &&
            (!wasVisible || timer || manual)
          ) {
            // Selection can fetch a new history before the next periodic status read.
            enqueue(entry, manual, Date.now(), 'reconcile')
          }
        }
        notify(id)
      }
      drain()
    }
  }

  function enqueue(
    entry: Entry,
    manual: boolean,
    requestedAt = Date.now(),
    kind: Job['kind'] = 'status',
  ) {
    const current = kind === 'history' ? entry.snapshot.history : entry.snapshot
    if (current?.refreshing) {
      if (manual) {
        for (const job of queued) {
          if (job.entry === entry && (job.kind === 'history') === (kind === 'history'))
            job.manual = true
        }
      }
      return
    }
    if (kind === 'history') {
      const history = entry.snapshot.history ?? { commits: [], updatedAt: null, error: null }
      entry.snapshot = { ...entry.snapshot, history: { ...history, refreshing: true } }
    } else {
      entry.requestedAt = requestedAt
      entry.snapshot = { ...entry.snapshot, refreshing: true }
    }
    queued.add({ entry, kind, manual })
    notify(entry.snapshot.id)
  }

  function refreshHistory(entry: Entry, force: boolean, manual = false) {
    if (!readHistory) return
    const history = entry.snapshot.history
    const now = Date.now()
    if (
      force ||
      history?.error ||
      historyIsStale(entry.snapshot) ||
      history?.updatedAt == null ||
      now - history.updatedAt >= historyInterval
    ) {
      enqueue(entry, manual, now, 'history')
    }
  }

  function cancel(job: Job) {
    const { entry, kind } = job
    queued.delete(job)
    const { history } = entry.snapshot
    if (kind === 'history' && history) {
      entry.snapshot = { ...entry.snapshot, history: { ...history, refreshing: false } }
    } else {
      entry.snapshot = { ...entry.snapshot, refreshing: false }
    }
    notify(entry.snapshot.id)
  }

  function cancelQueued(entry: Entry) {
    for (const job of queued) {
      if (job.entry === entry) queued.delete(job)
    }
  }

  function refreshAll(force: boolean) {
    const now = Date.now()
    for (const entry of entries.values()) {
      // Measure from the request so a slow read does not skip every other tick.
      if (force || entry.snapshot.error || now - entry.requestedAt >= refreshInterval) {
        enqueue(entry, false, now)
      }
    }
    const current = selected && entries.get(selected)
    if (current) refreshHistory(current, force)
    drain()
  }

  function add({ id, path }: Project) {
    const previous = entries.get(id)
    if (previous?.path === path) return previous
    if (previous) cancelQueued(previous)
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
          cancelQueued(entry)
          entries.delete(id)
        }
      }
      for (const project of projects) {
        if (entries.get(project.id)?.path === project.path) continue
        const entry = add(project)
        if (timer) enqueue(entry, false)
        if (project.id === selected) refreshHistory(entry, true)
      }
      drain()
    },
    register(project: Project) {
      if (closed) return
      const entry = add(project)
      enqueue(entry, true)
      if (project.id === selected) refreshHistory(entry, true)
      drain()
    },
    get(id: string) {
      return entries.get(id)?.snapshot
    },
    refresh(id: string) {
      const entry = entries.get(id)
      if (entry) {
        enqueue(entry, true)
        if (id === selected) refreshHistory(entry, true, true)
        drain()
      }
    },
    prioritize(id: string | null, ids: string[]) {
      visible = new Set(ids)
      if (selected === id) return
      selected = id
      for (const job of queued) {
        if (job.kind === 'history' && !job.manual) cancel(job)
      }
      const entry = id && entries.get(id)
      if (entry) refreshHistory(entry, false)
      drain()
    },
    prioritizePopup(id: string | null, ids: string[]) {
      if (!windows.has('popup')) return
      popupSelection = id
      popupResults = new Set(ids)
      drain()
    },
    setVisible(show: boolean, source: 'main' | 'popup' = 'main') {
      if (closed || windows.has(source) === show) return
      if (show) {
        windows.add(source)
        clearInterval(timer)
        timer = setInterval(() => refreshAll(false), refreshInterval)
        refreshAll(true)
        return
      }
      windows.delete(source)
      if (source === 'popup') {
        popupSelection = null
        popupResults.clear()
      }
      if (windows.size) return
      clearInterval(timer)
      timer = undefined
      for (const job of queued) {
        if (!job.manual) cancel(job)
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
