import assert from 'node:assert/strict'
import test from 'node:test'
import { retryDesktop } from './retry-desktop.mjs'

const sha = 'a'.repeat(40)
const run = {
  id: 42,
  run_number: 7,
  event: 'pull_request',
  path: '.github/workflows/desktop.yml',
  status: 'completed',
  conclusion: 'failure',
  run_attempt: 1,
  display_title: 'Desktop PR #12',
  head_sha: sha,
  head_repository: { id: 9 },
}
const job = {
  id: 77,
  name: 'desktop (macos-latest)',
  labels: ['macos-latest'],
  status: 'completed',
  conclusion: 'cancelled',
  runner_id: 0,
  runner_name: '',
  steps: [],
}
const windows = {
  ...job,
  id: 78,
  name: 'desktop (windows-latest)',
  labels: ['windows-latest'],
  conclusion: 'success',
  steps: [{}],
}
const failure = {
  annotation_level: 'failure',
  message: 'The job was not acquired by Runner of type hosted even after multiple attempts',
}

function fixture() {
  return {
    [history]: { total_count: 1, workflow_runs: [run] },
    'actions/runs/42': { ...run },
    'actions/runs/42/attempts/1/jobs': { total_count: 2, jobs: [{ ...job }, { ...windows }] },
    'check-runs/77/annotations': [failure],
    'pulls/12': { state: 'open', head: { sha, repo: { id: 9 } } },
  }
}

function exercise(data, event = run) {
  const writes = []
  retryDesktop(event, (path, method = 'GET') => {
    if (method === 'POST') return writes.push(path)
    assert.ok(Object.hasOwn(data, path), path)
    return data[path]
  })
  return writes
}

test('retries only the unallocated macOS job and leaves Windows alone', () => {
  assert.deepEqual(exercise(fixture()), ['actions/jobs/77/rerun'])
})

test('accepts the same failure on Windows', () => {
  const data = fixture()
  data['actions/runs/42/attempts/1/jobs'].jobs = [
    { ...job, conclusion: 'success' },
    { ...windows, conclusion: 'cancelled', steps: [] },
  ]
  data['check-runs/78/annotations'] = [failure]
  assert.deepEqual(exercise(data), ['actions/jobs/78/rerun'])
})

for (const change of [
  { run_attempt: 2 },
  { conclusion: 'cancelled' },
  { conclusion: 'success' },
  { event: 'push' },
  { path: '.github/workflows/other.yml' },
  { display_title: 'not a PR' },
]) {
  test('ignores an ineligible event ' + JSON.stringify(change), () => {
    assert.deepEqual(exercise({}, { ...run, ...change }), [])
  })
}

for (const change of [
  { conclusion: 'failure' },
  { runner_id: 1 },
  { runner_name: 'hosted runner' },
  { steps: [{}] },
  { steps: null },
  { labels: ['self-hosted'] },
  { name: 'other' },
]) {
  test('rejects an ineligible job ' + JSON.stringify(change), () => {
    const data = fixture()
    Object.assign(data['actions/runs/42/attempts/1/jobs'].jobs[0], change)
    assert.deepEqual(exercise(data), [])
  })
}

test('requires an explicit runner acquisition failure annotation', () => {
  for (const annotations of [
    [],
    [{ ...failure, annotation_level: 'notice' }],
    [{ ...failure, message: 'Cancelled by user' }],
  ]) {
    const data = fixture()
    data['check-runs/77/annotations'] = annotations
    assert.deepEqual(exercise(data), [])
  }
})

test('never restarts a closed, superseded or unrelated PR', () => {
  for (const pull of [
    { state: 'closed' },
    { state: 'open', head: { sha: 'b'.repeat(40), repo: { id: 9 } } },
    { state: 'open', head: { sha, repo: { id: 99 } } },
  ]) {
    const data = fixture()
    data['pulls/12'] = pull
    assert.deepEqual(exercise(data), [])
  }
})

test('does not duplicate a rerun that has already started', () => {
  const data = fixture()
  data['actions/runs/42'].run_attempt = 2
  assert.deepEqual(exercise(data), [])
})

test('a sibling test failure cannot be retried', () => {
  const data = fixture()
  data['actions/runs/42/attempts/1/jobs'].jobs[1].conclusion = 'failure'
  assert.deepEqual(exercise(data), ['actions/jobs/77/rerun'])
})

test('both platforms must qualify before retrying all failed jobs', () => {
  const data = fixture()
  Object.assign(data['actions/runs/42/attempts/1/jobs'].jobs[1], {
    conclusion: 'cancelled',
    steps: [],
  })
  data['check-runs/78/annotations'] = [failure]
  assert.deepEqual(exercise(data), ['actions/runs/42/rerun-failed-jobs'])
})

const history = `actions/workflows/desktop.yml/runs?event=pull_request&head_sha=${sha}&per_page=100`

test('a reopened PR with the same SHA supersedes the older run', () => {
  const data = fixture()
  data[history] = { total_count: 2, workflow_runs: [run, { ...run, id: 43, run_number: 8 }] }
  assert.deepEqual(exercise(data), [])
})

test('an unrelated PR on the same SHA does not prevent a retry', () => {
  const data = fixture()
  data[history] = {
    total_count: 2,
    workflow_runs: [{ ...run, display_title: 'Desktop PR #20', id: 43, run_number: 8 }, run],
  }
  assert.deepEqual(exercise(data), ['actions/jobs/77/rerun'])
})

test('checks the head again after inspecting runs and before posting', () => {
  const data = fixture()
  const pull = data['pulls/12']
  let reads = 0
  Object.defineProperty(data, 'pulls/12', {
    get: () => (++reads === 1 ? pull : { state: 'closed' }),
  })
  assert.deepEqual(exercise(data), [])
})

test('incomplete history is not evidence of the latest run', () => {
  const data = fixture()
  data[history] = { total_count: 101, workflow_runs: [run] }
  assert.deepEqual(exercise(data), [])
})

const activeHistory =
  'actions/workflows/desktop.yml/runs?event=pull_request&branch=topic&per_page=100'
const started = { ...run, head_branch: 'topic', status: 'in_progress', conclusion: null }
const older = { ...started, id: 40, run_number: 5, run_attempt: 2, head_sha: 'b'.repeat(40) }

function activeFixture(runs) {
  return {
    ...fixture(),
    'pulls/12': { state: 'open', head: { sha, ref: 'topic', repo: { id: 9 } } },
    [activeHistory]: { total_count: runs.length, workflow_runs: runs },
  }
}

test('new PR work stops an older queued retry on that PR only', () => {
  const data = activeFixture([
    started,
    { ...older, status: 'queued' },
    { ...older, id: 39, display_title: 'Desktop PR #13' },
    { ...older, id: 38, head_repository: { id: 10 } },
    { ...older, id: 37, run_attempt: 1 },
  ])
  assert.deepEqual(exercise(data, started), ['actions/runs/40/cancel'])
})

test('a late retry cancels only itself when a new commit is current', () => {
  const data = activeFixture([started, older])
  assert.deepEqual(exercise(data, older), ['actions/runs/40/cancel'])
})

test('a stale retry after reopening at the same SHA cannot cancel newer work', () => {
  const same = { ...older, head_sha: sha }
  assert.deepEqual(exercise(activeFixture([started, same]), same), ['actions/runs/40/cancel'])
})

test('never cancels a retry on the current run or a different source branch', () => {
  const current = { ...started, run_attempt: 2 }
  assert.deepEqual(exercise(activeFixture([current]), current), [])
  assert.deepEqual(
    exercise(activeFixture([started, older]), { ...started, head_branch: 'other' }),
    [],
  )
})

test('finds an old manual retry beyond the first page of branch runs', () => {
  const data = activeFixture([
    started,
    ...Array.from({ length: 99 }, (_, i) => ({
      ...started,
      id: 100 + i,
      display_title: 'Desktop PR #13',
    })),
  ])
  data[activeHistory].total_count = 101
  data[activeHistory + '&page=2'] = { total_count: 101, workflow_runs: [older] }
  assert.deepEqual(exercise(data, older), ['actions/runs/40/cancel'])
})
