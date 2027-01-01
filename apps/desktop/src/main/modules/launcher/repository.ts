import type { Prisma, PrismaClient } from '../../generated/prisma/client'
import {
  toolKind,
  toolKinds,
  toolLabels,
  type LaunchTool,
  type ToolId,
  type ToolKind,
} from '../../../shared/launcher'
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

function toolId(key: string | undefined, kind: ToolKind): ToolId | null {
  if (!key || !Object.hasOwn(toolKinds, key)) return null
  const id = key as ToolId
  return toolKinds[id] === kind ? id : null
}

function activeProject(profileId: string, projectId: string) {
  return { id: projectId, deletedAt: null, workspace: { profileId } }
}

export async function saveProfileSettings(
  client: PrismaClient,
  tools: Partial<Record<ToolKind, LaunchTool>>,
  keys: Partial<Record<ShortcutAction, string | null>>,
): Promise<void> {
  await client.$transaction(async (tx) => {
    const profileId = await currentProfile(tx)
    const data: Prisma.ProfileSettingsUncheckedUpdateInput = {}
    // Omitted keys preserve their stored value. An empty string is an explicit opt-out.
    if (keys.quickPopup !== undefined) data.quickPopupShortcut = keys.quickPopup ?? ''
    if (keys.note !== undefined) data.noteShortcut = keys.note ?? ''

    for (const kind of toolKind.options) {
      const tool = tools[kind]
      if (tool === undefined) continue
      if (tool.kind !== kind || !toolId(tool.id, kind)) throw new Error('INVALID_TOOL')
      const metadata = {
        name: toolLabels[tool.id],
        executable: tool.executable,
        arguments: JSON.stringify(tool.args),
      }
      const entry = await tx.launchTool.upsert({
        where: { profileId_key: { profileId, key: tool.id } },
        create: { profileId, key: tool.id, type: kind, ...metadata },
        update: metadata,
        select: { id: true },
      })
      if (kind === 'editor') data.defaultEditorId = entry.id
      else data.defaultTerminalId = entry.id
    }
    if (Object.keys(data).length) await tx.profileSettings.update({ where: { profileId }, data })
  })
}

export function createLaunchRepository(client: PrismaClient) {
  return {
    async defaults(): Promise<{ editor: ToolId | null; terminal: ToolId | null }> {
      const profileId = await currentProfile(client)
      const settings = await client.profileSettings.findUniqueOrThrow({
        where: { profileId },
        select: {
          defaultEditor: { select: { key: true } },
          defaultTerminal: { select: { key: true } },
        },
      })
      return {
        editor: toolId(settings.defaultEditor?.key, 'editor'),
        terminal: toolId(settings.defaultTerminal?.key, 'terminal'),
      }
    },

    save: (kind: ToolKind, tool: LaunchTool) => saveProfileSettings(client, { [kind]: tool }, {}),

    async projectRoot(projectId: string): Promise<{ path: string; normalizedPath: string } | null> {
      const profileId = await currentProfile(client)
      return client.project.findFirst({
        where: activeProject(profileId, projectId),
        select: { path: true, normalizedPath: true },
      })
    },

    async record(projectId: string, time: number): Promise<void> {
      const lastOpenedAt = new Date(time)
      if (!Number.isSafeInteger(time) || Number.isNaN(lastOpenedAt.getTime()))
        throw new Error('INVALID_TIME')
      await client.$transaction(async (tx) => {
        const profileId = await currentProfile(tx)
        const scope = activeProject(profileId, projectId)
        const update = await tx.project.updateMany({
          where: { ...scope, OR: [{ lastOpenedAt: null }, { lastOpenedAt: { lt: lastOpenedAt } }] },
          data: { lastOpenedAt },
        })
        if (
          update.count === 0 &&
          !(await tx.project.findFirst({ where: scope, select: { id: true } }))
        )
          throw new Error('PROJECT_UNAVAILABLE')
      })
    },
  }
}
