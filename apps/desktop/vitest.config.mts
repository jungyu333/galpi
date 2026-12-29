import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { globalSetup: ['./tests/helpers/project-storage.ts'] },
})
