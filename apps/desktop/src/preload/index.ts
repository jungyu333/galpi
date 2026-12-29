import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { channels } from '../shared/channels'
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

contextBridge.exposeInMainWorld('galpi', { projects })
