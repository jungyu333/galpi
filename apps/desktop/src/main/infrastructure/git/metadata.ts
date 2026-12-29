import { readFile, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join, sep } from 'node:path'
import { withDriveChecks } from '../../platform/drives'
import { PathError, pathError, resolveLocalPath } from '../../platform/paths'

async function optionalPath(path: string) {
  try {
    return await resolveLocalPath(path)
  } catch (error) {
    if (error instanceof PathError && error.code === 'MISSING' && !error.dangling) return undefined
    throw error
  }
}

function metadataTarget(base: string, target: string) {
  // Keep UNC prefixes intact even when the host treats backslashes as ordinary characters.
  if (!target || target.includes('\0')) throw new PathError('GIT_FAILED')
  if (isAbsolute(target) || /^[\\/]{2}/.test(target)) return resolveLocalPath(target)
  // Preserve intermediate links before parent segments for component-wise validation.
  return resolveLocalPath(base + (base.endsWith(sep) ? '' : sep) + target)
}

async function readPointer(path: string) {
  const info = await stat(path)
  if (!info.isFile() || info.size > 1024 * 1024) throw new PathError('GIT_FAILED')
  return (await readFile(path, 'utf8')).replace(/[\r\n]+$/, '')
}

function hasWorktreeOverride(config: string) {
  // Only exempt command aliases when the section is unambiguous. A trailing
  // backslash may be a value continuation or ordinary text inside a comment.
  const multiline = /\\\r?\n/.test(config)
  let alias = false
  for (const line of config.split(/\r?\n/)) {
    let entry = line.trimStart()
    while (entry.startsWith('[')) {
      const end = entry.indexOf(']')
      if (end < 0) break
      alias = !multiline && entry.slice(1, end).trim().toLowerCase() === 'alias'
      entry = entry.slice(end + 1).trimStart()
    }
    if (!alias && /^worktree\s*(?:=|$)/i.test(entry)) return true
  }
  return false
}

async function checkConfig(path?: string) {
  if (!path) return
  const config = await readPointer(path)
  // Do not expand even conditional or nested includes during registration.
  // Git accepts mixed-case section names and legacy dotted subsections.
  if (
    config.includes('\0') ||
    /(?:^|\])\s*\[\s*include(?:if)?(?=[\s."\]])/im.test(config) ||
    hasWorktreeOverride(config)
  ) {
    throw new PathError('UNSUPPORTED_PATH')
  }
}

async function checkCommonDirectory(gitDirectory: string) {
  const pointer = await optionalPath(join(gitDirectory, 'commondir'))
  const common = pointer
    ? await metadataTarget(gitDirectory, await readPointer(pointer))
    : gitDirectory
  // These entries can themselves be links, even when the enclosing directory is local.
  const [head, objects, refs] = await Promise.all([
    optionalPath(join(gitDirectory, 'HEAD')),
    optionalPath(join(common, 'objects')),
    optionalPath(join(common, 'refs')),
  ])
  if (!head || !objects || !refs) return false
  if (!(await stat(objects)).isDirectory() || !(await stat(refs)).isDirectory()) return false
  await checkConfig(await optionalPath(join(common, 'config')))
  await checkConfig(await optionalPath(join(gitDirectory, 'config.worktree')))
  const ref = await readPointer(head)
  return /^(?:ref:[ \t]*refs\/[^ \t\r\n]+|[a-fA-F0-9]{40}|[a-fA-F0-9]{64})$/.test(ref)
}

async function inspectCandidates(selected: string) {
  let directory = selected
  while (true) {
    const git = await optionalPath(join(directory, '.git'))
    if (git) {
      let gitDirectory = git
      if (!(await stat(git)).isDirectory()) {
        const pointer = await readPointer(git)
        if (!pointer.startsWith('gitdir: ')) throw new PathError('NOT_WORKTREE')
        gitDirectory = await metadataTarget(directory, pointer.slice('gitdir: '.length))
      }
      if (!(await checkCommonDirectory(gitDirectory))) throw new PathError('NOT_WORKTREE')
      if (await optionalPath(join(directory, 'HEAD'))) await checkCommonDirectory(directory)
      return directory
    }

    // Git also probes each directory itself as a possible bare or administrative root.
    if (await optionalPath(join(directory, 'HEAD'))) {
      if (await checkCommonDirectory(directory)) throw new PathError('NOT_WORKTREE')
    }
    const parent = dirname(directory)
    if (parent === directory) throw new PathError('NOT_WORKTREE')
    directory = parent
  }
}

export async function checkGitMetadata(selected: string): Promise<string> {
  try {
    return await withDriveChecks(() => inspectCandidates(selected))
  } catch (error) {
    pathError(error)
  }
}
