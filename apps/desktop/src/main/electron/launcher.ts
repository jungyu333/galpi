import type { BrowserWindow } from 'electron'
import { z } from 'zod'
import { launchChannels } from '../../shared/channels'
import {
  toolKind,
  toolId,
  settingsSchema,
  launchResult,
  type LauncherApi,
} from '../../shared/launcher'

export function installLauncher(
  window: BrowserWindow,
  url: string,
  api: LauncherApi,
  { popup = false, changed }: { popup?: boolean; changed?: (id: string) => void } = {},
) {
  const contents = window.webContents
  const ipc = contents.ipc
  let disposed = false
  function handle(channel: string, call: (args: unknown[]) => Promise<unknown>) {
    if (popup && channel === launchChannels.saveTool) return
    ipc.handle(channel, async (event, ...args) => {
      try {
        if (
          (popup && channel === launchChannels.launchSettings && args[0] !== false) ||
          disposed ||
          window.isDestroyed() ||
          contents.isDestroyed() ||
          event.sender !== contents ||
          event.senderFrame !== contents.mainFrame ||
          event.senderFrame?.url !== url
        )
          throw Error()
        return await call(args)
      } catch {
        throw Error('Launcher request failed')
      }
    })
  }
  handle(launchChannels.launchSettings, async (args) =>
    settingsSchema.parse(await api.launchSettings(...z.tuple([z.boolean()]).parse(args))),
  )
  handle(launchChannels.saveTool, async (args) =>
    settingsSchema.parse(await api.saveTool(...z.tuple([toolKind, toolId]).parse(args))),
  )
  handle(launchChannels.launchProject, async (args) => {
    const [id, kind] = z.tuple([z.uuid(), toolKind]).parse(args)
    const result = launchResult.parse(await api.launchProject(id, kind))
    if (result.ok) {
      try {
        changed?.(id)
      } catch {
        // A closed peer must not turn a successful launch into a retry.
      }
    }
    return result
  })
  function dispose() {
    if (disposed) return
    disposed = true
    window.off('closed', dispose)
    for (const channel of Object.values(launchChannels)) ipc.removeHandler(channel)
  }
  window.once('closed', dispose)
  return dispose
}
