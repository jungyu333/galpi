import { useId, useRef } from 'react'
import { toolLabels, type LaunchError, type ToolKind } from '../../../../shared/launcher'
import { Button } from '../../shared/ui/Button'
import { TooltipButton } from '../../shared/ui/TooltipButton'
import { kindLabels } from './ToolSettings'
import type { useLauncher } from './useLauncher'

export const launchMessages: Record<LaunchError, string> = {
  'missing-project': '등록된 작업 트리를 열 수 없습니다. 프로젝트 경로와 접근 권한을 확인하세요.',
  'git-unavailable': 'Git을 찾을 수 없습니다. Git 설치 환경을 확인하고 갈피를 다시 시작하세요.',
  'git-failed': 'Git에서 작업 트리를 확인하지 못했습니다. 저장소 상태를 확인한 뒤 다시 시도하세요.',
  'git-timeout': '작업 트리 확인 시간이 초과되었습니다. 잠시 후 다시 시도하세요.',
  unconfigured: '기본 도구가 지정되지 않았습니다. 설정에서 도구를 선택하세요.',
  unavailable: '설정한 도구를 찾을 수 없습니다. 설정에서 다시 찾거나 다른 도구를 선택하세요.',
  failed: '도구를 열지 못했습니다. 설치 상태와 권한을 확인하고 다시 시도하세요.',
  'record-failed': '열기 요청은 전달됐지만 최근 활동을 저장하지 못했습니다.',
  busy: '다른 열기 요청을 처리하고 있습니다. 잠시 후 다시 시도하세요.',
}

export function LaunchActions({
  projectId,
  launcher,
  openSettings,
}: {
  projectId: string
  launcher: ReturnType<typeof useLauncher>
  openSettings: (element: HTMLButtonElement, kind: ToolKind) => void
}) {
  const editor = useRef<HTMLButtonElement>(null)
  const terminal = useRef<HTMLButtonElement>(null)
  const id = useId()
  const { pending, launchBlocked, settings, settingsBusy, settingsError } = launcher
  const busy = pending?.projectId === projectId
  const feedback = busy ? undefined : launcher.feedback.get(projectId)
  const error = feedback?.error
  const showSettings = error === 'unconfigured' || error === 'unavailable' || error === 'failed'

  return (
    <div className="launch-actions">
      <div className="flex gap-2 flex-wrap">
        {(['terminal', 'editor'] as const).map((kind) => {
          const tool = settings?.[kind]
          const configuredLabel = tool ? toolLabels[tool] : undefined
          const warning = settingsError
            ? '설정 확인 필요'
            : tool && settings
              ? settings.available.includes(tool)
                ? undefined
                : configuredLabel + ' · 사용할 수 없음'
              : settings
                ? '미설정'
                : '확인 중'
          return (
            <div key={kind} className="launch-action">
              <TooltipButton
                buttonRef={kind === 'editor' ? editor : terminal}
                tooltip={warning ? undefined : configuredLabel}
                variant={kind === 'editor' ? 'primary' : 'secondary'}
                aria-label={kindLabels[kind] + ' 열기'}
                aria-describedby={warning ? id + kind : undefined}
                aria-disabled={launchBlocked}
                onClick={launchBlocked ? undefined : () => void launcher.launch(projectId, kind)}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                  <path d={kind === 'editor' ? 'm6 4-4 4 4 4m4-8 4 4-4 4' : 'm2 4 4 4-4 4m7 0h5'} />
                </svg>
                {kindLabels[kind]}
              </TooltipButton>
              {warning && (
                <span id={id + kind} className="muted">
                  {warning}
                </span>
              )}
            </div>
          )
        })}
      </div>
      {settingsBusy && <p role="status">기본 도구 설정을 확인하는 중입니다.</p>}
      {settingsError && <p role="status">환경 설정에서 기본 도구를 다시 확인하세요.</p>}
      {busy && <p role="status">열기 요청을 보내는 중입니다.</p>}
      {feedback && !error && (
        <p role="status">{kindLabels[feedback.kind]}에 열기 요청을 보냈습니다.</p>
      )}
      {feedback && error && (
        <div className="flex items-center gap-2 flex-wrap">
          <p className="error" role="alert">
            {launchMessages[error]}
          </p>
          {showSettings && (
            <Button
              variant="secondary"
              onClick={() => {
                const trigger = feedback.kind === 'editor' ? editor.current : terminal.current
                if (trigger) openSettings(trigger, feedback.kind)
              }}
            >
              도구 설정으로 이동
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
