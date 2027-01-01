import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import type { ToolKind } from '../../../../shared/launcher'
import type { ShortcutAction, ShortcutSettings } from '../../../../shared/shortcuts'
import { api } from '../../shared/api/api'
import { Button } from '../../shared/ui/Button'
import { TooltipButton } from '../../shared/ui/TooltipButton'
import { filterProjects, parentPath, recentActivity } from './model'
import { useProjects } from './useProjects'
import { useNotes } from './useNotes'
import { Notes } from './Notes'
import { Registration } from './Registration'
import { GitSummary, branch, stateLabel, dateLabel } from './GitSummary'
import { LaunchActions } from './LaunchActions'
import { ToolSettings } from './ToolSettings'
import { useLauncher } from './useLauncher'

function activity(time: number) {
  const date = new Date(time)
  if (Number.isNaN(date.getTime())) return '시각 미상'
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false })
    : date.toLocaleDateString('ko-KR', { year: '2-digit', month: 'numeric', day: 'numeric' })
}

function Brand() {
  return (
    <h1 aria-label="갈피" className="flex items-center">
      <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
        <path fill="currentColor" stroke="none" d="M4 4Q4 2 6 2H18Q20 2 20 4V22L12 17L4 22Z" />
      </svg>
      <span lang="en">
        Gal<span>pi</span>
      </span>
    </h1>
  )
}
function shortcutHint(settings: ShortcutSettings | undefined, action: ShortcutAction) {
  const key = settings?.[action]
  if (!key || !settings?.active.includes(action)) return null
  const label =
    settings.platform === 'darwin'
      ? key
          .replace('Command', '⌘')
          .replace('Control', '⌃')
          .replace('Shift', '⇧')
          .replace('Alt', '⌥')
          .replaceAll('+', '')
      : key.replace('Control', 'Ctrl')
  return <kbd>{label}</kbd>
}

type Props = { selected?: string; select: (id: string) => void }
export function Projects({ selected, select }: Props) {
  const { projects, snapshots, loading, failed, reload, refresh, prioritize } = useProjects()
  const launcher = useLauncher(reload)
  const [settingsEntry, setSettingsEntry] = useState<{
    element: HTMLButtonElement
    kind?: ToolKind
  }>()
  const settingsButton = useRef<HTMLButtonElement>(null)
  const [settingsSaved, setSettingsSaved] = useState(false)
  const [shortcuts, setShortcuts] = useState<ShortcutSettings>()
  const shortcutsRevision = useRef(0)
  const publishShortcuts = useCallback((settings?: ShortcutSettings) => {
    shortcutsRevision.current += 1
    setShortcuts(settings)
  }, [])
  useEffect(() => {
    if (!api.shortcuts) return
    let current = true
    const revision = shortcutsRevision.current
    void api.shortcuts.read().then(
      (result) => {
        if (current && revision === shortcutsRevision.current)
          setShortcuts(result.kind === 'ok' ? result.settings : undefined)
      },
      () => {
        if (current && revision === shortcutsRevision.current) setShortcuts(undefined)
      },
    )
    return () => {
      current = false
    }
  }, [])
  const popupButton = useRef<HTMLButtonElement>(null)
  const restore = useRef<HTMLButtonElement | undefined>(undefined)
  const [search, setSearch] = useState('')
  const [preview, setPreview] = useState<string>()
  const [cursor, setCursor] = useState<string>()
  const [showDetail, setShowDetail] = useState(false)
  const [windowError, setWindowError] = useState<'popup' | 'capture'>()
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const results = filterProjects(projects, snapshots, search)
  const current =
    results.find((p) => p.id === selected) ?? results.find((p) => p.id === preview) ?? results[0]
  const active = results.find((p) => p.id === cursor) ?? current
  const notes = useNotes(current?.id)
  const empty = !loading && !failed && !projects.length
  const ids = results.map((p) => p.id).join(',')
  const duplicates = new Set<string>()
  const names = new Set<string>()
  for (const { name } of projects) {
    const normalized = name.normalize('NFC')
    if (names.has(normalized)) duplicates.add(normalized)
    names.add(normalized)
  }
  useEffect(() => {
    if (!selected && current) select(current.id)
  }, [selected, current, select])
  useLayoutEffect(() => {
    if (!settingsEntry && restore.current) {
      const target = restore.current.isConnected ? restore.current : settingsButton.current
      target?.focus()
      restore.current = undefined
    }
  }, [settingsEntry])
  function openSettings(element: HTMLButtonElement, kind?: ToolKind) {
    setSettingsSaved(false)
    setSettingsEntry({ element, kind })
  }
  useEffect(() => {
    const container = list.current
    if (!container) return
    prioritize(current?.id ?? null, [])
    if (typeof IntersectionObserver === 'undefined') return
    const visible = new Set<string>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.id.slice(4)
          if (entry.isIntersecting) visible.add(id)
          else visible.delete(id)
        }
        prioritize(current?.id ?? null, Array.from(visible).slice(0, 1000))
      },
      { root: container },
    )
    for (const row of container.children) observer.observe(row)
    return () => observer.disconnect()
  }, [ids, current?.id, prioritize])
  useEffect(() => {
    if (
      !active ||
      (document.activeElement !== input.current && document.activeElement !== list.current)
    )
      return
    document.getElementById('row-' + active.id)?.scrollIntoView?.({ block: 'nearest' })
  }, [active?.id, ids, showDetail])
  const [focusProject, setFocusProject] = useState<{ id: string; fromPopup?: boolean }>()
  useEffect(() => {
    if (!current || focusProject?.id !== current.id) return
    const collapsed = window.matchMedia?.('(max-width: 554px)').matches
    if (focusProject.fromPopup && collapsed) {
      popupButton.current?.focus()
    } else {
      if (focusProject.fromPopup) list.current?.focus({ preventScroll: true })
      else document.querySelector<HTMLElement>('.detail h2')?.focus()
      document.getElementById('row-' + current.id)?.scrollIntoView?.({ block: 'nearest' })
    }
    setFocusProject(undefined)
  }, [focusProject, current])
  function choose(id: string) {
    setCursor(id)
    select(id)
    setShowDetail(true)
    if (window.matchMedia?.('(max-width: 554px)').matches) setFocusProject({ id })
  }
  const navigateFromPopup = useEffectEvent((id: string, kind?: ToolKind) => {
    change('')
    choose(id)
    const trigger = settingsButton.current
    if (settingsEntry) {
      // Navigation can update behind a modal with an unsaved or pending change.
      setFocusProject(undefined)
      return
    }
    if (kind && trigger) {
      setFocusProject(undefined)
      openSettings(trigger, kind)
    } else {
      setFocusProject({ id, fromPopup: true })
    }
  })
  useEffect(() => api.popup?.onDashboard((id, kind) => navigateFromPopup(id, kind)), [])

  async function openUtilityWindow(target: 'popup' | 'capture') {
    setWindowError(undefined)
    try {
      await api[target].open()
    } catch {
      setWindowError(target)
    }
  }

  function change(value: string) {
    setFocusProject(undefined)
    setSearch(value)
    const first = value ? filterProjects(projects, snapshots, value)[0]?.id : undefined
    setPreview(first)
    setCursor(first)
  }
  function key(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape') {
      event.preventDefault()
      change('')
      input.current?.focus()
    } else if (active && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      const index = results.indexOf(active) + (event.key === 'ArrowDown' ? 1 : -1)
      const id = results[Math.max(0, Math.min(index, results.length - 1))].id
      setCursor(id)
    } else if (active && event.key === 'Enter') {
      event.preventDefault()
      choose(active.id)
    }
  }
  const selectedState = current && snapshots.get(current.id)
  return (
    <main className={showDetail && current ? 'dashboard show-detail' : 'dashboard'}>
      <span role="status" className="sr-only">
        {settingsSaved && '변경사항을 저장했습니다.'}
      </span>
      <header className="flex items-center gap-4">
        <Brand />
        <TooltipButton
          buttonRef={settingsButton}
          tooltip="환경 설정"
          aria-label="환경 설정"
          variant="secondary"
          className="settings-button"
          aria-haspopup="dialog"
          onClick={(event) => openSettings(event.currentTarget)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m10 2-.6 2.4-2 .9L5 4 2.5 8l2 1.8v4.4l-2 1.8L5 20l2.4-1.3 2 .9L10 22h4l.6-2.4 2-.9L19 20l2.5-4-2-1.8V9.8l2-1.8L19 4l-2.4 1.3-2-.9L14 2Z" />
            <circle cx="12" cy="12" r="3.5" />
          </svg>
        </TooltipButton>
      </header>
      {settingsEntry && (
        <ToolSettings
          kind={settingsEntry.kind}
          tools={launcher.settings}
          toolsBusy={launcher.settingsBusy}
          launchBusy={Boolean(launcher.pending)}
          toolError={launcher.settingsError}
          readTools={launcher.readSettings}
          invalidateTools={launcher.invalidateSettings}
          publishShortcuts={publishShortcuts}
          close={(saved) => {
            setSettingsSaved(saved)
            restore.current = settingsEntry.element
            setSettingsEntry(undefined)
          }}
        />
      )}
      <div className={empty ? 'welcome' : 'register'}>
        {empty && (
          <>
            <svg width="56" height="56" viewBox="0 0 48 48" aria-hidden="true">
              <path d="M4 36V12Q4 9 7 9H19L24 14H41Q44 14 44 17V36Q44 39 41 39H7Q4 39 4 36Z" />
              <path d="M24 21V32M18.5 26.5H29.5" />
            </svg>
            <h2>첫 프로젝트를 등록하세요</h2>
            <p>Git 작업 폴더를 선택하면 브랜치와 변경 내역을 확인할 수 있습니다.</p>
          </>
        )}
        {!loading && (
          <Registration
            empty={empty}
            onSelect={(id) => {
              change('')
              choose(id)
              reload()
              setFocusProject({ id })
            }}
          />
        )}
      </div>
      {loading && (
        <p className="center" role="status">
          프로젝트를 불러오는 중입니다.
        </p>
      )}
      {failed && (
        <div role="alert" className="failure">
          목록을 불러오지 못했습니다.{' '}
          <Button variant="secondary" onClick={reload}>
            다시 시도
          </Button>
        </div>
      )}
      {projects.length > 0 && (
        <div className="panes">
          <aside>
            <div className="search-panel">
              <div className="search">
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                  <circle cx="7" cy="7" r="5" />
                  <path d="M11 11L15 15" />
                </svg>
                <input
                  data-slot="input"
                  ref={input}
                  type="search"
                  placeholder="프로젝트 검색"
                  aria-label="프로젝트 검색"
                  value={search}
                  onChange={(e) => change(e.target.value)}
                  onKeyDown={key}
                  aria-controls="results"
                  aria-activedescendant={active ? 'row-' + active.id : undefined}
                />
                {search && (
                  <button
                    type="button"
                    aria-label="검색 초기화"
                    title="검색 초기화"
                    onClick={() => {
                      change('')
                      input.current?.focus()
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
            </div>
            <div
              role="listbox"
              aria-label="프로젝트 목록"
              id="results"
              tabIndex={0}
              ref={list}
              onKeyDown={key}
              aria-activedescendant={active ? 'row-' + active.id : undefined}
            >
              {results.map((project) => {
                const snapshot = snapshots.get(project.id)
                const status = snapshot?.status
                const state = stateLabel(snapshot)
                const lastActivity = recentActivity(project, snapshot)
                return (
                  <div
                    role="option"
                    id={'row-' + project.id}
                    key={project.id}
                    aria-selected={current?.id === project.id}
                    data-active={active?.id === project.id}
                    onClick={() => {
                      list.current?.focus({ preventScroll: true })
                      choose(project.id)
                    }}
                  >
                    <div className="flex justify-between items-center gap-2">
                      <strong className="truncate">{project.name}</strong>
                      {status && (status.changes.total > 0 || status.ahead !== 0) && (
                        <span className="shrink-0 numbers">
                          {status.changes.total > 0 && (
                            <span className="changed" title="변경 파일">
                              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                                <path d="M3 1.5h6l4 4v9H3zM9 2v4h4M6 9h4M6 11.5h3" />
                              </svg>
                              <span className="sr-only">변경 파일 </span>
                              {status.changes.total}
                            </span>
                          )}
                          {status.ahead === null ? (
                            <span className="ahead" title="미전송 비교 불가">
                              <span aria-hidden="true">↑ –</span>
                              <span className="sr-only">미전송 비교 불가</span>
                            </span>
                          ) : (
                            status.ahead > 0 && (
                              <span className="ahead" title="미전송 커밋">
                                <span aria-hidden="true">↑</span>
                                <span className="sr-only">미전송 커밋 </span>
                                {status.ahead}
                              </span>
                            )
                          )}
                        </span>
                      )}
                    </div>
                    {duplicates.has(project.name.normalize('NFC')) && (
                      <div className="mono parent">{parentPath(project.path)}</div>
                    )}
                    <div className="flex justify-between items-center gap-2 muted">
                      {status && !state && <span className="mono truncate">{branch(status)}</span>}
                      {state && <span className={snapshot?.error ? 'error' : ''}>{state}</span>}
                      {lastActivity != null && (
                        <time aria-label={'최근 활동 ' + dateLabel(lastActivity)}>
                          {activity(lastActivity)}
                        </time>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
            {!results.length && (
              <p role="status" className="no-results">
                검색 결과가 없습니다
              </p>
            )}
          </aside>
          {current ? (
            <GitSummary
              key={current.id}
              project={current}
              snapshot={selectedState}
              refresh={() => refresh(current.id)}
              back={() => {
                setShowDetail(false)
                requestAnimationFrame(() => input.current?.focus())
              }}
              actions={
                <LaunchActions
                  projectId={current.id}
                  launcher={settingsEntry ? { ...launcher, launchBlocked: true } : launcher}
                  openSettings={openSettings}
                />
              }
            >
              <Notes projectId={current.id} state={notes} />
            </GitSummary>
          ) : (
            <p className="placeholder">다른 프로젝트 이름을 입력하거나 검색을 초기화하세요.</p>
          )}
        </div>
      )}
      <footer className="flex items-center gap-2">
        <span>프로젝트 {results.length}개</span>
        {(api.popup || api.capture) && (
          <div className="ml-auto flex flex-wrap justify-end gap-2">
            {api.popup && (
              <Button
                ref={popupButton}
                aria-label="검색 · 빠른 팝업"
                variant="secondary"
                onClick={() => void openUtilityWindow('popup')}
              >
                검색 {shortcutHint(shortcuts, 'quickPopup')}
              </Button>
            )}
            {api.capture && (
              <Button
                variant="secondary"
                aria-label="빠른 갈피 꽂기"
                onClick={() => void openUtilityWindow('capture')}
              >
                갈피 꽂기 {shortcutHint(shortcuts, 'note')}
              </Button>
            )}
            {windowError && (
              <p role="alert" className="basis-full">
                {windowError === 'popup' ? '빠른 팝업' : '갈피 입력 창'}을 열지 못했습니다. 다시
                시도하세요.
              </p>
            )}
          </div>
        )}
      </footer>
    </main>
  )
}
