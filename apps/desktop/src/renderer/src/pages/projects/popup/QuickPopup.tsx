import {
  useEffectEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import type { Project } from '../../../../../shared/projects'
import { toolLabels, type LaunchError, type ToolKind } from '../../../../../shared/launcher'
import type { StatusSnapshot } from '../../../../../shared/status'
import type { Note } from '../../../../../shared/notes'
import { api } from '../../../shared/api/api'
import { Button } from '../../../shared/ui/Button'
import { TooltipButton } from '../../../shared/ui/TooltipButton'
import { branch, dateLabel, stateLabel } from '../GitSummary'
import { launchMessages } from '../LaunchActions'
import { filterProjects, parentPath } from '../model'
import { kindLabels } from '../ToolSettings'
import { usePopupPreview, usePopupProjects } from './usePopupData'
import './quick-popup.css'

type Action = ToolKind | 'dashboard'
type Feedback = { projectId: string; message: string; settingsKind?: ToolKind }
const emptySnapshots = new Map<string, StatusSnapshot>()
const optionId = (id: string) => 'quick-project-' + id

function Preview({
  project,
  snapshot,
  statusFailed,
  note,
  notesFailed,
}: {
  project: Project
  snapshot?: StatusSnapshot
  statusFailed: boolean
  note?: Note
  notesFailed: boolean
}) {
  const status = snapshot?.status
  const commit = status?.lastCommit
  const state = statusFailed ? 'Git 상태를 확인하지 못했습니다' : stateLabel(snapshot)
  return (
    <section aria-label="선택한 프로젝트" className="quick-preview" tabIndex={0}>
      <h2 className="quick-ellipsis" title={project.name}>
        {project.name}
      </h2>
      <p className="quick-ellipsis quick-path mono" title={project.path}>
        {project.path}
      </p>
      {status && (
        <div className="quick-git">
          <span className="mono quick-ellipsis" title={branch(status)}>
            {branch(status)}
          </span>
          <span className={status.changes.total ? 'changed' : ''}>변경 {status.changes.total}</span>
          <span className={status.ahead ? 'ahead' : undefined}>
            {status.ahead === null ? '미전송 비교 불가' : `미전송 ${status.ahead}`}
          </span>
          {status.operation && <span className="changed">{status.operation} 진행 중</span>}
        </div>
      )}
      {(state || snapshot?.updatedAt != null) && (
        <div className="quick-status">
          {state && (
            <span className={statusFailed || snapshot?.error ? 'error' : undefined}>
              {state}
              {status && (statusFailed || snapshot?.error) ? ' · 이전 결과' : ''}
            </span>
          )}
          {snapshot?.updatedAt != null && <time>확인 {dateLabel(snapshot.updatedAt)}</time>}
        </div>
      )}
      {note && (
        <section aria-labelledby="quick-note-title" className="quick-note">
          <h3 id="quick-note-title">이어서 할 일</h3>
          {note.isPinned && <span>고정</span>}
          <p>{note.content}</p>
        </section>
      )}
      {status && (
        <div className="quick-commit">
          <h3>마지막 커밋</h3>
          {commit ? (
            <>
              <p className="quick-ellipsis" title={commit.title}>
                {commit.title || '제목 없음'}
              </p>
              <div className="quick-status">
                {commit.oid && <code title={commit.oid}>{commit.oid.slice(0, 7)}</code>}
                <time>{dateLabel(commit.time)}</time>
              </div>
            </>
          ) : (
            <p>아직 커밋이 없습니다.</p>
          )}
        </div>
      )}
      {notesFailed && <p className="error">갈피를 불러오지 못했습니다.</p>}
    </section>
  )
}

export function QuickPopup() {
  const input = useRef<HTMLInputElement>(null)
  const activeRef = useRef(false)
  const cycle = useRef(0)
  const pendingRef = useRef(false)
  const [active, setActive] = useState(false)
  const [search, setSearch] = useState('')
  const [cursor, setCursor] = useState<string>()
  const [pending, setPending] = useState<Action>()
  const [feedback, setFeedback] = useState<Feedback>()
  const [recordFailure, setRecordFailure] = useState<{ project: string; keepThrough: number }>()
  const list = usePopupProjects()
  const results = useMemo(
    () => filterProjects(list.data ?? [], emptySnapshots, search),
    [list.data, search],
  )
  const nameCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const { name } of results) {
      const key = name.normalize('NFC')
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return counts
  }, [results])
  const selected = results.find(({ id }) => id === cursor) ?? results[0]
  const selectedId = selected?.id
  const { status, notes, settings } = usePopupPreview(selectedId, active)
  // The note list orders pinned incomplete notes first and the remaining ones by creation date.
  const note = notes.data?.find(({ isCompleted }) => !isCompleted)
  const issue = feedback
  const failedProject = list.data?.find((project) => project.id === issue?.projectId)
  const escape = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (!activeRef.current || event.key !== 'Escape' || event.isComposing || event.keyCode === 229)
      return
    event.preventDefault()
    void dismiss()
  })
  useEffect(() => {
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [])

  useEffect(() => {
    return api.popup.onActive((value) => {
      if (activeRef.current === value) {
        if (value) input.current?.focus({ preventScroll: true })
        return
      }
      activeRef.current = value
      setActive(value)
      if (value) {
        void list.refetch()
      } else {
        const nextCycle = ++cycle.current
        setRecordFailure((previous) => {
          return previous && previous.keepThrough >= nextCycle ? previous : undefined
        })
        setSearch('')
        setCursor(undefined)
        setFeedback(undefined)
      }
    })
  }, [list.refetch])

  useLayoutEffect(() => {
    if (active) input.current?.focus({ preventScroll: true })
  }, [active])

  useEffect(() => {
    if (selectedId) {
      document.getElementById(optionId(selectedId))?.scrollIntoView?.({ block: 'nearest' })
    }
  }, [selectedId])

  async function dismiss(launched = false) {
    if (!activeRef.current) return
    const current = cycle.current
    try {
      if (launched) await api.popup.dismiss('launched')
      else await api.popup.dismiss()
    } catch {
      if (current === cycle.current) {
        setFeedback({
          projectId: selectedId ?? '',
          message: '빠른 팝업을 닫지 못했습니다. 다시 시도하세요.',
        })
      }
    }
  }

  async function execute(action: Action, settingsKind?: ToolKind) {
    const target = settingsKind ? failedProject : selected
    if (!activeRef.current || pendingRef.current || !target) return
    const { id: selectedId, name } = target
    const current = cycle.current
    pendingRef.current = true
    setPending(action)
    setCursor(selectedId)
    setFeedback(undefined)
    const report = (message: string, kind?: ToolKind) => {
      if (current === cycle.current)
        setFeedback({ projectId: selectedId, message, settingsKind: kind })
    }
    try {
      if (action === 'dashboard') {
        if (settingsKind) await api.popup.dashboard(selectedId, settingsKind)
        else await api.popup.dashboard(selectedId)
        return
      }
      const result = await api.launcher.launchProject(selectedId, action)
      if (result.ok) {
        if (current === cycle.current) await dismiss(true)
      } else if (result.error === 'record-failed') {
        // The external tool can take focus before the activity write fails.
        setRecordFailure({ project: name, keepThrough: Math.max(current + 1, cycle.current) })
      } else {
        const error: LaunchError = result.error
        report(
          launchMessages[error],
          error === 'unconfigured' || error === 'unavailable' || error === 'failed'
            ? action
            : undefined,
        )
      }
    } catch {
      if (action === 'dashboard') report('대시보드를 열지 못했습니다. 다시 시도하세요.')
      else report(launchMessages.failed, action)
    } finally {
      pendingRef.current = false
      setPending(undefined)
    }
  }

  function change(value: string) {
    setSearch(value)
    setCursor(undefined)
    setFeedback(undefined)
  }

  function key(event: KeyboardEvent<HTMLElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (!selected || event.target !== input.current) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const next = results.indexOf(selected) + (event.key === 'ArrowDown' ? 1 : -1)
      setCursor(results[Math.max(0, Math.min(next, results.length - 1))].id)
    } else if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      if (event.repeat || (event.altKey && event.shiftKey)) return
      void execute(event.altKey ? 'dashboard' : event.shiftKey ? 'terminal' : 'editor')
    }
  }

  return (
    <main className="quick-popup" onKeyDown={key} aria-label="빠른 팝업">
      <div className="quick-search">
        <div className="utility-field quick-input">
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
            <circle cx="8.5" cy="8.5" r="5.5" />
            <path d="m13 13 4 4" />
          </svg>
          <input
            ref={input}
            type="text"
            role="combobox"
            aria-label="프로젝트 검색"
            aria-autocomplete="list"
            aria-controls="quick-results"
            aria-expanded={results.length > 0}
            aria-activedescendant={selectedId ? optionId(selectedId) : undefined}
            placeholder="프로젝트 검색"
            value={search}
            onChange={(event) => change(event.target.value)}
          />
          {search && (
            <button
              type="button"
              className="quick-clear"
              aria-label="검색 초기화"
              onClick={() => {
                change('')
                input.current?.focus()
              }}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="m4 4 8 8m0-8-8 8" />
              </svg>
            </button>
          )}
          <TooltipButton
            variant={null}
            tooltip="빠른 팝업 닫기"
            className="quick-close"
            aria-label="닫기"
            aria-keyshortcuts="Escape"
            onClick={() => void dismiss()}
          >
            <kbd aria-hidden="true">Esc</kbd>
          </TooltipButton>
        </div>
      </div>
      <div className="quick-content">
        <div className="quick-results">
          <div id="quick-results" role="listbox" aria-label="검색 결과" hidden={!results.length}>
            {results.map((project) => {
              const parent =
                (nameCounts.get(project.name.normalize('NFC')) ?? 0) > 1
                  ? parentPath(project.path)
                  : undefined
              return (
                <div
                  key={project.id}
                  id={optionId(project.id)}
                  role="option"
                  aria-label={parent ? project.name + ' ' + parent : project.name}
                  aria-selected={project.id === selectedId}
                  onClick={() => {
                    setCursor(project.id)
                    input.current?.focus({ preventScroll: true })
                  }}
                >
                  <strong className="quick-ellipsis" title={project.name}>
                    {project.name}
                  </strong>
                  {parent && (
                    <span className="quick-ellipsis mono" title={project.path}>
                      {parent}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
          {list.isPending && <p role="status">프로젝트를 불러오는 중입니다.</p>}
          {list.isError && (
            <div role="alert">
              <p>프로젝트 목록을 불러오지 못했습니다.</p>
              <Button variant="secondary" onClick={() => void list.refetch()}>
                다시 시도
              </Button>
            </div>
          )}
          {!list.isPending && !list.isError && !results.length && (
            <p role="status">
              {list.data?.length
                ? '검색 결과가 없습니다.'
                : '등록된 프로젝트가 없습니다. 갈피 메인 창에서 프로젝트를 추가하세요.'}
            </p>
          )}
        </div>
        {selected && (
          <Preview
            project={selected}
            snapshot={status.data}
            statusFailed={status.isError}
            note={note}
            notesFailed={notes.isError}
          />
        )}
      </div>
      <div className="utility-actions quick-actions">
        {active && recordFailure && (
          <p role="alert" className="quick-feedback">
            {recordFailure.project} · {launchMessages['record-failed']}
          </p>
        )}
        {issue && (
          <div className="quick-feedback">
            <p role="alert">
              {failedProject && failedProject.id !== selectedId ? failedProject.name + ' · ' : ''}
              {issue.message}
            </p>
            {issue.settingsKind && (
              <Button
                variant="secondary"
                onClick={() => void execute('dashboard', issue.settingsKind)}
              >
                도구 설정으로 이동
              </Button>
            )}
          </div>
        )}
        {pending && <p role="status">열기 요청을 처리하는 중입니다.</p>}
        {selected && (
          <div className="quick-buttons">
            {(['editor', 'terminal'] as const).map((kind) => {
              const configured = settings.data?.[kind]
              return (
                <TooltipButton
                  key={kind}
                  tooltip={configured ? toolLabels[configured] : undefined}
                  variant={kind === 'editor' ? 'primary' : null}
                  aria-disabled={Boolean(pending)}
                  aria-label={kindLabels[kind] + ' 열기'}
                  aria-keyshortcuts={kind === 'editor' ? 'Enter' : 'Shift+Enter'}
                  onClick={() => void execute(kind)}
                >
                  <span className="quick-action-label">
                    <svg viewBox="0 0 16 16" aria-hidden="true">
                      <path
                        d={kind === 'editor' ? 'm6 4-4 4 4 4m4-8 4 4-4 4' : 'm2 4 4 4-4 4m7 0h5'}
                      />
                    </svg>
                    {kindLabels[kind]}
                  </span>
                  <kbd aria-hidden="true">{kind === 'editor' ? 'Enter' : 'Shift+Enter'}</kbd>
                </TooltipButton>
              )
            })}
            <Button
              variant={null}
              aria-disabled={Boolean(pending)}
              aria-label="대시보드 열기"
              aria-keyshortcuts="Alt+Enter"
              onClick={() => void execute('dashboard')}
            >
              <span className="quick-action-label">
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <rect x="2.5" y="2.5" width="4" height="4" rx=".5" />
                  <rect x="9.5" y="2.5" width="4" height="4" rx=".5" />
                  <rect x="2.5" y="9.5" width="4" height="4" rx=".5" />
                  <rect x="9.5" y="9.5" width="4" height="4" rx=".5" />
                </svg>
                대시보드
              </span>
              <kbd aria-hidden="true">Alt+Enter</kbd>
            </Button>
          </div>
        )}
      </div>
    </main>
  )
}
