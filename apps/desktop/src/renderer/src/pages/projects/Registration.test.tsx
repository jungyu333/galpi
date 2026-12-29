// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ProjectApi, ProjectResult } from '../../../../shared/projects'
import { api } from '../../shared/api/api'
import { Registration } from './Registration'

const project = {
  id: 'project-id',
  workspaceId: 'workspace-id',
  name: '모아',
  path: '/작업/모아',
  lastOpenedAt: null,
}
const confirmation = { kind: 'confirmation', token: 'token', path: project.path } as const
const projects = {
  register: vi.fn<ProjectApi['register']>(),
  confirm: vi.fn<ProjectApi['confirm']>(),
  cancel: vi.fn<ProjectApi['cancel']>(),
  list: vi.fn<ProjectApi['list']>(),
  onChanged: vi.fn<ProjectApi['onChanged']>(),
}

beforeEach(() => {
  vi.spyOn(api, 'projects', 'get').mockReturnValue(projects)
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

function start(empty = false) {
  const onSelect = vi.fn()
  const view = render(<Registration empty={empty} onSelect={onSelect} />)
  const add = screen.getByRole('button', { name: '프로젝트 추가' })
  add.focus()
  fireEvent.click(add)
  return { add, onSelect, ...view }
}

function deferredResult() {
  let resolve!: (value: ProjectResult) => void
  const promise = new Promise<ProjectResult>((complete) => {
    resolve = complete
  })
  return { promise, resolve }
}

test('prevents another folder request while the picker is open and restores focus after cancellation', async () => {
  const picker = deferredResult()
  projects.register.mockReturnValue(picker.promise)
  const { add, onSelect } = start(true)
  fireEvent.click(add)
  expect(projects.register).toHaveBeenCalledTimes(1)
  expect(add.hasAttribute('disabled')).toBe(true)
  await act(async () => picker.resolve({ kind: 'cancelled' }))
  expect(document.activeElement).toBe(add)
  expect(onSelect).not.toHaveBeenCalled()
})

test('shows the root and confirms its token once before selecting the registered project', async () => {
  projects.register.mockResolvedValue(confirmation)
  const request = deferredResult()
  projects.confirm.mockReturnValue(request.promise)
  const { add, onSelect } = start()
  const dialog = await screen.findByRole('dialog')
  expect(dialog.textContent).toContain(project.path)
  expect(document.activeElement).toBe(screen.getByRole('button', { name: '취소' }))
  const confirm = screen.getByRole('button', { name: '등록' })
  fireEvent.click(confirm)
  fireEvent.click(confirm)
  expect(projects.confirm).toHaveBeenCalledTimes(1)
  expect(projects.confirm).toHaveBeenCalledWith(confirmation.token)
  await act(async () => request.resolve({ kind: 'registered', project }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(onSelect).toHaveBeenCalledWith(project.id)
  expect(document.activeElement).toBe(add)
  expect(screen.getByRole('status').textContent).toContain('등록')
})

test.each(['button', 'escape'])(
  'cancels a root confirmation by %s and returns focus',
  async (method) => {
    projects.register.mockResolvedValue(confirmation)
    projects.cancel.mockResolvedValue({ kind: 'cancelled' })
    const { add, onSelect } = start()
    const dialog = await screen.findByRole('dialog')
    if (method === 'button') fireEvent.click(screen.getByRole('button', { name: '취소' }))
    else fireEvent(dialog, new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(projects.cancel).toHaveBeenCalledWith(confirmation.token)
    expect(projects.confirm).not.toHaveBeenCalled()
    expect(onSelect).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(add)
  },
)

test('selects the existing project and explains a duplicate', async () => {
  projects.register.mockResolvedValue({ kind: 'duplicate', project })
  const { onSelect } = start()
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('이미 등록'))
  expect(onSelect).toHaveBeenCalledWith(project.id)
})

test('keeps an actionable error after a changed root and allows a fresh selection', async () => {
  projects.register
    .mockResolvedValueOnce(confirmation)
    .mockResolvedValueOnce({ kind: 'registered', project })
  projects.confirm.mockResolvedValue({ kind: 'error', code: 'ROOT_CHANGED' })
  const { add, onSelect } = start()
  fireEvent.click(await screen.findByRole('button', { name: '등록' }))
  expect((await screen.findByRole('alert')).textContent).toContain('변경')
  expect(onSelect).not.toHaveBeenCalled()
  fireEvent.click(add)
  await waitFor(() => expect(onSelect).toHaveBeenCalledWith(project.id))
  expect(screen.queryByRole('alert')).toBeNull()
})

test('recovers from a rejected request without showing implementation details', async () => {
  projects.register.mockRejectedValue(new Error('private data'))
  const { add } = start()
  expect((await screen.findByRole('alert')).textContent).not.toContain('private data')
  expect(add.hasAttribute('disabled')).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: '닫기' }))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(document.activeElement).toBe(add)
})

test('releases a pending confirmation when the registration control unmounts', async () => {
  projects.register.mockResolvedValue(confirmation)
  projects.cancel.mockResolvedValue({ kind: 'cancelled' })
  const { unmount } = start()
  await screen.findByRole('dialog')
  unmount()
  expect(projects.cancel).toHaveBeenCalledWith(confirmation.token)
})

test('releases a confirmation delivered after the registration control unmounts', async () => {
  const picker = deferredResult()
  projects.register.mockReturnValue(picker.promise)
  projects.cancel.mockResolvedValue({ kind: 'cancelled' })
  const { unmount, onSelect } = start()
  unmount()
  await act(async () => picker.resolve(confirmation))
  expect(projects.cancel).toHaveBeenCalledWith(confirmation.token)
  expect(onSelect).not.toHaveBeenCalled()
})

test.each([
  ['MISSING', '찾을 수 없습니다'],
  ['DENIED', '권한'],
  ['NOT_WORKTREE', 'Git 작업 트리가 아닙니다'],
  ['WSL', 'WSL 내부 폴더'],
] as const)('explains %s and leaves the registration button available', async (code, message) => {
  projects.register.mockResolvedValue({ kind: 'error', code })
  const { add, onSelect } = start()
  expect((await screen.findByRole('alert')).textContent).toContain(message)
  expect(add.hasAttribute('disabled')).toBe(false)
  expect(onSelect).not.toHaveBeenCalled()
})
