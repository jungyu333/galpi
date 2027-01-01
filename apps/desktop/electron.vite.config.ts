import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ command, mode }) => {
  const dev = command === 'serve'
  if (dev ? mode !== 'development' : !['production', 'test'].includes(mode)) {
    throw new Error('Invalid desktop build mode')
  }

  const policy = [
    "default-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "img-src 'self'",
    "font-src 'self'",
    dev ? "style-src 'self' 'unsafe-inline'" : "style-src 'self'",
    dev ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'",
    dev ? "connect-src 'self' ws://127.0.0.1:5173" : "connect-src 'none'",
  ].join('; ')

  return {
    main: {},
    preload: {},
    renderer: {
      server: { host: '127.0.0.1', port: 5173, strictPort: true },
      plugins: [
        react(),
        tailwindcss(),
        {
          name: 'galpi-content-security-policy',
          transformIndexHtml() {
            return [
              {
                tag: 'meta',
                attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
                injectTo: 'head-prepend' as const,
              },
            ]
          },
        },
      ],
    },
  }
})
