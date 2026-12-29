import type { ShortcutApi } from '../../../../shared/shortcuts'
import type { LauncherApi } from '../../../../shared/launcher'
import type { NoteApi } from '../../../../shared/notes'
import type { StatusApi } from '../../../../shared/status'
import type { ProjectApi } from '../../../../shared/projects'

declare global {
  interface Window {
    galpi: {
      projects: ProjectApi
      status: StatusApi
      notes: NoteApi
      launcher: LauncherApi
      shortcuts: ShortcutApi
    }
  }
}

export const api = {
  get shortcuts() {
    return window.galpi.shortcuts
  },
  get launcher() {
    return window.galpi.launcher
  },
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
