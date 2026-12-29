import { z } from 'zod'

const count = z.int().nonnegative()
const gitStatus = z.strictObject({
  branch: z.string().nullable(),
  detached: z.boolean(),
  unborn: z.boolean(),
  operation: z.enum(['merge', 'rebase']).nullable(),
  // Relative to the locally known upstream at the last fetch. No upstream is distinct from zero.
  ahead: count.nullable(),
  changes: z.strictObject({
    added: count,
    modified: count,
    deleted: count,
    conflicted: count,
    total: count,
  }),
  lastCommit: z.strictObject({ title: z.string(), time: z.int() }).nullable(),
})
const statusError = z.enum([
  'MISSING',
  'DENIED',
  'NOT_WORKTREE',
  'WSL',
  'UNSUPPORTED_PATH',
  'GIT_UNAVAILABLE',
  'TIMEOUT',
  'GIT_FAILED',
  'ROOT_CHANGED',
])
export const snapshotSchema = z.strictObject({
  id: z.uuid(),
  status: gitStatus.nullable(),
  updatedAt: count.nullable(),
  refreshing: z.boolean(),
  error: statusError.nullable(),
})
export type GitStatus = z.infer<typeof gitStatus>
export type StatusError = z.infer<typeof statusError>
export type StatusSnapshot = z.infer<typeof snapshotSchema>
export const statusRequests = {
  get: z.tuple([z.uuid()]),
  refresh: z.tuple([z.uuid()]),
  prioritize: z.tuple([z.uuid().nullable(), z.array(z.uuid()).max(1000)]),
}
type Failure = { kind: 'error'; code: 'INVALID_REQUEST' | 'INTERNAL' }
type SnapshotResult = { kind: 'snapshot'; snapshot: StatusSnapshot } | Failure
export type StatusResult = SnapshotResult | { kind: 'ok' }
export type StatusApi = {
  get(id: string): Promise<SnapshotResult>
  refresh(id: string): Promise<SnapshotResult>
  prioritize(selected: string | null, visible: string[]): Promise<{ kind: 'ok' } | Failure>
  onChanged(listener: (id: string) => void): () => void
}
