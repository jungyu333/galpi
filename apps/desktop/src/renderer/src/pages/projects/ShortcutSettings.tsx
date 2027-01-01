import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import {
  shortcutModifiers,
  type ShortcutAction,
  type ShortcutSettings as Settings,
} from '../../../../shared/shortcuts'
import { api } from '../../shared/api/api'
import { Button } from '../../shared/ui/Button'

const actions = { quickPopup: '빠른 팝업', note: '갈피 꽂기' }
const keys = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789']
type Choice = { modifier: string; key: string }
const errors = {
  DUPLICATE: '다른 동작에 지정한 단축키입니다. 다른 조합을 선택하세요.',
  UNAVAILABLE:
    '단축키를 등록할 수 없습니다. 다른 앱이 사용 중인지 확인하거나 다른 조합을 선택하세요.',
  INVALID_REQUEST: '지원하지 않는 단축키입니다. 다른 조합을 선택하세요.',
  INTERNAL: '단축키 저장 결과를 확인할 수 없습니다. 다시 확인하세요.',
  CLEANUP_PENDING: '이전 단축키 해제를 다시 시도하고 있습니다. 잠시 후 다시 확인하세요.',
}

function displayModifier(modifier: string, platform: Settings['platform']) {
  return platform === 'darwin'
    ? modifier.replace('Alt', 'Option')
    : modifier.replace('Control', 'Ctrl')
}

export function ShortcutSettings({
  saving,
  setSaving,
}: {
  saving: boolean
  setSaving: (saving: boolean) => void
}) {
  const [settings, setSettings] = useState<Settings>()
  const [draft, setDraft] = useState<Partial<Record<ShortcutAction, Choice>>>({})
  const [error, setError] = useState<string>()
  const [status, setStatus] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  const title = useId()
  const retry = useRef<HTMLButtonElement>(null)
  const feedback = useRef<HTMLParagraphElement>(null)
  const modifier = useRef<Partial<Record<ShortcutAction, HTMLSelectElement | null>>>({})
  const restoreFocus = useRef<ShortcutAction | undefined>(undefined)

  useLayoutEffect(() => {
    if (settings && (status || error)) feedback.current?.scrollIntoView?.({ block: 'nearest' })
  }, [settings, status, error])

  useLayoutEffect(() => {
    if (!restoreFocus.current) return
    if (settings) {
      modifier.current[restoreFocus.current]?.focus()
      restoreFocus.current = undefined
    } else if (error) {
      retry.current?.focus()
    }
  }, [settings, error])

  useEffect(() => {
    let current = true
    async function read() {
      try {
        const result = await api.shortcuts.read()
        if (!current) return
        if (result.kind === 'error' && result.code === 'CLEANUP_PENDING') {
          setError(errors.CLEANUP_PENDING)
          return
        }
        if (result.kind === 'error') throw Error()
        setSettings(result.settings)
      } catch {
        if (current) setError('단축키 설정을 불러오지 못했습니다.')
      }
    }
    void read()
    return () => {
      current = false
    }
  }, [attempt])

  async function save(action: ShortcutAction, key: string | null) {
    if (saving) return
    setSaving(true)
    setError(undefined)
    setStatus(undefined)
    try {
      const result = await api.shortcuts.save(action, key)
      if (result.kind === 'error') {
        if (result.code === 'INTERNAL' || result.code === 'CLEANUP_PENDING') {
          restoreFocus.current = action
          setSettings(undefined)
        }
        setError(errors[result.code])
      } else {
        setSettings(result.settings)
        setStatus(actions[action] + (key ? ' 단축키를 저장했습니다.' : ' 단축키를 해제했습니다.'))
      }
    } catch {
      restoreFocus.current = action
      setSettings(undefined)
      setError(errors.INTERNAL)
    } finally {
      setDraft((previous) => ({ ...previous, [action]: undefined }))
      setSaving(false)
    }
  }

  return (
    <section className="shortcut-settings" aria-labelledby={title}>
      <h3 id={title}>전역 단축키</h3>
      {settings ? (
        <>
          {settings.mode === 'disabled' && (
            <p>개발·테스트 환경에서는 단축키를 등록하지 않습니다.</p>
          )}
          <div className="shortcut-options">
            {(['quickPopup', 'note'] as const).map((action) => {
              const stored = settings[action] ?? ''
              const split = stored.lastIndexOf('+')
              const choice = draft[action] ?? {
                modifier: stored.slice(0, split),
                key: stored.slice(split + 1),
              }
              const value = choice.modifier ? choice.modifier + '+' + choice.key : ''
              const canSave = !saving && value !== stored && (!choice.modifier || !!choice.key)
              const label = actions[action] + ' 단축키'
              const actionId = `${title}-${action}`
              const conflict = settings.conflicts.includes(action)
              let registration: string | undefined
              if (conflict) registration = '등록할 수 없습니다. 다른 조합을 선택하세요.'
              else if (settings.mode === 'production' && settings[action])
                registration = settings.active.includes(action) ? '등록됨' : '미등록'
              function change(next: Choice) {
                setDraft({ ...draft, [action]: next })
                setError(undefined)
                setStatus(undefined)
              }
              return (
                <div
                  key={action}
                  className="shortcut-row"
                  role="group"
                  aria-labelledby={actionId}
                  aria-describedby={registration ? `${actionId}-status` : undefined}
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
                  <select
                    ref={(field) => {
                      modifier.current[action] = field
                    }}
                    aria-label={label + ' 보조 키'}
                    value={choice.modifier}
                    disabled={saving}
                    onChange={(event) => {
                      const modifier = event.target.value
                      change({ modifier, key: modifier ? choice.key : '' })
                    }}
                  >
                    <option value="">사용 안 함</option>
                    {shortcutModifiers.map((modifier) => {
                      if (settings.platform === 'win32' && modifier.startsWith('Command+'))
                        return null
                      const display = displayModifier(modifier, settings.platform)
                      return (
                        <option key={modifier} value={modifier}>
                          {display}
                        </option>
                      )
                    })}
                  </select>
                  <select
                    aria-label={label + ' 문자 또는 숫자'}
                    value={choice.key}
                    disabled={saving || !choice.modifier}
                    onChange={(event) => change({ ...choice, key: event.target.value })}
                  >
                    <option value="" disabled>
                      키 선택
                    </option>
                    {keys.map((key) => (
                      <option key={key}>{key}</option>
                    ))}
                  </select>
                  <Button
                    variant="secondary"
                    aria-label={label + ' 저장'}
                    aria-disabled={!canSave}
                    onClick={() => {
                      if (canSave) void save(action, value || null)
                    }}
                  >
                    저장
                  </Button>
                </div>
              )
            })}
          </div>
          {(saving || status) && (
            <p ref={feedback} role="status">
              {saving ? '단축키 저장 중' : status}
            </p>
          )}
        </>
      ) : (
        !error && <p role="status">단축키 확인 중</p>
      )}
      {error && (
        <p ref={feedback} role="alert" className="error">
          {error}
        </p>
      )}
      {!settings && error && (
        <Button
          ref={retry}
          variant="secondary"
          onClick={() => {
            restoreFocus.current ??= 'quickPopup'
            setError(undefined)
            setAttempt(attempt + 1)
          }}
        >
          단축키 다시 확인
        </Button>
      )}
    </section>
  )
}
