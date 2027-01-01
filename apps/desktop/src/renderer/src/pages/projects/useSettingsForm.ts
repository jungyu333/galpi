import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  toolKind,
  type LaunchSettings,
  type ToolId,
  type ToolKind,
} from '../../../../shared/launcher'
import type { SettingsPatch, SettingsResult } from '../../../../shared/settings'
import {
  shortcutAction,
  type ShortcutAction,
  type ShortcutSettings,
} from '../../../../shared/shortcuts'
import { api } from '../../shared/api/api'
import type { ToolChanges } from './useLauncher'

type Field = ToolKind | ShortcutAction
type FocusTarget = Field | 'retry-shortcuts' | 'retry-tools' | `modifier-${ShortcutAction}`
export type ShortcutChoice = { modifier: string; key: string }
type Issue = { field?: Field; message: string }
export const duplicate = '다른 동작에 지정한 단축키입니다. 다른 조합을 선택하세요.'
const errors = {
  DUPLICATE: duplicate,
  UNAVAILABLE:
    '단축키를 등록할 수 없습니다. 다른 앱이 사용 중인지 확인하거나 다른 조합을 선택하세요.',
  INVALID_REQUEST: '지원하지 않는 설정입니다. 다른 값을 선택하세요.',
  INTERNAL: '설정 저장 결과를 확인할 수 없습니다. 다시 확인하세요.',
  CLEANUP_PENDING: '이전 단축키 해제를 다시 시도하고 있습니다. 잠시 후 다시 확인하세요.',
  BUSY: '다른 작업을 처리하고 있습니다. 잠시 후 다시 시도하세요.',
  TOOL_UNAVAILABLE: '선택한 도구를 사용할 수 없습니다. 설치된 도구를 다시 찾아보세요.',
}

function parseShortcut(value: string | null): ShortcutChoice {
  if (!value) return { modifier: '', key: '' }
  const split = value.lastIndexOf('+')
  return { modifier: value.slice(0, split), key: value.slice(split + 1) }
}

function shortcutValue(choice: ShortcutChoice) {
  return choice.modifier ? choice.modifier + '+' + choice.key : null
}

export function useSettingsForm({
  tools,
  toolsBusy,
  toolError,
  launchBusy,
  readTools,
  invalidateTools,
  publishShortcuts,
  close,
}: {
  tools?: LaunchSettings
  toolsBusy: boolean
  toolError?: string
  launchBusy: boolean
  readTools: (rescan: boolean, committed?: ToolChanges) => Promise<LaunchSettings | undefined>
  invalidateTools: () => void
  publishShortcuts: (settings?: ShortcutSettings) => void
  close: (saved: boolean) => void
}) {
  const [toolDraft, setToolDraft] = useState<ToolChanges>({})
  const [shortcutDraft, setShortcutDraft] = useState<
    Partial<Record<ShortcutAction, ShortcutChoice>>
  >({})
  const [lastShortcutChange, setLastShortcutChange] = useState<ShortcutAction>()
  const [shortcuts, setShortcuts] = useState<ShortcutSettings>()
  const [shortcutError, setShortcutError] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [issue, setIssue] = useState<Issue>()
  const [toolRecovery, setToolRecovery] = useState(false)
  const [shortcutRecovery, setShortcutRecovery] = useState(false)
  const savePending = useRef(false)
  const shortcutPending = useRef(true)
  const shortcutReadVersion = useRef(0)
  const toolRefreshPending = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const focus = useRef<FocusTarget | undefined>(undefined)
  const focusAfterRetry = useRef<ShortcutAction>('quickPopup')

  useLayoutEffect(() => {
    if (issue && !issue.field && !saving) {
      dialog.current?.querySelector<HTMLElement>('[data-save-error]')?.focus()
    }
  }, [issue, saving])

  useLayoutEffect(() => {
    const field = focus.current
    if (!field) return
    const target = dialog.current?.querySelector<HTMLElement>(`[data-settings-focus~="${field}"]`)
    if (!target) return
    focus.current = undefined
    target.focus({ preventScroll: true })
    const alert = target.closest('.shortcut-row, label, section')?.querySelector('[role="alert"]')
    const visible = alert ?? target
    visible.scrollIntoView?.({ block: 'nearest' })
  }, [issue, shortcuts, shortcutError, tools, toolError, saving])

  useEffect(() => {
    let current = true
    const version = shortcutReadVersion.current
    const currentRead = () => current && version === shortcutReadVersion.current
    async function readShortcuts() {
      try {
        const result = await api.shortcuts.read()
        if (!currentRead()) return
        if (result.kind === 'error') {
          if (result.code === 'CLEANUP_PENDING') {
            if (focus.current) focus.current = 'retry-shortcuts'
            setShortcutError(errors.CLEANUP_PENDING)
            if (!attempt) publishShortcuts(undefined)
            return
          }
          throw Error()
        }
        setShortcuts(result.settings)
        setShortcutRecovery(false)
        publishShortcuts(result.settings)
        setShortcutDraft((previous) => {
          const next = { ...previous }
          for (const action of shortcutAction.options) {
            const choice = next[action]
            if (choice && shortcutValue(choice) === result.settings[action]) delete next[action]
          }
          return next
        })
      } catch {
        if (currentRead()) {
          if (focus.current) focus.current = 'retry-shortcuts'
          setShortcutError('단축키 설정을 불러오지 못했습니다.')
          if (!attempt) publishShortcuts(undefined)
        }
      } finally {
        if (currentRead()) shortcutPending.current = false
      }
    }
    void readShortcuts()
    return () => {
      current = false
    }
  }, [attempt, publishShortcuts])

  function retryShortcuts() {
    if (savePending.current || shortcutPending.current) return
    shortcutPending.current = true
    focus.current = `modifier-${focusAfterRetry.current}`
    setShortcutError(undefined)
    setAttempt((previous) => previous + 1)
  }

  async function rescan() {
    if (savePending.current || toolRefreshPending.current || launchBusy || toolsBusy) return
    toolRefreshPending.current = true
    try {
      const fresh = await readTools(true)
      if (!fresh) return
      setToolRecovery(false)
      setToolDraft((previous) => {
        const next = { ...previous }
        for (const kind of toolKind.options) {
          if (next[kind] === fresh[kind]) delete next[kind]
        }
        return next
      })
      if (issue?.field && toolKind.safeParse(issue.field).success) setIssue(undefined)
    } finally {
      toolRefreshPending.current = false
    }
  }

  const choices = {
    quickPopup: shortcutDraft.quickPopup ?? parseShortcut(shortcuts?.quickPopup ?? null),
    note: shortcutDraft.note ?? parseShortcut(shortcuts?.note ?? null),
  }
  const patch: SettingsPatch = {}
  let invalidTool: ToolKind | undefined
  if (tools && !toolError) {
    for (const kind of toolKind.options) {
      const value = toolDraft[kind]
      if (!value || value === tools[kind]) continue
      patch[kind] = value
      if (!tools.available.includes(value)) invalidTool = kind
    }
  }
  let incomplete = false
  if (shortcuts) {
    for (const action of shortcutAction.options) {
      const value = shortcutValue(choices[action])
      if (value === shortcuts[action]) continue
      if (choices[action].modifier && !choices[action].key) incomplete = true
      else patch[action] = value
    }
  }

  const popupValue = shortcutValue(choices.quickPopup)
  const duplicateField =
    popupValue &&
    choices.quickPopup.key &&
    popupValue === shortcutValue(choices.note) &&
    (patch.note !== undefined || patch.quickPopup !== undefined)
      ? lastShortcutChange && patch[lastShortcutChange] !== undefined
        ? lastShortcutChange
        : patch.note !== undefined
          ? 'note'
          : 'quickPopup'
      : undefined
  useLayoutEffect(() => {
    if (duplicateField) {
      const alert = dialog.current?.querySelector(`[data-settings-error="${duplicateField}"]`)
      const row = alert?.closest('.shortcut-row')
      if (!row?.contains(document.activeElement))
        row?.querySelector<HTMLElement>(`[data-settings-focus="${duplicateField}"]`)?.focus({
          preventScroll: true,
        })
      alert?.scrollIntoView?.({ block: 'nearest' })
    }
  }, [duplicateField])
  const blocked = saving || launchBusy || toolsBusy
  const canSave =
    !blocked &&
    !toolRecovery &&
    !shortcutRecovery &&
    !(
      toolError &&
      toolKind.options.some((kind) => toolDraft[kind] && toolDraft[kind] !== tools?.[kind])
    ) &&
    !incomplete &&
    !invalidTool &&
    !duplicateField &&
    Object.keys(patch).length > 0

  function changeTool(kind: ToolKind, id?: ToolId) {
    if (savePending.current || blocked || toolError || toolRefreshPending.current) return
    setSaved(false)
    setToolDraft((previous) => {
      const next = { ...previous }
      if (id) next[kind] = id
      else delete next[kind]
      return next
    })
    if (!issue?.field || issue.field === kind) setIssue(undefined)
  }

  function changeShortcut(action: ShortcutAction, choice: ShortcutChoice) {
    if (savePending.current || saving || !shortcuts || shortcutPending.current) return
    setSaved(false)
    setLastShortcutChange(action)
    setShortcutDraft((previous) => ({ ...previous, [action]: choice }))
    if (!issue?.field || issue.field === action || issue.message === duplicate) setIssue(undefined)
  }

  function requireShortcutRead(
    message: string,
    action?: ShortcutAction,
    confirmed?: ShortcutSettings,
  ) {
    shortcutReadVersion.current += 1
    shortcutPending.current = false
    focusAfterRetry.current = action ?? 'quickPopup'
    setShortcuts(undefined)
    setShortcutError(message)
    setShortcutRecovery(true)
    publishShortcuts(confirmed)
    focus.current = 'retry-shortcuts'
  }

  async function save() {
    if (!canSave || savePending.current || toolRefreshPending.current) return
    savePending.current = true
    setSaving(true)
    setIssue(undefined)
    setSaved(false)
    const changedTools = {
      ...(patch.editor && { editor: patch.editor }),
      ...(patch.terminal && { terminal: patch.terminal }),
    }
    const changesTools = Boolean(patch.editor || patch.terminal)
    const changedShortcut =
      lastShortcutChange && patch[lastShortcutChange] !== undefined
        ? lastShortcutChange
        : shortcutAction.options.find((action) => patch[action] !== undefined)
    try {
      let result: SettingsResult | undefined
      try {
        result = await api.settings?.save(patch)
      } catch {
        result = { kind: 'error', code: 'INTERNAL' }
      }
      if (!result) {
        setIssue({ message: '설정을 저장할 수 없습니다.' })
        return
      }
      if (result.kind === 'error') {
        if (result.code === 'INTERNAL' && changesTools) {
          invalidateTools()
          setToolRecovery(true)
          focus.current = 'retry-tools'
        }
        if (result.code === 'CLEANUP_PENDING' || (result.code === 'INTERNAL' && changedShortcut)) {
          requireShortcutRead(errors[result.code], changedShortcut)
          return
        }
        if (result.code !== 'INTERNAL' || !changesTools) {
          setIssue({ field: result.field, message: errors[result.code] })
          focus.current = result.field
        }
        return
      }
      setShortcutDraft({})
      if (result.cleanupPending) {
        setSaved(true)
        requireShortcutRead(errors.CLEANUP_PENDING, changedShortcut, result.shortcuts)
      } else {
        shortcutReadVersion.current += 1
        shortcutPending.current = false
        setShortcuts(result.shortcuts)
        setShortcutError(undefined)
        publishShortcuts(result.shortcuts)
      }
      if (changesTools) {
        setToolDraft({})
        if (!(await readTools(false, changedTools))) {
          setSaved(true)
          focus.current = 'retry-tools'
          return
        }
      }
      if (!result.cleanupPending) close(true)
    } finally {
      savePending.current = false
      setSaving(false)
    }
  }

  function dismiss() {
    if (!savePending.current) close(false)
  }

  function errorFor(field: Field) {
    if (issue?.field === field) return issue.message
    if (duplicateField === field) return duplicate
    if (invalidTool === field) return errors.TOOL_UNAVAILABLE
  }

  return {
    dialog,
    cancelRetryFocus() {
      if (focus.current?.startsWith('modifier-')) focus.current = undefined
    },
    toolsBusy,
    blocked,
    saving,
    canSave,
    issue,
    saved,
    toolDraft,
    shortcuts,
    shortcutError,
    choices,
    shortcutChanged: (action: ShortcutAction) =>
      shortcutValue(choices[action]) !== shortcuts?.[action],
    errorFor,
    changeTool,
    changeShortcut,
    rescan,
    retryShortcuts,
    save,
    dismiss,
  }
}
