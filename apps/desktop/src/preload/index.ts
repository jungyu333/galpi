import type { CaptureApi } from '../shared/capture'
import type { PopupApi } from '../shared/popup'
import type { ToolKind } from '../shared/launcher'
import type { ShortcutApi } from '../shared/shortcuts'
import type { SettingsApi } from '../shared/settings'
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { NoteApi } from '../shared/notes'
import type { StatusApi } from '../shared/status'
import {
  captureChannels,
  popupChannels,
  channels,
  noteChannels,
  statusChannels,
  launchChannels,
  shortcutChannels,
  settingsChannels,
} from '../shared/channels'
import type { LauncherApi } from '../shared/launcher'
import type { ProjectApi } from '../shared/projects'

const projects: ProjectApi = {
  register: (...args) => ipcRenderer.invoke(channels.register, ...args),
  confirm: (...args) => ipcRenderer.invoke(channels.confirm, ...args),
  cancel: (...args) => ipcRenderer.invoke(channels.cancel, ...args),
  list: (...args) => ipcRenderer.invoke(channels.list, ...args),
  onChanged(listener) {
    const receive = (_event: IpcRendererEvent, id: string) => listener(id)
    ipcRenderer.on(channels.changed, receive)
    return () => {
      ipcRenderer.off(channels.changed, receive)
    }
  },
}

const status: StatusApi = {
  get: (...args) => ipcRenderer.invoke(statusChannels.get, ...args),
  refresh: (...args) => ipcRenderer.invoke(statusChannels.refresh, ...args),
  prioritize: (...args) => ipcRenderer.invoke(statusChannels.prioritize, ...args),
  onChanged(listener) {
    const receive = (_event: IpcRendererEvent, id: string) => listener(id)
    ipcRenderer.on(statusChannels.changed, receive)
    return () => {
      ipcRenderer.off(statusChannels.changed, receive)
    }
  },
}

const notes: NoteApi = {
  list: (...args) => ipcRenderer.invoke(noteChannels.list, ...args),
  create: (...args) => ipcRenderer.invoke(noteChannels.create, ...args),
  update: (...args) => ipcRenderer.invoke(noteChannels.update, ...args),
  setCompleted: (...args) => ipcRenderer.invoke(noteChannels.setCompleted, ...args),
  setPinned: (...args) => ipcRenderer.invoke(noteChannels.setPinned, ...args),
  onChanged(listener) {
    const receive = (_event: IpcRendererEvent, id: string) => listener(id)
    ipcRenderer.on(noteChannels.changed, receive)
    return () => {
      ipcRenderer.off(noteChannels.changed, receive)
    }
  },
}
const launcher: LauncherApi = {
  launchSettings: (...args) => ipcRenderer.invoke(launchChannels.launchSettings, ...args),
  saveTool: (...args) => ipcRenderer.invoke(launchChannels.saveTool, ...args),
  launchProject: (...args) => ipcRenderer.invoke(launchChannels.launchProject, ...args),
}
const settings: SettingsApi = {
  save: (...args) => ipcRenderer.invoke(settingsChannels.save, ...args),
}
const shortcuts: ShortcutApi = {
  read: (...args) => ipcRenderer.invoke(shortcutChannels.read, ...args),
  save: (...args) => ipcRenderer.invoke(shortcutChannels.save, ...args),
}
const popup: PopupApi = {
  isPopup: process.argv.includes('--galpi-popup'),
  open: (...args) => ipcRenderer.invoke(popupChannels.open, ...args),
  dismiss: (...args) => ipcRenderer.invoke(popupChannels.dismiss, ...args),
  dashboard: (...args) => ipcRenderer.invoke(popupChannels.dashboard, ...args),
  onDashboard(listener) {
    const receive = (_event: IpcRendererEvent, id: string, kind?: ToolKind) => listener(id, kind)
    ipcRenderer.on(popupChannels.navigate, receive)
    return () => {
      ipcRenderer.off(popupChannels.navigate, receive)
    }
  },
  onActive(listener) {
    const receive = (_event: IpcRendererEvent, active: boolean) => listener(active)
    ipcRenderer.on(popupChannels.active, receive)
    if (popup.isPopup) void ipcRenderer.invoke(popupChannels.ready).catch(() => {})
    return () => {
      ipcRenderer.off(popupChannels.active, receive)
    }
  },
  onToolsChanged(listener) {
    const receive = () => listener()
    ipcRenderer.on(popupChannels.toolsChanged, receive)
    return () => {
      ipcRenderer.off(popupChannels.toolsChanged, receive)
    }
  },
}
const capture: CaptureApi = {
  isCapture: process.argv.includes('--galpi-capture'),
  open: (...args) => ipcRenderer.invoke(captureChannels.open, ...args),
  cancel: (...args) => ipcRenderer.invoke(captureChannels.cancel, ...args),
  save: (...args) => ipcRenderer.invoke(captureChannels.save, ...args),
  onActive(listener) {
    const receive = (_event: IpcRendererEvent, active: boolean) => listener(active)
    ipcRenderer.on(captureChannels.active, receive)
    if (capture.isCapture) void ipcRenderer.invoke(captureChannels.ready).catch(() => {})
    return () => {
      ipcRenderer.off(captureChannels.active, receive)
    }
  },
}
contextBridge.exposeInMainWorld('galpi', {
  ...(!popup.isPopup && !capture.isCapture ? { settings } : {}),
  capture,
  popup,
  projects,
  status,
  notes,
  launcher,
  shortcuts,
})
