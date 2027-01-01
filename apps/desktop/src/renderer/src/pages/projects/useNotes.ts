import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import type { NoteCommand, NoteResult } from '../../../../shared/notes'
import { api } from '../../shared/api/api'

type Change = Exclude<NoteCommand, { action: 'list' }>
export type Draft = { id?: string; content: string }
type Editor = { draft?: Draft; notice?: string; failed?: boolean }
const key = (projectId: string) => ['notes', projectId] as const

function unwrap(result: NoteResult, projectId: string) {
  if (result.kind !== 'notes' || result.notes.some((note) => note.projectId !== projectId))
    throw new Error('Notes unavailable')
  return result.notes
}

export async function readNotes(projectId: string) {
  return unwrap(await api.notes.list(projectId), projectId)
}

async function save(command: Change) {
  const { projectId, action } = command
  if (action === 'create')
    return unwrap(await api.notes.create(projectId, command.content), projectId)
  if (action === 'update')
    return unwrap(await api.notes.update(projectId, command.id, command.content), projectId)
  return unwrap(await api.notes[action](projectId, command.id, command.value), projectId)
}

export function useNotes(projectId?: string) {
  const client = useQueryClient()
  const [editors, setEditors] = useState(new Map<string, Editor>())
  const pending = useRef(new Set<string>())
  const editor = projectId ? editors.get(projectId) : undefined

  function update(id: string, change: Editor) {
    setEditors((previous) => new Map(previous).set(id, change))
  }

  useEffect(
    () =>
      api.notes.onChanged((id) => {
        const queryKey = key(id)
        void client.cancelQueries({ queryKey })
        void client.invalidateQueries({ queryKey })
      }),
    [client],
  )

  const query = useQuery({
    queryKey: key(projectId ?? ''),
    enabled: Boolean(projectId),
    queryFn: () => readNotes(projectId!),
    networkMode: 'always',
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  const mutation = useMutation({
    mutationFn: save,
    networkMode: 'always',
    retry: false,
    onSuccess: (notes, { projectId: id }) => {
      void client.cancelQueries({ queryKey: key(id) })
      client.setQueryData(key(id), notes)
      pending.current.delete(id)
      update(id, { notice: '갈피를 저장했습니다.' })
    },
    onError: (_, { projectId: id }) => {
      pending.current.delete(id)
      setEditors((previous) =>
        new Map(previous).set(id, {
          ...previous.get(id),
          failed: true,
          notice: '갈피를 저장하지 못했습니다. 다시 시도하세요.',
        }),
      )
    },
  })

  return {
    notes: query.data,
    failed: query.isError,
    retry: () => void query.refetch(),
    editor,
    busy: Boolean(projectId && pending.current.has(projectId)),
    setDraft(draft?: Draft) {
      if (projectId && !pending.current.has(projectId)) update(projectId, { draft })
    },
    submit(command: Change) {
      if (pending.current.has(command.projectId)) return
      pending.current.add(command.projectId)
      update(command.projectId, { draft: editor?.draft, notice: '저장 중' })
      mutation.mutate(command)
    },
  }
}
