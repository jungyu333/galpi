import { execFile } from 'node:child_process'

export class GitError extends Error {
  constructor(
    readonly code: 'NOT_WORKTREE' | 'DENIED' | 'GIT_UNAVAILABLE' | 'TIMEOUT' | 'GIT_FAILED',
  ) {
    super(code)
  }
}

export function createGitRunner() {
  const controller = new AbortController()
  const waiting: (() => void)[] = []
  let active = 0
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)))

  async function run(args: string[], ceiling?: string) {
    if (controller.signal.aborted) throw new GitError('GIT_FAILED')
    if (active === 4) {
      await new Promise<void>((resolve) => waiting.push(resolve))
    } else {
      active++
    }
    try {
      if (controller.signal.aborted) throw new GitError('GIT_FAILED')
      return await new Promise<string>((resolve, reject) => {
        execFile(
          'git',
          ['--no-optional-locks', ...args],
          {
            shell: false,
            windowsHide: true,
            // Bound memory across concurrent reads while allowing large status and index output.
            maxBuffer: 8 * 1024 * 1024,
            timeout: 5000,
            killSignal: 'SIGKILL',
            signal: controller.signal,
            env: {
              ...env,
              LC_ALL: 'C',
              GIT_TERMINAL_PROMPT: '0',
              // Registration and status reads share bounded discovery and config isolation.
              ...(ceiling && {
                GIT_CEILING_DIRECTORIES: ceiling,
                GIT_CONFIG_NOSYSTEM: '1',
                // Git recognizes this sentinel on both platforms, including Git for Windows.
                GIT_CONFIG_GLOBAL: '/dev/null',
              }),
            },
          },
          (error, stdout, stderr) => {
            if (!error) return resolve(stdout)
            if (controller.signal.aborted) return reject(new GitError('GIT_FAILED'))
            if (error.code === 'ENOENT') return reject(new GitError('GIT_UNAVAILABLE'))
            if (error.killed) return reject(new GitError('TIMEOUT'))
            if (/permission denied|access is denied/i.test(stderr))
              return reject(new GitError('DENIED'))
            if (/not a git repository|must be run in a work tree/i.test(stderr)) {
              return reject(new GitError('NOT_WORKTREE'))
            }
            reject(new GitError('GIT_FAILED'))
          },
        )
      })
    } finally {
      // Transfer the available slot directly to the oldest waiting request.
      const next = waiting.shift()
      if (next) next()
      else active--
    }
  }

  return { run, close: () => controller.abort() }
}
