import type { ProjectApi } from '../../../../shared/projects'

declare global {
  interface Window {
    galpi: { projects: ProjectApi }
  }
}

export const api = {
  get projects() {
    return window.galpi.projects
  },
}
