import type { Project } from '../../../../shared/projects'
import { useId, useRef, useState, type ReactNode } from 'react'
import type { StatusSnapshot, StatusError, GitStatus } from '../../../../shared/status'
import { Button } from '../../shared/ui/Button'
import { TooltipButton } from '../../shared/ui/TooltipButton'
import './detail.css'

const errors: Record<StatusError, string> = {
  MISSING: '폴더 없음',
  DENIED: '접근 권한 부족',
  NOT_WORKTREE: 'Git 작업 트리가 아닙니다',
  WSL: 'WSL 내부 경로는 지원하지 않습니다',
  UNSUPPORTED_PATH: '지원하지 않는 경로입니다',
  GIT_UNAVAILABLE: 'Git 설치를 확인하세요',
  TIMEOUT: '확인 못 함 · 시간 초과',
  GIT_FAILED: 'Git 상태 확인 못 함',
  ROOT_CHANGED: '작업 트리 루트가 변경되었습니다',
}
const formatter = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })
const shortTime = new Intl.DateTimeFormat('ko-KR', { timeStyle: 'short', hourCycle: 'h23' })
export function dateLabel(time: number) {
  return Number.isNaN(new Date(time).getTime()) ? '시각 미상' : formatter.format(time)
}
export function branch(status: GitStatus) {
  return status.detached ? 'detached HEAD' : (status.branch ?? '브랜치 없음')
}
export function stateLabel(snapshot?: StatusSnapshot) {
  if (snapshot?.refreshing) return '갱신 중'
  if (snapshot?.error) return errors[snapshot.error]
  if (!snapshot) return '조회 중'
  return snapshot.status ? '' : '확인 전'
}
export function GitSummary({
  project,
  snapshot,
  refresh,
  back,
  actions,
  children,
}: {
  project: Project
  snapshot?: StatusSnapshot
  refresh: () => void
  back: () => void
  actions?: ReactNode
  children?: ReactNode
}) {
  const status = snapshot?.status
  const refreshing = snapshot?.refreshing || snapshot?.history?.refreshing
  const summaryState = stateLabel(snapshot)
  const updatedAt = snapshot?.updatedAt != null ? new Date(snapshot.updatedAt) : undefined
  const lastChecked =
    updatedAt && !Number.isNaN(updatedAt.getTime())
      ? '마지막 확인 ' + dateLabel(updatedAt.getTime())
      : undefined
  const refreshButton = useRef<HTMLButtonElement>(null)
  const feed = useRef<HTMLDivElement>(null)
  const breakdownId = useId()
  const [showBreakdown, setShowBreakdown] = useState(false)
  return (
    <article className="detail" aria-label="선택한 프로젝트" key={project.id}>
      <div className="project-head">
        <div className="detail-title">
          <Button variant="secondary" className="back" onClick={back}>
            목록으로
          </Button>
          <div className="project-identity">
            <h2 tabIndex={-1}>{project.name}</h2>
            <p className="mono path">{project.path}</p>
          </div>
          {actions}
        </div>
        <section className="project-git" aria-label="Git 상태">
          <div className="project-git-line">
            {status && (
              <>
                <div className="git-branch">
                  <svg
                    className="branch-icon"
                    width="16"
                    height="16"
                    viewBox="0 0 16 16"
                    aria-hidden="true"
                  >
                    <circle cx="4" cy="3" r="2" />
                    <circle cx="4" cy="13" r="2" />
                    <circle cx="12" cy="4" r="2" />
                    <path d="M4 5v6m8-5c0 5-8 1-8 5" />
                  </svg>
                  <span className="mono branch">{branch(status)}</span>
                </div>
                <Button
                  variant="secondary"
                  className="git-change"
                  aria-expanded={showBreakdown}
                  aria-controls={breakdownId}
                  onClick={() => {
                    if (!showBreakdown && feed.current) feed.current.scrollTop = 0
                    setShowBreakdown(!showBreakdown)
                  }}
                >
                  <span className={status.changes.total ? 'changed' : ''}>
                    변경 {status.changes.total}
                  </span>
                  <svg viewBox="0 0 16 16" aria-hidden="true">
                    <path d={showBreakdown ? 'm4 10 4-4 4 4' : 'm4 6 4 4 4-4'} />
                  </svg>
                </Button>
                <span className="ahead">
                  {status.ahead === null ? (
                    '미전송 비교 불가'
                  ) : (
                    <>
                      {status.ahead > 0 && <span aria-hidden="true">↑ </span>}
                      <span>미전송 {status.ahead}</span>
                    </>
                  )}
                </span>
                {status.unborn && <span>첫 커밋 전</span>}
                {status.operation && (
                  <strong className="changed">{status.operation} 진행 중</strong>
                )}
              </>
            )}
            <div className="git-refresh">
              <TooltipButton
                buttonRef={refreshButton}
                variant="secondary"
                aria-label="새로고침"
                tooltip={lastChecked ? 'Git 상태 새로고침 · ' + lastChecked : 'Git 상태 새로고침'}
                onClick={refreshing ? undefined : refresh}
                aria-disabled={refreshing}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M14 7a6 6 0 1 0-1 4M14 2v5H9" />
                </svg>
              </TooltipButton>
              {!summaryState && updatedAt && lastChecked && (
                <time className="muted" dateTime={updatedAt.toISOString()} aria-label={lastChecked}>
                  {shortTime.format(updatedAt)}
                </time>
              )}
            </div>
            {summaryState && !snapshot?.error && (
              <p role="status" className="muted">
                {summaryState}
              </p>
            )}
          </div>
          {snapshot?.error && (
            <p role="status" className="error">
              {summaryState}
              {!snapshot.refreshing &&
                (status
                  ? ' · 이전 결과입니다. 문제를 해결한 뒤 새로고침하세요.'
                  : ' · 경로와 Git 환경을 확인한 뒤 새로고침하세요.')}
              {lastChecked && <span> · {lastChecked}</span>}
            </p>
          )}
        </section>
      </div>
      <div
        className="detail-feed"
        ref={feed}
        tabIndex={0}
        role="region"
        aria-label="갈피와 최근 커밋"
      >
        <div id={breakdownId} hidden={!showBreakdown || !status}>
          {status && (
            <section className="git-breakdown" aria-label="Git 변경 내역">
              <h3>변경 내역</h3>
              <div className="git-file-counts">
                <span>수정 {status.changes.modified}</span>
                <span>추가 {status.changes.added}</span>
                <span>삭제 {status.changes.deleted}</span>
                <span className={status.changes.conflicted ? 'error' : ''}>
                  충돌 {status.changes.conflicted}
                </span>
              </div>
              <p className="ahead">
                {status.ahead === null
                  ? '추적 브랜치가 없거나 기준 커밋을 찾을 수 없습니다.'
                  : '미전송 커밋 ' + status.ahead + '개'}
              </p>
              <p className="muted">
                마지막 fetch 기준입니다. 갈피는 원격 정보를 가져오지 않습니다.
              </p>
            </section>
          )}
        </div>
        {children}
        <RecentCommits snapshot={snapshot} />
      </div>
    </article>
  )
}

function RecentCommits({ snapshot }: { snapshot?: StatusSnapshot }) {
  const history = snapshot?.history
  const last = snapshot?.status?.lastCommit
  const first = history?.commits[0]
  const statusIsNewer = (snapshot?.updatedAt ?? -1) > (history?.updatedAt ?? -1)
  const differs = last?.oid
    ? first?.oid !== last.oid
    : first?.time !== last?.time || first?.title !== last?.title
  const useStatus = !history || (statusIsNewer && differs)
  const commits = useStatus ? [] : history.commits
  const error = history?.error
  const loading = history?.refreshing
  const fallback = useStatus && last
  return (
    <section className="dashboard-section history" aria-labelledby="history-title">
      <div className="flex items-center gap-2">
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="7" />
          <path d="M8 4V8L11 10" />
        </svg>
        <h3 id="history-title">최근 커밋</h3>
      </div>
      {loading && (
        <p role="status" className="muted">
          최근 커밋을 확인하는 중입니다.
        </p>
      )}
      {error && !loading && (
        <p className="error" role="status">
          최근 커밋을 확인하지 못했습니다. {errors[error]} ·{' '}
          {commits.length ? '이전 결과입니다. ' : ''}새로고침하세요.
        </p>
      )}
      {!error &&
        !loading &&
        !commits.length &&
        !fallback &&
        (history?.updatedAt != null || snapshot?.status?.unborn) && (
          <p className="muted">아직 커밋이 없습니다.</p>
        )}
      {fallback && (
        <div className="last-commit">
          <span className="muted">마지막 커밋</span>
          <span>{last.title || '제목 없음'}</span>
          {last.oid && <code title={last.oid}>{last.oid.slice(0, 7)}</code>}
          <time className="muted">{dateLabel(last.time)}</time>
        </div>
      )}
      {commits.length > 0 && (
        <ol className="commit-list">
          {commits.map(({ oid, title, time }) => (
            <li key={oid}>
              <span>{title || '제목 없음'}</span>
              <code title={oid}>{oid.slice(0, 7)}</code>
              <time className="muted">{dateLabel(time)}</time>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
