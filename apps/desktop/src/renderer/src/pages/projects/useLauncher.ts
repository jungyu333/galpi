import { useCallback, useEffect, useRef, useState } from 'react'
import type { LaunchError, LaunchSettings, ToolId, ToolKind } from '../../../../shared/launcher'
import { api } from '../../shared/api/api'

type Request = { projectId: string; kind: ToolKind }
type Feedback = { kind: ToolKind; error?: LaunchError }

export function useLauncher(onSuccess: () => void) {
  const [settings, setSettings] = useState<LaunchSettings>()
  const [settingsError, setSettingsError] = useState<string>()
  const [settingsBusy, setSettingsBusy] = useState<'read' | 'save'>()
  const settingsPending = useRef(false)
  const settingsConfirmed = useRef(false)
  const [pending, setPending] = useState<Request>()
  const launchPending = useRef(false)
  const [feedback, setFeedback] = useState(new Map<string, Feedback>())

  const updateSettings = useCallback(
    async (
      operation: 'read' | 'save',
      request: () => Promise<LaunchSettings>,
      changedKind?: ToolKind,
    ) => {
      if (settingsPending.current || launchPending.current) return
      settingsPending.current = true
      settingsConfirmed.current = false
      setSettingsBusy(operation)
      setSettingsError(undefined)
      try {
        const next = await request()
        setSettings(next)
        settingsConfirmed.current = true
        setFeedback((previous) => {
          const remaining = new Map(previous)
          for (const [projectId, { kind, error }] of previous) {
            if (changedKind && changedKind !== kind) continue
            const configured = next[kind]
            if (
              (error === 'unconfigured' || error === 'unavailable') &&
              configured &&
              next.available.includes(configured)
            ) {
              remaining.delete(projectId)
            }
          }
          return remaining.size === previous.size ? previous : remaining
        })
      } catch {
        setSettingsError(
          operation === 'save'
            ? '기본 도구 저장 결과를 확인할 수 없습니다. 다시 찾거나 선택하세요.'
            : '설치된 도구를 확인하지 못했습니다. 다시 찾아보세요.',
        )
      } finally {
        settingsPending.current = false
        setSettingsBusy(undefined)
      }
    },
    [],
  )

  const readSettings = useCallback(
    (rescan: boolean) => updateSettings('read', () => api.launcher.launchSettings(rescan)),
    [updateSettings],
  )
  useEffect(() => {
    void readSettings(false)
  }, [readSettings])

  function save(kind: ToolKind, id: ToolId) {
    return updateSettings('save', () => api.launcher.saveTool(kind, id), kind)
  }

  const launchBlocked = !settings || !!settingsBusy || !!settingsError || !!pending
  async function launch(projectId: string, kind: ToolKind) {
    if (launchBlocked || launchPending.current || !settingsConfirmed.current) return
    launchPending.current = true
    setPending({ projectId, kind })
    const report = (error?: LaunchError) =>
      setFeedback((previous) => new Map(previous).set(projectId, { kind, error }))
    try {
      const result = await api.launcher.launchProject(projectId, kind)
      if (result.ok) {
        onSuccess()
        report()
      } else {
        report(result.error)
      }
    } catch {
      report('failed')
    } finally {
      launchPending.current = false
      setPending(undefined)
    }
  }

  return {
    settings,
    settingsError,
    settingsBusy,
    readSettings,
    save,
    launch,
    launchBlocked,
    pending,
    feedback,
  }
}
