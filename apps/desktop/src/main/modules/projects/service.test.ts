import { expect, it, vi } from 'vitest'
import { createProjectService } from './service'
import { projectResult, requests } from '../../../shared/projects'

const root = {
  kind: 'root' as const,
  path: '/root',
  normalizedPath: '/root',
  needsConfirmation: true,
}
function setup() {
  const inspect = vi.fn(async (path: string) => ({
    ...root,
    path: path.split('/sub')[0],
    needsConfirmation: true,
  }))
  const repository = {
    register: vi.fn().mockResolvedValue({ kind: 'duplicate', project: { id: 'existing' } }),
    list: vi.fn().mockResolvedValue([]),
  }
  return { inspect, repository, service: createProjectService(repository, inspect) }
}
it('rejects supplied paths, forged tokens and internal fields', () => {
  expect(requests.register.safeParse(['/root']).success).toBe(false)
  expect(requests.confirm.safeParse(['bad']).success).toBe(false)
  expect(
    projectResult.safeParse({ kind: 'error', code: 'INTERNAL', stack: 'secret' }).success,
  ).toBe(false)
})
it('rechecks the selected folder and consumes confirmation once', async () => {
  const { service, inspect, repository } = setup()
  const result = await service.register('/root/sub')
  if (result.kind !== 'confirmation') throw Error('Expected confirmation')
  expect(repository.register).not.toHaveBeenCalled()
  expect(await service.confirm(result.token)).toMatchObject({ kind: 'duplicate' })
  expect(inspect.mock.calls).toEqual([['/root/sub'], ['/root/sub']])
  expect(await service.confirm(result.token)).toMatchObject({ kind: 'error' })
  expect(repository.register).toHaveBeenCalledTimes(1)
})
it.each(['cancel', 'clear', 'changed'])('rejects a stale selection after %s', async (action) => {
  const { service, inspect, repository } = setup()
  expect(await service.register(null)).toEqual({ kind: 'cancelled' })
  const result = await service.register('/root/sub')
  if (result.kind !== 'confirmation') throw Error('Expected confirmation')
  if (action === 'cancel') expect(await service.cancel(result.token)).toEqual({ kind: 'cancelled' })
  if (action === 'clear') service.clear()
  if (action === 'changed') inspect.mockResolvedValue({ ...root, normalizedPath: '/other' })
  expect(await service.confirm(result.token)).toMatchObject({ kind: 'error' })
  expect(repository.register).not.toHaveBeenCalled()
})
it('ignores a late result from a closed document', async () => {
  const { service, inspect, repository } = setup()
  inspect.mockResolvedValue({ ...root, needsConfirmation: false })
  const pending = service.register('/root')
  service.clear()
  expect(await pending).toMatchObject({ kind: 'cancelled' })
  expect(repository.register).not.toHaveBeenCalled()
})
