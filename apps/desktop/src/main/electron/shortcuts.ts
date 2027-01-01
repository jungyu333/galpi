import { globalShortcut, type BrowserWindow } from 'electron'
import { z } from 'zod'
import { settingsChannels, shortcutChannels } from '../../shared/channels'
import { settingsPatch, settingsResult, type SettingsApi } from '../../shared/settings'
import {
  isShortcutForPlatform,
  shortcutAction,
  shortcutKey,
  shortcutResult,
  type ShortcutApi,
  type ShortcutSettings,
} from '../../shared/shortcuts'

export const shortcutRegistry = {
  register: (key: string, callback: () => void) => globalShortcut.register(key, callback),
  unregister: (key: string) => globalShortcut.unregister(key),
}

export function installShortcuts(
  window: BrowserWindow,
  url: string,
  platform: ShortcutSettings['platform'],
  api: ShortcutApi,
  settings: SettingsApi,
) {
  const contents = window.webContents
  const ipc = contents.ipc
  let disposed = false
  const invalid = { kind: 'error', code: 'INVALID_REQUEST' } as const
  function handle<T>(channel: string, result: z.ZodType<T>, call: (args: unknown[]) => Promise<T>) {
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
          return invalid
        return result.parse(await call(args))
      } catch {
        return { kind: 'error', code: 'INTERNAL' }
      }
    })
  }
  handle(settingsChannels.save, settingsResult, async (args) => {
    const parsed = z.tuple([settingsPatch]).safeParse(args)
    if (!parsed.success) return invalid
    const [patch] = parsed.data
    for (const key of [patch.quickPopup, patch.note]) {
      if (key && !isShortcutForPlatform(key, platform)) return invalid
    }
    return settings.save(patch)
  })
  handle(shortcutChannels.read, shortcutResult, async (args) =>
    args.length === 0 ? api.read() : invalid,
  )
  handle(shortcutChannels.save, shortcutResult, async (args) => {
    const parsed = z.tuple([shortcutAction, shortcutKey.nullable()]).safeParse(args)
    if (!parsed.success) return invalid
    const [action, key] = parsed.data
    if (key && !isShortcutForPlatform(key, platform)) return invalid
    return api.save(action, key)
  })
  function dispose() {
    if (disposed) return
    disposed = true
    window.off('closed', dispose)
    ipc.removeHandler(shortcutChannels.read)
    ipc.removeHandler(shortcutChannels.save)
    ipc.removeHandler(settingsChannels.save)
  }
  window.once('closed', dispose)
  return dispose
}
