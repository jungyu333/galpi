import type { BrowserWindow, Event } from 'electron'
import { z } from 'zod'
import { popupChannels as channels } from '../../shared/channels'
import { toolKind } from '../../shared/launcher'

const dashboardRequest = z.union([z.tuple([z.uuid()]), z.tuple([z.uuid(), toolKind.optional()])])

export function installPopup(
  main: BrowserWindow,
  popup: BrowserWindow,
  url: string,
  visible: boolean,
  activate: () => void,
  registered: (id: string) => boolean,
  returnFocus: () => void = () => {},
) {
  let ready = false
  let pending = false
  let active = false
  let disposed = false
  let fromMain = false
  const cleanup: Array<() => void> = []
  function loaded(window: BrowserWindow) {
    return (
      !disposed &&
      !window.isDestroyed() &&
      !window.webContents.isDestroyed() &&
      window.webContents.getURL() === url
    )
  }
  function open() {
    if (disposed || popup.isDestroyed()) return
    if (!ready || !loaded(popup)) {
      pending = true
      return
    }
    pending = false
    if (!active) fromMain = main.isFocused()
    active = true
    popup.webContents.send(channels.active, true)
    if (visible) {
      popup.show()
      popup.focus()
    }
  }
  function hide(restore = false) {
    pending = false
    if (!active) return
    active = false
    if (loaded(popup)) popup.webContents.send(channels.active, false)
    if (!visible) return
    popup.hide()
    if (restore) {
      if (fromMain) activate()
      else returnFocus()
    }
  }
  function blur() {
    hide()
  }
  function close(event: Event) {
    event.preventDefault()
    hide(true)
  }
  function reset(event: { isMainFrame: boolean }) {
    if (!event.isMainFrame) return
    ready = false
    pending = active || pending
    active = false
    if (visible) popup.hide()
  }
  function handle(window: BrowserWindow, channel: string, run: (args: unknown[]) => void) {
    const contents = window.webContents
    const ipc = contents.ipc
    ipc.handle(channel, (event, ...args) => {
      if (
        !loaded(window) ||
        event.sender !== contents ||
        event.senderFrame !== contents.mainFrame ||
        event.senderFrame?.url !== url
      )
        throw Error('Invalid popup sender')
      run(args)
    })
    cleanup.push(() => {
      if (!contents.isDestroyed()) ipc.removeHandler(channel)
    })
  }
  function empty(run: () => void) {
    return (args: unknown[]) => {
      if (args.length) throw Error('Invalid popup arguments')
      run()
    }
  }
  handle(main, channels.open, empty(open))
  handle(
    popup,
    channels.ready,
    empty(() => {
      ready = true
      if (pending) open()
      else if (active) popup.webContents.send(channels.active, true)
    }),
  )
  handle(popup, channels.dismiss, (args) => {
    if (args.length && (args.length !== 1 || args[0] !== 'launched'))
      throw Error('Invalid dismiss reason')
    hide(args.length === 0)
  })
  handle(popup, channels.dashboard, (args) => {
    const parsed = dashboardRequest.safeParse(args)
    if (!active || !parsed.success || !registered(parsed.data[0]) || !loaded(main))
      throw Error('Invalid dashboard target')
    const [id, kind] = parsed.data
    main.webContents.send(channels.navigate, id, kind)
    hide()
    activate()
  })
  popup.on('close', close)
  popup.on('blur', blur)
  popup.webContents.on('did-start-navigation', reset)
  function dispose() {
    if (disposed) return
    disposed = true
    popup.off('close', close)
    popup.off('blur', blur)
    if (!popup.isDestroyed()) popup.webContents.off('did-start-navigation', reset)
    for (const remove of cleanup) remove()
  }
  return { open, dispose }
}
