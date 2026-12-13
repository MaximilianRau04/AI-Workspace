import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    // e2e/ holds Playwright specs, run separately via `npm run e2e`
    include: ['src/**/*.test.{ts,tsx}'],
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/chats':    { target: 'http://localhost:5000', changeOrigin: true },
      '/shared':   { target: 'http://localhost:5000', changeOrigin: true },
      '/folders':  { target: 'http://localhost:5000', changeOrigin: true },
      '/config':   { target: 'http://localhost:5000', changeOrigin: true },
      '/docs':     { target: 'http://localhost:5000', changeOrigin: true },
      '/mcp':      { target: 'http://localhost:5000', changeOrigin: true },
      '/tts':      { target: 'http://localhost:5000', changeOrigin: true },
      '/stt':      { target: 'http://localhost:5000', changeOrigin: true },
      '/me':       { target: 'http://localhost:5000', changeOrigin: true },
      '/logout':   { target: 'http://localhost:5000', changeOrigin: true },
      '/register': { target: 'http://localhost:5000', changeOrigin: true },
      '/login': {
        target: 'http://localhost:5000',
        changeOrigin: true,
        bypass(req) {
          if (req.method === 'GET') return '/index.html'
        },
      },
    },
  },
})
