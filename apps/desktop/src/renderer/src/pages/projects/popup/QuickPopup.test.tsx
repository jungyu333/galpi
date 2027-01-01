// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, test, vi } from 'vitest'
import type { LaunchResult, LaunchSettings } from '../../../../../shared/launcher'
import type { Note } from '../../../../../shared/notes'
import { QuickPopup } from './QuickPopup'

const projects = [
  { id: 'first', name: '갈피', workspaceId: 'default', path: '/work/갈피', lastOpenedAt: 5 },
  { id: 'second', name: '설계', workspaceId: 'other', path: '/work/설계', lastOpenedAt: null },
]

const note = (content: string, attributes: Partial<Note>): Note => ({
  id: content,
  projectId: 'first',
  content,
  isCompleted: false,
  isPinned: false,
  createdAt: 0,
  updatedAt: 0,
  completedAt: null,
  ...attributes,
})

const initialSettings: LaunchSettings = {
  available: ['vscode', 'pycharm', 'powershell'],
  editor: 'vscode',
  terminal: 'powershell',
}

function mount(
  notes: Note[] = [],
  ahead: number | null = null,
  entries = projects,
  launchSettings = vi.fn<() => Promise<LaunchSettings>>().mockResolvedValue(initialSettings),
) {
  let signal!: (active: boolean) => void
  let signalToolsChanged: (() => void) | undefined
  const subscribe = () => () => {}
  const dismiss = vi.fn().mockResolvedValue(undefined)
  const dashboard = vi.fn().mockResolvedValue(undefined)
  const launchProject = vi
    .fn<(id: string, kind: string) => Promise<LaunchResult>>()
    .mockResolvedValue({
      ok: true,
      lastOpenedAt: 8,
    })
  const list = vi.fn(async () => ({ kind: 'list', projects: entries }))
  const notesList = vi.fn(async (id: string) => ({
    kind: 'notes',
    notes: id === 'first' ? [...notes] : [],
  }))
  vi.stubGlobal('galpi', {
    popup: {
      onActive: (listener: typeof signal) => {
        signal = listener
        return subscribe()
      },
      onToolsChanged(listener: () => void) {
        signalToolsChanged = listener
        return subscribe()
      },
      dismiss,
      dashboard,
    },
    projects: { list, onChanged: subscribe },
    status: {
      get: async (id: string) => ({
        kind: 'snapshot',
        snapshot: {
          id,
          error: null,
          refreshing: false,
          updatedAt: 6,
          status: {
            branch: 'feat/example',
            ahead,
            changes: { total: 2 },
            lastCommit: { title: 'Refresh the preview', time: 3 },
          },
        },
      }),
      prioritize: vi.fn().mockResolvedValue({ kind: 'ok' }),
      onChanged: subscribe,
    },
    notes: { list: notesList, onChanged: subscribe },
    launcher: {
      launchProject,
      launchSettings,
    },
  })
  const client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <QuickPopup />
    </QueryClientProvider>,
  )
  const active = (value: boolean) => act(() => signal(value))
  active(true)
  const toolsChanged = () => act(() => signalToolsChanged?.())
  return {
    active,
    dismiss,
    dashboard,
    launchProject,
    list,
    notesList,
    toolsChanged,
    launchSettings,
  }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('refreshes tool labels when saved settings supersede a pending popup read', async () => {
  let finish!: (settings: LaunchSettings) => void
  const launchSettings = vi
    .fn<() => Promise<LaunchSettings>>()
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    .mockResolvedValue({ ...initialSettings, editor: 'pycharm' })
  const { toolsChanged } = mount([], null, projects, launchSettings)
  await waitFor(() => expect(launchSettings).toHaveBeenCalledOnce())
  toolsChanged()
  const changedEditor = () =>
    screen.findByRole('button', { name: '에디터 열기', description: 'PyCharm' })
  await changedEditor()
  await act(async () => finish(initialSettings))
  expect(await changedEditor()).toBeTruthy()
  expect(launchSettings).toHaveBeenCalledTimes(2)
})

test('dismisses from outside the input without interrupting composition', () => {
  const { dismiss } = mount()
  screen.getByRole('combobox').blur()
  fireEvent.keyDown(document.body, { key: 'Escape', isComposing: true })
  expect(dismiss).not.toHaveBeenCalled()
  fireEvent.keyDown(document.body, { key: 'Escape' })
  expect(dismiss).toHaveBeenCalledOnce()
})

test('clears the search and restores input focus without closing the popup', async () => {
  const { dismiss } = mount()
  const input = screen.getByRole<HTMLInputElement>('combobox', { name: '프로젝트 검색' })
  await screen.findByRole('option', { name: '갈피' })
  fireEvent.change(input, { target: { value: '설계' } })
  expect(screen.queryByRole('option', { name: '갈피' })).toBeNull()
  const clear = screen.getByRole('button', { name: '검색 초기화' })
  clear.focus()
  fireEvent.click(clear)
  expect(input.value).toBe('')
  expect(document.activeElement).toBe(input)
  expect(screen.getByRole('option', { name: '갈피' })).toBeTruthy()
  expect(dismiss).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '닫기' }))
  expect(dismiss).toHaveBeenCalledOnce()
})

test('keeps delayed launch feedback and settings bound to the original project', async () => {
  const { launchProject, dashboard } = mount()
  let finish!: (result: LaunchResult) => void
  launchProject.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve
    }),
  )
  const input = screen.getByRole('combobox')
  await screen.findByRole('option', { name: /^갈피/ })
  fireEvent.keyDown(input, { key: 'Enter' })
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  await act(async () => finish({ ok: false, error: 'unconfigured' }))
  expect(screen.getByRole('alert').textContent).toContain('갈피')
  fireEvent.click(screen.getByRole('button', { name: '도구 설정으로 이동' }))
  expect(dashboard).toHaveBeenCalledWith('first', 'editor')
})

test('searches every workspace and opens the selected dashboard by keyboard', async () => {
  const { dashboard, dismiss } = mount()
  const input = screen.getByRole('combobox', { name: '프로젝트 검색' })
  await screen.findByRole('option', { name: /^갈피/ })
  expect(document.activeElement).toBe(input)
  fireEvent.change(input, { target: { value: '설'.normalize('NFD') } })
  expect(screen.getAllByRole('option')).toHaveLength(1)
  fireEvent.keyDown(input, { key: 'Enter', altKey: true, isComposing: true })
  fireEvent.keyDown(input, { key: 'Escape', isComposing: true })
  expect(dashboard).not.toHaveBeenCalled()
  expect(dismiss).not.toHaveBeenCalled()
  fireEvent.keyDown(input, { key: 'Enter', altKey: true })
  await waitFor(() => expect(dashboard).toHaveBeenCalledWith('second'))
})

test('shows the Git summary and pinned incomplete note, with a recent incomplete fallback', async () => {
  const notes = [
    note('Pinned', { isPinned: true }),
    note('Recent', { createdAt: 9 }),
    note('Edited', { createdAt: 2, updatedAt: 15 }),
    note('Done', { isCompleted: true, createdAt: 12 }),
  ]
  const { active, notesList } = mount(notes)
  expect(await screen.findByText('Pinned')).toBeTruthy()
  expect(await screen.findByText('Refresh the preview')).toBeTruthy()
  expect(screen.getByText('변경 2')).toBeTruthy()
  expect(screen.queryByText('Recent')).toBeNull()
  active(false)
  notes.shift()
  active(true)
  await waitFor(() => expect(screen.queryByText('Pinned')).toBeNull())
  expect(await screen.findByText('Recent')).toBeTruthy()
  expect(screen.queryByText('Edited')).toBeNull()
  active(false)
  notes.splice(0, 2)
  active(true)
  await waitFor(() => expect(screen.queryByRole('region', { name: '이어서 할 일' })).toBeNull())
  expect(notesList).toHaveBeenCalledTimes(3)
})

test.each([
  [null, '미전송 비교 불가'],
  [0, '미전송 0'],
  [3, '미전송 3'],
] as const)('shows an explicit Git status label for ahead=%s', async (ahead, label) => {
  mount([], ahead)
  expect(await screen.findByText(label)).toBeTruthy()
})

test('shows parent paths for matching names and keeps the actual tool name in a tooltip', async () => {
  mount([], null, [...projects, { ...projects[0], id: 'third', path: '/other/갈피' }])
  expect(await screen.findByRole('option', { name: '갈피 /work' })).toBeTruthy()
  expect(screen.getByRole('option', { name: '갈피 /other' })).toBeTruthy()
  expect(screen.getByRole('option', { name: '설계' })).toBeTruthy()
  const editor = await screen.findByRole('button', {
    name: '에디터 열기',
    description: 'VS Code',
  })
  expect(editor.textContent).not.toContain('VS Code')
  act(() => editor.focus())
  expect(screen.getByRole('tooltip').textContent).toBe('VS Code')
})

test('retains search and selection on failure, then retries with the intended tool', async () => {
  const { launchProject, dismiss, active } = mount()
  launchProject.mockResolvedValueOnce({ ok: false, error: 'unconfigured' })
  const input = screen.getByRole('combobox', { name: '프로젝트 검색' }) as HTMLInputElement
  await screen.findByRole('option', { name: /^설계/ })
  fireEvent.change(input, { target: { value: '설' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect((await screen.findByRole('alert')).textContent).toContain(
    '기본 도구가 지정되지 않았습니다',
  )
  expect(input.value).toBe('설')
  expect(screen.getByRole('option', { selected: true }).textContent).toContain('설계')
  expect(dismiss).not.toHaveBeenCalled()
  fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
  await waitFor(() => expect(dismiss).toHaveBeenCalledOnce())
  expect(launchProject.mock.calls).toEqual([
    ['second', 'editor'],
    ['second', 'terminal'],
  ])
  active(false)
  active(true)
  expect(input.value).toBe('')
})

test('reports a recent activity write failure after the tool hides the popup', async () => {
  const { launchProject, active, dismiss } = mount()
  let complete!: (result: LaunchResult) => void
  launchProject.mockReturnValueOnce(new Promise((resolve) => (complete = resolve)))
  const input = screen.getByRole('combobox', { name: '프로젝트 검색' }) as HTMLInputElement
  await screen.findByRole('option', { name: /^설계/ })
  fireEvent.change(input, { target: { value: '설' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  active(false)
  await act(async () => complete({ ok: false, error: 'record-failed' }))
  active(true)
  expect(input.value).toBe('')
  const warning = await screen.findByRole('alert')
  expect(warning.textContent).toContain('설계')
  expect(warning.textContent).toContain('최근 활동을 저장하지 못했습니다')
  expect(dismiss).not.toHaveBeenCalled()
  active(false)
  active(true)
  expect(screen.queryByRole('alert')).toBeNull()
})
