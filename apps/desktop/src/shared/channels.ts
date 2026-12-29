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
