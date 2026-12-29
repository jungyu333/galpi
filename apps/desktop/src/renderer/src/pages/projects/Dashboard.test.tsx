// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Note, NoteApi } from '../../../../shared/notes'
import { Projects } from './Projects'

const projects = ['a', 'b'].map((id) => ({
  id,
  name: id,
  path: '/work/' + id,
  workspaceId: 'default',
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
function setup(initial: Note[] = []) {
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
    get: vi.fn(async (id: string) => ({
      kind: 'snapshot',
      snapshot: { id, status: null, error: 'DENIED', updatedAt: null, refreshing: false, history },
    })),
    prioritize: vi.fn(async () => ({ kind: 'ok' })),
    onChanged: () => () => {},
  }
  vi.stubGlobal('galpi', {
    notes,
    status,
    projects: { list: async () => ({ kind: 'list', projects }), onChanged: () => () => {} },
  })
  const view = (selected: string) => (
    <QueryClientProvider client={client}>
      <Projects selected={selected} select={vi.fn()} />
    </QueryClientProvider>
  )
  const component = render(view('a'))
  return { notes, status, listeners, select: (id: string) => component.rerender(view(id)) }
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
