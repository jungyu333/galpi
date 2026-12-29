import type { NoteApi } from '../../../../shared/notes'
import type { StatusApi } from '../../../../shared/status'
import type { ProjectApi } from '../../../../shared/projects'

declare global {
  interface Window {
    galpi: { projects: ProjectApi; status: StatusApi; notes: NoteApi }
  }
}

export const api = {
  get notes() {
    return window.galpi.notes
  },
  get status() {
    return window.galpi.status
  },
  get projects() {
    return window.galpi.projects
  },
}
