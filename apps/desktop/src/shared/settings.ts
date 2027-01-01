import { z } from 'zod'
import { toolId, toolKind, toolKinds } from './launcher'
import { shortcutAction, shortcutKey, shortcutSettings } from './shortcuts'

// An omitted field is unchanged. Only shortcuts accept null (explicit opt-out).
export const settingsPatch = z
  .strictObject({
    editor: toolId.refine((id) => toolKinds[id] === 'editor').optional(),
    terminal: toolId.refine((id) => toolKinds[id] === 'terminal').optional(),
    quickPopup: shortcutKey.nullable().optional(),
    note: shortcutKey.nullable().optional(),
  })
  .refine(
    (patch) =>
      Object.keys(patch).length > 0 && Object.values(patch).every((value) => value !== undefined),
  )
export type SettingsPatch = z.infer<typeof settingsPatch>

export const settingsResult = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('ok'),
    shortcuts: shortcutSettings,
    cleanupPending: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal('error'),
    code: z.enum([
      'INVALID_REQUEST',
      'DUPLICATE',
      'UNAVAILABLE',
      'CLEANUP_PENDING',
      'INTERNAL',
      'BUSY',
      'TOOL_UNAVAILABLE',
    ]),
    field: z.union([toolKind, shortcutAction]).optional(),
  }),
])
export type SettingsResult = z.infer<typeof settingsResult>
export interface SettingsApi {
  save(patch: SettingsPatch): Promise<SettingsResult>
}
