import { useId, useLayoutEffect, useRef } from 'react'
import { toolKind, toolKinds, toolLabels, type ToolKind } from '../../../../shared/launcher'
import { Button } from '../../shared/ui/Button'
import { SettingsSelect, ShortcutSettings } from './ShortcutSettings'
import { useSettingsForm } from './useSettingsForm'

export const kindLabels: Record<ToolKind, string> = { editor: '에디터', terminal: '터미널' }

export function ToolSettings({
  kind,
  ...options
}: Parameters<typeof useSettingsForm>[0] & { kind?: ToolKind }) {
  const form = useSettingsForm(options)
  const closeButton = useRef<HTMLButtonElement>(null)
  const title = useId()
  const toolsTitle = useId()
  useLayoutEffect(() => {
    const modal = form.dialog.current!
    modal.showModal()
    const field = modal.querySelector<HTMLSelectElement>(`select[data-kind="${kind ?? 'editor'}"]`)
    if (field && !field.disabled && field.getAttribute('aria-disabled') !== 'true') field.focus()
    else closeButton.current?.focus()
    return () => modal.close()
  }, [form.dialog, kind])

  return (
    <dialog
      ref={form.dialog}
      aria-labelledby={title}
      className="tool-settings"
      onFocusCapture={form.cancelRetryFocus}
      onCancel={(event) => {
        event.preventDefault()
        form.dismiss()
      }}
    >
      <div className="settings-heading">
        <h2 id={title}>환경 설정</h2>
        <Button
          ref={closeButton}
          variant="secondary"
          className="settings-close"
          aria-label="닫기"
          aria-disabled={form.saving}
          onClick={form.dismiss}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </Button>
      </div>
      <form
        className="settings-form"
        onSubmit={(event) => {
          event.preventDefault()
          void form.save()
        }}
      >
        <div className="settings-body">
          <section className="launch-settings" aria-labelledby={toolsTitle}>
            <div className="settings-section-heading">
              <h3 id={toolsTitle}>실행 도구</h3>
              <Button
                variant="secondary"
                className="settings-rescan"
                aria-label="설치된 도구 다시 찾기"
                aria-disabled={form.blocked}
                data-settings-focus="retry-tools"
                onClick={() => void form.rescan()}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                  <path d="M20 8a8 8 0 1 0 0 8m0-13v5h-5" />
                </svg>
                다시 찾기
              </Button>
            </div>
            <div className="tool-options">
              {toolKind.options.map((toolKind) => {
                const available =
                  options.tools?.available.filter((id) => toolKinds[id] === toolKind) ?? []
                const selected = form.toolDraft[toolKind] ?? options.tools?.[toolKind]
                const canRevert = Boolean(selected && selected !== options.tools?.[toolKind])
                const error = form.errorFor(toolKind)
                const errorId = `${toolsTitle}-${toolKind}-error`
                return (
                  <label key={toolKind}>
                    <span>기본 {kindLabels[toolKind]}</span>
                    <SettingsSelect
                      aria-label={`기본 ${kindLabels[toolKind]}`}
                      aria-disabled={form.blocked || Boolean(options.toolError)}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={error ? errorId : undefined}
                      data-kind={toolKind}
                      data-settings-focus={toolKind}
                      disabled={!available.length && !canRevert}
                      value={selected ?? ''}
                      onChange={(event) => {
                        const choice = available.find((id) => id === event.target.value)
                        if (choice || (canRevert && !event.target.value))
                          form.changeTool(toolKind, choice)
                      }}
                    >
                      <option value="" disabled={!canRevert}>
                        {canRevert
                          ? '변경 취소'
                          : available.length
                            ? '선택하세요'
                            : '설치된 도구 없음'}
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
                    </SettingsSelect>
                    {error && (
                      <span className="error" id={errorId} role="alert">
                        {error}
                      </span>
                    )}
                  </label>
                )
              })}
            </div>
            {options.toolsBusy && <p role="status">설치된 도구 확인 중</p>}
            {options.launchBusy && (
              <p role="status">도구를 여는 중입니다. 완료 후 설정을 변경할 수 있습니다.</p>
            )}
            {options.toolError && (
              <p role="alert" className="error">
                {options.toolError}
              </p>
            )}
            <p>외부 앱은 인터넷에 연결할 수 있습니다.</p>
          </section>
          <ShortcutSettings {...form} />
          {form.issue && !form.issue.field && (
            <p role="alert" className="error" tabIndex={-1} data-save-error="">
              {form.issue.message}
            </p>
          )}
          {form.saving && <p role="status">변경사항 저장 중</p>}
          {form.saved && <p role="status">변경사항을 저장했습니다.</p>}
        </div>
        <div className="settings-footer">
          <Button variant="secondary" aria-disabled={form.saving} onClick={form.dismiss}>
            취소
          </Button>
          <Button type="submit" aria-disabled={!form.canSave} disabled={!form.canSave}>
            변경사항 저장
          </Button>
        </div>
      </form>
    </dialog>
  )
}
