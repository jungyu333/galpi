import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import type { StatusApi, StatusSnapshot } from '../../../../shared/status'
import { api } from '../../shared/api/api'

const listKey = ['projects'] as const
const statusKey = (id: string) => ['status', id] as const
const options = {
  networkMode: 'always',
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const

export async function readProjects() {
  const result = await api.projects.list()
  if (result.kind !== 'list') throw new Error('Project list unavailable')
  return result.projects
}

async function readSnapshot(
  id: string,
  read: StatusApi['get'],
  previous: StatusSnapshot | undefined,
): Promise<StatusSnapshot> {
  try {
    const result = await read(id)
    if (result.kind === 'snapshot' && result.snapshot.id === id) return result.snapshot
  } catch {
    // The bridge can reject if the window is closing.
  }
  return {
    id,
    status: previous?.status ?? null,
    history: previous?.history && { ...previous.history, refreshing: false, error: 'GIT_FAILED' },
    updatedAt: previous?.updatedAt ?? null,
    refreshing: false,
    error: 'GIT_FAILED',
  }
}

function prioritize(selected: string | null, visible: string[]) {
  void api.status.prioritize(selected, visible).catch(() => {
    // Priority is advisory. A failed request does not invalidate the snapshots.
  })
}

export function useProjects() {
  const client = useQueryClient()
  const pendingRefreshes = useRef(new Map<string, symbol>())
  const list = useQuery({ ...options, queryKey: listKey, queryFn: readProjects })
  const projects = list.data ?? []
  const statuses = useQueries({
    queries: projects.map(({ id }) => ({
      ...options,
      queryKey: statusKey(id),
      queryFn: () => readSnapshot(id, api.status.get, client.getQueryData(statusKey(id))),
    })),
  })
  const snapshots = new Map<string, StatusSnapshot>()
  for (const { data } of statuses) {
    if (data) snapshots.set(data.id, data)
  }

  const reload = useCallback(() => {
    // A notification during the first read needs a fresh request even without cached data.
    void client.cancelQueries({ queryKey: listKey })
    void client.invalidateQueries({ queryKey: listKey })
  }, [client])

  useEffect(() => {
    const pending = pendingRefreshes.current
    const unsubscribeList = api.projects.onChanged(reload)
    const unsubscribeStatus = api.status.onChanged((id) => {
      pending.delete(id)
      const queryKey = statusKey(id)
      void client.cancelQueries({ queryKey })
      void client.invalidateQueries({ queryKey })
    })
    return () => {
      unsubscribeList()
      unsubscribeStatus()
      pending.clear()
    }
  }, [client, reload])

  const refresh = useCallback(
    (id: string) => {
      const pending = pendingRefreshes.current
      const token = Symbol()
      pending.set(id, token)
      const queryKey = statusKey(id)
      void client.cancelQueries({ queryKey })
      void readSnapshot(id, api.status.refresh, client.getQueryData(queryKey)).then((snapshot) => {
        // A later change notification may already have delivered the completed result.
        if (pending.get(id) !== token) return
        pending.delete(id)
        client.setQueryData(queryKey, snapshot)
      })
    },
    [client],
  )

  return {
    projects,
    snapshots,
    loading: list.isPending,
    failed: list.isError,
    reload,
    refresh,
    prioritize,
  }
}
