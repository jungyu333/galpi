import { z } from 'zod'
export { channels } from './channels'

export const requests = {
  register: z.tuple([]),
  confirm: z.tuple([z.uuid()]),
  cancel: z.tuple([z.uuid()]),
  list: z.tuple([]),
}
const project = z.strictObject({
  id: z.uuid(),
  workspaceId: z.uuid(),
  name: z.string(),
  path: z.string(),
  lastOpenedAt: z.number().int().nullable(),
})
export type Project = z.infer<typeof project>

export const projectResult = z.union([
  z.strictObject({ kind: z.enum(['registered', 'duplicate']), project }),
  z.strictObject({ kind: z.literal('confirmation'), token: z.uuid(), path: z.string() }),
  z.strictObject({ kind: z.literal('cancelled') }),
  z.strictObject({ kind: z.literal('list'), projects: z.array(project) }),
  z.strictObject({
    kind: z.literal('error'),
    code: z.enum([
      'INVALID_REQUEST',
      'INTERNAL',
      'MISSING',
      'DENIED',
      'NOT_WORKTREE',
      'WSL',
      'UNSUPPORTED_PATH',
      'GIT_UNAVAILABLE',
      'TIMEOUT',
      'GIT_FAILED',
      'ROOT_CHANGED',
      'NO_DEFAULT_WORKSPACE',
    ]),
  }),
])
export type ProjectResult = z.infer<typeof projectResult>
export type ProjectApi = {
  [K in keyof typeof requests]: (...args: z.infer<(typeof requests)[K]>) => Promise<ProjectResult>
} & { onChanged(listener: (id: string) => void): () => void }
