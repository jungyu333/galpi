import { expect, test, vi } from 'vitest'
import type { createGitExecutor } from '../../infrastructure/git'
import { createLauncher } from './service'
import type { LaunchTool } from '../../../shared/launcher'
const tool: LaunchTool = { id: 'pycharm', kind: 'editor', executable: 'trusted', args: [] }
const root = { path: 'work # 한글', normalizedPath: 'canonical' }
function setup() {
  const repository = {
    projectRoot: vi.fn(async () => root),
    defaults: vi.fn(async () => ({ editor: 'pycharm' as const, terminal: null })),
    record: vi.fn(async () => {}),
    save: vi.fn(async () => {}),
  }
  const discover = vi.fn(async () => [tool])
  const inspect = vi.fn<ReturnType<typeof createGitExecutor>['inspect']>(async () => ({
    ...root,
    kind: 'root' as const,
    needsConfirmation: false,
  }))
  const open = vi.fn(async () => {})
  const service = createLauncher(repository, inspect, discover, open)
  return { service, repository, inspect, discover, open }
}
test('waits for a pending activity write before closing storage', async () => {
  const { service, repository } = setup()
  let release!: () => void
  repository.record.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        release = resolve
      }),
  )
  const launch = service.launchProject('p', 'editor')
  await vi.waitFor(() => expect(repository.record).toHaveBeenCalled())
  const closed = vi.fn()
  const draining = service.close().then(closed)
  await Promise.resolve()
  expect(closed).not.toHaveBeenCalled()
  release()
  await draining
  expect((await launch).ok).toBe(true)
  expect(closed).toHaveBeenCalledOnce()
  expect((await service.launchProject('p', 'editor')).ok).toBe(false)
})
test('distinguishes Git failures from a missing project', async () => {
  const { service, inspect, open } = setup()
  for (const [code, error] of [
    ['GIT_UNAVAILABLE', 'git-unavailable'],
    ['GIT_FAILED', 'git-failed'],
    ['TIMEOUT', 'git-timeout'],
  ] as const) {
    inspect.mockResolvedValueOnce({ kind: 'error', code })
    expect(await service.launchProject('p', 'editor')).toEqual({ ok: false, error })
  }
  expect(open).not.toHaveBeenCalled()
})
test('serializes changes of defaults against launch requests', async () => {
  const { service } = setup()
  const save = service.saveTool('editor', 'pycharm')
  expect(await service.launchProject('p', 'editor')).toEqual({ ok: false, error: 'busy' })
  await save
  const opening = service.launchProject('p', 'editor')
  await expect(service.saveTool('editor', 'pycharm')).rejects.toThrow()
  await opening
})
test('shares discovery, persists only a matching discovered tool, forgets vanished tools on rescan', async () => {
  const { service, repository, discover, open } = setup()
  await Promise.all([service.launchSettings(false), service.launchSettings(false)])
  expect(discover).toHaveBeenCalledTimes(1)
  await expect(service.saveTool('terminal', 'pycharm')).rejects.toThrow()
  expect(repository.save).not.toHaveBeenCalled()
  await service.saveTool('editor', 'pycharm')
  expect(repository.save).toHaveBeenCalledWith('editor', tool)
  discover.mockResolvedValue([])
  expect((await service.launchSettings(true)).available).toEqual([])
  expect(await service.launchProject('p', 'editor')).toEqual({ ok: false, error: 'unavailable' })
  expect(open).not.toHaveBeenCalled()
})
test('records only accepted opens and suppresses overlapping requests', async () => {
  const { service, repository, open } = setup()
  const pending = service.launchProject('p', 'editor')
  expect(await service.launchProject('p', 'editor')).toEqual({ ok: false, error: 'busy' })
  const result = await pending
  expect(open).toHaveBeenCalledWith(tool, root.path)
  expect(result.ok).toBe(true)
  expect(repository.record).toHaveBeenCalledWith('p', result.ok && result.lastOpenedAt)
  open.mockRejectedValueOnce(Error('private'))
  expect(await service.launchProject('p', 'editor')).toEqual({ ok: false, error: 'failed' })
  expect(repository.record).toHaveBeenCalledTimes(1)
  repository.record.mockRejectedValueOnce(Error())
  expect(await service.launchProject('p', 'editor')).toEqual({ ok: false, error: 'record-failed' })
  expect(open).toHaveBeenCalledTimes(3)
})
test('rejects a substituted root, child folder, and missing default before opening', async () => {
  const { service, inspect, open, repository } = setup()
  expect(await service.launchProject('p', 'terminal')).toEqual({ ok: false, error: 'unconfigured' })
  for (const changes of [
    { normalizedPath: 'other' },
    { path: 'other' },
    { needsConfirmation: true },
  ]) {
    inspect.mockResolvedValueOnce({ ...root, kind: 'root', needsConfirmation: false, ...changes })
    expect(await service.launchProject('p', 'editor')).toEqual({
      ok: false,
      error: 'missing-project',
    })
  }
  expect(open).not.toHaveBeenCalled()
  expect(repository.record).not.toHaveBeenCalled()
})
