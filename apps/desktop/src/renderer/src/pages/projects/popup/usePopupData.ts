import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../../shared/api/api'
import { readNotes } from '../useNotes'
import { readProjects } from '../useProjects'

const options = {
  networkMode: 'always',
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const
const toolSettingsKey = ['popup', 'tools'] as const

export function usePopupProjects() {
  const client = useQueryClient()
  useEffect(
    () =>
      api.projects.onChanged(() => {
        void client.cancelQueries({ queryKey: ['popup', 'projects'] })
        void client.invalidateQueries({ queryKey: ['popup', 'projects'] })
      }),
    [client],
  )
  // Preload the list from local storage. Git scheduling belongs to Main.
  return useQuery({
    ...options,
    queryKey: ['popup', 'projects'],
    queryFn: readProjects,
  })
}

export function usePopupPreview(projectId: string | undefined, active: boolean) {
  const client = useQueryClient()
  const enabled = active && Boolean(projectId)
  useEffect(
    () =>
      api.popup.onToolsChanged(() => {
        // Clear stale labels and discard any read that started before the save.
        void client.resetQueries({ queryKey: toolSettingsKey })
      }),
    [client],
  )
  useEffect(() => {
    if (!active) return
    const subscribe = (kind: 'status' | 'notes') =>
      api[kind].onChanged((id) => {
        const queryKey = ['popup', kind, id]
        void client.cancelQueries({ queryKey })
        void client.invalidateQueries({ queryKey })
      })
    const status = subscribe('status')
    const notes = subscribe('notes')
    return () => {
      status()
      notes()
    }
  }, [active, client])

  useEffect(() => {
    if (active && projectId) {
      void api.status.prioritize(projectId, []).catch(() => {})
    }
  }, [active, projectId])

  const status = useQuery({
    ...options,
    queryKey: ['popup', 'status', projectId],
    enabled,
    queryFn: async () => {
      const result = await api.status.get(projectId!)
      if (result.kind !== 'snapshot' || result.snapshot.id !== projectId)
        throw new Error('Status unavailable')
      return result.snapshot
    },
  })
  const notes = useQuery({
    ...options,
    queryKey: ['popup', 'notes', projectId],
    enabled,
    queryFn: () => readNotes(projectId!),
  })
  const settings = useQuery({
    ...options,
    queryKey: toolSettingsKey,
    enabled: active,
    queryFn: () => api.launcher.launchSettings(false),
  })
  return { status, notes, settings }
}
