import type { ToolKind } from './launcher'

export interface PopupApi {
  isPopup: boolean
  open(): Promise<void>
  dismiss(reason?: 'launched'): Promise<void>
  dashboard(projectId: string, settingsKind?: ToolKind): Promise<void>
  onDashboard(callback: (projectId: string, settingsKind?: ToolKind) => void): () => void
  onActive(callback: (active: boolean) => void): () => void
  onToolsChanged(callback: () => void): () => void
}
