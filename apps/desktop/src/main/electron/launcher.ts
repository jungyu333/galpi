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

export function installLauncher(window: BrowserWindow, url: string, api: LauncherApi) {
  const contents = window.webContents
  const ipc = contents.ipc
  let disposed = false
  function handle(channel: string, call: (args: unknown[]) => Promise<unknown>) {
    ipc.handle(channel, async (event, ...args) => {
      try {
        if (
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
  handle(launchChannels.launchProject, async (args) =>
    launchResult.parse(await api.launchProject(...z.tuple([z.uuid(), toolKind]).parse(args))),
  )
  function dispose() {
    if (disposed) return
    disposed = true
    window.off('closed', dispose)
    for (const channel of Object.values(launchChannels)) ipc.removeHandler(channel)
  }
  window.once('closed', dispose)
  return dispose
}
