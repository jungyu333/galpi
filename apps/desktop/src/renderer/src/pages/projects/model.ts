import type { Project } from '../../../../shared/projects'
import type { StatusSnapshot } from '../../../../shared/status'

function normalizedName(name: string) {
  return name.normalize('NFC').toLowerCase()
}

export function filterProjects(
  projects: Project[],
  snapshots: Map<string, StatusSnapshot>,
  search: string,
) {
  const query = normalizedName(search)
  const commitTime = (id: string) =>
    snapshots.get(id)?.status?.lastCommit?.time ?? Number.NEGATIVE_INFINITY
  return projects
    .filter(({ name }) => normalizedName(name).includes(query))
    .sort((a, b) => commitTime(b.id) - commitTime(a.id))
}

export function parentPath(path: string) {
  // Backslashes can occur in macOS directory names.
  const separator = path.startsWith('/') ? '/' : '\\'
  const end = path.lastIndexOf(separator)
  if (end === 0 || (end === 2 && path[1] === ':')) return path.slice(0, end + 1)
  return end < 0 ? path : path.slice(0, end)
}
