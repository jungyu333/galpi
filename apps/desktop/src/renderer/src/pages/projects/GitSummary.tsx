import type { Project } from '../../../../shared/projects'
import type { StatusSnapshot, StatusError, GitStatus } from '../../../../shared/status'
import { Button } from '../../shared/ui/Button'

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
}: {
  project: Project
  snapshot?: StatusSnapshot
  refresh: () => void
  back: () => void
}) {
  const status = snapshot?.status
  const commit = status?.lastCommit
  return (
    <article className="detail" aria-label="선택한 프로젝트" key={project.id}>
      <Button variant="secondary" className="back" onClick={back}>
        목록으로
      </Button>
      <h2 tabIndex={-1}>{project.name}</h2>
      <p className="mono path">{project.path}</p>
      <section aria-labelledby="git-title">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 id="git-title">Git 상태</h3>
          <Button
            variant="secondary"
            onClick={snapshot?.refreshing ? undefined : refresh}
            aria-disabled={snapshot?.refreshing}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M14 7a6 6 0 1 0-1 4M14 2v5H9" />
            </svg>
            새로고침
          </Button>
        </div>
        <p role="status" className={snapshot?.error ? 'error' : 'muted'}>
          {stateLabel(snapshot)}
          {snapshot?.error &&
            !snapshot.refreshing &&
            (status
              ? ' · 이전 결과입니다. 문제를 해결한 뒤 새로고침하세요.'
              : ' · 경로와 Git 환경을 확인한 뒤 새로고침하세요.')}
          {snapshot?.updatedAt != null && (
            <span className="block">마지막 확인 {dateLabel(snapshot.updatedAt)}</span>
          )}
        </p>
        {status && (
          <>
            <div className="stats">
              <div className="flex gap-2 items-center flex-wrap">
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
                {status.unborn && <span>첫 커밋 전</span>}
                {status.operation && (
                  <strong className="changed">{status.operation} 진행 중</strong>
                )}
              </div>
              <div className="counts flex flex-wrap gap-4">
                <strong className={status.changes.total ? 'changed' : ''}>
                  변경 {status.changes.total}
                </strong>
                <span>수정 {status.changes.modified}</span>
                <span>추가 {status.changes.added}</span>
                <span>삭제 {status.changes.deleted}</span>
                <span className={status.changes.conflicted ? 'error' : ''}>
                  충돌 {status.changes.conflicted}
                </span>
              </div>
              <p className="ahead">
                {status.ahead === null
                  ? '미전송 비교 불가 · 추적 브랜치가 없거나 기준 커밋을 찾을 수 없습니다.'
                  : '미전송 커밋 ' + status.ahead}
              </p>
              <p className="muted">
                마지막 fetch 기준입니다. 갈피는 원격 정보를 가져오지 않습니다.
              </p>
            </div>
            <h3>마지막 커밋</h3>
            <p className="commit">
              {commit ? commit.title || '제목 없음' : '아직 커밋이 없습니다.'}
            </p>
            {commit && <p className="muted">{dateLabel(commit.time)}</p>}
          </>
        )}
      </section>
    </article>
  )
}
