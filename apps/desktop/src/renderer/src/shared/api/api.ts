import type { ShortcutApi } from '../../../../shared/shortcuts'
import type { SettingsApi } from '../../../../shared/settings'
import type { LauncherApi } from '../../../../shared/launcher'
import type { NoteApi } from '../../../../shared/notes'
import type { StatusApi } from '../../../../shared/status'
import type { ProjectApi } from '../../../../shared/projects'
import type { PopupApi } from '../../../../shared/popup'
import type { CaptureApi } from '../../../../shared/capture'

declare global {
  interface Window {
    galpi: {
      projects: ProjectApi
      status: StatusApi
      notes: NoteApi
      launcher: LauncherApi
      shortcuts: ShortcutApi
      settings?: SettingsApi
      popup: PopupApi
      capture: CaptureApi
    }
  }
}

export const api = {
  get settings() {
    return window.galpi.settings
  },
  get capture() {
    return window.galpi.capture
  },
  get popup() {
    return window.galpi.popup
  },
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
