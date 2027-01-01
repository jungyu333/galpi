import { useId, type ComponentProps } from 'react'
import {
  shortcutAction,
  shortcutModifiers,
  type ShortcutSettings as Settings,
} from '../../../../shared/shortcuts'
import { Button } from '../../shared/ui/Button'
import type { useSettingsForm } from './useSettingsForm'

const actions = { quickPopup: '빠른 팝업', note: '갈피 꽂기' }
const keys = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789']

function displayModifier(modifier: string, platform: Settings['platform']) {
  return platform === 'darwin'
    ? modifier.replace('Alt', 'Option')
    : modifier.replace('Control', 'Ctrl')
}

export function SettingsSelect(props: ComponentProps<'select'>) {
  return (
    <span className="settings-select">
      <select {...props} />
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <path d="m6 9 6 6 6-6" />
      </svg>
    </span>
  )
}

export function ShortcutSettings({
  shortcuts,
  shortcutError,
  saving,
  choices,
  shortcutChanged,
  changeShortcut,
  errorFor,
  retryShortcuts,
}: ReturnType<typeof useSettingsForm>) {
  const title = useId()

  return (
    <section className="shortcut-settings" aria-labelledby={title}>
      <h3 id={title}>전역 단축키</h3>
      {shortcuts && (
        <>
          {shortcuts.mode === 'disabled' && (
            <p>개발·테스트 환경에서는 단축키를 등록하지 않습니다.</p>
          )}
          <div className="shortcut-options">
            {shortcutAction.options.map((action) => {
              const choice = choices[action]
              const label = actions[action] + ' 단축키'
              const actionId = `${title}-${action}`
              const unchanged = !shortcutChanged(action)
              const conflict = unchanged && shortcuts.conflicts.includes(action)
              const error = errorFor(action)
              let registration: string | undefined
              if (conflict) registration = '등록할 수 없습니다. 다른 조합을 선택하세요.'
              else if (unchanged && shortcuts.mode === 'production' && shortcuts[action])
                registration = shortcuts.active.includes(action) ? '등록됨' : '미등록'
              const description =
                [registration && `${actionId}-status`, error && `${actionId}-error`]
                  .filter(Boolean)
                  .join(' ') || undefined
              return (
                <div
                  key={action}
                  className="shortcut-row"
                  role="group"
                  aria-labelledby={actionId}
                  aria-describedby={description}
                >
                  <div className="shortcut-label">
                    <span id={actionId}>{actions[action]}</span>
                    {registration && (
                      <span
                        id={`${actionId}-status`}
                        className={conflict ? 'shortcut-state error' : 'shortcut-state'}
                      >
                        {registration}
                      </span>
                    )}
                  </div>
                  <div className="shortcut-controls">
                    <SettingsSelect
                      aria-label={label + ' 보조 키'}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={description}
                      disabled={saving}
                      data-settings-focus={
                        choice.modifier ? `modifier-${action}` : `modifier-${action} ${action}`
                      }
                      value={choice.modifier}
                      onChange={(event) => {
                        const modifier = event.target.value
                        changeShortcut(action, { modifier, key: modifier ? choice.key : '' })
                      }}
                    >
                      <option value="">사용 안 함</option>
                      {shortcutModifiers.map((modifier) => {
                        if (shortcuts.platform === 'win32' && modifier.startsWith('Command+'))
                          return null
                        return (
                          <option key={modifier} value={modifier}>
                            {displayModifier(modifier, shortcuts.platform)}
                          </option>
                        )
                      })}
                    </SettingsSelect>
                    <span aria-hidden="true">+</span>
                    <SettingsSelect
                      aria-label={label + ' 문자 또는 숫자'}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={description}
                      data-settings-focus={choice.modifier ? action : undefined}
                      value={choice.key}
                      disabled={saving || !choice.modifier}
                      onChange={(event) =>
                        changeShortcut(action, { ...choice, key: event.target.value })
                      }
                    >
                      <option value="" disabled>
                        키 선택
                      </option>
                      {keys.map((key) => (
                        <option key={key}>{key}</option>
                      ))}
                    </SettingsSelect>
                  </div>
                  {error && (
                    <p
                      id={`${actionId}-error`}
                      className="shortcut-field-error error"
                      role="alert"
                      data-settings-error={action}
                    >
                      {error}
                    </p>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
      {!shortcuts && !shortcutError && <p role="status">단축키 확인 중</p>}
      {shortcutError && (
        <>
          <p role="alert" className="error">
            {shortcutError}
          </p>
          <Button
            variant="secondary"
            data-settings-focus="retry-shortcuts"
            aria-disabled={saving}
            onClick={retryShortcuts}
          >
            단축키 다시 확인
          </Button>
        </>
      )}
    </section>
  )
}
