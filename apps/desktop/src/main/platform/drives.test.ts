import { execFile } from 'node:child_process'
import { platform } from 'node:os'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { checkDrive, withDriveChecks } from './drives'

vi.mock('node:child_process', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:child_process')>()
  return { ...original, execFile: vi.fn(original.execFile) }
})
vi.mock('node:os', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:os')>()
  return { ...original, platform: vi.fn(original.platform) }
})

const invoke = vi.mocked(execFile)
const host = platform()

beforeEach(() => {
  vi.mocked(platform).mockReturnValue('win32')
  vi.stubEnv('SystemRoot', 'C:\\Windows')
  invoke.mockImplementation((_file, _args, _options, callback) => {
    callback?.(null, 'Fixed\r\n', '')
    return {} as ReturnType<typeof execFile>
  })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetAllMocks()
})

test('uses one fixed command per drive within a request, including nested and concurrent checks', async () => {
  await withDriveChecks(async () => {
    await Promise.all([
      checkDrive('C:\\folder'),
      withDriveChecks(() => checkDrive('\\\\?\\c:\\other')),
      checkDrive('D:/folder'),
    ])
    await checkDrive('c:\\third')
  })
  expect(invoke).toHaveBeenCalledTimes(2)
  const [file, args, options] = invoke.mock.calls[0]
  expect(file).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
  expect(args).toEqual(['-NoProfile', '-NonInteractive', '-Command', expect.any(String)])
  expect(invoke.mock.calls[1][1]).toEqual(args)
  expect(options).toMatchObject({ shell: false, timeout: 5000, windowsHide: true })
  expect(options?.env?.GALPI_DRIVE).toBe('C:\\')
  expect(invoke.mock.calls[1][2]?.env?.GALPI_DRIVE).toBe('D:\\')
  await Promise.all([
    withDriveChecks(() => checkDrive('C:\\')),
    withDriveChecks(() => checkDrive('C:\\')),
  ])
  expect(invoke).toHaveBeenCalledTimes(4)
})

test.each(['Fixed', 'Removable', 'Ram'])('allows %s drives', async (type) => {
  invoke.mockImplementationOnce((_file, _args, _options, callback) => {
    callback?.(null, type, '')
    return {} as ReturnType<typeof execFile>
  })
  await expect(checkDrive('D:\\project')).resolves.toBeUndefined()
})

test.each(['Network', 'Unknown', 'NoRootDirectory', 'CDRom', '', 'Fixed\nNetwork'])(
  'blocks unsupported or ambiguous drive type %s',
  async (type) => {
    invoke.mockImplementationOnce((_file, _args, _options, callback) => {
      callback?.(null, type, '')
      return {} as ReturnType<typeof execFile>
    })
    await expect(checkDrive('Z:\\project')).rejects.toThrow('UNSUPPORTED_PATH')
  },
)

test('fails closed when the drive check times out or cannot run', async () => {
  invoke.mockImplementationOnce((_file, _args, _options, callback) => {
    callback?.(Object.assign(new Error('timeout'), { killed: true }), '', '')
    return {} as ReturnType<typeof execFile>
  })
  await expect(checkDrive('C:\\')).rejects.toThrow('UNSUPPORTED_PATH')
  invoke.mockImplementationOnce(() => {
    throw new Error('unavailable')
  })
  await expect(checkDrive('C:\\')).rejects.toThrow('UNSUPPORTED_PATH')
})

test('rejects paths without a local drive and missing system roots before launching', async () => {
  for (const path of ['\\\\server\\share', 'C:relative', '\\\\?\\UNC\\server\\share']) {
    await expect(checkDrive(path)).rejects.toThrow('UNSUPPORTED_PATH')
  }
  vi.stubEnv('SystemRoot', undefined)
  await expect(checkDrive('C:\\folder')).rejects.toThrow('UNSUPPORTED_PATH')
  expect(invoke).not.toHaveBeenCalled()
})

test('does not launch a process on unsupported platforms', async () => {
  vi.mocked(platform).mockReturnValue('linux')
  await checkDrive('/tmp/project')
  expect(invoke).not.toHaveBeenCalled()
})

test.runIf(host === 'win32')(
  'checks the Windows system drive using the installed PowerShell',
  async () => {
    vi.unstubAllEnvs()
    invoke.mockReset()
    await expect(checkDrive(process.env.SystemRoot!)).resolves.toBeUndefined()
    expect(invoke).toHaveBeenCalledOnce()
  },
  10000,
)

test('rejects remote and automounted macOS paths before access, including case and Unicode aliases', async () => {
  vi.mocked(platform).mockReturnValue('darwin')
  invoke.mockImplementationOnce((_file, _args, _opts, callback) => {
    callback?.(
      null,
      'disk on / (apfs, local)\n//host/team on /Volumes/Team Space (smbfs, nodev)\nmap on /Network (autofs, automounted)\nserver:/export on /Volumes/Café (nfs)\n',
      '',
    )
    return {} as ReturnType<typeof execFile>
  })
  await withDriveChecks(async () => {
    for (const path of [
      '/volumes/TEAM space/repo',
      '/Network/share',
      '/Volumes/Cafe\u0301/sub',
      '/System/Volumes/Data/Volumes/Team Space',
    ]) {
      await expect(checkDrive(path)).rejects.toThrow('UNSUPPORTED_PATH')
    }
    await checkDrive('/Volumes/Team Space Local')
  })
  expect(invoke).toHaveBeenCalledOnce()
})

test('rejects an unreadable macOS mount list', async () => {
  vi.mocked(platform).mockReturnValue('darwin')
  await expect(checkDrive('/Volumes/data')).rejects.toThrow('UNSUPPORTED_PATH')
})
