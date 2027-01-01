import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { expect, test, vi } from 'vitest'
import { installLauncher } from './launcher'
import { launchChannels } from '../../shared/channels'
test('only accepts named commands from the main frame and never accepts executable arguments', async () => {
  const url = 'file:///app/index.html'
  const id = '01952809-4267-7000-8000-000000000001'
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => Promise<unknown>>()
  const contents = {
    isDestroyed: () => false,
    mainFrame: { url },
    ipc: { handle: handlers.set.bind(handlers), removeHandler: handlers.delete.bind(handlers) },
  }
  const window = Object.assign(new EventEmitter(), {
    webContents: contents,
    isDestroyed: () => false,
  })
  const event = { sender: contents, senderFrame: contents.mainFrame }
  const api = {
    launchSettings: vi.fn(),
    saveTool: vi.fn(),
    launchProject: vi.fn().mockResolvedValue({ ok: true, lastOpenedAt: 1 }),
  }
  const changed = vi.fn()
  const dispose = installLauncher(window as unknown as BrowserWindow, url, api, { changed })
  const launch = handlers.get(launchChannels.launchProject)!
  for (const args of [
    [id, 'editor', 'cmd'],
    [id, 'other'],
    ['not-id', 'editor'],
  ])
    await expect(launch(event, ...args)).rejects.toThrow()
  await expect(launch({ ...event, senderFrame: { url } }, id, 'editor')).rejects.toThrow()
  await expect(handlers.get(launchChannels.saveTool)!(event, 'editor', 'cmd')).rejects.toThrow()
  expect(api.launchProject).not.toHaveBeenCalled()
  expect(api.saveTool).not.toHaveBeenCalled()
  expect(await launch(event, id, 'editor')).toEqual({ ok: true, lastOpenedAt: 1 })
  expect(changed).toHaveBeenCalledExactlyOnceWith(id)
  api.launchProject.mockResolvedValueOnce({ ok: false, error: 'record-failed' })
  await launch(event, id, 'editor')
  expect(changed).toHaveBeenCalledTimes(1)
  dispose()
  expect(handlers.size).toBe(0)
})
