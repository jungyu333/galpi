import { delimiter, dirname, isAbsolute, relative, sep } from 'node:path'
import { withDriveChecks } from '../../platform/drives'
import { PathError, resolveDirectory } from '../../platform/paths'
import { checkGitMetadata, optionalPath, readStatusMetadata } from './metadata'
import { createGitRunner, GitError } from './runner'
import { parseCommit, parseStatus } from './status'
import type { GitStatus } from '../../../shared/status'

export function createGitExecutor() {
  const runner = createGitRunner()
  const executor = {
    async checkVersion() {
      try {
        return /^git version \d+\.\d+/.test(await runner.run(['--version']))
      } catch {
        return false
      }
    },
    close: runner.close,
    inspect(path: string) {
      return withDriveChecks(async () => {
        try {
          const selected = await resolveDirectory(path)
          const candidate = await checkGitMetadata(selected)
          const ceiling = dirname(candidate)
          if (ceiling.includes(delimiter)) throw new PathError('UNSUPPORTED_PATH')
          const output = await runner.run(
            ['-C', selected, 'rev-parse', '--is-inside-work-tree', '--show-toplevel'],
            ceiling,
          )
          const header = /^(true|false)(\r?\n)/.exec(output)
          if (!header || !output.endsWith(header[2])) throw new GitError('GIT_FAILED')
          if (header[1] === 'false') throw new GitError('NOT_WORKTREE')
          // Strip only the record terminator, preserving whitespace in the path.
          const root = await resolveDirectory(output.slice(header[0].length, -header[2].length))
          if (root !== candidate) throw new GitError('NOT_WORKTREE')
          const child = relative(root, selected)
          if (isAbsolute(child) || child === '..' || child.startsWith('..' + sep)) {
            throw new GitError('GIT_FAILED')
          }
          return {
            kind: 'root',
            path: root,
            normalizedPath: root,
            needsConfirmation: child !== '',
          } as const
        } catch (error) {
          const code =
            error instanceof PathError || error instanceof GitError ? error.code : 'GIT_FAILED'
          return { kind: 'error', code } as const
        }
      })
    },
  }

  async function readStatus(path: string): Promise<GitStatus> {
    return withDriveChecks(async () => {
      const worktree = await executor.inspect(path)
      if (worktree.kind === 'error') {
        if (worktree.code === 'TIMEOUT' || worktree.code === 'GIT_UNAVAILABLE') {
          throw new GitError(worktree.code)
        }
        throw new PathError(worktree.code)
      }
      if (worktree.path !== path || worktree.needsConfirmation) throw new PathError('NOT_WORKTREE')
      const { operation, head } = await readStatusMetadata(path)
      const run = (...args: string[]) =>
        runner.run(
          ['--no-lazy-fetch', '-C', path, '-c', 'core.fsmonitor=false', ...args],
          dirname(path),
        )
      // A clean or process filter can execute arbitrary commands during status.
      const keys = await run('config', '--no-includes', '--name-only', '--list', '-z')
      for (const key of new Set(keys.split('\0'))) {
        if (/^filter\..*\.(clean|process)$/i.test(key)) throw new GitError('GIT_FAILED')
        if (key === 'core.excludesfile' || key === 'core.attributesfile') {
          const paths = await run('config', '--no-includes', '--type=path', '--get-all', '-z', key)
          for (const target of paths.split('\0').slice(0, -1)) {
            // Preserve links before parent segments and reject UNC before adding the root.
            const absolute = isAbsolute(target) || /^[\\/]{2}/.test(target)
            await optionalPath(absolute ? target : path + sep + target)
          }
        }
      }
      // Do not enter a submodule with its own configuration and metadata paths.
      const modes = await run('ls-files', '--format=%(objectmode)', '-z')
      if (modes.includes('160000\0')) throw new PathError('UNSUPPORTED_PATH')
      const output = await run(
        'status',
        '--porcelain=v2',
        '-z',
        '--branch',
        '--ahead-behind',
        '--untracked-files=all',
        '--renames',
        '--ignore-submodules=all',
        '--no-show-stash',
      )
      const { oid, ...status } = parseStatus(output, head)
      const lastCommit = oid
        ? parseCommit(
            await run(
              'log',
              '-1',
              '--encoding=UTF-8',
              '--no-use-mailmap',
              '--no-show-signature',
              '--no-notes',
              '--no-decorate',
              '--format=%ct%x00%s',
              '-z',
              oid,
              '--',
            ),
          )
        : null
      return { ...status, operation, lastCommit }
    })
  }

  return { ...executor, readStatus }
}
