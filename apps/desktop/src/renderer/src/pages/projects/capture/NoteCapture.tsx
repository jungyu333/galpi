import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { noteSchema } from '../../../../../shared/notes'
import type { Project } from '../../../../../shared/projects'
import { api } from '../../../shared/api/api'
import { Button } from '../../../shared/ui/Button'
import { TooltipButton } from '../../../shared/ui/TooltipButton'
import { parentPath } from '../model'
import { readProjects } from '../useProjects'
import './note-capture.css'

const projectListKey = ['capture', 'projects'] as const
type Draft = { content: string; target?: string; explicit?: boolean }
type Operation = 'save' | 'cancel'
const saveFailure = '갈피를 저장하지 못했습니다. 저장 대상과 내용을 확인한 뒤 다시 시도하세요.'

function preferredProject(projects: Project[]) {
  if (projects.length === 1) return projects[0]
  let recent: Project | undefined
  for (const project of projects) {
    if (project.lastOpenedAt != null && project.lastOpenedAt > (recent?.lastOpenedAt ?? -Infinity))
      recent = project
  }
  return recent
}

export function NoteCapture() {
  const client = useQueryClient()
  const activeRef = useRef(false)
  const operation = useRef<Operation | undefined>(undefined)
  const composing = useRef(false)
  const focusRequested = useRef(false)
  const picker = useRef<HTMLSelectElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
  const retry = useRef<HTMLButtonElement>(null)
  const feedback = useRef<HTMLParagraphElement>(null)
  const [active, setActive] = useState(false)
  const [draft, setDraft] = useState<Draft>()
  const [busy, setBusy] = useState<Operation>()
  const [error, setError] = useState<string>()
  const list = useQuery({
    queryKey: projectListKey,
    queryFn: readProjects,
    enabled: active,
    networkMode: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })
  const projects = list.data ?? []
  const needsFreshDefault = !draft?.target && (list.isPending || list.isFetching || list.isError)
  const target = draft?.target ?? (needsFreshDefault ? '' : (preferredProject(projects)?.id ?? ''))
  const selected = projects.find(({ id }) => id === target)
  const targetMissing = Boolean(draft?.target && !selected)
  const content = draft?.content ?? ''
  const valid = noteSchema.shape.content.safeParse(content).success
  const canSave = active && !!selected && valid && !list.isError && !list.isFetching && !busy
  const resolvedTarget = selected?.id
  const names = new Map<string, number>()
  for (const { name } of projects) {
    const normalized = name.normalize('NFC')
    names.set(normalized, (names.get(normalized) ?? 0) + 1)
  }

  useEffect(
    () =>
      api.capture.onActive((value) => {
        if (value === activeRef.current) return
        activeRef.current = value
        focusRequested.current = value
        setActive(value)
        if (value) {
          void list.refetch()
        } else {
          composing.current = false
          void client.cancelQueries({ queryKey: projectListKey })
        }
      }),
    [client, list.refetch],
  )

  useLayoutEffect(() => {
    if (!active || !resolvedTarget || draft?.target || !draft?.content.trim()) return
    // Once a target becomes available for existing text, preserve it until the user changes it.
    setDraft({ ...draft, target: resolvedTarget })
  }, [active, draft, resolvedTarget])

  useEffect(
    () =>
      api.projects.onChanged(() => {
        void client.cancelQueries({ queryKey: projectListKey })
        void client.invalidateQueries({ queryKey: projectListKey })
      }),
    [client],
  )

  useLayoutEffect(() => {
    if (!active || !focusRequested.current || list.isFetching || busy) return
    focusRequested.current = false
    const element = list.isError
      ? retry.current
      : selected
        ? input.current
        : projects.length
          ? picker.current
          : cancelButton.current
    element?.focus()
  }, [active, busy, list.isError, list.isFetching, projects.length, selected])

  useLayoutEffect(() => {
    if (active && error) feedback.current?.scrollIntoView?.({ block: 'nearest' })
  }, [active, error])

  async function finish(action: Operation) {
    if (!activeRef.current || operation.current || composing.current) return
    if (action === 'save' && (!canSave || !selected)) return
    operation.current = action
    setBusy(action)
    setError(undefined)
    try {
      if (action === 'cancel') {
        await api.capture.cancel()
      } else if (selected) {
        const result = await api.capture.save(selected.id, content)
        if (result.kind === 'error') {
          if (result.code === 'INVALID_REQUEST')
            void client.invalidateQueries({ queryKey: projectListKey })
          setError(saveFailure)
          return
        }
      }
      setDraft(undefined)
    } catch {
      setError(action === 'save' ? saveFailure : '갈피 입력을 닫지 못했습니다. 다시 시도하세요.')
    } finally {
      operation.current = undefined
      setBusy(undefined)
    }
  }

  const key = useEffectEvent((event: KeyboardEvent) => {
    if (!activeRef.current || event.isComposing || event.keyCode === 229 || composing.current)
      return
    if (event.key === 'Escape') {
      event.preventDefault()
      void finish('cancel')
    } else if (event.key === 'Enter' && event.target === input.current) {
      event.preventDefault()
      if (!event.repeat) void finish('save')
    }
  })
  useEffect(() => {
    const handle = (event: KeyboardEvent) => key(event)
    document.addEventListener('keydown', handle)
    return () => document.removeEventListener('keydown', handle)
  }, [])

  return (
    <main className="capture-note" aria-labelledby="capture-title">
      <div className="capture-heading">
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M4 3H16V18L10 14L4 18Z" />
        </svg>
        <h1 id="capture-title">갈피 꽂기</h1>
        <TooltipButton
          variant={null}
          aria-label="닫기"
          tooltip="저장하지 않고 닫기 (Esc)"
          aria-disabled={Boolean(busy)}
          onClick={() => void finish('cancel')}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="m5 5 10 10M15 5 5 15" />
          </svg>
        </TooltipButton>
      </div>
      <div className="capture-fields">
        <label htmlFor="capture-target">프로젝트</label>
        <div className="utility-select">
          <select
            className="utility-field"
            id="capture-target"
            aria-label="저장 대상 프로젝트"
            ref={picker}
            value={selected?.id ?? ''}
            disabled={Boolean(busy || needsFreshDefault || !projects.length)}
            aria-invalid={targetMissing}
            aria-describedby={selected ? 'capture-path' : undefined}
            onChange={(event) => {
              if (operation.current || needsFreshDefault) return
              setDraft({ content, target: event.target.value, explicit: true })
              setError(undefined)
            }}
          >
            <option value="" disabled>
              프로젝트를 선택하세요
            </option>
            {projects.map(({ id, name, path }) => (
              <option key={id} value={id}>
                {(names.get(name.normalize('NFC')) ?? 0) > 1
                  ? name + ' · ' + parentPath(path)
                  : name}
              </option>
            ))}
          </select>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="m4 7 6 6 6-6" />
          </svg>
        </div>
        {selected && (
          <p id="capture-path" className="capture-path mono">
            {selected.path}
          </p>
        )}
        {(list.isPending || (!draft?.target && list.isFetching)) && (
          <p role="status">프로젝트를 확인하는 중입니다.</p>
        )}
        {list.isError && (
          <div className="capture-feedback">
            <p role="alert">프로젝트 목록을 확인하지 못했습니다.</p>
            <Button
              ref={retry}
              variant="secondary"
              onClick={() => {
                focusRequested.current = true
                void list.refetch()
              }}
            >
              다시 시도
            </Button>
          </div>
        )}
        {!list.isPending && !list.isError && !projects.length && (
          <p role="status">등록된 프로젝트가 없습니다. 메인 창에서 프로젝트를 추가하세요.</p>
        )}
        {targetMissing && (
          <p role="alert">이전 프로젝트가 없습니다. 저장 대상을 다시 선택하세요.</p>
        )}
        <label htmlFor="capture-content">갈피 내용</label>
        <input
          className="utility-field"
          id="capture-content"
          ref={input}
          value={content}
          placeholder="다음에 할 일을 한 줄로 적어주세요"
          readOnly={Boolean(busy || needsFreshDefault)}
          onCompositionStart={() => {
            composing.current = true
          }}
          onCompositionEnd={() => {
            composing.current = false
          }}
          onChange={(event) => {
            if (operation.current || needsFreshDefault) return
            const content = event.target.value
            const explicit = draft?.explicit
            setDraft({
              content,
              target: (explicit || content.trim()) && target ? target : undefined,
              explicit,
            })
            setError(undefined)
          }}
        />
        {error && (
          <p role="alert" ref={feedback}>
            {error}
          </p>
        )}
      </div>
      <div className="utility-actions capture-actions">
        {busy === 'save' && <span role="status">갈피를 저장하는 중입니다.</span>}
        <Button
          ref={cancelButton}
          variant={null}
          aria-keyshortcuts="Escape"
          aria-disabled={Boolean(busy)}
          onClick={() => void finish('cancel')}
        >
          취소
        </Button>
        <Button
          aria-keyshortcuts="Enter"
          aria-disabled={!canSave}
          onClick={() => void finish('save')}
        >
          저장 <kbd aria-hidden="true">↵</kbd>
        </Button>
      </div>
    </main>
  )
}
