import { checkDrive, withDriveChecks } from './drives'
import { constants } from 'node:fs'
import { access, lstat, readlink, realpath, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join, parse, sep } from 'node:path'

export class PathError extends Error {
  constructor(
    readonly code:
      'WSL' | 'UNSUPPORTED_PATH' | 'MISSING' | 'DENIED' | 'NOT_WORKTREE' | 'GIT_FAILED',
    readonly dangling = false,
  ) {
    super(code)
  }
}

function checkLocalPath(path: string, allowRelative = false) {
  if (/^[\\/]{2}(?:\?[\\/]UNC[\\/])?wsl(?:\.localhost|\$)(?:[\\/]|$)/i.test(path)) {
    throw new PathError('WSL')
  }
  // Extended local drive paths are distinct from UNC and device namespaces.
  if (/^[\\/]{2}/.test(path) && !/^[\\/]{2}\?[\\/][a-z]:[\\/]/i.test(path)) {
    throw new PathError('UNSUPPORTED_PATH')
  }
  if (path.includes('\0') || (!allowRelative && !isAbsolute(path)))
    throw new PathError('GIT_FAILED')
  if (sep === '\\' && /^[a-z]:(?![\\/])/i.test(path)) throw new PathError('GIT_FAILED')
}

function components(path: string) {
  const root = parse(path).root
  const parts = path.slice(root.length).split(sep === '\\' ? /[\\/]+/ : /\/+/)
  return { root, parts: parts.filter(Boolean) }
}

export function pathError(error: unknown): never {
  if (error instanceof PathError) throw error
  if (error instanceof Error && error.message === 'UNSUPPORTED_PATH')
    throw new PathError('UNSUPPORTED_PATH')
  const code = (error as NodeJS.ErrnoException).code
  if (code === 'ENOENT' || code === 'ENOTDIR') throw new PathError('MISSING')
  if (code === 'EACCES' || code === 'EPERM') throw new PathError('DENIED')
  throw new PathError('GIT_FAILED')
}

export function resolveLocalPath(path: string) {
  return withDriveChecks(() => resolveComponents(path))
}

async function resolveComponents(path: string): Promise<string> {
  checkLocalPath(path)
  let finalLink = false
  try {
    await checkDrive(path)
    const { root, parts } = components(path)
    let current = root
    let links = 0
    // Inspect each link before a filesystem operation can follow it across a network boundary.
    while (parts.length) {
      const part = parts.shift()!
      if (part === '.') continue
      if (part === '..') {
        current = dirname(current)
        continue
      }
      const candidate = join(current, part)
      checkLocalPath(candidate)
      await checkDrive(candidate)
      const info = await lstat(candidate)
      if (!info.isSymbolicLink()) {
        if (parts.length && !info.isDirectory()) throw new PathError('MISSING', finalLink)
        current = candidate
        continue
      }
      if (++links > 40) throw new PathError('GIT_FAILED')
      if (!parts.length) finalLink = true
      const target = await readlink(candidate)
      checkLocalPath(target, true)
      const link = components(target)
      if (link.root) {
        current = sep === '\\' && link.root.length === 1 ? parse(current).root : link.root
        await checkDrive(current)
      }
      parts.unshift(...link.parts)
    }
    const resolved = await realpath(current)
    checkLocalPath(resolved)
    await checkDrive(resolved)
    return resolved
  } catch (error) {
    if (finalLink && ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? ''))
      throw new PathError('MISSING', true)
    return pathError(error)
  }
}

export async function resolveDirectory(path: string) {
  const resolved = await resolveLocalPath(path)
  try {
    if (!(await stat(resolved)).isDirectory()) throw new PathError('NOT_WORKTREE')
    await access(resolved, constants.R_OK | constants.X_OK)
    return resolved
  } catch (error) {
    return pathError(error)
  }
}
