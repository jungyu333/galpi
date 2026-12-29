import { spawn, type SpawnOptions } from 'node:child_process'
import { constants } from 'node:fs'
import { access, readdir, readlink, stat } from 'node:fs/promises'
import { homedir, platform } from 'node:os'
import { posix, win32 } from 'node:path'
import type { LaunchTool, ToolId } from '../../shared/launcher'
import { withDriveChecks } from './drives'
import { resolveLocalPath } from './paths'

const macOpen = '/usr/bin/open'
const startupGraceMs = 500
const relayTimeoutMs = 8000

// ShellExecute opens a separate, interactive console. The bootstrap itself
// has no console or inherited stdio. Transfer the directory as data.
const startPowerShellConsole = `
$ErrorActionPreference = 'Stop'
try {
  $startInfo = [System.Diagnostics.ProcessStartInfo]::new()
  $startInfo.FileName = [System.IO.Path]::Combine($PSHOME, 'powershell.exe')
  $startInfo.Arguments = '-NoLogo -NoProfile'
  $startInfo.WorkingDirectory = $env:GALPI_LAUNCH_WORKTREE
  $env:GALPI_LAUNCH_WORKTREE = $null
  $startInfo.UseShellExecute = $true
  $startInfo.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Normal
  $process = [System.Diagnostics.Process]::Start($startInfo)
  if ($null -eq $process) { exit 1 }
  try {
    if ($process.WaitForExit(500)) { exit 1 }
  } finally {
    $process.Dispose()
  }
  exit 0
} catch { exit 1 }
`

export class ToolLaunchError extends Error {
  constructor(readonly code: 'unavailable' | 'failed') {
    super(code)
  }
}

function windowsRoots(...values: (string | undefined)[]) {
  return [
    ...new Set(values.filter((value): value is string => !!value && /^[a-z]:[\\/]/i.test(value))),
  ]
}

function programFiles() {
  return windowsRoots(
    process.env.ProgramW6432,
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)'],
  )
}

function tool(id: ToolId, executable: string, args: string[] = []): LaunchTool {
  const kind = id === 'pycharm' || id === 'vscode' ? 'editor' : 'terminal'
  return { id, kind, executable, args }
}

async function resolvesInPlace(file: string) {
  const resolved = await resolveLocalPath(file)
  return platform() === 'win32'
    ? win32.normalize(resolved).toLowerCase() === win32.normalize(file).toLowerCase()
    : posix.normalize(resolved) === posix.normalize(file)
}

async function isExecutable(file: string) {
  if (!(await resolvesInPlace(file)) || !(await stat(file)).isFile()) return false
  await access(file, constants.X_OK)
  return true
}

async function isWindowsTerminalAlias(alias: string) {
  // Windows surfaces the App Execution Alias as a link. Require the official package
  // target under WindowsApps before probing it or invoking the alias.
  if (!(await resolvesInPlace(win32.dirname(alias)))) return false
  const target = await readlink(alias)
  const packageDir = win32.dirname(target)
  const name = win32.basename(packageDir)
  const isTerminalPackage =
    /^Microsoft\.WindowsTerminal(?:Preview)?_\d+\.\d+\.\d+\.\d+_(?:x64|x86|arm64|neutral)__8wekyb3d8bbwe$/i.test(
      name,
    )
  return (
    isTerminalPackage &&
    win32.basename(target).toLowerCase() === 'wt.exe' &&
    programFiles().some(
      (base) =>
        win32.dirname(packageDir).toLowerCase() === win32.join(base, 'WindowsApps').toLowerCase(),
    ) &&
    (await isExecutable(target))
  )
}

async function canLaunch(candidate: LaunchTool) {
  try {
    if (candidate.id === 'windows-terminal')
      return await isWindowsTerminalAlias(candidate.executable)
    return await isExecutable(candidate.executable)
  } catch {
    return false
  }
}

async function pycharmPaths(directory: string) {
  try {
    if (!(await resolvesInPlace(directory))) return []
    const entries = await readdir(directory, { withFileTypes: true })
    return entries
      .filter((entry) => entry.isDirectory() && /^PyCharm(?:[ ._-]|$)/i.test(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
      .map((name) => win32.join(directory, name, 'bin', 'pycharm64.exe'))
  } catch {
    return []
  }
}

async function windowsCandidates(): Promise<LaunchTool[][]> {
  const userRoots = windowsRoots(process.env.LOCALAPPDATA)
  const installRoots = [
    ...programFiles().map((directory) => win32.join(directory, 'JetBrains')),
    ...userRoots.map((directory) => win32.join(directory, 'Programs')),
  ]
  const editors = (await Promise.all(installRoots.map(pycharmPaths))).flat()
  return [
    editors.map((path) => tool('pycharm', path)),
    [...userRoots.map((directory) => win32.join(directory, 'Programs')), ...programFiles()].map(
      (directory) => tool('vscode', win32.join(directory, 'Microsoft VS Code', 'Code.exe')),
    ),
    userRoots.map((directory) =>
      // Windows Terminal resolves "." relative to the invocation cwd. The
      // directory never enters its command parser, which interprets semicolons.
      tool('windows-terminal', win32.join(directory, 'Microsoft', 'WindowsApps', 'wt.exe'), [
        '-w',
        'new',
        'new-tab',
        '-d',
        '.',
      ]),
    ),
    windowsRoots(process.env.SystemRoot).map((directory) =>
      tool(
        'powershell',
        win32.join(directory, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        ['-NoLogo', '-NoProfile'],
      ),
    ),
  ]
}

function macCandidates(): LaunchTool[][] {
  const home = homedir()
  const applications = ['/Applications']
  if (home.startsWith('/') && !home.startsWith('//') && home !== '/')
    applications.push(posix.join(home, 'Applications'))

  return [
    applications.flatMap((directory) =>
      ['PyCharm.app', 'PyCharm CE.app'].map((bundle) =>
        tool('pycharm', posix.join(directory, bundle, 'Contents', 'MacOS', 'pycharm')),
      ),
    ),
    applications.map((directory) =>
      tool(
        'vscode',
        posix.join(directory, 'Visual Studio Code.app', 'Contents', 'MacOS', 'Electron'),
      ),
    ),
    [
      tool('terminal', '/System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal'),
      tool('terminal', '/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal'),
    ],
  ]
}

export async function discoverTools(): Promise<LaunchTool[]> {
  return withDriveChecks(async () => {
    const host = platform()
    const groups =
      host === 'win32' ? await windowsCandidates() : host === 'darwin' ? macCandidates() : []
    const matches = await Promise.all(
      groups.map(async (candidates) => {
        for (const candidate of candidates) {
          if (await canLaunch(candidate)) return candidate
        }
        return undefined
      }),
    )
    return matches.filter((candidate) => candidate !== undefined)
  })
}

function startProcess(
  executable: string,
  args: string[],
  cwd: string,
  waitForExit: boolean,
  startupEnv?: NodeJS.ProcessEnv,
) {
  return new Promise<void>((resolve, reject) => {
    const options: SpawnOptions = {
      cwd,
      shell: false,
      stdio: 'ignore',
      detached: !waitForExit,
      windowsHide: startupEnv !== undefined,
      env: startupEnv,
    }
    const child = spawn(executable, args, options)
    let accepted = false
    const timer = setTimeout(
      () => {
        if (!waitForExit && accepted) {
          child.unref()
          resolve()
        } else {
          if (waitForExit) child.kill()
          reject(new ToolLaunchError('failed'))
        }
      },
      waitForExit ? relayTimeoutMs : startupGraceMs,
    )

    child.once('spawn', () => {
      accepted = true
    })
    child.once('error', () => {
      clearTimeout(timer)
      reject(new ToolLaunchError('failed'))
    })
    child.once('exit', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new ToolLaunchError('failed'))
    })
  })
}

export async function openTool(candidate: LaunchTool, root: string): Promise<void> {
  const host = platform()
  await withDriveChecks(async () => {
    if (!(await canLaunch(candidate))) throw new ToolLaunchError('unavailable')
    const path = host === 'win32' ? win32 : posix
    if (!path.isAbsolute(root) || root.includes('\0')) throw new ToolLaunchError('failed')
    const fromBundle =
      host === 'darwin' && (candidate.id === 'vscode' || candidate.id === 'terminal')
    try {
      if (fromBundle) {
        if (!(await isExecutable(macOpen))) throw new ToolLaunchError('unavailable')
        const bundle = posix.dirname(posix.dirname(posix.dirname(candidate.executable)))
        await startProcess(macOpen, ['-a', bundle, root], '/', true)
      } else if (candidate.id === 'windows-terminal') {
        await startProcess(candidate.executable, candidate.args, root, true)
      } else if (candidate.id === 'powershell') {
        await startProcess(
          candidate.executable,
          [...candidate.args, '-NonInteractive', '-Command', startPowerShellConsole],
          path.dirname(candidate.executable),
          true,
          { ...process.env, GALPI_LAUNCH_WORKTREE: root },
        )
      } else {
        await startProcess(
          candidate.executable,
          [...candidate.args, root],
          path.dirname(candidate.executable),
          false,
        )
      }
    } catch (error) {
      if (error instanceof ToolLaunchError) throw error
      throw new ToolLaunchError('failed')
    }
  })
}
