import type { StatusApi } from '../../../../shared/status'
import type { ProjectApi } from '../../../../shared/projects'

declare global {
  interface Window {
    galpi: { projects: ProjectApi; status: StatusApi }
  }
}

export const api = {
  get status() {
    return window.galpi.status
  },
  get projects() {
    return window.galpi.projects
  },
}
