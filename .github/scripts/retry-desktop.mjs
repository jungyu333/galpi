import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const acquisitionFailure =
  'The job was not acquired by Runner of type hosted even after multiple attempts'

function desktopRun(run) {
  return (
    run.event === 'pull_request' &&
    run.path === '.github/workflows/desktop.yml' &&
    Number.isSafeInteger(run.id) &&
    Number.isSafeInteger(run.run_number) &&
    Number.isSafeInteger(run.head_repository?.id) &&
    /^[a-f0-9]{40}$/.test(run.head_sha)
  )
}

function eligible(run) {
  return (
    desktopRun(run) &&
    run.status === 'completed' &&
    run.conclusion === 'failure' &&
    run.run_attempt === 1
  )
}

function unassigned(job) {
  return (
    Number.isSafeInteger(job.id) &&
    job.status === 'completed' &&
    job.conclusion === 'cancelled' &&
    job.runner_id === 0 &&
    !job.runner_name &&
    job.steps?.length === 0 &&
    job.labels?.length === 1 &&
    ['windows-latest', 'macos-latest'].includes(job.labels[0]) &&
    job.name === `desktop (${job.labels[0]})`
  )
}

// Retries use their own concurrency groups. Check both sides of the race:
// a fresh first attempt starting after a retry, or a delayed retry starting last.
function stopStaleRetries(event, number, api) {
  if (!event.head_branch) return
  const pull = api(`pulls/${number}`)
  if (
    pull.state !== 'open' ||
    pull.head?.repo?.id !== event.head_repository.id ||
    pull.head.ref !== event.head_branch
  )
    return
  const branch = encodeURIComponent(event.head_branch)
  const query = `actions/workflows/desktop.yml/runs?event=pull_request&branch=${branch}&per_page=100`
  const history = api(query)
  const byId = new Map(history.workflow_runs.map((run) => [run.id, run]))
  // Filtered Actions searches return at most 1,000 results. Keep the first
  // snapshot for each ID if a new run shifts entries between pages.
  const pages = Math.min(10, Math.ceil(history.total_count / 100))
  for (let page = 2; page <= pages; page++) {
    for (const run of api(`${query}&page=${page}`).workflow_runs) {
      if (!byId.has(run.id)) byId.set(run.id, run)
    }
  }
  const runs = [...byId.values()].filter(
    (run) =>
      desktopRun(run) &&
      run.head_repository.id === event.head_repository.id &&
      run.head_branch === event.head_branch &&
      run.display_title === event.display_title,
  )
  if (!runs.some((run) => run.id === event.id && run.run_attempt === event.run_attempt)) return
  const latest = Math.max(...runs.map((run) => run.run_number))
  for (const run of runs) {
    if (
      run.run_attempt > 1 &&
      ['in_progress', 'queued', 'pending', 'waiting'].includes(run.status) &&
      run.run_number < latest &&
      runs.some((newer) => newer.run_number === latest && newer.head_sha === pull.head.sha)
    ) {
      api(`actions/runs/${run.id}/cancel`, 'POST')
    }
  }
}

export function retryDesktop(event, api) {
  if (!desktopRun(event)) return
  // A workflow run may have an empty pull_requests array. Verify the PR named
  // by the run against live repository metadata before making any write.
  const number = /^Desktop PR #([1-9]\d*)$/.exec(event.display_title)?.[1]
  if (!number) return
  if (event.status === 'in_progress') return stopStaleRetries(event, number, api)
  if (!eligible(event)) return
  const path = `actions/runs/${event.id}`
  const { jobs, total_count } = api(`${path}/attempts/1/jobs`)
  if (total_count !== 2 || jobs.length !== total_count) return

  const targets = jobs.filter(
    (job) =>
      unassigned(job) &&
      api(`check-runs/${job.id}/annotations`).some(
        (annotation) =>
          annotation.annotation_level === 'failure' && annotation.message === acquisitionFailure,
      ),
  )
  if (!targets.length) return

  const isCurrentHead = () => {
    const pull = api(`pulls/${number}`)
    return (
      pull.state === 'open' &&
      pull.head?.sha === event.head_sha &&
      pull.head.repo?.id === event.head_repository.id
    )
  }
  if (!isCurrentHead()) return

  // Reopening the same PR can start another run without changing the SHA.
  const history = api(
    `actions/workflows/desktop.yml/runs?event=pull_request&head_sha=${event.head_sha}&per_page=100`,
  )
  if (history.total_count !== history.workflow_runs.length) return
  const matches = history.workflow_runs.filter((run) => run.display_title === event.display_title)
  if (
    !matches.some((run) => run.id === event.id && run.run_number === event.run_number) ||
    matches.some((run) => run.run_number > event.run_number)
  )
    return

  const current = api(path)
  if (
    !eligible(current) ||
    current.id !== event.id ||
    current.head_sha !== event.head_sha ||
    current.display_title !== event.display_title ||
    !isCurrentHead()
  )
    return

  // A job rerun creates a new workflow attempt. Use a single POST even when
  // both jobs failed acquisition. Never include a failed test in that request.
  const endpoint =
    targets.length === jobs.length
      ? `${path}/rerun-failed-jobs`
      : `actions/jobs/${targets[0].id}/rerun`
  console.log(`Retrying hosted runner acquisition for run ${event.id}, PR #${number}`)
  api(endpoint, 'POST')
}

if (import.meta.main) {
  const { workflow_run } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
  retryDesktop(workflow_run, (path, method = 'GET') => {
    const response = execFileSync(
      'gh',
      ['api', '--method', method, `repos/${process.env.GITHUB_REPOSITORY}/${path}`],
      { encoding: 'utf8' },
    )
    if (method === 'GET') return JSON.parse(response)
  })
}
