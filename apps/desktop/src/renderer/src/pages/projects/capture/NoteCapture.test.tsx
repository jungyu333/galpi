// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, test, vi } from 'vitest'
import type { CaptureResult } from '../../../../../shared/capture'
import type { Project } from '../../../../../shared/projects'
import { NoteCapture } from './NoteCapture'

const first: Project = {
  id: '10000000-0000-4000-8000-000000000001',
  workspaceId: '20000000-0000-4000-8000-000000000001',
  name: '주문 조회',
  path: 'C:\\work\\주문 조회',
  lastOpenedAt: null,
}
const second: Project = {
  ...first,
  id: '10000000-0000-4000-8000-000000000002',
  workspaceId: '20000000-0000-4000-8000-000000000002',
  name: '결제 서비스',
  path: 'C:\\work\\결제 서비스',
}

function mount(initial: Project[], pendingList?: Promise<{ kind: string; projects: Project[] }>) {
  let projects = initial
  let signal!: (active: boolean) => void
  let onChanged!: (id: string) => void
  const save = vi.fn<(id: string, text: string) => Promise<CaptureResult>>()
  const cancel = vi.fn(async () => signal(false))
  const list = vi.fn(async () => ({ kind: 'list', projects }))
  if (pendingList) list.mockReturnValueOnce(pendingList)
  vi.stubGlobal('galpi', {
    capture: {
      onActive(listener: typeof signal) {
        signal = listener
        return () => {}
      },
      save,
      cancel,
    },
    projects: {
      list,
      onChanged(listener: typeof onChanged) {
        onChanged = listener
        return () => {}
      },
    },
  })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NoteCapture />
    </QueryClientProvider>,
  )
  const active = (value: boolean) => act(() => signal(value))
  active(true)
  return {
    active,
    cancel,
    list,
    save,
    setProjects(next: Project[], changed?: string) {
      projects = next
      if (changed) act(() => onChanged(changed))
    },
  }
}

function target() {
  return screen.getByRole<HTMLSelectElement>('combobox', { name: '저장 대상 프로젝트' })
}

function content() {
  return screen.getByRole<HTMLInputElement>('textbox', { name: '갈피 내용' })
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test.each([
  { projects: [], selected: '', focus: 'cancel' },
  { projects: [first], selected: first.id, focus: 'content' },
  { projects: [first, second], selected: '', focus: 'target' },
  {
    projects: [
      { ...first, lastOpenedAt: 1 },
      { ...second, lastOpenedAt: 9 },
    ],
    selected: second.id,
    focus: 'content',
  },
])(
  'chooses a target only with recent history or a sole project (focus: $focus)',
  async (testCase) => {
    const { save } = mount(testCase.projects)
    await waitFor(() => expect(target().value).toBe(testCase.selected))
    const expected =
      testCase.focus === 'cancel'
        ? screen.getByRole('button', { name: '취소' })
        : testCase.focus === 'target'
          ? target()
          : content()
    await waitFor(() => expect(document.activeElement).toBe(expected))
    if (!testCase.projects.length)
      expect(screen.getByText(/등록된 프로젝트가 없습니다/)).toBeTruthy()
    fireEvent.keyDown(content(), { key: 'Enter' })
    expect(save).not.toHaveBeenCalled()
  },
)

test('keeps the draft target through blur and requires a new choice when it disappears', async () => {
  const { active, setProjects, save, cancel } = mount([{ ...first, lastOpenedAt: 5 }, second])
  await waitFor(() => expect(target().value).toBe(first.id))
  fireEvent.change(content(), { target: { value: '재시도 후에도 남을 한 줄' } })
  active(false)
  setProjects([
    { ...first, lastOpenedAt: 5 },
    { ...second, lastOpenedAt: 9 },
  ])
  active(true)
  await waitFor(() => expect(document.activeElement).toBe(content()))
  expect(target().value).toBe(first.id)
  expect(content().value).toBe('재시도 후에도 남을 한 줄')
  setProjects([{ ...second, lastOpenedAt: 9 }], first.id)
  expect((await screen.findByRole('alert')).textContent).toContain('저장 대상을 다시 선택하세요')
  fireEvent.keyDown(content(), { key: 'Enter' })
  expect(save).not.toHaveBeenCalled()
  fireEvent.change(target(), { target: { value: second.id } })
  expect(target().value).toBe(second.id)
  expect(content().value).toBe('재시도 후에도 남을 한 줄')
  fireEvent.keyDown(content(), { key: 'Escape' })
  await waitFor(() => expect(cancel).toHaveBeenCalledOnce())
  active(true)
  await waitFor(() => expect(target().value).toBe(second.id))
  expect(content().value).toBe('')
})

test('blocks duplicate saves, ignores composition, preserves errors and resets after a successful save', async () => {
  const { save, cancel, active } = mount([first])
  await waitFor(() => expect(target().value).toBe(first.id))
  const text = content()
  fireEvent.change(text, { target: { value: '  오류 흐름 확인하기  ' } })
  fireEvent.compositionStart(text)
  fireEvent.keyDown(text, { key: 'Enter' })
  fireEvent.keyDown(text, { key: 'Escape' })
  expect(save).not.toHaveBeenCalled()
  expect(cancel).not.toHaveBeenCalled()
  fireEvent.compositionEnd(text)
  let complete!: (result: CaptureResult) => void
  save.mockReturnValueOnce(new Promise((resolve) => (complete = resolve)))
  fireEvent.keyDown(text, { key: 'Enter' })
  fireEvent.click(screen.getByRole('button', { name: '저장' }))
  fireEvent.keyDown(text, { key: 'Escape' })
  expect(save).toHaveBeenCalledExactlyOnceWith(first.id, '  오류 흐름 확인하기  ')
  expect(cancel).not.toHaveBeenCalled()
  await act(async () => complete({ kind: 'error', code: 'INTERNAL' }))
  expect((await screen.findByRole('alert')).textContent).toContain('저장하지 못했습니다')
  expect(text.value).toBe('  오류 흐름 확인하기  ')
  save.mockImplementationOnce(async () => {
    active(false)
    return { kind: 'saved' }
  })
  fireEvent.keyDown(text, { key: 'Enter' })
  await waitFor(() => expect(text.value).toBe(''))
  active(true)
  await waitFor(() => expect(target().value).toBe(first.id))
  expect(text.value).toBe('')
})

test('discards the current draft when the header close button is pressed', async () => {
  const { cancel, active, save } = mount([first])
  await waitFor(() => expect(target().value).toBe(first.id))
  fireEvent.change(content(), { target: { value: '저장하지 않을 갈피' } })
  fireEvent.click(screen.getByRole('button', { name: '닫기' }))
  await waitFor(() => expect(cancel).toHaveBeenCalledOnce())
  active(true)
  expect(content().value).toBe('')
  expect(save).not.toHaveBeenCalled()
})

test('cancels from the body after clicking blank space and preserves composition', async () => {
  const { cancel, active } = mount([first])
  await waitFor(() => expect(target().value).toBe(first.id))
  fireEvent.change(content(), { target: { value: '아직 저장하지 않은 갈피' } })
  content().blur()
  expect(document.activeElement).toBe(document.body)
  fireEvent.keyDown(document.body, { key: 'Escape', isComposing: true })
  expect(cancel).not.toHaveBeenCalled()
  fireEvent.keyDown(document.body, { key: 'Escape' })
  await waitFor(() => expect(cancel).toHaveBeenCalledOnce())
  active(true)
  expect(content().value).toBe('')
})

test('restarts a pending project read when reopened and ignores the earlier result', async () => {
  let release!: (result: { kind: string; projects: Project[] }) => void
  const { active, list, setProjects } = mount(
    [first],
    new Promise((resolve) => (release = resolve)),
  )
  await waitFor(() => expect(list).toHaveBeenCalledOnce())
  active(false)
  setProjects([second])
  active(true)
  await waitFor(() => expect(target().value).toBe(second.id))
  await act(async () => release({ kind: 'list', projects: [first] }))
  expect(target().value).toBe(second.id)
})

test('does not bind a new draft to the previous default while waiting for an updated target', async () => {
  const { active, list, save } = mount([first])
  await waitFor(() => expect(target().value).toBe(first.id))
  let complete!: (result: { kind: string; projects: Project[] }) => void
  list.mockReturnValueOnce(new Promise((resolve) => (complete = resolve)))
  active(false)
  active(true)
  fireEvent.change(content(), { target: { value: '오래된 대상에 저장하면 안 됨' } })
  fireEvent.keyDown(content(), { key: 'Enter' })
  expect(save).not.toHaveBeenCalled()
  await act(async () =>
    complete({ kind: 'list', projects: [first, { ...second, lastOpenedAt: 2 }] }),
  )
  await waitFor(() => expect(target().value).toBe(second.id))
  expect(content().value).toBe('')
  save.mockResolvedValueOnce({ kind: 'saved' })
  fireEvent.change(content(), { target: { value: '새 대상에 남길 한 줄' } })
  fireEvent.keyDown(content(), { key: 'Enter' })
  expect(save).toHaveBeenCalledExactlyOnceWith(second.id, '새 대상에 남길 한 줄')
})

test.each([false, true])(
  'reevaluates an emptied draft without discarding an explicit selection: %s',
  async (explicit) => {
    const { active, setProjects } = mount([
      { ...first, lastOpenedAt: 5 },
      { ...second, lastOpenedAt: explicit ? 7 : null },
    ])
    await waitFor(() => expect(target().value).toBe(explicit ? second.id : first.id))
    if (explicit) fireEvent.change(target(), { target: { value: first.id } })
    fireEvent.change(content(), { target: { value: '이어서 할 일' } })
    fireEvent.change(content(), { target: { value: '' } })
    active(false)
    setProjects([
      { ...first, lastOpenedAt: 5 },
      { ...second, lastOpenedAt: 9 },
    ])
    active(true)
    await waitFor(() => expect(target().value).toBe(explicit ? first.id : second.id))
    expect(content().value).toBe('')
  },
)

test('reevaluates a targetless draft after registration and keeps the resolved target', async () => {
  const { active, setProjects, save } = mount([])
  await screen.findByText(/등록된 프로젝트가 없습니다/)
  fireEvent.change(content(), { target: { value: '새 프로젝트에 남기기' } })
  fireEvent.keyDown(content(), { key: 'Enter' })
  expect(save).not.toHaveBeenCalled()
  active(false)
  setProjects([first])
  active(true)
  await waitFor(() => expect(target().value).toBe(first.id))
  expect(content().value).toBe('새 프로젝트에 남기기')
  setProjects([{ ...second, lastOpenedAt: 9 }], first.id)
  expect((await screen.findByRole('alert')).textContent).toContain('저장 대상을 다시 선택하세요')
  fireEvent.keyDown(content(), { key: 'Enter' })
  expect(save).not.toHaveBeenCalled()
  expect(content().value).toBe('새 프로젝트에 남기기')
})
