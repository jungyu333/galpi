import { useId, useLayoutEffect, useRef, useState } from 'react'
import {
  toolKinds,
  toolLabels,
  type LaunchSettings,
  type ToolId,
  type ToolKind,
} from '../../../../shared/launcher'
import { Button } from '../../shared/ui/Button'
import { ShortcutSettings } from './ShortcutSettings'

export const kindLabels: Record<ToolKind, string> = { editor: '에디터', terminal: '터미널' }
const pendingLabels = {
  read: '설치된 도구 확인 중',
  save: '기본 도구 저장 중',
  launch: '도구를 여는 중입니다. 완료 후 설정을 변경할 수 있습니다.',
}

export function ToolSettings({
  kind,
  settings,
  busy,
  error,
  rescan,
  save,
  close,
}: {
  kind?: ToolKind
  settings?: LaunchSettings
  busy?: keyof typeof pendingLabels
  error?: string
  rescan: () => void
  save: (kind: ToolKind, id: ToolId) => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const [savingShortcut, setSavingShortcut] = useState(false)
  const title = useId()
  const toolsTitle = useId()
  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    const field = modal.querySelector<HTMLSelectElement>(`select[data-kind="${kind ?? 'editor'}"]`)
    if (field && !field.disabled) field.focus()
    else closeButton.current?.focus()
    return () => modal.close()
  }, [kind])

  return (
    <dialog
      ref={dialog}
      aria-labelledby={title}
      className="tool-settings"
      onCancel={(event) => {
        event.preventDefault()
        if (!savingShortcut) close()
      }}
    >
      <div className="settings-heading">
        <h2 id={title}>환경 설정</h2>
        <Button
          ref={closeButton}
          variant="secondary"
          aria-disabled={savingShortcut}
          onClick={savingShortcut ? undefined : close}
        >
          닫기
        </Button>
      </div>
      <div className="settings-body">
        <section className="launch-settings" aria-labelledby={toolsTitle}>
          <div className="settings-section-heading">
            <h3 id={toolsTitle}>실행 도구</h3>
            <Button
              variant="secondary"
              aria-disabled={busy != null}
              onClick={busy ? undefined : rescan}
            >
              설치된 도구 다시 찾기
            </Button>
          </div>
          <div className="tool-options">
            {(['editor', 'terminal'] as const).map((toolKind) => {
              const available = settings?.available.filter((id) => toolKinds[id] === toolKind) ?? []
              const selected = settings?.[toolKind]
              return (
                <label key={toolKind}>
                  <span>기본 {kindLabels[toolKind]}</span>
                  <select
                    data-kind={toolKind}
                    aria-disabled={busy != null}
                    disabled={!available.length}
                    value={selected ?? ''}
                    onChange={(event) => {
                      const choice = available.find((id) => id === event.target.value)
                      if (!busy && choice) save(toolKind, choice)
                    }}
                  >
                    <option value="" disabled>
                      {available.length ? '선택하세요' : '설치된 도구 없음'}
                    </option>
                    {selected && !available.includes(selected) && (
                      <option value={selected} disabled>
                        {toolLabels[selected]} (사용할 수 없음)
                      </option>
                    )}
                    {available.map((id) => (
                      <option key={id} value={id}>
                        {toolLabels[id]}
                      </option>
                    ))}
                  </select>
                </label>
              )
            })}
          </div>
          {busy && <p role="status">{pendingLabels[busy]}</p>}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <p>외부 앱은 인터넷에 연결할 수 있습니다.</p>
        </section>
        <ShortcutSettings saving={savingShortcut} setSaving={setSavingShortcut} />
      </div>
    </dialog>
  )
}
