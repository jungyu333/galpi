// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { GitStatus, StatusSnapshot } from '../../../../shared/status'
import { GitSummary } from './GitSummary'

afterEach(cleanup)
const project = { id: '1', name: '모아', workspaceId: 'default', path: '/작업/모아' }
const status: GitStatus = {
  branch: 'main',
  unborn: false,
  detached: false,
  operation: null,
  ahead: 0,
  changes: { total: 10, modified: 1, added: 2, deleted: 3, conflicted: 4 },
  lastCommit: { title: '결제', time: 1000 },
}
function show(changes: Partial<GitStatus>, override: Partial<StatusSnapshot> = {}) {
  const refresh = vi.fn()
  const snapshot = {
    id: '1',
    status: { ...status, ...changes },
    refreshing: false,
    updatedAt: 2000,
    error: null,
    ...override,
  }
  render(<GitSummary project={project} snapshot={snapshot} refresh={refresh} back={vi.fn()} />)
  return refresh
}
test('keeps previous counts and commit on timeout and allows retry', () => {
  const refresh = show({}, { error: 'TIMEOUT' })
  for (const text of ['변경 10', '수정 1', '추가 2', '삭제 3', '충돌 4', '미전송 커밋 0', '결제'])
    expect(screen.getByText(text)).toBeTruthy()
  expect(screen.getByRole('status').textContent).toMatch(/시간 초과.*이전 결과.*마지막 확인/)
  expect(screen.getByText(/마지막 fetch/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '새로고침' }))
  expect(refresh).toHaveBeenCalledOnce()
})
test('distinguishes an unborn branch without upstream from zero', () => {
  show({ unborn: true, ahead: null, lastCommit: null })
  expect(screen.getByText(/비교 불가/)).toBeTruthy()
  expect(screen.getByText(/추적 브랜치가 없거나/)).toBeTruthy()
  expect(screen.getByText(/아직 커밋/)).toBeTruthy()
})
test.each(['merge', 'rebase'] as const)(
  'reports %s and detached HEAD during a refresh',
  (operation) => {
    const refresh = show({ branch: null, detached: true, operation }, { refreshing: true })
    expect(screen.getByRole('button', { name: '새로고침' }).hasAttribute('disabled')).toBe(false)
    expect(screen.getByText('detached HEAD')).toBeTruthy()
    expect(screen.getByText(operation + ' 진행 중')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('갱신 중')
    fireEvent.click(screen.getByRole('button', { name: '새로고침' }))
    expect(refresh).not.toHaveBeenCalled()
  },
)
