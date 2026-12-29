import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ProjectResult } from '../../../../shared/projects'
import { api } from '../../shared/api/api'
import { Button } from '../../shared/ui/Button'

type Confirmation = Extract<ProjectResult, { kind: 'confirmation' }>
type ErrorCode = Extract<ProjectResult, { kind: 'error' }>['code']
type Notice = { message: string; error: boolean }

const messages: Record<ErrorCode, string> = {
  MISSING: '폴더를 찾을 수 없습니다. 위치를 확인하고 다시 선택하세요.',
  DENIED: '폴더에 접근할 권한이 없습니다. 권한을 확인하고 다시 선택하세요.',
  NOT_WORKTREE: 'Git 작업 트리가 아닙니다. Git 프로젝트 폴더를 선택하세요.',
  WSL: 'WSL 내부 폴더는 지원하지 않습니다. Windows의 로컬 폴더를 선택하세요.',
  UNSUPPORTED_PATH: '지원하지 않는 경로입니다. 로컬 폴더를 선택하세요.',
  GIT_UNAVAILABLE: 'Git을 찾을 수 없습니다. Git 설치를 확인하고 다시 시도하세요.',
  TIMEOUT: 'Git 확인 시간이 초과되었습니다. 다시 시도하세요.',
  GIT_FAILED: 'Git 상태를 확인할 수 없습니다. 저장소를 확인하고 다시 시도하세요.',
  ROOT_CHANGED: '작업 트리 루트가 변경되었습니다. 폴더를 다시 선택하세요.',
  NO_DEFAULT_WORKSPACE: '기본 작업 공간을 찾을 수 없습니다. 갈피를 다시 시작하세요.',
  INVALID_REQUEST: '등록 요청이 만료되었습니다. 폴더를 다시 선택하세요.',
  INTERNAL: '프로젝트를 등록할 수 없습니다. 다시 시도하세요.',
}

export function Registration({
  onSelect,
  empty,
}: {
  onSelect: (id: string) => void
  empty: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [confirmation, setConfirmation] = useState<Confirmation>()
  const [notice, setNotice] = useState<Notice>()
  const add = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const pending = useRef<Confirmation | undefined>(undefined)
  const mounted = useRef(false)
  const returnFocus = useRef(false)
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (pending.current) void api.projects.cancel(pending.current.token).catch(() => {})
    }
  }, [])

  useLayoutEffect(() => {
    if (!confirmation) return
    const modal = dialog.current!
    modal.showModal()
    modal.querySelector('button')?.focus()
    return () => modal.close()
  }, [confirmation])

  useLayoutEffect(() => {
    if (!busy && !confirmation && returnFocus.current) {
      add.current?.focus()
      returnFocus.current = false
    }
  }, [busy, confirmation])

  useEffect(() => {
    if (!notice || notice.error) return
    const timer = window.setTimeout(() => setNotice(undefined), 4000)
    return () => window.clearTimeout(timer)
  }, [notice])

  async function submit(action: 'register' | 'confirm' | 'cancel') {
    if (busy) return
    setBusy(true)
    setNotice(undefined)
    returnFocus.current = true
    const token = pending.current?.token
    pending.current = undefined
    try {
      const result = await (action === 'register'
        ? api.projects.register()
        : api.projects[action](token!))
      if (!mounted.current) {
        if (result.kind === 'confirmation') await api.projects.cancel(result.token)
        return
      }
      if (result.kind === 'confirmation') {
        pending.current = result
        setConfirmation(result)
        return
      }
      setConfirmation(undefined)
      if (result.kind === 'registered' || result.kind === 'duplicate') {
        setNotice({
          message:
            result.kind === 'duplicate'
              ? '이미 등록된 프로젝트입니다. 기존 프로젝트를 선택했습니다.'
              : '프로젝트를 등록했습니다.',
          error: false,
        })
        onSelect(result.project.id)
      } else if (result.kind === 'error') {
        setNotice({ message: messages[result.code], error: true })
      }
    } catch {
      if (mounted.current) {
        setConfirmation(undefined)
        setNotice({ message: messages.INTERNAL, error: true })
      }
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  return (
    <>
      <Button ref={add} disabled={busy} aria-busy={busy} onClick={() => void submit('register')}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M8 2.5v11M2.5 8h11"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
        <span className={empty ? undefined : 'project-add-label'}>프로젝트 추가</span>
      </Button>
      {busy && !confirmation && <span role="status">폴더 확인 중</span>}
      {confirmation && (
        <dialog
          ref={dialog}
          aria-labelledby={titleId}
          aria-describedby={descriptionId}
          onCancel={(event) => {
            event.preventDefault()
            void submit('cancel')
          }}
        >
          <h2 id={titleId}>작업 트리 루트 등록</h2>
          <p id={descriptionId}>선택한 폴더의 Git 작업 트리 루트를 등록할까요?</p>
          <code>{confirmation.path}</code>
          {busy && <p role="status">등록 요청 처리 중</p>}
          <div className="dialog-actions">
            <Button variant="secondary" disabled={busy} onClick={() => void submit('cancel')}>
              취소
            </Button>
            <Button disabled={busy} onClick={() => void submit('confirm')}>
              등록
            </Button>
          </div>
        </dialog>
      )}
      {notice && (
        <div className="notice">
          <span role={notice.error ? 'alert' : 'status'}>{notice.message}</span>
          {notice.error && (
            <Button
              variant="secondary"
              onClick={() => {
                setNotice(undefined)
                add.current?.focus()
              }}
            >
              닫기
            </Button>
          )}
        </div>
      )}
    </>
  )
}
