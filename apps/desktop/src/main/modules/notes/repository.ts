import type { Prisma, PrismaClient } from '../../generated/prisma/client'
import { noteSchema, type Note } from '../../../shared/notes'

function projectNotes(tx: Prisma.TransactionClient, projectId: string) {
  const scope = { projectId, deletedAt: null }
  return {
    async list(): Promise<Note[]> {
      const notes = await tx.note.findMany({
        where: scope,
        orderBy: [
          { isPinned: 'desc' },
          { isCompleted: 'asc' },
          { completedAt: 'desc' },
          { createdAt: 'desc' },
          { id: 'desc' },
        ],
        select: {
          id: true,
          projectId: true,
          content: true,
          isCompleted: true,
          isPinned: true,
          createdAt: true,
          updatedAt: true,
          completedAt: true,
        },
      })
      // Validate before committing so a rejected response cannot leave a saved duplicate.
      return notes.map((note) =>
        noteSchema.parse({
          ...note,
          createdAt: note.createdAt.getTime(),
          updatedAt: note.updatedAt.getTime(),
          completedAt: note.completedAt?.getTime() ?? null,
        }),
      )
    },
    async create(content: string) {
      await tx.note.create({ data: { projectId, content } })
    },
    async find(id: string) {
      return tx.note.findFirst({
        where: { ...scope, id },
        select: { isCompleted: true, isPinned: true },
      })
    },
    async update(
      id: string,
      data: Pick<Prisma.NoteUpdateInput, 'content' | 'isPinned' | 'isCompleted' | 'completedAt'>,
    ) {
      await tx.note.update({ where: { ...scope, id }, data })
    },
    async clearPin() {
      await tx.note.updateMany({ where: { ...scope, isPinned: true }, data: { isPinned: false } })
    },
  }
}

export function createNoteRepository(client: PrismaClient) {
  return {
    async transact(
      projectId: string,
      action: (notes: ReturnType<typeof projectNotes>) => Promise<boolean>,
    ) {
      return client.$transaction(async (tx) => {
        const project = await tx.project.findFirst({
          where: { id: projectId, deletedAt: null },
          select: { id: true },
        })
        if (!project) return null
        const notes = projectNotes(tx, projectId)
        return (await action(notes)) ? notes.list() : null
      })
    },
  }
}
