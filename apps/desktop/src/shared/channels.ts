export const settingsChannels = { save: 'settings:save' } as const

export const captureChannels = {
  open: 'capture:open',
  ready: 'capture:ready',
  active: 'capture:active',
  save: 'capture:save',
  cancel: 'capture:cancel',
} as const

export const popupChannels = {
  open: 'popup:open',
  dismiss: 'popup:dismiss',
  ready: 'popup:ready',
  active: 'popup:active',
  toolsChanged: 'popup:tools-changed',
  dashboard: 'popup:dashboard',
  navigate: 'popup:navigate',
} as const

export const launchChannels = {
  launchSettings: 'launcher:settings',
  saveTool: 'launcher:save',
  launchProject: 'launcher:open',
} as const

export const channels = {
  register: 'projects:register',
  confirm: 'projects:confirm',
  cancel: 'projects:cancel',
  list: 'projects:list',
  changed: 'projects:changed',
} as const

export const statusChannels = {
  get: 'status:get',
  refresh: 'status:refresh',
  prioritize: 'status:prioritize',
  changed: 'status:changed',
} as const

export const noteChannels = {
  list: 'notes:list',
  create: 'notes:create',
  update: 'notes:update',
  setCompleted: 'notes:setCompleted',
  setPinned: 'notes:setPinned',
  changed: 'notes:changed',
} as const

export const shortcutChannels = {
  read: 'shortcuts:read',
  save: 'shortcuts:save',
} as const
