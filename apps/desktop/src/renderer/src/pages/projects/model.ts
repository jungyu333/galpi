import type { Project } from '../../../../shared/projects'
import type { StatusSnapshot } from '../../../../shared/status'

function normalizedName(name: string) {
  return name.normalize('NFC').toLowerCase()
}

export function recentActivity(project: Project, snapshot?: StatusSnapshot) {
  const history = snapshot?.history
  const newerHistory =
    history?.updatedAt != null &&
    (snapshot?.updatedAt == null || history.updatedAt > snapshot.updatedAt)
  const commit = newerHistory ? history.commits[0]?.time : snapshot?.status?.lastCommit?.time
  const opened = project.lastOpenedAt
  return commit == null ? opened : opened == null ? commit : Math.max(commit, opened)
}

export function filterProjects(
  projects: Project[],
  snapshots: Map<string, StatusSnapshot>,
  search: string,
) {
  const query = normalizedName(search)
  const time = (project: Project) =>
    recentActivity(project, snapshots.get(project.id)) ?? Number.MIN_SAFE_INTEGER
  return projects
    .filter(({ name }) => normalizedName(name).includes(query))
    .sort((a, b) => time(b) - time(a))
}

export function parentPath(path: string) {
  // Backslashes can occur in macOS directory names.
  const separator = path.startsWith('/') ? '/' : '\\'
  const end = path.lastIndexOf(separator)
  if (end === 0 || (end === 2 && path[1] === ':')) return path.slice(0, end + 1)
  return end < 0 ? path : path.slice(0, end)
}
