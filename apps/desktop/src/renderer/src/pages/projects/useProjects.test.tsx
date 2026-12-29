// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { StrictMode, type ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Project, ProjectApi, ProjectResult } from '../../../../shared/projects'
import type { StatusApi, StatusSnapshot } from '../../../../shared/status'
import { useProjects } from './useProjects'

const first: Project = {
  id: 'first',
  name: 'A',
  path: '/work/A',
  workspaceId: 'default',
  lastOpenedAt: null,
}
const second: Project = {
  id: 'second',
  name: 'B',
  path: '/work/B',
  workspaceId: 'default',
  lastOpenedAt: null,
}
const list = (projects: Project[]): ProjectResult => ({ kind: 'list', projects })
const snapshot = (id: string, updatedAt: number, refreshing = false) => ({
  kind: 'snapshot' as const,
  snapshot: {
    id,
    updatedAt,
    refreshing,
    status: {
      branch: 'main',
      detached: false,
      unborn: false,
      operation: null,
      ahead: 0,
      changes: { added: 1, modified: 0, deleted: 0, conflicted: 0, total: 1 },
      lastCommit: { title: 'Changes', time: updatedAt - 1 },
    },
    error: null,
  } satisfies StatusSnapshot,
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function setup() {
  const client = new QueryClient()
  const projectListeners = new Set<(id: string) => void>()
  const statusListeners = new Set<(id: string) => void>()
  function subscribe(listeners: Set<(id: string) => void>) {
    return (listener: (id: string) => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
  }
  const projects = {
    list: vi.fn<ProjectApi['list']>().mockResolvedValue(list([first])),
    onChanged: subscribe(projectListeners),
    register: vi.fn<ProjectApi['register']>(),
    confirm: vi.fn<ProjectApi['confirm']>(),
    cancel: vi.fn<ProjectApi['cancel']>(),
  }
  const status = {
    get: vi.fn<StatusApi['get']>().mockImplementation(async (id) => snapshot(id, 1)),
    refresh: vi.fn<StatusApi['refresh']>().mockImplementation(async (id) => snapshot(id, 1, true)),
    prioritize: vi.fn<StatusApi['prioritize']>().mockResolvedValue({ kind: 'ok' }),
    onChanged: subscribe(statusListeners),
  }
  vi.stubGlobal('galpi', { projects, status })
  const hook = renderHook(useProjects, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <StrictMode>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </StrictMode>
    ),
  })
  return { ...hook, projects, status, projectListeners, statusListeners }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('loads the list, subscribes once and cleans up on unmount', async () => {
  const { result, projectListeners, statusListeners, unmount } = setup()
  await waitFor(() => expect(result.current.snapshots.get(first.id)?.updatedAt).toBe(1))
  expect(result.current.projects).toEqual([first])
  expect(result.current.loading).toBe(false)
  expect(result.current.failed).toBe(false)
  expect(projectListeners.size).toBe(1)
  expect(statusListeners.size).toBe(1)
  unmount()
  expect(projectListeners.size).toBe(0)
  expect(statusListeners.size).toBe(0)
})

test('keeps a registration notification received during a pending list read', async () => {
  const { result, projects, projectListeners } = setup()
  await waitFor(() => expect(result.current.projects).toEqual([first]))
  const old = deferred<ProjectResult>()
  projects.list.mockReturnValueOnce(old.promise).mockResolvedValue(list([first, second]))
  act(() => result.current.reload())
  await waitFor(() => expect(projects.list.mock.results.at(-1)?.value).toBe(old.promise))
  act(() => projectListeners.forEach((listener) => listener(second.id)))
  await waitFor(() => expect(result.current.projects).toEqual([first, second]))
  await act(async () => old.resolve(list([first])))
  expect(result.current.projects).toEqual([first, second])
  await waitFor(() => expect(result.current.snapshots.get(second.id)?.updatedAt).toBe(1))
})

test('uses the latest notification even if an earlier read completes last', async () => {
  const { result, status, statusListeners } = setup()
  await waitFor(() => expect(result.current.snapshots.get(first.id)?.updatedAt).toBe(1))
  const old = deferred<Awaited<ReturnType<StatusApi['get']>>>()
  status.get.mockReturnValueOnce(old.promise).mockResolvedValue(snapshot(first.id, 3))
  act(() => statusListeners.forEach((listener) => listener(first.id)))
  await waitFor(() => expect(status.get.mock.results.at(-1)?.value).toBe(old.promise))
  act(() => statusListeners.forEach((listener) => listener(first.id)))
  await waitFor(() => expect(result.current.snapshots.get(first.id)?.updatedAt).toBe(3))
  await act(async () => old.resolve(snapshot(first.id, 2)))
  expect(result.current.snapshots.get(first.id)?.updatedAt).toBe(3)
})

test('handles a change during the first read without blocking other projects', async () => {
  const { result, status, statusListeners, projects } = setup()
  await waitFor(() => expect(result.current.snapshots.get(first.id)?.updatedAt).toBe(1))
  const old = deferred<Awaited<ReturnType<StatusApi['get']>>>()
  status.get.mockReturnValueOnce(old.promise).mockResolvedValue(snapshot(second.id, 3))
  projects.list.mockResolvedValue(list([first, second]))
  act(() => result.current.reload())
  await waitFor(() => expect(status.get.mock.results.at(-1)?.value).toBe(old.promise))
  expect(result.current.snapshots.get(first.id)?.updatedAt).toBe(1)
  act(() => statusListeners.forEach((listener) => listener(second.id)))
  await waitFor(() => expect(result.current.snapshots.get(second.id)?.updatedAt).toBe(3))
  await act(async () => old.resolve(snapshot(second.id, 2)))
  expect(result.current.snapshots.get(second.id)?.updatedAt).toBe(3)
})

test('preserves a cached snapshot on refresh failure and recovers on retry', async () => {
  const { result, status } = setup()
  await waitFor(() => expect(result.current.snapshots.get(first.id)?.updatedAt).toBe(1))
  status.refresh.mockRejectedValueOnce(new Error('Unavailable'))
  act(() => result.current.refresh(first.id))
  await waitFor(() => expect(result.current.snapshots.get(first.id)?.error).toBeTruthy())
  expect(result.current.snapshots.get(first.id)).toMatchObject({
    updatedAt: 1,
    refreshing: false,
    status: snapshot(first.id, 1).snapshot.status,
  })
  act(() => result.current.refresh(first.id))
  await waitFor(() => expect(result.current.snapshots.get(first.id)?.refreshing).toBe(true))
  expect(result.current.snapshots.get(first.id)?.error).toBeNull()
})

test('isolates a failed snapshot request and clears its error on the next notification', async () => {
  const { result, status, statusListeners } = setup()
  await waitFor(() => expect(result.current.snapshots.get(first.id)?.updatedAt).toBe(1))
  status.get.mockResolvedValueOnce({ kind: 'error', code: 'INTERNAL' })
  act(() => statusListeners.forEach((listener) => listener(first.id)))
  await waitFor(() => expect(result.current.snapshots.get(first.id)?.error).toBe('GIT_FAILED'))
  expect(result.current.failed).toBe(false)
  expect(result.current.snapshots.get(first.id)?.status).toEqual(
    snapshot(first.id, 1).snapshot.status,
  )
  act(() => statusListeners.forEach((listener) => listener(first.id)))
  await waitFor(() => expect(result.current.snapshots.get(first.id)?.error).toBeNull())
})

test('does not overwrite a completed status with a late manual refresh response', async () => {
  const { result, status, statusListeners } = setup()
  await waitFor(() => expect(result.current.snapshots.get(first.id)?.updatedAt).toBe(1))
  const old = deferred<Awaited<ReturnType<StatusApi['refresh']>>>()
  status.refresh.mockReturnValueOnce(old.promise)
  act(() => result.current.refresh(first.id))
  await waitFor(() => expect(status.refresh).toHaveBeenCalledWith(first.id))
  status.get.mockResolvedValue(snapshot(first.id, 2))
  act(() => statusListeners.forEach((listener) => listener(first.id)))
  await waitFor(() => expect(result.current.snapshots.get(first.id)?.updatedAt).toBe(2))
  await act(async () => old.resolve(snapshot(first.id, 1, true)))
  expect(result.current.snapshots.get(first.id)).toMatchObject({ updatedAt: 2, refreshing: false })
})

test('reports list failures and retries while preserving previous projects', async () => {
  const { result, projects } = setup()
  await waitFor(() => expect(result.current.projects).toEqual([first]))
  projects.list.mockResolvedValueOnce({ kind: 'error', code: 'INTERNAL' })
  act(() => result.current.reload())
  await waitFor(() => expect(result.current.failed).toBe(true))
  expect(result.current.projects).toEqual([first])
  act(() => result.current.reload())
  await waitFor(() => expect(result.current.failed).toBe(false))
})

test('passes the selection and visible rows to Main', async () => {
  const { result, status } = setup()
  await waitFor(() => expect(result.current.projects).toEqual([first]))
  act(() => result.current.prioritize(first.id, [first.id]))
  expect(status.prioritize).toHaveBeenCalledWith(first.id, [first.id])
})
