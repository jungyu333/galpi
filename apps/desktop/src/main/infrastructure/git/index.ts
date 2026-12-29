import { delimiter, dirname, isAbsolute, relative, sep } from 'node:path'
import { withDriveChecks } from '../../platform/drives'
import { PathError, resolveDirectory } from '../../platform/paths'
import { checkGitMetadata } from './metadata'
import { createGitRunner, GitError } from './runner'

export function createGitExecutor() {
  const runner = createGitRunner()
  return {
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
}
