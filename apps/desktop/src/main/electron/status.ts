import type { BrowserWindow } from 'electron'
import { statusChannels } from '../../shared/channels'
import { snapshotSchema, statusRequests, type StatusResult } from '../../shared/status'
import type { createStatusService } from '../modules/status/service'

type Service = Pick<
  ReturnType<typeof createStatusService>,
  'get' | 'refresh' | 'prioritize' | 'setVisible'
>

export function installStatus(window: BrowserWindow, url: string, service: Service) {
  const contents = window.webContents
  const ipc = contents.ipc
  const invalid = { kind: 'error', code: 'INVALID_REQUEST' } as const
  const actions = ['get', 'refresh', 'prioritize'] as const
  for (const action of actions) {
    ipc.handle(statusChannels[action], (event, ...args): StatusResult => {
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
        if (action === 'prioritize') {
          const parsed = statusRequests.prioritize.safeParse(args)
          if (!parsed.success) return invalid
          const [selected, visible] = parsed.data
          if ((selected && !service.get(selected)) || visible.some((id) => !service.get(id)))
            return invalid
          service.prioritize(selected, visible)
          return { kind: 'ok' }
        }
        const parsed = statusRequests[action].safeParse(args)
        if (!parsed.success) return invalid
        const [id] = parsed.data
        const current = service.get(id)
        if (!current) return invalid
        if (action === 'refresh') service.refresh(id)
        return {
          kind: 'snapshot',
          snapshot: snapshotSchema.parse(action === 'refresh' ? service.get(id) : current),
        }
      } catch {
        return { kind: 'error', code: 'INTERNAL' }
      }
    })
  }

  let disposed = false
  function update() {
    service.setVisible(window.isVisible() && !window.isMinimized())
  }
  window.on('show', update)
  window.on('hide', update)
  window.on('minimize', update)
  window.on('restore', update)
  update()
  function dispose() {
    if (disposed) return
    disposed = true
    window.off('show', update)
    window.off('hide', update)
    window.off('minimize', update)
    window.off('restore', update)
    window.off('closed', dispose)
    service.setVisible(false)
    for (const action of actions) ipc.removeHandler(statusChannels[action])
  }
  window.once('closed', dispose)
  return dispose
}
