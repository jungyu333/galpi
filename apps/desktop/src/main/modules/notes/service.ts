import { noteSchema, type NoteCommand, type NoteResult } from '../../../shared/notes'
import type { createNoteRepository } from './repository'

export function createNoteService(repository: ReturnType<typeof createNoteRepository>) {
  return {
    async execute(command: NoteCommand): Promise<NoteResult> {
      const notes = await repository.transact(command.projectId, async (store) => {
        if (command.action === 'list') return true
        if ('content' in command && !noteSchema.shape.content.safeParse(command.content).success) {
          return false
        }
        if (command.action === 'create') {
          await store.create(command.content)
          return true
        }
        const current = await store.find(command.id)
        if (!current) return false
        switch (command.action) {
          case 'update':
            await store.update(command.id, { content: command.content })
            break
          case 'setCompleted':
            if (current.isCompleted === command.value) break
            await store.update(command.id, {
              isCompleted: command.value,
              completedAt: command.value ? new Date() : null,
              isPinned: false,
            })
            break
          case 'setPinned':
            if (command.value && current.isCompleted) return false
            if (command.value === current.isPinned) break
            if (command.value) await store.clearPin()
            await store.update(command.id, { isPinned: command.value })
            break
        }
        return true
      })
      return notes ? { kind: 'notes', notes } : { kind: 'error', code: 'INVALID_REQUEST' }
    },
  }
}
