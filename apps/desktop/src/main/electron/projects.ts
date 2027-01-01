import { dialog, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import type { z } from 'zod'
import { channels, projectResult, requests, type ProjectResult } from '../../shared/projects'
import type { ProjectService } from '../modules/projects/service'

export function installProjects(
  window: BrowserWindow,
  url: string,
  service: ProjectService,
  options: { readOnly?: boolean; changed?: (id: string) => void } = {},
) {
  const contents = window.webContents
  const ipc = contents.ipc
  let generation = 0
  let disposed = false
  let selecting = false

  function isTrusted(event: IpcMainInvokeEvent) {
    return (
      !disposed &&
      !window.isDestroyed() &&
      !contents.isDestroyed() &&
      event.sender === contents &&
      event.senderFrame === contents.mainFrame &&
      event.senderFrame?.url === url
    )
  }

  function handle<T>(
    action: keyof typeof requests,
    schema: z.ZodType<T>,
    run: (args: T, current: () => boolean) => Promise<ProjectResult>,
  ) {
    if (options.readOnly && action !== 'list') return
    ipc.handle(channels[action], async (event, ...args): Promise<ProjectResult> => {
      const started = generation
      const current = () => generation === started && isTrusted(event)
      try {
        if (!current()) return { kind: 'error', code: 'INVALID_REQUEST' }
        const parsed = schema.safeParse(args)
        if (!parsed.success) return { kind: 'error', code: 'INVALID_REQUEST' }
        const result = projectResult.parse(await run(parsed.data, current))
        if (!current()) return { kind: 'cancelled' }
        if (result.kind === 'registered') {
          contents.send(channels.changed, result.project.id)
          options.changed?.(result.project.id)
        }
        return result
      } catch {
        return { kind: 'error', code: 'INTERNAL' }
      }
    })
  }

  handle('register', requests.register, async (_, current) => {
    if (selecting) return { kind: 'error', code: 'INVALID_REQUEST' }
    selecting = true
    try {
      const selection = await dialog.showOpenDialog(window, { properties: ['openDirectory'] })
      if (!current()) return { kind: 'cancelled' }
      return await service.register(selection.canceled ? null : (selection.filePaths[0] ?? null))
    } finally {
      selecting = false
    }
  })
  handle('confirm', requests.confirm, ([token]) => service.confirm(token))
  handle('cancel', requests.cancel, ([token]) => service.cancel(token))
  handle('list', requests.list, () => service.list())

  function invalidate() {
    generation++
    if (!options.readOnly) service.clear()
  }

  function navigate(event: { isMainFrame: boolean }) {
    if (event.isMainFrame) invalidate()
  }

  function dispose() {
    if (disposed) return
    disposed = true
    invalidate()
    contents.off('did-start-navigation', navigate)
    window.off('closed', dispose)
    for (const action of Object.keys(requests) as (keyof typeof requests)[]) {
      ipc.removeHandler(channels[action])
    }
  }

  contents.on('did-start-navigation', navigate)
  window.once('closed', dispose)
  return dispose
}
