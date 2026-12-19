import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import path from 'node:path'

const repoRoot = path.resolve(import.meta.dirname, '..')

function readTrim(rel: string): string {
  const p = path.join(repoRoot, rel)
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8').trim() : ''
}

const appVersion = readTrim('VERSION') || '0.0.0'
const workerUrl = readTrim('scripts/.worker-url').replace(/\/+$/, '')
const deploymentId = readTrim('scripts/.deployment-id')
const defaultApiUrl = workerUrl || (deploymentId ? `https://script.google.com/macros/s/${deploymentId}/exec` : '')

export default defineConfig(({ command }) => ({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'inject-autofill-runtime',
      transformIndexHtml(html) {
        const apiUrl = command === 'serve' ? '/api' : defaultApiUrl
        const preconnect =
          command === 'build' && defaultApiUrl
            ? `<link rel="preconnect" href="${new URL(defaultApiUrl).origin}">`
            : ''
        return html
          .replace('<!--__PRECONNECT__-->', preconnect)
          .replace(
            '<!--__RUNTIME_CONFIG__-->',
            `<script>window.API_URL=${JSON.stringify(apiUrl)};window.APP_VERSION=${JSON.stringify(appVersion)};</script>`,
          )
      },
    },
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:8787',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: path.resolve(repoRoot, 'docs'),
    emptyOutDir: false,
    assetsDir: 'assets',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react')) return 'vendor-react'
          if (id.includes('node_modules/@tanstack')) return 'vendor-query'
          if (id.includes('node_modules/lucide-react')) return 'vendor-icons'
        },
      },
    },
  },
}))
