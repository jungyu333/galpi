import { PathError, resolveDirectory } from '../../platform/paths'
import { basename } from 'node:path'
import { Prisma, type PrismaClient } from '../../generated/prisma/client'
import type { Project } from '../../../shared/projects'

const select = { id: true, name: true, path: true, workspaceId: true, lastOpenedAt: true } as const

function toProject({
  id,
  name,
  path,
  workspaceId,
  lastOpenedAt,
}: Prisma.ProjectGetPayload<{ select: typeof select }>): Project {
  return { id, name, path, workspaceId, lastOpenedAt: lastOpenedAt?.getTime() ?? null }
}

export function createProjectRepository(client: PrismaClient, resolveRoot = resolveDirectory) {
  const storage = {
    async list(): Promise<Project[]> {
      const projects = await client.project.findMany({
        where: { deletedAt: null },
        orderBy: { id: 'asc' },
        select,
      })
      return projects.map(toProject)
    },

    async register(root: { path: string; normalizedPath: string }) {
      const defaults = await client.workspace.findMany({
        where: { isDefault: true },
        select: { id: true },
        take: 2,
      })
      if (defaults.length !== 1) throw new Error('NO_DEFAULT_WORKSPACE')

      // A case-only rename can change realpath spelling on an insensitive volume.
      // Always consult the filesystem. Unicode case folding varies across volumes.
      const candidates = await client.project.findMany({
        where: { deletedAt: null },
        select: { ...select, normalizedPath: true },
      })
      const exact = candidates.find((candidate) => candidate.normalizedPath === root.normalizedPath)
      if (exact) {
        return { kind: 'duplicate', project: toProject(exact) } as const
      }
      for (const { normalizedPath, ...project } of candidates) {
        try {
          if ((await resolveRoot(normalizedPath)) === root.normalizedPath)
            return { kind: 'duplicate', project: toProject(project) } as const
        } catch (error) {
          if (error instanceof PathError) {
            if (error.code === 'MISSING' || error.code === 'NOT_WORKTREE') continue
            // Unrelated inaccessible projects must not block new registrations.
            if (
              normalizedPath.localeCompare(root.normalizedPath, 'und', {
                sensitivity: 'accent',
              }) !== 0
            )
              continue
          }
          throw error
        }
      }
      try {
        const project = await client.project.create({
          data: {
            ...root,
            name: basename(root.path) || root.path,
            workspaceId: defaults[0].id,
          },
          select,
        })
        return { kind: 'registered', project: toProject(project) } as const
      } catch (error) {
        // The partial unique index arbitrates simultaneous registrations across workspaces.
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
          throw error
        }
        const existing = await client.project.findFirst({
          where: { normalizedPath: root.normalizedPath, deletedAt: null },
          select,
        })
        if (!existing) throw error
        return { kind: 'duplicate', project: toProject(existing) } as const
      }
    },
  }

  // Concurrent requests for the same active root share a single SQLite write.
  // The unique index still protects requests from independent connections.
  const pending = new Map<string, ReturnType<typeof storage.register>>()
  return {
    list: storage.list,
    async register(root: { path: string; normalizedPath: string }) {
      const key = root.normalizedPath
      const existing = pending.get(key)
      if (existing) return { kind: 'duplicate', project: (await existing).project } as const
      const operation = storage.register(root)
      pending.set(key, operation)
      try {
        return await operation
      } finally {
        pending.delete(key)
      }
    },
  }
}
