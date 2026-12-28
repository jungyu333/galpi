import { builtinModules } from 'node:module'
import js from '@eslint/js'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['**/out/**', 'apps/desktop/src/main/generated/prisma/**'] },
  js.configs.recommended,
  { files: ['apps/desktop/scripts/*.mjs'], languageOptions: { globals: { process: 'readonly' } } },
  tseslint.configs.recommended,
  {
    files: ['apps/desktop/src/renderer/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: builtinModules,
          patterns: ['node:*', 'electron', 'electron/*', '**/main/**', '**/preload/**'],
        },
      ],
      'no-restricted-globals': ['error', 'process', 'require', 'Buffer', '__dirname'],
    },
  },
)
