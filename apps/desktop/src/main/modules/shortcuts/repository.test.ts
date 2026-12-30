import { expect, test, vi } from 'vitest'
import type { PrismaClient } from '../../generated/prisma/client'
import { createShortcutRepository } from './repository'

function setup(platform: 'darwin' | 'win32' = 'darwin') {
  const workspace = { findMany: vi.fn(async () => [{ profileId: 'current' }]) }
  const profileSettings = {
    findUniqueOrThrow: vi.fn(
      async (): Promise<{ quickPopupShortcut: string | null; noteShortcut: string | null }> => ({
        quickPopupShortcut: 'Control+Alt+J',
        noteShortcut: null,
      }),
    ),
    update: vi.fn(async () => {}),
  }
  const client = {
    workspace,
    profileSettings,
    $transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
      callback({ workspace, profileSettings }),
    ),
  }
  return {
    repository: createShortcutRepository(client as unknown as PrismaClient, platform),
    client,
  }
}

test('reads and writes only shortcut fields on the current profile', async () => {
  const { repository, client } = setup()
  expect(await repository.read()).toEqual({ quickPopup: 'Control+Alt+J', note: 'Command+Shift+J' })
  expect(client.profileSettings.findUniqueOrThrow).toHaveBeenCalledWith({
    where: { profileId: 'current' },
    select: { quickPopupShortcut: true, noteShortcut: true },
  })
  await repository.save('note', 'Alt+Shift+Z')
  await repository.save('quickPopup', null)
  expect(client.profileSettings.update).toHaveBeenNthCalledWith(1, {
    where: { profileId: 'current' },
    data: { noteShortcut: 'Alt+Shift+Z' },
  })
  expect(client.profileSettings.update).toHaveBeenNthCalledWith(2, {
    where: { profileId: 'current' },
    data: { quickPopupShortcut: '' },
  })
  expect(client.$transaction).toHaveBeenCalledTimes(2)
})

test('rejects ambiguous or missing default profiles before accessing settings', async () => {
  const { repository, client } = setup()
  client.workspace.findMany.mockResolvedValueOnce([])
  await expect(repository.read()).rejects.toThrow()
  client.workspace.findMany.mockResolvedValueOnce([{ profileId: 'a' }, { profileId: 'b' }])
  await expect(repository.save('note', null)).rejects.toThrow()
  expect(client.profileSettings.findUniqueOrThrow).not.toHaveBeenCalled()
  expect(client.profileSettings.update).not.toHaveBeenCalled()
})

test.each([
  ['darwin', 'Command'],
  ['win32', 'Control'],
] as const)(
  'resolves defaults on %s without re-enabling cleared shortcuts',
  async (platform, modifier) => {
    const { repository, client } = setup(platform)
    const read = client.profileSettings.findUniqueOrThrow
    read.mockResolvedValueOnce({ quickPopupShortcut: null, noteShortcut: null })
    expect(await repository.read()).toEqual({
      quickPopup: modifier + '+Shift+K',
      note: modifier + '+Shift+J',
    })
    read.mockResolvedValueOnce({ quickPopupShortcut: '', noteShortcut: '' })
    expect(await repository.read()).toEqual({ quickPopup: null, note: null })
    expect(client.profileSettings.update).not.toHaveBeenCalled()
  },
)
