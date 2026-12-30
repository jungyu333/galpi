import { z } from 'zod'

export const shortcutAction = z.enum(['quickPopup', 'note'])
export type ShortcutAction = z.infer<typeof shortcutAction>
export const shortcutModifiers = [
  'Control+Alt',
  'Control+Shift',
  'Alt+Shift',
  'Command+Shift',
  'Command+Alt',
] as const
export const shortcutKey = z
  .string()
  .max(16)
  .refine((key) =>
    shortcutModifiers.some(
      (modifier) =>
        key.startsWith(modifier + '+') && /^[A-Z0-9]$/.test(key.slice(modifier.length + 1)),
    ),
  )
export function isShortcutForPlatform(key: string, platform: 'darwin' | 'win32') {
  return (
    shortcutKey.safeParse(key).success && (platform === 'darwin' || !key.startsWith('Command+'))
  )
}

export const shortcutSettings = z.strictObject({
  quickPopup: shortcutKey.nullable(),
  note: shortcutKey.nullable(),
  platform: z.enum(['darwin', 'win32']),
  mode: z.enum(['disabled', 'production']),
  active: z.array(shortcutAction),
  conflicts: z.array(shortcutAction),
})
export type ShortcutSettings = z.infer<typeof shortcutSettings>
export const shortcutResult = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('ok'), settings: shortcutSettings }),
  z.strictObject({
    kind: z.literal('error'),
    code: z.enum(['INVALID_REQUEST', 'DUPLICATE', 'UNAVAILABLE', 'CLEANUP_PENDING', 'INTERNAL']),
  }),
])
export type ShortcutResult = z.infer<typeof shortcutResult>
export interface ShortcutApi {
  read(): Promise<ShortcutResult>
  save(action: ShortcutAction, key: string | null): Promise<ShortcutResult>
}
