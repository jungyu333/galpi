import { globalShortcut, type BrowserWindow } from 'electron'
import { z } from 'zod'
import { shortcutChannels } from '../../shared/channels'
import {
  isShortcutForPlatform,
  shortcutAction,
  shortcutKey,
  shortcutResult,
  type ShortcutApi,
  type ShortcutResult,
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
) {
  const contents = window.webContents
  const ipc = contents.ipc
  let disposed = false
  const invalid = { kind: 'error', code: 'INVALID_REQUEST' } as const
  function handle(channel: string, call: (args: unknown[]) => Promise<ShortcutResult>) {
    ipc.handle(channel, async (event, ...args): Promise<ShortcutResult> => {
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
        return shortcutResult.parse(await call(args))
      } catch {
        return { kind: 'error', code: 'INTERNAL' }
      }
    })
  }
  handle(shortcutChannels.read, async (args) => (args.length === 0 ? api.read() : invalid))
  handle(shortcutChannels.save, async (args) => {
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
  }
  window.once('closed', dispose)
  return dispose
}
