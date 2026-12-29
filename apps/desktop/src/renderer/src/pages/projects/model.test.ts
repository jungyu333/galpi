import { expect, test } from 'vitest'
import type { Project } from '../../../../shared/projects'
import type { StatusSnapshot } from '../../../../shared/status'
import { filterProjects, parentPath, recentActivity } from './model'

function project(id: string, name = '모아 Store'): Project {
  return { id, name, path: `/work/${id}/${name}`, workspaceId: 'default', lastOpenedAt: null }
}

function snapshot(id: string, time: number | null): StatusSnapshot {
  return {
    id,
    updatedAt: id === 'old' ? 500 : 400,
    refreshing: false,
    error: null,
    status: {
      branch: 'main',
      detached: false,
      unborn: time === null,
      operation: null,
      ahead: null,
      changes: { added: 0, modified: 0, deleted: 0, conflicted: 0, total: 0 },
      lastCommit: time === null ? null : { title: 'Work', time },
    },
  }
}

test('uses a newer history head if status failed without reviving stale history', () => {
  const history = {
    updatedAt: 500,
    commits: [{ title: 'head', time: 30, oid: 'f'.repeat(40) }],
    error: null,
    refreshing: false,
  }
  const failed = { ...snapshot('p', 10), history, error: 'TIMEOUT' as const }
  const row = { ...project('p'), lastOpenedAt: 20 }
  expect(recentActivity(row, failed)).toBe(30)
  expect(recentActivity(row, { ...failed, updatedAt: 600 })).toBe(20)
})
test('matches a partial name across case and Unicode composition without searching paths', () => {
  const projects = [project('first'), project('other', 'inventory')]
  const snapshots = new Map<string, StatusSnapshot>()
  expect(filterProjects(projects, snapshots, '아 stO')).toEqual([projects[0]])
  expect(filterProjects(projects, snapshots, '모아'.normalize('NFD'))).toEqual([projects[0]])
  expect(filterProjects(projects, snapshots, 'first')).toEqual([])
  expect(filterProjects(projects, snapshots, '')).toEqual(projects)
})

test('orders by commit time, preserves ties and puts missing commits last without mutating the list', () => {
  const projects = ['unknown', 'old', 'new', 'empty', 'tie'].map((id) => project(id))
  const snapshots = new Map([
    ['old', snapshot('old', -1)],
    ['new', snapshot('new', 10)],
    ['tie', { ...snapshot('tie', 10), error: 'TIMEOUT' as const }],
    ['empty', snapshot('empty', null)],
  ])
  expect(filterProjects(projects, snapshots, '').map(({ id }) => id)).toEqual([
    'new',
    'tie',
    'old',
    'unknown',
    'empty',
  ])
  expect(projects.map(({ id }) => id)).toEqual(['unknown', 'old', 'new', 'empty', 'tie'])
})

test('uses the later of the last commit and a recorded successful launch for recent activity', () => {
  const projects = [
    { ...project('recent-commit'), lastOpenedAt: 1 },
    { ...project('recent-launch'), lastOpenedAt: 40 },
    { ...project('launch-only'), lastOpenedAt: 20 },
    { ...project('unknown'), lastOpenedAt: null },
  ]
  const snapshots = new Map([
    ['recent-commit', snapshot('recent-commit', 30)],
    ['recent-launch', snapshot('recent-launch', 10)],
    ['launch-only', snapshot('launch-only', null)],
  ])
  expect(filterProjects(projects, snapshots, '').map(({ id }) => id)).toEqual([
    'recent-launch',
    'recent-commit',
    'launch-only',
    'unknown',
  ])
})

test.each([
  ['/Users/dev/팀/앱', '/Users/dev/팀'],
  ['/app', '/'],
  [String.raw`C:\work\team\app`, String.raw`C:\work\team`],
  ['C:\\app', 'C:\\'],
  [String.raw`\\server\share\app`, String.raw`\\server\share`],
  [String.raw`/work/team\name/app`, String.raw`/work/team\name`],
])('shows the containing directory for %s', (path, expected) => {
  expect(parentPath(path)).toBe(expected)
})
