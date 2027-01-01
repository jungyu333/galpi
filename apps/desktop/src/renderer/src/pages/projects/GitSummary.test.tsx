// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { GitStatus, StatusSnapshot } from '../../../../shared/status'
import { GitSummary } from './GitSummary'

afterEach(cleanup)
const project = {
  id: '1',
  name: '모아',
  workspaceId: 'default',
  path: '/작업/모아',
  lastOpenedAt: null,
}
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
  expect(screen.getByText('미전송 0', { exact: true })).toBeTruthy()
  expect(screen.getByText('결제')).toBeTruthy()
  expect(screen.getByRole('status').textContent).toMatch(/시간 초과.*이전 결과.*마지막 확인/)
  const change = screen.getByRole('button', { name: '변경 10' })
  expect(change.getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByRole('region', { name: 'Git 변경 내역' })).toBeNull()
  fireEvent.click(change)
  const details = within(screen.getByRole('region', { name: 'Git 변경 내역' }))
  for (const text of ['수정 1', '추가 2', '삭제 3', '충돌 4', '미전송 커밋 0개'])
    expect(details.getByText(text)).toBeTruthy()
  expect(details.getByText(/마지막 fetch/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '새로고침' }))
  expect(refresh).toHaveBeenCalledOnce()
})
test('distinguishes an unborn branch without upstream from zero', () => {
  show({ unborn: true, ahead: null, lastCommit: null })
  expect(screen.getByText('미전송 비교 불가', { exact: true })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '변경 10' }))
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

test('prefers a newer empty history over a stale last commit', () => {
  show({}, { history: { commits: [], updatedAt: 3000, refreshing: false, error: null } })
  expect(screen.getByText('아직 커밋이 없습니다.')).toBeTruthy()
  expect(screen.queryByText('결제')).toBeNull()
})

test('does not combine a newer last commit with an older branch history', () => {
  const commits = Array.from({ length: 20 }, (_, index) => ({
    oid: String(index).padStart(40, '0'),
    title: '이전 브랜치 ' + index,
    time: 1000 - index,
  }))
  show({}, { history: { commits, updatedAt: 1500, refreshing: false, error: null } })
  expect(screen.getByText('결제')).toBeTruthy()
  expect(screen.queryByText('이전 브랜치 0')).toBeNull()
})

test('retains a matching history when status is newer and marks failed reads', () => {
  const commits = [{ oid: 'a'.repeat(40), title: '결제', time: 1000 }]
  show({}, { history: { commits, updatedAt: 1500, refreshing: false, error: 'TIMEOUT' } })
  expect(screen.getByText('결제')).toBeTruthy()
  expect(screen.getByText('aaaaaaa')).toBeTruthy()
  expect(screen.getByText(/이전 결과입니다/)).toBeTruthy()
})

test('distinguishes branch tips with identical titles and timestamps by commit id', () => {
  const commits = [{ oid: 'a'.repeat(40), title: '결제', time: 1000 }]
  show(
    { lastCommit: { ...commits[0], oid: 'b'.repeat(40) } },
    { history: { commits, updatedAt: 1500, refreshing: false, error: null } },
  )
  expect(screen.getByText('결제')).toBeTruthy()
  expect(screen.queryByText('aaaaaaa')).toBeNull()
  expect(screen.getByText('bbbbbbb')).toBeTruthy()
})
