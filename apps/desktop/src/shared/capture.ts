export type CaptureResult =
  { kind: 'saved' } | { kind: 'error'; code: 'INVALID_REQUEST' | 'INTERNAL' }

export interface CaptureApi {
  isCapture: boolean
  open(): Promise<void>
  save(projectId: string, content: string): Promise<CaptureResult>
  cancel(): Promise<void>
  onActive(listener: (active: boolean) => void): () => void
}
