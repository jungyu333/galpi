// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Note, NoteApi } from '../../../../shared/notes'
import type { LaunchSettings, ToolKind } from '../../../../shared/launcher'
import type { ShortcutApi, ShortcutSettings } from '../../../../shared/shortcuts'
import type { GitStatus, StatusApi } from '../../../../shared/status'
import { Projects } from './Projects'

const projects = ['a', 'b'].map((id) => ({
  id,
  name: id,
  path: '/work/' + id,
  workspaceId: 'default',
  lastOpenedAt: null as number | null,
}))
const note: Note = {
  id: 'n',
  projectId: 'a',
  content: '테스트 작성',
  isCompleted: false,
  isPinned: false,
  createdAt: 1,
  updatedAt: 1,
  completedAt: null,
}
const history = {
  commits: [{ oid: '1234567890abcdef', title: '첫 커밋', time: 1000 }],
  error: null,
  refreshing: false,
  updatedAt: 2000,
}
const notesResult = (notes: Note[]) => ({ kind: 'notes' as const, notes })
const button = (name: string) => screen.getByRole('button', { name })
const shortcutSettings: ShortcutSettings = {
  quickPopup: null,
  note: 'Control+Alt+J',
  mode: 'disabled',
  platform: 'win32',
  active: [],
  conflicts: [],
}
function setup(
  initial: Note[] = [],
  initialProjects = projects,
  firstSettings?: Promise<LaunchSettings>,
  fixtures: { gitStatus?: GitStatus; footerShortcuts?: ShortcutSettings } = {},
) {
  const { gitStatus, footerShortcuts = shortcutSettings } = fixtures
  const client = new QueryClient()
  const listeners = new Set<(id: string) => void>()
  const notes = {
    list: vi.fn(async (id: string) => notesResult(initial.filter((item) => item.projectId === id))),
    create: vi.fn<NoteApi['create']>().mockResolvedValue(notesResult([note])),
    update: vi.fn<NoteApi['update']>().mockResolvedValue(notesResult([note])),
    setPinned: vi.fn<NoteApi['setPinned']>().mockResolvedValue(notesResult([note])),
    setCompleted: vi.fn<NoteApi['setCompleted']>().mockResolvedValue(notesResult([note])),
    onChanged: (listener: (id: string) => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
  const status = {
    get: vi.fn<StatusApi['get']>(async (id) => ({
      kind: 'snapshot',
      snapshot: {
        id,
        status: gitStatus ?? null,
        error: gitStatus ? null : 'DENIED',
        updatedAt: gitStatus ? 1000 : null,
        refreshing: false,
        history,
      },
    })),
    prioritize: vi.fn(async () => ({ kind: 'ok' })),
    onChanged: () => () => {},
  }
  const projectApi = {
    list: vi.fn(async () => ({ kind: 'list', projects: initialProjects })),
    onChanged: () => () => {},
  }
  const launcher = {
    launchSettings: vi.fn().mockResolvedValue({
      available: ['pycharm', 'terminal'],
      editor: null,
      terminal: 'terminal',
    }),
    saveTool: vi.fn().mockResolvedValue({
      available: ['pycharm', 'terminal'],
      editor: 'pycharm',
      terminal: 'terminal',
    }),
    launchProject: vi.fn().mockResolvedValue({ ok: false, error: 'unconfigured' }),
  }
  if (firstSettings) launcher.launchSettings.mockReturnValueOnce(firstSettings)
  const shortcuts = {
    read: vi.fn<ShortcutApi['read']>().mockResolvedValue({ kind: 'ok', settings: footerShortcuts }),
    save: vi.fn<ShortcutApi['save']>(),
  }
  let onDashboard!: (id: string, kind?: ToolKind) => void
  vi.stubGlobal('galpi', {
    capture: { open: vi.fn() },
    popup: {
      onDashboard: (listener: typeof onDashboard) => {
        onDashboard = listener
        return () => {}
      },
    },
    shortcuts,
    notes,
    status,
    projects: projectApi,
    launcher,
  })
  const view = (selected: string) => (
    <QueryClientProvider client={client}>
      <Projects selected={selected} select={vi.fn()} />
    </QueryClientProvider>
  )
  const component = render(view('a'))
  return {
    shortcuts,
    notes,
    status,
    listeners,
    launcher,
    projectApi,
    dashboard: (id: string, kind?: ToolKind) => act(() => onDashboard(id, kind)),
    select: (id: string) => component.rerender(view(id)),
  }
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('shows history independently of a failed status and an empty note list', async () => {
  setup()
  expect(await screen.findByText('첫 커밋')).toBeTruthy()
  expect(screen.getByText('1234567')).toBeTruthy()
  expect(await screen.findByText(/첫 갈피/)).toBeTruthy()
  expect(button('갈피 꽂기')).toBeTruthy()
})

test.each([
  [1, '미전송 1'],
  [0, '미전송 0'],
  [null, '미전송 비교 불가'],
] as const)('gives the upstream count an explicit label when ahead is %s', async (ahead, label) => {
  setup([], projects, undefined, {
    gitStatus: {
      ahead,
      branch: 'feature/payment',
      detached: false,
      unborn: false,
      operation: null,
      lastCommit: null,
      changes: { modified: 1, added: 2, deleted: 3, conflicted: 4, total: 10 },
    },
  })
  const git = await screen.findByRole('region', { name: 'Git 상태' })
  expect(await within(git).findByText(label, { exact: true })).toBeTruthy()
  const row = screen.getAllByRole('option')[0]
  if (ahead === null) expect(within(row).getByTitle('미전송 비교 불가').textContent).toContain('–')
  else if (ahead === 0) expect(row.textContent).not.toContain('미전송')
  else expect(within(row).getByTitle('미전송 커밋').textContent).toContain('1')
  expect(screen.queryByRole('region', { name: 'Git 변경 내역' })).toBeNull()
})

test.each([
  ['win32', 'Control+Alt+K', 'Ctrl+Alt+K'],
  ['darwin', 'Command+Shift+K', '⌘⇧K'],
] as const)('shows only registered footer shortcuts on %s', async (platform, quickPopup, hint) => {
  setup([], projects, undefined, {
    footerShortcuts: {
      ...shortcutSettings,
      mode: 'production',
      platform,
      quickPopup,
      active: ['quickPopup'],
      conflicts: ['note'],
    },
  })
  const searchPopup = within(screen.getByRole('button', { name: /검색.*빠른 팝업/ }))
  expect(await searchPopup.findByText(hint, { selector: 'kbd' })).toBeTruthy()
  const capture = screen.getByRole('button', { name: '빠른 갈피 꽂기' })
  expect(capture.querySelector('kbd')).toBeNull()
})

test('preserves the input on save failure and skips IME and duplicate submissions', async () => {
  const { notes } = setup()
  notes.create.mockRejectedValueOnce(new Error('Unavailable'))
  await screen.findByText(/첫 갈피/)
  fireEvent.click(button('갈피 꽂기'))
  const input = screen.getByRole('textbox', { name: '갈피 내용' }) as HTMLInputElement
  expect(document.activeElement).toBe(input)
  fireEvent.change(input, { target: { value: note.content } })
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
  expect(notes.create).not.toHaveBeenCalled()
  fireEvent.keyDown(input, { key: 'Enter' })
  fireEvent.click(button('저장'))
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(notes.create).toHaveBeenCalledTimes(1)
  expect(input.value).toBe(note.content)
  fireEvent.click(button('저장'))
  expect(await screen.findByText(note.content)).toBeTruthy()
  expect(notes.create).toHaveBeenLastCalledWith('a', note.content)
  expect(document.activeElement).toBe(button('갈피 꽂기'))
})

test('keeps drafts per project and sends the visible project id during a filtered preview', async () => {
  const { notes } = setup()
  await screen.findByText(/첫 갈피/)
  fireEvent.click(button('갈피 꽂기'))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'A 초안' } })
  const search = screen.getByRole('searchbox')
  fireEvent.change(search, { target: { value: 'b' } })
  await screen.findByText('/work/b')
  expect(screen.queryByRole('textbox')).toBeNull()
  fireEvent.click(await screen.findByRole('button', { name: '갈피 꽂기' }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'B 초안' } })
  notes.create.mockResolvedValueOnce(notesResult([{ ...note, projectId: 'b', content: 'B 초안' }]))
  fireEvent.click(button('저장'))
  await screen.findByText('B 초안')
  expect(notes.create).toHaveBeenCalledWith('b', 'B 초안')
  fireEvent.change(search, { target: { value: '' } })
  expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('A 초안')
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' })
  expect(document.activeElement).toBe(button('갈피 꽂기'))
})

test('edits, pins and completes a note, preserving the controls after reordering', async () => {
  const { notes } = setup([note])
  const edited = { ...note, content: '수정된 갈피' }
  expect(await screen.findByText('미완료 1', { exact: true })).toBeTruthy()
  notes.update.mockResolvedValueOnce(notesResult([edited]))
  fireEvent.click(await screen.findByRole('button', { name: '수정' }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: edited.content } })
  fireEvent.click(button('저장'))
  await screen.findByText(edited.content)
  expect(notes.update).toHaveBeenCalledWith('a', 'n', edited.content)
  notes.setPinned.mockResolvedValueOnce(notesResult([{ ...edited, isPinned: true }]))
  fireEvent.click(button('고정'))
  await screen.findByRole('button', { name: '고정 해제' })
  expect(notes.setPinned).toHaveBeenCalledWith('a', 'n', true)
  notes.setCompleted.mockResolvedValueOnce(
    notesResult([{ ...edited, isCompleted: true, completedAt: 3 }]),
  )
  fireEvent.click(screen.getByRole('checkbox', { name: edited.content }))
  await waitFor(() => expect(screen.queryByRole('button', { name: '고정 해제' })).toBeNull())
  expect(notes.setCompleted).toHaveBeenCalledWith('a', 'n', true)
  expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe('true')
  expect(await screen.findByText('미완료 0', { exact: true })).toBeTruthy()
  expect(button('갈피 꽂기')).toBeTruthy()
})

test('isolates a late mutation and refreshes notes only for the notified project', async () => {
  const { select, notes, listeners } = setup()
  let finish!: (value: ReturnType<typeof notesResult>) => void
  notes.create.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve
    }),
  )
  await screen.findByText(/첫 갈피/)
  fireEvent.click(button('갈피 꽂기'))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: note.content } })
  fireEvent.click(button('저장'))
  await waitFor(() => expect(notes.create).toHaveBeenCalledOnce())
  select('b')
  await screen.findByText('/work/b')
  await act(async () => finish(notesResult([note])))
  expect(screen.queryByText(note.content)).toBeNull()
  notes.list.mockResolvedValueOnce(
    notesResult([{ ...note, projectId: 'b', content: '다른 프로젝트' }]),
  )
  act(() => listeners.forEach((listener) => listener('b')))
  expect(await screen.findByText('다른 프로젝트')).toBeTruthy()
  expect(within(screen.getByRole('region', { name: '갈피' })).queryByText(note.content)).toBeNull()
})

test('returns focus to note creation after retry without hiding Git history', async () => {
  const { notes } = setup()
  notes.list.mockRejectedValueOnce(new Error('Unavailable'))
  await screen.findByRole('alert')
  expect(await screen.findByText('첫 커밋')).toBeTruthy()
  const retry = button('다시 시도')
  retry.focus()
  expect(document.activeElement).toBe(retry)
  fireEvent.click(retry)
  await screen.findByText(/첫 갈피/)
  expect(notes.list).toHaveBeenCalledTimes(2)
  expect(document.activeElement).toBe(button('갈피 꽂기'))
})

test('keeps focus outside the notes panel if the user moves during a retry', async () => {
  const { notes } = setup()
  notes.list.mockRejectedValueOnce(new Error('Unavailable'))
  await screen.findByRole('alert')
  let finish!: (value: ReturnType<typeof notesResult>) => void
  notes.list.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve
    }),
  )
  const retry = button('다시 시도')
  retry.focus()
  fireEvent.click(retry)
  await waitFor(() => expect(notes.list).toHaveBeenCalledTimes(2))
  const search = screen.getByRole('searchbox')
  search.focus()
  await act(async () => finish(notesResult([])))
  await screen.findByText(/첫 갈피/)
  expect(document.activeElement).toBe(search)
})

test('keeps the search focused when a pending save fails and allows cancelling the draft', async () => {
  const { notes } = setup()
  let reject!: (error: Error) => void
  notes.create.mockReturnValueOnce(
    new Promise((_, fail) => {
      reject = fail
    }),
  )
  await screen.findByText(/첫 갈피/)
  fireEvent.click(button('갈피 꽂기'))
  const input = screen.getByRole('textbox')
  fireEvent.change(input, { target: { value: ' ' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(notes.create).not.toHaveBeenCalled()
  fireEvent.change(input, { target: { value: '저장 대기' } })
  fireEvent.compositionStart(input)
  fireEvent.keyDown(input, { key: 'Enter' })
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(notes.create).not.toHaveBeenCalled()
  fireEvent.compositionEnd(input)
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() => expect(notes.create).toHaveBeenCalledOnce())
  const search = screen.getByRole('searchbox')
  search.focus()
  await act(async () => reject(new Error('Unavailable')))
  expect(document.activeElement).toBe(search)
  expect((input as HTMLInputElement).value).toBe('저장 대기')
  fireEvent.click(button('취소'))
  expect(screen.queryByRole('textbox')).toBeNull()
})

test('keeps history available without an intersection observer and retries only the requested project', async () => {
  const { status, notes, listeners } = setup()
  await screen.findByText('첫 커밋')
  expect(status.prioritize).toHaveBeenCalledWith('a', [])
  await screen.findByText(/첫 갈피/)
  act(() => listeners.forEach((listener) => listener('b')))
  expect(notes.list).toHaveBeenCalledTimes(1)
})

test('returns focus to an open draft after retrying the note list', async () => {
  const { notes } = setup()
  notes.list.mockRejectedValueOnce(new Error('Unavailable'))
  await screen.findByRole('alert')
  fireEvent.click(button('갈피 꽂기'))
  const input = screen.getByRole('textbox')
  const retry = button('다시 시도')
  retry.focus()
  fireEvent.click(retry)
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  expect(document.activeElement).toBe(input)
})

test.each(['취소', '저장'])(
  'restores the edit button after returning to a draft and choosing %s',
  async (action) => {
    const { select } = setup([note])
    fireEvent.click(await screen.findByRole('button', { name: '수정' }))
    select('b')
    await screen.findByText('/work/b')
    select('a')
    const input = await screen.findByRole('textbox')
    input.focus()
    fireEvent.click(button(action))
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
    expect(document.activeElement).toBe(button('수정'))
  },
)

function setupDialog() {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
}

test('keeps settings and note drafts when navigating from the popup during a shortcut save', async () => {
  setupDialog()
  const { dashboard, select, shortcuts } = setup()
  let finish!: () => void
  shortcuts.save.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () =>
        resolve({
          kind: 'ok',
          settings: { ...shortcutSettings, note: 'Control+Shift+J' },
        })
    }),
  )
  await screen.findByText(/첫 갈피/)
  fireEvent.click(button('갈피 꽂기'))
  fireEvent.change(screen.getByRole('textbox', { name: '갈피 내용' }), {
    target: { value: '팝업 호출 전에 작성한 초안' },
  })
  fireEvent.click(button('환경 설정'))
  const dialog = screen.getByRole('dialog')
  const field = await screen.findByRole('combobox', { name: '갈피 꽂기 단축키 보조 키' })
  const popupModifier = screen.getByRole('combobox', { name: '빠른 팝업 단축키 보조 키' })
  fireEvent.change(popupModifier, { target: { value: 'Control+Alt' } })
  const popupKey = screen.getByRole<HTMLSelectElement>('combobox', {
    name: '빠른 팝업 단축키 문자 또는 숫자',
  })
  fireEvent.change(popupKey, { target: { value: '7' } })
  fireEvent.change(field, { target: { value: 'Control+Shift' } })
  fireEvent.click(button('갈피 꽂기 단축키 저장'))
  dashboard('b')
  select('b')
  await screen.findByText('/work/b', { selector: 'p.path' })
  expect(screen.getByRole('dialog')).toBe(dialog)
  expect(popupKey.value).toBe('7')
  fireEvent.click(button('닫기'))
  expect(screen.getByRole('dialog')).toBe(dialog)
  dashboard('b', 'terminal')
  expect(screen.getByRole('dialog')).toBe(dialog)
  await act(async () => finish())
  expect(screen.getByText('갈피 꽂기 단축키를 저장했습니다.')).toBeTruthy()
  expect(popupKey.value).toBe('7')
  fireEvent.click(button('닫기'))
  select('a')
  const draft = screen.getByRole<HTMLInputElement>('textbox', { name: '갈피 내용' })
  expect(draft.value).toBe('팝업 호출 전에 작성한 초안')
})

test('saves and clears shortcuts separately without registering them in development', async () => {
  setupDialog()
  const { shortcuts } = setup()
  fireEvent.click(button('환경 설정'))
  const field = await screen.findByRole<HTMLSelectElement>('combobox', {
    name: '빠른 팝업 단축키 보조 키',
  })
  expect(screen.getByText(/개발·테스트 환경/)).toBeTruthy()
  expect(field.querySelector('option[value="Command+Alt"]')).toBeNull()
  const settings = { ...shortcutSettings, quickPopup: 'Control+Alt+K' }
  shortcuts.save.mockResolvedValueOnce({ kind: 'ok', settings })
  fireEvent.change(field, { target: { value: 'Control+Alt' } })
  const key = screen.getByRole<HTMLSelectElement>('combobox', {
    name: '빠른 팝업 단축키 문자 또는 숫자',
  })
  fireEvent.change(key, { target: { value: 'K' } })
  expect(shortcuts.save).not.toHaveBeenCalled()
  fireEvent.click(button('빠른 팝업 단축키 저장'))
  await screen.findByText('빠른 팝업 단축키를 저장했습니다.')
  expect(shortcuts.save).toHaveBeenCalledWith('quickPopup', 'Control+Alt+K')
  const noteField = screen.getByRole<HTMLSelectElement>('combobox', {
    name: '갈피 꽂기 단축키 보조 키',
  })
  expect(noteField.value).toBe('Control+Alt')
  shortcuts.save.mockResolvedValueOnce({ kind: 'ok', settings: { ...settings, note: null } })
  fireEvent.change(noteField, { target: { value: '' } })
  fireEvent.click(button('갈피 꽂기 단축키 저장'))
  await screen.findByText('갈피 꽂기 단축키를 해제했습니다.')
  expect(shortcuts.save).toHaveBeenLastCalledWith('note', null)
})

test('reports conflicts and restores the saved shortcut while keeping the settings open', async () => {
  setupDialog()
  const { shortcuts } = setup()
  shortcuts.read.mockResolvedValueOnce({
    kind: 'ok',
    settings: { ...shortcutSettings, mode: 'production', platform: 'darwin' },
  })
  shortcuts.save.mockResolvedValueOnce({ kind: 'error', code: 'UNAVAILABLE' })
  fireEvent.click(button('환경 설정'))
  const field = await screen.findByRole<HTMLSelectElement>('combobox', {
    name: '갈피 꽂기 단축키 보조 키',
  })
  const shortcut = within(screen.getByRole('group', { name: '갈피 꽂기', description: '미등록' }))
  expect(shortcut.getByRole('combobox', { name: '갈피 꽂기 단축키 보조 키' })).toBe(field)
  fireEvent.change(field, { target: { value: 'Command+Alt' } })
  fireEvent.click(button('갈피 꽂기 단축키 저장'))
  expect((await screen.findByRole('alert')).textContent).toContain('다른 앱')
  expect(field.value).toBe('Control+Alt')
  expect(screen.getByRole('dialog')).toBeTruthy()
})

test('requires a complete key combination and keeps the other draft when a duplicate is rejected', async () => {
  setupDialog()
  const { shortcuts } = setup()
  shortcuts.save.mockResolvedValueOnce({ kind: 'error', code: 'DUPLICATE' })
  fireEvent.click(button('환경 설정'))
  const modifier = await screen.findByRole('combobox', { name: '빠른 팝업 단축키 보조 키' })
  const key = screen.getByRole('combobox', { name: '빠른 팝업 단축키 문자 또는 숫자' })
  const save = button('빠른 팝업 단축키 저장')
  fireEvent.change(modifier, { target: { value: 'Control+Alt' } })
  fireEvent.click(save)
  expect(shortcuts.save).not.toHaveBeenCalled()
  const other = screen.getByRole<HTMLSelectElement>('combobox', {
    name: '갈피 꽂기 단축키 문자 또는 숫자',
  })
  fireEvent.change(other, { target: { value: '7' } })
  fireEvent.change(key, { target: { value: 'J' } })
  fireEvent.click(save)
  expect((await screen.findByRole('alert')).textContent).toContain('다른 동작')
  expect(other.value).toBe('7')
  expect(shortcuts.save).toHaveBeenCalledExactlyOnceWith('quickPopup', 'Control+Alt+J')
})

test.each(['ok', 'error'] as const)(
  'waits for a shortcut save to finish before closing on %s',
  async (kind) => {
    setupDialog()
    const { shortcuts } = setup()
    let finish!: () => void
    shortcuts.save.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = () =>
          resolve(
            kind === 'ok'
              ? { kind, settings: { ...shortcutSettings, note: 'Control+Shift+J' } }
              : { kind, code: 'UNAVAILABLE' },
          )
      }),
    )
    fireEvent.click(button('환경 설정'))
    const field = await screen.findByRole('combobox', { name: '갈피 꽂기 단축키 보조 키' })
    fireEvent.change(field, { target: { value: 'Control+Shift' } })
    fireEvent.click(button('갈피 꽂기 단축키 저장'))
    const dialog = screen.getByRole('dialog')
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    expect(screen.getByRole('dialog')).toBe(dialog)
    fireEvent.click(button('닫기'))
    expect(screen.getByRole('dialog')).toBe(dialog)
    await act(async () => finish())
    if (kind === 'error') expect(screen.getByRole('alert').textContent).toContain('다른 앱')
    else expect(screen.getByText('갈피 꽂기 단축키를 저장했습니다.')).toBeTruthy()
    if (kind === 'error') fireEvent(dialog, new Event('cancel', { cancelable: true }))
    else fireEvent.click(button('닫기'))
    expect(screen.queryByRole('dialog')).toBeNull()
  },
)

test('rechecks shortcut settings after a lost save response without repeating the write', async () => {
  setupDialog()
  const { shortcuts } = setup()
  shortcuts.save.mockRejectedValueOnce(new Error('Lost response'))
  fireEvent.click(button('환경 설정'))
  const initialFocus = document.activeElement
  const field = await screen.findByRole('combobox', { name: '갈피 꽂기 단축키 보조 키' })
  expect(document.activeElement).toBe(initialFocus)
  fireEvent.change(screen.getByRole('combobox', { name: '빠른 팝업 단축키 보조 키' }), {
    target: { value: 'Control+Alt' },
  })
  fireEvent.change(screen.getByRole('combobox', { name: '빠른 팝업 단축키 문자 또는 숫자' }), {
    target: { value: '7' },
  })
  fireEvent.change(field, { target: { value: 'Control+Shift' } })
  fireEvent.click(button('갈피 꽂기 단축키 저장'))
  expect((await screen.findByRole('alert')).textContent).toContain('저장 결과')
  expect(document.activeElement).toBe(button('단축키 다시 확인'))
  shortcuts.read.mockResolvedValueOnce({
    kind: 'ok',
    settings: { ...shortcutSettings, note: 'Control+Shift+J' },
  })
  fireEvent.click(button('단축키 다시 확인'))
  const restored = await screen.findByRole<HTMLSelectElement>('combobox', {
    name: '갈피 꽂기 단축키 보조 키',
  })
  expect(restored.value).toBe('Control+Shift')
  expect(document.activeElement).toBe(restored)
  expect(
    screen.getByRole<HTMLSelectElement>('combobox', {
      name: '빠른 팝업 단축키 문자 또는 숫자',
    }).value,
  ).toBe('7')
  expect(shortcuts.save).toHaveBeenCalledTimes(1)
})

test('offers a retry while the previous shortcut is being released on read and save', async () => {
  setupDialog()
  const { shortcuts } = setup()
  const pending = { kind: 'error', code: 'CLEANUP_PENDING' } as const
  shortcuts.read.mockResolvedValueOnce(pending)
  fireEvent.click(button('환경 설정'))
  const initialFocus = document.activeElement
  expect((await screen.findByRole('alert')).textContent).toContain('단축키 해제')
  expect(document.activeElement).toBe(initialFocus)
  fireEvent.click(button('단축키 다시 확인'))
  const modifier = await screen.findByRole('combobox', { name: '빠른 팝업 단축키 보조 키' })
  expect(document.activeElement).toBe(modifier)
  fireEvent.change(modifier, { target: { value: 'Control+Shift' } })
  fireEvent.change(screen.getByRole('combobox', { name: '빠른 팝업 단축키 문자 또는 숫자' }), {
    target: { value: 'K' },
  })
  shortcuts.save.mockResolvedValueOnce(pending)
  fireEvent.click(button('빠른 팝업 단축키 저장'))
  expect((await screen.findByRole('alert')).textContent).toContain('단축키 해제')
  expect(document.activeElement).toBe(button('단축키 다시 확인'))
  fireEvent.click(button('단축키 다시 확인'))
  const restored = await screen.findByRole('combobox', { name: '빠른 팝업 단축키 보조 키' })
  expect(document.activeElement).toBe(restored)
  expect(shortcuts.save).toHaveBeenCalledTimes(1)
})

test('uses functional launch labels and reveals the actual tool on keyboard focus or hover', async () => {
  setup(
    [],
    projects,
    Promise.resolve({
      available: ['pycharm', 'powershell'],
      editor: 'pycharm',
      terminal: 'powershell',
    }),
  )
  const editor = await screen.findByRole('button', { name: '에디터 열기' })
  const terminal = button('터미널 열기')
  expect(editor.textContent).toBe('에디터')
  expect(terminal.textContent).toBe('터미널')
  await waitFor(() =>
    expect(screen.getByRole('button', { name: '에디터 열기', description: 'PyCharm' })).toBe(
      editor,
    ),
  )
  expect(screen.queryByRole('tooltip')).toBeNull()
  expect(screen.queryByText('PyCharm', { selector: ':not([hidden])' })).toBeNull()

  act(() => editor.focus())
  expect(screen.getByRole('tooltip').textContent).toBe('PyCharm')
  fireEvent.keyDown(editor, { key: 'Escape' })
  expect(screen.queryByRole('tooltip')).toBeNull()
  expect(document.activeElement).toBe(editor)

  fireEvent.pointerEnter(terminal, { pointerType: 'mouse' })
  const tip = screen.getByRole('tooltip')
  expect(tip.textContent).toBe('PowerShell')
  fireEvent.pointerLeave(terminal, { pointerType: 'mouse' })
  fireEvent.pointerEnter(tip, { pointerType: 'mouse' })
  expect(screen.getByRole('tooltip')).toBe(tip)
  fireEvent.pointerLeave(tip, { pointerType: 'mouse' })
  await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull())
})

test('keeps the launch hint on unrelated scroll and dismisses it when its anchor scrolls', async () => {
  setup()
  const terminal = await screen.findByRole('button', {
    name: '터미널 열기',
    description: 'Terminal',
  })
  act(() => terminal.focus())
  fireEvent.scroll(screen.getByRole('listbox', { name: '프로젝트 목록' }))
  expect(screen.getByRole('tooltip').textContent).toBe('Terminal')
  fireEvent.scroll(terminal.parentElement!)
  expect(screen.queryByRole('tooltip')).toBeNull()
})

test('dismisses the hint on activation so it cannot cover launch feedback', async () => {
  setup()
  const terminal = await screen.findByRole('button', {
    name: '터미널 열기',
    description: 'Terminal',
  })
  act(() => terminal.focus())
  expect(screen.getByRole('tooltip').textContent).toBe('Terminal')
  fireEvent.click(terminal)
  expect(screen.queryByRole('tooltip')).toBeNull()
})

test('keeps missing or unavailable launch tools visible', async () => {
  setup([], projects, Promise.resolve({ available: [], editor: 'pycharm', terminal: null }))
  expect(await screen.findByText('PyCharm · 사용할 수 없음')).toBeTruthy()
  expect(screen.getByText('미설정')).toBeTruthy()
  act(() => button('에디터 열기').focus())
  expect(screen.queryByRole('tooltip')).toBeNull()
})

test('recovers from an unconfigured editor without launching again or losing the current draft', async () => {
  setupDialog()
  const { launcher, projectApi } = setup()
  await screen.findByText(/첫 갈피/)
  fireEvent.click(button('갈피 꽂기'))
  const draft = screen.getByRole<HTMLInputElement>('textbox', { name: '갈피 내용' })
  fireEvent.change(draft, { target: { value: '실행 실패 후에도 남는 초안' } })
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'a' } })
  const launch = button('에디터 열기')
  fireEvent.click(launch)
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(launcher.launchProject).toHaveBeenCalledWith('a', 'editor')
  expect(projectApi.list).toHaveBeenCalledTimes(1)
  fireEvent.click(button('도구 설정으로 이동'))
  const settings = screen.getByRole('dialog', { name: '환경 설정' })
  const editor = within(settings).getByRole<HTMLSelectElement>('combobox', { name: '기본 에디터' })
  expect(document.activeElement).toBe(editor)
  fireEvent.change(editor, { target: { value: 'pycharm' } })
  await waitFor(() => expect(editor.value).toBe('pycharm'))
  expect(launcher.saveTool).toHaveBeenCalledWith('editor', 'pycharm')
  fireEvent.click(within(settings).getByRole('button', { name: '닫기' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(launch)
  expect(screen.queryByRole('alert')).toBeNull()
  expect(draft.value).toBe('실행 실패 후에도 남는 초안')
  expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('a')
  expect(launcher.launchProject).toHaveBeenCalledTimes(1)
})

test('blocks duplicate launches and refreshes recent activity after a recorded successful launch', async () => {
  setupDialog()
  const { launcher, projectApi, select } = setup()
  let finish!: (result: { ok: true; lastOpenedAt: number }) => void
  launcher.launchProject.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve
    }),
  )
  select('b')
  await screen.findByText('/work/b')
  const launch = button('터미널 열기')
  fireEvent.click(launch)
  fireEvent.click(launch)
  expect(launcher.launchProject).toHaveBeenCalledExactlyOnceWith('b', 'terminal')
  fireEvent.click(button('환경 설정'))
  const settings = within(screen.getByRole('dialog', { name: '환경 설정' }))
  fireEvent.change(settings.getByRole('combobox', { name: '기본 에디터' }), {
    target: { value: 'pycharm' },
  })
  expect(launcher.saveTool).not.toHaveBeenCalled()
  fireEvent.click(settings.getByRole('button', { name: '닫기' }))
  projectApi.list.mockResolvedValueOnce({
    kind: 'list',
    projects: [projects[0], { ...projects[1], lastOpenedAt: 3000 }],
  })
  await act(async () => finish({ ok: true, lastOpenedAt: 3000 }))
  await waitFor(() =>
    expect(screen.getAllByRole('option').map((row) => row.id)).toEqual(['row-b', 'row-a']),
  )
  expect(screen.getByText('/work/b')).toBeTruthy()
})

test('blocks launching with stale settings after closing the dialog during a failed save', async () => {
  setupDialog()
  const { launcher } = setup()
  let fail!: (error: Error) => void
  launcher.saveTool.mockReturnValueOnce(
    new Promise((_, reject) => {
      fail = reject
    }),
  )

  await screen.findByText('/work/a')
  fireEvent.click(button('환경 설정'))
  const fields = within(screen.getByRole('dialog', { name: '환경 설정' }))
  fireEvent.change(fields.getByRole('combobox', { name: '기본 에디터' }), {
    target: { value: 'pycharm' },
  })
  fireEvent.click(fields.getByRole('button', { name: '닫기' }))
  fireEvent.click(button('에디터 열기'))
  expect(launcher.launchProject).not.toHaveBeenCalled()

  await act(async () => fail(new Error('Lost response')))
  fireEvent.click(button('에디터 열기'))
  expect(launcher.launchProject).not.toHaveBeenCalled()
  fireEvent.click(button('환경 설정'))
  const recovery = within(screen.getByRole('dialog', { name: '환경 설정' }))
  launcher.launchSettings.mockResolvedValueOnce({
    available: ['pycharm'],
    editor: 'pycharm',
    terminal: null,
  })
  fireEvent.click(recovery.getByRole('button', { name: '설치된 도구 다시 찾기' }))
  const editor = recovery.getByRole<HTMLSelectElement>('combobox', { name: '기본 에디터' })
  await waitFor(() => expect(editor.value).toBe('pycharm'))
  fireEvent.click(recovery.getByRole('button', { name: '닫기' }))
  fireEvent.click(button('에디터 열기'))
  expect(launcher.launchProject).toHaveBeenCalledExactlyOnceWith('a', 'editor')
})

test('waits for the initial settings read before allowing an execution request', async () => {
  let complete!: (settings: LaunchSettings) => void
  const firstSettings = new Promise<LaunchSettings>((resolve) => {
    complete = resolve
  })
  const { launcher } = setup([], projects, firstSettings)
  const launch = await screen.findByRole('button', { name: '에디터 열기' })
  fireEvent.click(launch)
  expect(launcher.launchProject).not.toHaveBeenCalled()

  await act(async () => complete({ available: ['pycharm'], editor: 'pycharm', terminal: null }))
  fireEvent.click(launch)
  expect(launcher.launchProject).toHaveBeenCalledExactlyOnceWith('a', 'editor')
})

test('retains an unavailable editor warning after changing only the terminal', async () => {
  setupDialog()
  const { launcher } = setup(
    [],
    projects,
    Promise.resolve({ available: ['pycharm', 'terminal'], editor: 'pycharm', terminal: null }),
  )
  launcher.launchProject.mockResolvedValueOnce({ ok: false, error: 'unavailable' })
  fireEvent.click(await screen.findByRole('button', { name: '에디터 열기' }))
  await screen.findByRole('alert')
  fireEvent.click(button('도구 설정으로 이동'))
  const dialog = within(screen.getByRole('dialog'))
  const terminal = dialog.getByRole<HTMLSelectElement>('combobox', { name: '기본 터미널' })
  fireEvent.change(terminal, { target: { value: 'terminal' } })
  await waitFor(() => expect(terminal.value).toBe('terminal'))
  fireEvent.click(dialog.getByRole('button', { name: '닫기' }))
  expect(screen.queryByRole('alert')).toBeTruthy()
})
test('clears the unavailable notice after a rescan finds the configured tool again', async () => {
  setupDialog()
  const { launcher } = setup(
    [],
    projects,
    Promise.resolve({
      available: ['terminal'],
      editor: 'pycharm',
      terminal: 'terminal',
    }),
  )
  launcher.launchProject.mockResolvedValueOnce({ ok: false, error: 'unavailable' })
  fireEvent.click(await screen.findByRole('button', { name: '에디터 열기' }))
  expect(await screen.findByRole('alert')).toBeTruthy()
  fireEvent.click(button('도구 설정으로 이동'))

  const dialog = screen.getByRole('dialog', { name: '환경 설정' })
  launcher.launchSettings.mockResolvedValueOnce({
    available: ['pycharm', 'terminal'],
    editor: 'pycharm',
    terminal: 'terminal',
  })
  fireEvent.click(within(dialog).getByRole('button', { name: '설치된 도구 다시 찾기' }))
  await waitFor(() => expect(within(dialog).queryByText(/사용할 수 없음/)).toBeNull())
  fireEvent.click(within(dialog).getByRole('button', { name: '닫기' }))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(launcher.launchProject).toHaveBeenCalledTimes(1)
})

test('opens settings with no registered projects and can retry a failed rescan', async () => {
  setupDialog()
  const { launcher } = setup([], [])
  await screen.findByText('첫 프로젝트를 등록하세요')
  fireEvent.click(button('환경 설정'))
  const settings = screen.getByRole('dialog', { name: '환경 설정' })
  const tools = within(within(settings).getByRole('region', { name: '실행 도구' }))
  const rescan = tools.getByRole('button', { name: '설치된 도구 다시 찾기' })
  launcher.launchSettings.mockRejectedValueOnce(new Error('Scan unavailable'))
  fireEvent.click(rescan)
  expect(await tools.findByRole('alert')).toBeTruthy()
  launcher.launchSettings.mockResolvedValueOnce({
    editor: 'pycharm',
    terminal: null,
    available: [],
  })
  fireEvent.click(rescan)
  await waitFor(() =>
    expect(tools.getByRole<HTMLSelectElement>('combobox', { name: '기본 에디터' }).value).toBe(
      'pycharm',
    ),
  )
  expect(launcher.launchSettings).toHaveBeenLastCalledWith(true)
  expect(tools.getByText('PyCharm (사용할 수 없음)')).toBeTruthy()
  expect(launcher.launchProject).not.toHaveBeenCalled()
})
