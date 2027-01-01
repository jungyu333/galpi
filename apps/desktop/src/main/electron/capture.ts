import type { BrowserWindow, Event } from 'electron'
import { captureChannels as channels } from '../../shared/channels'
import type { CaptureResult } from '../../shared/capture'
import { noteRequests, type NoteCommand, type NoteResult } from '../../shared/notes'

type Options = {
  main: BrowserWindow
  url: string
  visible: boolean
  create(): BrowserWindow
  execute(command: NoteCommand): Promise<NoteResult>
  changed(projectId: string): void
  restore(fromMain: boolean): void
}

export function installCapture({ main, url, visible, create, execute, changed, restore }: Options) {
  let disposed = false
  let saving: Promise<CaptureResult> | undefined
  let current: ReturnType<typeof attach> | undefined
  function loaded(window: BrowserWindow) {
    return (
      !disposed &&
      !window.isDestroyed() &&
      !window.webContents.isDestroyed() &&
      window.webContents.getURL() === url
    )
  }
  function handle(window: BrowserWindow, channel: string, run: (args: unknown[]) => unknown) {
    const contents = window.webContents
    const ipc = contents.ipc
    ipc.handle(channel, (event, ...args) => {
      if (
        !loaded(window) ||
        event.sender !== contents ||
        event.senderFrame !== contents.mainFrame ||
        event.senderFrame?.url !== url
      )
        throw Error('Invalid capture sender')
      if (channel !== channels.save && args.length) throw Error('Invalid capture arguments')
      return run(args)
    })
    return () => {
      if (!contents.isDestroyed()) ipc.removeHandler(channel)
    }
  }
  function attach(window: BrowserWindow) {
    let ready = false
    let resume = false
    let pending: Promise<void> | undefined
    let settle: ((ok: boolean) => void) | undefined
    function request() {
      if (ready && loaded(window)) return show()
      pending ??= new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(discard, 10000)
        settle = (ok) => {
          clearTimeout(timeout)
          pending = undefined
          settle = undefined
          if (ok) resolve()
          else reject(Error('Capture unavailable'))
        }
      })
      return pending
    }
    let active = false
    let fromMain = false
    let generation = 0
    function show() {
      resume = false
      if (!active) fromMain = main.isFocused()
      active = true
      window.webContents.send(channels.active, true)
      if (visible) {
        window.show()
        window.focus()
      }
    }
    function hide(returnFocus: boolean) {
      if (!active) return
      active = false
      generation++
      if (loaded(window)) window.webContents.send(channels.active, false)
      if (!visible || window.isDestroyed()) return
      window.hide()
      if (returnFocus) restore(fromMain)
    }
    function blur() {
      hide(false)
    }
    function closeWindow(event: Event) {
      event.preventDefault()
      hide(true)
    }
    function navigate(event: { isMainFrame: boolean }) {
      if (!event.isMainFrame) return
      ready = false
      resume ||= active
      hide(false)
    }
    function save(args: unknown[]) {
      const parsed = noteRequests.create.safeParse(args)
      if (!active || saving || !parsed.success) return { kind: 'error', code: 'INVALID_REQUEST' }
      const command = parsed.data
      const started = generation
      async function commit(): Promise<CaptureResult> {
        let result: NoteResult
        try {
          result = await execute(command)
        } catch {
          return { kind: 'error', code: 'INTERNAL' }
        }
        if (result.kind === 'error') return result
        // A lost notification after commit must not invite a duplicate retry.
        try {
          changed(command.projectId)
        } catch {
          /* A peer may already be closed. */
        }
        try {
          if (!disposed && started === generation) hide(true)
        } catch {
          /* The source may be gone too. */
        }
        return { kind: 'saved' }
      }
      saving = commit().finally(() => {
        saving = undefined
      })
      return saving
    }
    const remove = [
      handle(window, channels.ready, () => {
        ready = true
        if (pending || resume || active) show()
        settle?.(true)
      }),
      handle(window, channels.cancel, () => {
        if (saving) throw Error('Save in progress')
        hide(true)
      }),
      handle(window, channels.save, save),
    ]
    window.on('blur', blur)
    window.on('close', closeWindow)
    window.webContents.on('did-start-navigation', navigate)
    window.webContents.once('render-process-gone', discard)
    window.once('closed', detach)
    function discard() {
      detach()
      if (!window.isDestroyed()) window.destroy()
    }
    function detach() {
      settle?.(false)
      if (current?.window === window) current = undefined
      generation++
      window.off('close', closeWindow)
      window.off('blur', blur)
      window.off('closed', detach)
      if (!window.isDestroyed()) {
        window.webContents.off('did-start-navigation', navigate)
        window.webContents.off('render-process-gone', discard)
      }
      for (const dispose of remove) dispose()
    }
    void window.loadURL(url).catch(discard)
    return { window, request, detach }
  }
  async function open() {
    if (disposed) return
    try {
      current ??= attach(create())
      await current.request()
    } catch {
      throw Error('Could not open note capture')
    }
  }
  const removeOpen = handle(main, channels.open, open)
  return {
    open,
    async close() {
      disposed = true
      removeOpen()
      current?.detach()
      await saving
    },
  }
}
