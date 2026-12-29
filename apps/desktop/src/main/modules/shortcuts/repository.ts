import type { Prisma, PrismaClient } from '../../generated/prisma/client'
import type { ShortcutAction } from '../../../shared/shortcuts'

async function currentProfile(client: Prisma.TransactionClient) {
  const defaults = await client.workspace.findMany({
    where: { isDefault: true },
    select: { profileId: true },
    take: 2,
  })
  if (defaults.length !== 1) throw new Error('NO_DEFAULT_WORKSPACE')
  return defaults[0].profileId
}

export function createShortcutRepository(client: PrismaClient, platform: 'darwin' | 'win32') {
  const modifier = platform === 'darwin' ? 'Command' : 'Control'
  // SQL NULL inherits the platform default. An empty string records an explicit opt-out.
  function resolveKey(value: string | null, letter: 'K' | 'J') {
    return value === '' ? null : (value ?? modifier + '+Shift+' + letter)
  }
  return {
    async read() {
      const profileId = await currentProfile(client)
      const settings = await client.profileSettings.findUniqueOrThrow({
        where: { profileId },
        select: { quickPopupShortcut: true, noteShortcut: true },
      })
      return {
        quickPopup: resolveKey(settings.quickPopupShortcut, 'K'),
        note: resolveKey(settings.noteShortcut, 'J'),
      }
    },
    async save(action: ShortcutAction, key: string | null) {
      await client.$transaction(async (tx) => {
        const profileId = await currentProfile(tx)
        await tx.profileSettings.update({
          where: { profileId },
          data:
            action === 'quickPopup'
              ? { quickPopupShortcut: key ?? '' }
              : { noteShortcut: key ?? '' },
        })
      })
    },
  }
}
