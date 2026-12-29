import { z } from 'zod'

const uuid = z.uuid()
const line = z
  .string()
  .refine(
    (value) =>
      value.trim().length > 0 && !/[\r\n\u2028\u2029]/u.test(value) && !value.includes('\0'),
  )
export const noteSchema = z.strictObject({
  id: uuid,
  projectId: uuid,
  content: line,
  isCompleted: z.boolean(),
  isPinned: z.boolean(),
  createdAt: z.int(),
  updatedAt: z.int(),
  completedAt: z.int().nullable(),
})
export type Note = z.infer<typeof noteSchema>
const toggle = z.tuple([uuid, uuid, z.boolean()])
export const noteRequests = {
  list: z.tuple([uuid]).transform(([projectId]) => ({ action: 'list' as const, projectId })),
  create: z
    .tuple([uuid, line])
    .transform(([projectId, content]) => ({ action: 'create' as const, projectId, content })),
  update: z.tuple([uuid, uuid, line]).transform(([projectId, id, content]) => ({
    action: 'update' as const,
    projectId,
    id,
    content,
  })),
  setCompleted: toggle.transform(([projectId, id, value]) => ({
    action: 'setCompleted' as const,
    projectId,
    id,
    value,
  })),
  setPinned: toggle.transform(([projectId, id, value]) => ({
    action: 'setPinned' as const,
    projectId,
    id,
    value,
  })),
}
export type NoteCommand = z.output<(typeof noteRequests)[keyof typeof noteRequests]>
export type NoteResult =
  { kind: 'notes'; notes: Note[] } | { kind: 'error'; code: 'INVALID_REQUEST' | 'INTERNAL' }
export type NoteApi = {
  [K in keyof typeof noteRequests]: (
    ...args: z.input<(typeof noteRequests)[K]>
  ) => Promise<NoteResult>
} & { onChanged(listener: (id: string) => void): () => void }
