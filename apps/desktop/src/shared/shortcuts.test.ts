import { expect, test } from 'vitest'
import { isShortcutForPlatform, shortcutKey, shortcutResult } from './shortcuts'

test('only accepts canonical single-key accelerators for the host', () => {
  for (const invalid of [
    'A',
    'Control+A',
    'Ctrl+Alt+A',
    'Control+Alt+F12',
    'Control+Alt+a',
    'Alt+Alt+X',
    'Alt+Shift+K\n',
    'Control+Alt+K+J',
    'Command+Alt+한',
    null,
    1,
  ]) {
    expect(shortcutKey.safeParse(invalid).success).toBe(false)
  }
  expect(isShortcutForPlatform('Command+Alt+2', 'win32')).toBe(false)
  expect(isShortcutForPlatform('Command+Alt+2', 'darwin')).toBe(true)
  expect(isShortcutForPlatform('Control+Alt+K', 'win32')).toBe(true)
  expect(isShortcutForPlatform('Control+Alt+K', 'darwin')).toBe(true)
  expect(isShortcutForPlatform('Alt+Shift+Escape', 'win32')).toBe(false)
})

test('reports pending cleanup without returning a stale registration state', () => {
  expect(shortcutResult.safeParse({ kind: 'error', code: 'CLEANUP_PENDING' }).success).toBe(true)
})
