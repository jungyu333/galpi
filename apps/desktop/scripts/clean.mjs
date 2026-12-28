import { rmSync } from 'node:fs'
import { URL } from 'node:url'

// Resolve from the workspace script so the caller's working directory cannot redirect cleanup.
rmSync(new URL('../out', import.meta.url), { recursive: true, force: true })
