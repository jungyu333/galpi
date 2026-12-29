import { AsyncLocalStorage } from 'node:async_hooks'
import { execFile } from 'node:child_process'
import { platform } from 'node:os'
import { win32 } from 'node:path'

type DriveChecks = { windows: Map<string, Promise<void>>; mounts?: Promise<string[]> }
const checks = new AsyncLocalStorage<DriveChecks>()
const command = '([System.IO.DriveInfo]::new($env:GALPI_DRIVE)).DriveType.ToString()'

export function withDriveChecks<T>(run: () => Promise<T>): Promise<T> {
  return checks.getStore() ? run() : checks.run({ windows: new Map() }, run)
}

async function inspectDrive(drive: string): Promise<void> {
  const systemRoot = process.env.SystemRoot
  if (!systemRoot || !/^[a-z]:[\\/]/i.test(systemRoot)) throw new Error('UNSUPPORTED_PATH')
  const executable = win32.join(
    systemRoot,
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  )
  try {
    const type = await new Promise<string>((resolve, reject) => {
      execFile(
        executable,
        ['-NoProfile', '-NonInteractive', '-Command', command],
        {
          shell: false,
          windowsHide: true,
          timeout: 5000,
          killSignal: 'SIGKILL',
          maxBuffer: 1024,
          env: { ...process.env, GALPI_DRIVE: drive },
        },
        (error, stdout, stderr) => {
          if (error || stderr) return reject(new Error('UNSUPPORTED_PATH'))
          resolve(stdout.trim())
        },
      )
    })
    if (!['Fixed', 'Removable', 'Ram'].includes(type)) throw new Error('UNSUPPORTED_PATH')
  } catch {
    throw new Error('UNSUPPORTED_PATH')
  }
}

function volumePath(path: string) {
  return path
    .normalize('NFD')
    .toUpperCase()
    .toLowerCase()
    .replace(/^\/system\/volumes\/data(?=\/)/, '')
}

async function remoteMounts() {
  // Read the mount table without probing any of the listed volumes.
  const output = await new Promise<string>((resolve, reject) => {
    execFile(
      '/sbin/mount',
      [],
      { shell: false, timeout: 5000, env: { ...process.env, LC_ALL: 'C' } },
      (error, stdout, stderr) => {
        if (error || stderr) reject(new Error('UNSUPPORTED_PATH'))
        else resolve(stdout)
      },
    )
  })
  const remote: string[] = []
  let localRoot = false
  for (const line of output.trimEnd().split('\n')) {
    const match = /^.*? on (\/.*) \(([^()]*)\)$/.exec(line)
    if (!match || match[1].includes(' on /') || line.includes('\uFFFD'))
      throw new Error('UNSUPPORTED_PATH')
    const [, mount, flags] = match
    const local = flags.split(/,\s*/).includes('local') && !flags.startsWith('autofs')
    if (mount === '/' && local) localRoot = true
    if (!local) remote.push(volumePath(mount))
  }
  if (!localRoot) throw new Error('UNSUPPORTED_PATH')
  return remote
}

export async function checkDrive(path: string): Promise<void> {
  if (platform() === 'darwin') {
    const scope = checks.getStore()
    const remote = await (scope ? (scope.mounts ??= remoteMounts()) : remoteMounts())
    const candidate = volumePath(path)
    if (remote.some((mount) => candidate === mount || candidate.startsWith(mount + '/')))
      throw new Error('UNSUPPORTED_PATH')
    return
  }
  if (platform() !== 'win32') return
  const letter = /^(?:[\\/]{2}\?[\\/])?([a-z]):[\\/]/i.exec(path)?.[1]
  if (!letter) throw new Error('UNSUPPORTED_PATH')
  const drive = letter.toUpperCase() + ':\\'
  const cache = checks.getStore()?.windows
  const existing = cache?.get(drive)
  if (existing) return existing
  const pending = inspectDrive(drive)
  cache?.set(drive, pending)
  return pending
}
