import type { BrowserWindow } from 'electron'
import { noteChannels } from '../../shared/channels'
import { noteRequests, noteSchema, type NoteCommand, type NoteResult } from '../../shared/notes'

const notes = noteSchema.array()
const actions = Object.keys(noteRequests) as (keyof typeof noteRequests)[]
export function installNotes(
  window: BrowserWindow,
  url: string,
  service: { execute(command: NoteCommand): Promise<NoteResult> },
  options: { readOnly?: boolean; changed?: (id: string) => void } = {},
) {
  const contents = window.webContents
  const ipc = contents.ipc
  let disposed = false
  const invalid = { kind: 'error', code: 'INVALID_REQUEST' } as const
  for (const action of actions) {
    if (options.readOnly && action !== 'list') continue
    ipc.handle(noteChannels[action], async (event, ...args): Promise<NoteResult> => {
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
        const parsed = noteRequests[action].safeParse(args)
        if (!parsed.success) return invalid
        const command = parsed.data
        const result = await service.execute(command)
        if (result.kind === 'error')
          return result.code === 'INVALID_REQUEST' ? invalid : { kind: 'error', code: 'INTERNAL' }
        const rows = notes.parse(result.notes)
        if (rows.some((row) => row.projectId !== command.projectId))
          return { kind: 'error', code: 'INTERNAL' }
        try {
          if (
            command.action !== 'list' &&
            !disposed &&
            !contents.isDestroyed() &&
            event.senderFrame === contents.mainFrame &&
            contents.mainFrame.url === url
          ) {
            contents.send(noteChannels.changed, command.projectId)
            options.changed?.(command.projectId)
          }
        } catch {
          // A frame can disappear after commit. Never report a saved note as failed.
        }
        return { kind: 'notes', notes: rows }
      } catch {
        return { kind: 'error', code: 'INTERNAL' }
      }
    })
  }
  function dispose() {
    if (disposed) return
    disposed = true
    window.off('closed', dispose)
    for (const action of actions) ipc.removeHandler(noteChannels[action])
  }
  window.once('closed', dispose)
  return dispose
}
