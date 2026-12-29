import { type ChildProcess, spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { access, readdir, readlink, stat } from 'node:fs/promises'
import { homedir, platform } from 'node:os'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { discoverTools, openTool } from './launcher'
import { resolveLocalPath } from './paths'

vi.mock('node:child_process', () => ({ spawn: vi.fn() }))
vi.mock('node:fs/promises', () => ({
  access: vi.fn(),
  readdir: vi.fn(),
  readlink: vi.fn(),
  stat: vi.fn(),
}))
vi.mock('node:os', () => ({ homedir: vi.fn(), platform: vi.fn() }))
vi.mock('./paths', () => ({ resolveLocalPath: vi.fn() }))

const command = vi.mocked(spawn)
const wt = 'C:\\Users\\Dev\\AppData\\Local\\Microsoft\\WindowsApps\\wt.exe'
const wtPackage =
  'C:\\Program Files\\WindowsApps\\Microsoft.WindowsTerminal_1.24.1.0_x64__8wekyb3d8bbwe\\wt.exe'
const powerShell = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
const code = 'C:\\Users\\Dev\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe'
const pycharm = 'C:\\Program Files\\JetBrains\\PyCharm 2026.3\\bin\\pycharm64.exe'
const macTerminal = '/System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal'
const macPycharm = '/Applications/PyCharm.app/Contents/MacOS/pycharm'
const macCode = '/Applications/Visual Studio Code.app/Contents/MacOS/Electron'

const found = new Set<string>()

function simulateProcess(run: (child: EventEmitter) => void) {
  command.mockImplementationOnce(() => {
    const child = Object.assign(new EventEmitter(), { unref: vi.fn() })
    setImmediate(() => {
      child.emit('spawn')
      run(child)
    })
    return child as unknown as ChildProcess
  })
}

beforeEach(() => {
  vi.mocked(platform).mockReturnValue('win32')
  vi.mocked(homedir).mockReturnValue('C:\\Users\\Dev')
  vi.stubEnv('LOCALAPPDATA', 'C:\\Users\\Dev\\AppData\\Local')
  vi.stubEnv('ProgramFiles', 'C:\\Program Files')
  vi.stubEnv('ProgramW6432', undefined)
  vi.stubEnv('ProgramFiles(x86)', undefined)
  vi.stubEnv('SystemRoot', 'C:\\Windows')
  vi.stubEnv('PATH', 'C:\\Arbitrary\\Project')
  vi.mocked(resolveLocalPath).mockImplementation(async (path) => path)
  vi.mocked(readlink).mockImplementation(async (path) => {
    if (path !== wt || !found.has(wt)) throw new Error('missing')
    return wtPackage
  })
  // withFileTypes mode
  vi.mocked(readdir).mockResolvedValue([
    { name: 'PyCharm 2026.3', isDirectory: () => true },
    { name: 'Unrelated', isDirectory: () => true },
  ] as never)
  vi.mocked(stat).mockImplementation(async (path) => {
    if (!found.has(String(path))) throw new Error('missing')
    return { isFile: () => true } as never
  })
  vi.mocked(access).mockResolvedValue(undefined)
})

afterEach(() => {
  found.clear()
  vi.unstubAllEnvs()
  vi.resetAllMocks()
})

test('discovers known local Windows installations and the Windows Terminal alias', async () => {
  for (const file of [code, pycharm, wt, wtPackage, powerShell, 'C:\\Arbitrary\\Project\\Code.exe'])
    found.add(file)
  expect(await discoverTools()).toEqual([
    expect.objectContaining({ id: 'pycharm', kind: 'editor', executable: pycharm }),
    expect.objectContaining({ id: 'vscode', kind: 'editor', executable: code }),
    expect.objectContaining({ id: 'windows-terminal', kind: 'terminal', executable: wt }),
    expect.objectContaining({ id: 'powershell', kind: 'terminal', executable: powerShell }),
  ])
  expect(resolveLocalPath).not.toHaveBeenCalledWith('C:\\Arbitrary\\Project\\Code.exe')
  expect(command).not.toHaveBeenCalled()
})

test('skips relative and network discovery roots', async () => {
  vi.stubEnv('LOCALAPPDATA', 'C:relative')
  vi.stubEnv('ProgramFiles', '\\\\server\\share')
  vi.stubEnv('SystemRoot', '\\\\server\\Windows')
  expect(await discoverTools()).toEqual([])
  expect(resolveLocalPath).not.toHaveBeenCalled()
})

test('passes the worktree as one argument to the editor with an installation cwd', async () => {
  found.add(code)
  const [tool] = await discoverTools()
  const root = "C:\\git\\작업 트리 ; & %profile% ' [brackets]"
  simulateProcess((child) => child.emit('exit', 0, null))
  await openTool(tool, root)

  expect(command).toHaveBeenCalledWith(
    code,
    [root],
    expect.objectContaining({
      shell: false,
      cwd: 'C:\\Users\\Dev\\AppData\\Local\\Programs\\Microsoft VS Code',
    }),
  )
})

test('sets Windows Terminal cwd without passing the directory through its command parser', async () => {
  found.add(wt)
  found.add(wtPackage)
  const [tool] = await discoverTools()
  const root = 'C:\\git\\한글 ; %HOME% &'
  simulateProcess((child) => child.emit('exit', 0, null))
  await openTool(tool, root)
  expect(command).toHaveBeenCalledWith(
    wt,
    ['-w', 'new', 'new-tab', '-d', '.'],
    expect.objectContaining({ shell: false, cwd: root }),
  )
})

test('checks late Windows Terminal relay failures before reporting success', async () => {
  found.add(wt)
  found.add(wtPackage)
  const [tool] = await discoverTools()
  simulateProcess((child) => setTimeout(() => child.emit('exit', 1, null), 600))
  await expect(openTool(tool, 'C:\\git\\project')).rejects.toThrow('failed')
})

test('uses a hidden bootstrap to start and check an interactive PowerShell console', async () => {
  found.add(powerShell)
  const [tool] = await discoverTools()
  const root = "C:\\git\\한글 ; %HOME% & ' [brackets]"
  simulateProcess((child) => child.emit('exit', 0, null))
  await openTool(tool, root)
  const [executable, args, options] = command.mock.calls[0]
  expect(executable).toBe(powerShell)
  expect(args?.slice(0, 4)).toEqual(['-NoLogo', '-NoProfile', '-NonInteractive', '-Command'])
  expect(args?.[4]).toContain('UseShellExecute = $true')
  expect(args?.[4]).toContain('WaitForExit(500)')
  expect(args?.[4]).not.toContain(root)
  expect(options).toMatchObject({
    shell: false,
    detached: false,
    windowsHide: true,
    cwd: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0',
    env: { GALPI_LAUNCH_WORKTREE: root },
  })
  simulateProcess((child) => child.emit('exit', 1, null))
  await expect(openTool(tool, root)).rejects.toThrow('failed')
})

test('rechecks the installed executable and rejects actual startup failures', async () => {
  found.add(code)
  const [tool] = await discoverTools()
  found.delete(code)
  await expect(openTool(tool, 'C:\\git\\project')).rejects.toThrow('unavailable')
  expect(command).not.toHaveBeenCalled()

  found.add(code)
  simulateProcess((child) => child.emit('exit', 1, null))
  await expect(openTool(tool, 'C:\\git\\project')).rejects.toThrow('failed')
  simulateProcess((child) => child.emit('error', new Error('access denied')))
  await expect(openTool(tool, 'C:\\git\\project')).rejects.toThrow('failed')
})

test('passes a macOS directory as a separate argument to approved tools', async () => {
  vi.mocked(platform).mockReturnValue('darwin')
  vi.mocked(homedir).mockReturnValue('/Users/dev')
  for (const file of [macPycharm, macCode, macTerminal, '/usr/bin/open']) found.add(file)
  const matches = await discoverTools()
  expect(matches.map((tool) => tool.id)).toEqual(['pycharm', 'vscode', 'terminal'])
  const root = "/Users/dev/한글 ' $(literal); & \n project"
  for (const tool of matches) {
    simulateProcess((child) => child.emit('exit', 0, null))
    await openTool(tool, root)
  }

  expect(command).toHaveBeenNthCalledWith(
    1,
    macPycharm,
    [root],
    expect.objectContaining({ shell: false }),
  )
  for (const [call, bundle] of [
    [2, '/Applications/Visual Studio Code.app'],
    [3, '/System/Applications/Utilities/Terminal.app'],
  ] as const) {
    expect(command).toHaveBeenNthCalledWith(
      call,
      '/usr/bin/open',
      ['-a', bundle, root],
      expect.objectContaining({ shell: false }),
    )
  }
})

test('rejects a path that leaves the approved installation', async () => {
  found.add(code)
  vi.mocked(resolveLocalPath).mockResolvedValue('C:\\git\\Project\\Code.exe')
  expect(await discoverTools()).toEqual([])
  expect(command).not.toHaveBeenCalled()
})

test('does not treat a redirected Windows Terminal alias as an installed tool', async () => {
  found.add(wt)
  vi.mocked(readlink).mockResolvedValue('C:\\git\\Project\\wt.exe')
  expect(await discoverTools()).toEqual([])
  expect(stat).not.toHaveBeenCalledWith('C:\\git\\Project\\wt.exe')
})
