import { createServer, preview } from 'electron-vite'

// Editor terminals can pass their own Node mode to the Electron child.
delete process.env.ELECTRON_RUN_AS_NODE
delete process.env.NO_SANDBOX

if (process.argv[2] === 'dev') {
  process.env.ELECTRON_ENTRY = 'out/dev/main/index.js'
  await createServer({ build: { outDir: 'out/dev' } }, {})
} else if (process.argv[2] === 'start') {
  delete process.env.ELECTRON_ENTRY
  await preview({}, { skipBuild: true })
} else {
  throw new Error('Expected dev or start')
}
