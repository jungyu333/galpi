// @vitest-environment jsdom
import { act, cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { App } from './App'

const projects = ['가', '나'].map((id) => ({
  id,
  name: '모아',
  workspaceId: 'default',
  lastOpenedAt: null,
  path: '/작업/' + id + '/모아',
}))
function mount(items = projects) {
  const subscribe = () => () => {}
  let onDashboard!: (id: string) => void
  const open = vi.fn().mockResolvedValue(undefined)
  const openCapture = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('scrollTo', vi.fn())
  vi.stubGlobal('galpi', {
    capture: { isCapture: false, open: openCapture },
    popup: {
      isPopup: false,
      open,
      onDashboard(listener: typeof onDashboard) {
        onDashboard = listener
        return subscribe()
      },
    },
    notes: { list: async () => ({ kind: 'notes', notes: [] }), onChanged: subscribe },
    projects: { list: async () => ({ kind: 'list', projects: items }), onChanged: subscribe },
    status: {
      onChanged: subscribe,
      prioritize: async () => ({ kind: 'ok' }),
      get: async (id: string) => ({
        kind: 'snapshot',
        snapshot: {
          id,
          status: null,
          updatedAt: null,
          refreshing: false,
          error: id === '가' ? 'DENIED' : 'MISSING',
        },
      }),
    },
  })
  render(<App />)
  return { open, openCapture, dashboard: (id: string) => act(() => onDashboard(id)) }
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
test('keeps the Korean wordmark and offers the first registration', async () => {
  mount([])
  const main = await screen.findByRole('main')
  expect(within(main).getByRole('heading', { level: 1, name: '갈피' }).textContent).toBe('Galpi')
  expect(await screen.findByRole('button', { name: '프로젝트 추가' })).toBeTruthy()
  expect(screen.queryByRole('link')).toBeNull()
})

test('opens capture from the workspace and reports a launch failure', async () => {
  const { openCapture } = mount()
  openCapture.mockRejectedValueOnce(new Error('Unavailable'))
  const capture = await screen.findByRole('button', { name: '빠른 갈피 꽂기' })
  fireEvent.click(capture)
  expect((await screen.findByRole('alert')).textContent).toContain('갈피 입력 창을 열지 못했습니다')
  fireEvent.click(capture)
  expect(openCapture).toHaveBeenCalledTimes(2)
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
})

test.each([false, true])(
  'returns focus on dashboard navigation when the list is collapsed: %s',
  async (collapsed) => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: collapsed }))
    const { open, dashboard } = mount([projects[0], { ...projects[1], name: '다른 프로젝트' }])
    const popup = await screen.findByRole('button', { name: '검색 · 빠른 팝업' })
    expect(popup.textContent?.trim()).toBe('검색')
    fireEvent.click(popup)
    expect(open).toHaveBeenCalledOnce()
    const input = screen.getByRole('searchbox') as HTMLInputElement
    fireEvent.change(input, { target: { value: '모아' } })
    await screen.findByText('/작업/가/모아')
    dashboard('나')
    expect(await screen.findByText('/작업/나/모아')).toBeTruthy()
    expect(input.value).toBe('')
    const list = screen.getByRole('listbox')
    expect(list.getAttribute('aria-activedescendant')).toBe('row-나')
    await waitFor(() => expect(document.activeElement).toBe(collapsed ? popup : list))
  },
)
test('distinguishes worktrees, respects IME composition and clears empty results', async () => {
  mount()
  const input = await screen.findByRole('searchbox')
  const rows = await screen.findAllByRole('option')
  expect(rows[0].textContent).toContain('가')
  expect(rows[1].textContent).toContain('나')
  expect(await screen.findByText('/작업/가/모아')).toBeTruthy()
  fireEvent.keyDown(input, { key: 'ArrowDown', isComposing: true })
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
  expect(rows[0].getAttribute('aria-selected')).toBe('true')
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(await screen.findByText('/작업/나/모아')).toBeTruthy()
  fireEvent.change(input, { target: { value: '없음' } })
  expect(screen.queryByRole('option')).toBeNull()
  expect(screen.queryByText('/작업/나/모아')).toBeNull()
  fireEvent.keyDown(input, { key: 'Escape', isComposing: true })
  expect(screen.queryByRole('option')).toBeNull()
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(await screen.findByText('/작업/나/모아')).toBeTruthy()
})

test('shows parent folders for visually identical NFC and NFD names', async () => {
  mount(
    projects.map((project, i) => ({
      ...project,
      name: i ? project.name.normalize('NFD') : project.name,
    })),
  )
  const rows = await screen.findAllByRole('option')
  expect(rows[0].textContent).toContain('/작업/가')
  expect(rows[1].textContent).toContain('/작업/나')
})

test('holds a filtered preview through a reorder until Escape or explicit selection', async () => {
  const other = { ...projects[0], name: '다른 프로젝트', path: '/먼저', id: 'other' }
  mount([other, ...projects])
  let notify!: (id: string) => void
  window.galpi.status.onChanged = (listener) => {
    notify = listener
    return () => {}
  }
  const input = await screen.findByRole('searchbox')
  await screen.findByText('/먼저')
  fireEvent.change(input, { target: { value: '모아' } })
  await screen.findByText('/작업/가/모아')
  window.galpi.status.get = async (id) => ({
    kind: 'snapshot',
    snapshot: {
      id,
      refreshing: false,
      updatedAt: 5,
      error: null,
      status: {
        branch: 'main',
        detached: false,
        unborn: false,
        operation: null,
        ahead: 0,
        changes: { added: 0, modified: 0, deleted: 0, conflicted: 0, total: 0 },
        lastCommit: { title: 'new', time: 4 },
      },
    },
  })
  notify('나')
  await screen.findByText('main', { selector: '[role=option] span' })
  expect(screen.getAllByRole('option')[0].textContent).toContain('/작업/나')
  expect(screen.getByText('/작업/가/모아')).toBeTruthy()
  fireEvent.keyDown(input, { key: 'Escape' })
  await screen.findByText('/먼저')
  fireEvent.change(input, { target: { value: '모아' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  await screen.findByText('/작업/나/모아')
  fireEvent.keyDown(input, { key: 'Escape' })
  await screen.findByText('/작업/나/모아')
})

test('reveals the previously selected row on clearing a filter in a long list', async () => {
  mount(
    Array.from({ length: 50 }, (_, i) => ({
      ...projects[0],
      name: 'project ' + i,
      id: String(i),
      path: '/test/' + i,
    })),
  )
  const input = await screen.findByRole('searchbox')
  const rows = await screen.findAllByRole('option')
  fireEvent.click(rows[49])
  await screen.findByText('/test/49')
  input.focus()
  fireEvent.change(input, { target: { value: 'project 1' } })
  const reveal = vi.fn()
  const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: reveal })
  try {
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(reveal.mock.contexts.at(-1) === screen.getAllByRole('option')[49]).toBe(true)
  } finally {
    if (descriptor) Object.defineProperty(Element.prototype, 'scrollIntoView', descriptor)
    else Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
  }
})
