import { z } from 'zod'

export const toolId = z.enum(['pycharm', 'vscode', 'windows-terminal', 'powershell', 'terminal'])
export const toolKind = z.enum(['editor', 'terminal'])
export type ToolId = z.infer<typeof toolId>
export type ToolKind = z.infer<typeof toolKind>
export const toolKinds: Record<ToolId, ToolKind> = {
  pycharm: 'editor',
  vscode: 'editor',
  'windows-terminal': 'terminal',
  powershell: 'terminal',
  terminal: 'terminal',
}
export const toolLabels: Record<ToolId, string> = {
  pycharm: 'PyCharm',
  vscode: 'VS Code',
  'windows-terminal': 'Windows Terminal',
  powershell: 'PowerShell',
  terminal: 'Terminal',
}
export type LaunchTool = { id: ToolId; kind: ToolKind; executable: string; args: string[] }
export const settingsSchema = z.strictObject({
  available: z.array(toolId),
  editor: toolId.nullable(),
  terminal: toolId.nullable(),
})
export type LaunchSettings = z.infer<typeof settingsSchema>
export const launchResult = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), lastOpenedAt: z.int().nonnegative() }),
  z.strictObject({
    ok: z.literal(false),
    error: z.enum([
      'missing-project',
      'git-unavailable',
      'git-timeout',
      'git-failed',
      'unconfigured',
      'unavailable',
      'failed',
      'record-failed',
      'busy',
    ]),
  }),
])
export type LaunchResult = z.infer<typeof launchResult>
export type LaunchError = Extract<LaunchResult, { ok: false }>['error']
export interface LauncherApi {
  launchSettings(rescan: boolean): Promise<LaunchSettings>
  saveTool(kind: ToolKind, id: ToolId): Promise<LaunchSettings>
  launchProject(projectId: string, kind: ToolKind): Promise<LaunchResult>
}
