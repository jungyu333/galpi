import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { Button } from '../../shared/ui/Button'
import type { useNotes, Draft } from './useNotes'

type Props = { projectId: string; state: ReturnType<typeof useNotes> }

export function Notes({ projectId, state }: Props) {
  const { notes, busy, editor, failed, retry, setDraft, submit } = state
  const draft = editor?.draft
  const input = useRef<HTMLInputElement>(null)
  const add = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  const form = useRef<HTMLDivElement>(null)
  const restore = useRef<Draft | undefined>(undefined)
  const restoreAfterRetry = useRef(false)
  const composing = useRef(false)
  const remaining = notes?.filter((note) => !note.isCompleted).length
  const valid = Boolean(draft?.content.trim() && !/[\r\n\u2028\u2029\0]/u.test(draft.content))

  useLayoutEffect(() => {
    if (failed || !restoreAfterRetry.current) return
    restoreAfterRetry.current = false
    if (document.activeElement === document.body) (input.current ?? add.current)?.focus()
  }, [failed])

  useLayoutEffect(() => {
    if (draft && opener.current) input.current?.focus()
    if (!draft && restore.current) {
      if (
        document.activeElement === document.body ||
        form.current?.contains(document.activeElement)
      ) {
        const id = restore.current.id
        const edit = id ? document.getElementById('edit-note-' + id) : null
        const target = edit ?? add.current
        target?.focus()
      }
      restore.current = undefined
      opener.current = null
    }
  }, [Boolean(draft)])

  function start(button: HTMLButtonElement, next: Draft) {
    if (draft || busy) return
    opener.current = button
    setDraft(next)
  }
  function cancel() {
    if (busy) return
    restore.current = draft
    setDraft()
  }
  function save() {
    if (!draft || busy || !valid || composing.current) return
    restore.current = draft
    submit(
      draft.id
        ? { action: 'update', projectId, id: draft.id, content: draft.content }
        : { action: 'create', projectId, content: draft.content },
    )
  }
  function key(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.keyCode === 229 || composing.current) return
    if (event.key === 'Escape') {
      event.preventDefault()
      cancel()
    } else if (event.key === 'Enter' && event.target === input.current) {
      event.preventDefault()
      save()
    }
  }

  return (
    <section className="notes dashboard-section" aria-labelledby="notes-title">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3 2H13V14L8 11L3 14Z" />
          </svg>
          <h3 id="notes-title">갈피</h3>
          {remaining !== undefined && (
            <span className="note-count muted">{remaining}개 미완료</span>
          )}
        </div>
        <button
          ref={add}
          type="button"
          className="note-add"
          aria-disabled={busy || !!draft}
          onClick={(event) => start(event.currentTarget, { content: '' })}
        >
          <span aria-hidden="true">＋</span> 갈피 꽂기
        </button>
      </div>
      {failed && (
        <div className="flex items-center gap-2 flex-wrap">
          <p role="alert">갈피를 불러오지 못했습니다.</p>
          <Button
            variant="secondary"
            onClick={(event) => {
              restoreAfterRetry.current = document.activeElement === event.currentTarget
              retry()
            }}
            onBlur={() => {
              restoreAfterRetry.current = false
            }}
          >
            다시 시도
          </Button>
        </div>
      )}
      {!notes && !failed && (
        <p className="muted" role="status">
          갈피를 불러오는 중입니다.
        </p>
      )}
      {draft && (
        <div ref={form} className="note-form" onKeyDown={key}>
          <input
            ref={input}
            aria-label="갈피 내용"
            placeholder="다음에 할 일을 한 줄로 적어주세요"
            value={draft.content}
            readOnly={busy}
            onCompositionStart={() => {
              composing.current = true
            }}
            onCompositionEnd={() => {
              composing.current = false
            }}
            onChange={(event) => setDraft({ ...draft, content: event.target.value })}
          />
          <Button aria-disabled={!valid || busy} onClick={save}>
            저장
          </Button>
          <Button variant="secondary" aria-disabled={busy} onClick={cancel}>
            취소
          </Button>
        </div>
      )}
      {editor?.notice && (
        <p className="note-notice" role={editor.failed ? 'alert' : 'status'}>
          {editor.notice}
        </p>
      )}
      {notes?.length === 0 && !draft && (
        <p className="muted">다음에 할 일을 첫 갈피로 남겨보세요.</p>
      )}
      {notes && notes.length > 0 && (
        <ul className="note-list">
          {notes.map((note) => (
            <li
              key={note.id}
              className="note-row"
              data-pinned={note.isPinned}
              data-completed={note.isCompleted}
            >
              <button
                type="button"
                role="checkbox"
                aria-checked={note.isCompleted}
                aria-label={note.content}
                aria-disabled={busy || !!draft}
                onClick={() => {
                  if (!busy && !draft)
                    submit({
                      action: 'setCompleted',
                      projectId,
                      id: note.id,
                      value: !note.isCompleted,
                    })
                }}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                  {note.isCompleted ? (
                    <path d="M2 8L6 12L14 4" />
                  ) : (
                    <rect x="2" y="2" width="12" height="12" rx="2" />
                  )}
                </svg>
              </button>
              <span className="note-text" id={'note-' + note.id}>
                {note.content}
              </span>
              {note.isPinned && <span className="pinned-label">고정됨</span>}
              <button
                type="button"
                id={'edit-note-' + note.id}
                aria-label="수정"
                aria-describedby={'note-' + note.id}
                title="수정"
                aria-disabled={busy || !!draft}
                onClick={(event) =>
                  start(event.currentTarget, { id: note.id, content: note.content })
                }
              >
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M2 14L3 10L11 2L14 5L6 13Z M9 4L12 7" />
                </svg>
              </button>
              {!note.isCompleted && (
                <button
                  type="button"
                  aria-label={note.isPinned ? '고정 해제' : '고정'}
                  aria-describedby={'note-' + note.id}
                  title={note.isPinned ? '고정 해제' : '고정'}
                  aria-disabled={busy || !!draft}
                  onClick={() => {
                    if (!busy && !draft)
                      submit({ action: 'setPinned', projectId, id: note.id, value: !note.isPinned })
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M9 2L14 7L12 7L9 10L9 13L3 7L6 7L9 4Z M6 10L2 14" />
                  </svg>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
