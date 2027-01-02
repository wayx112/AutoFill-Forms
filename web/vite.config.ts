import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import path from 'node:path'

const repoRoot = path.resolve(import.meta.dirname, '..')

function readTrim(rel: string): string {
  const p = path.join(repoRoot, rel)
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8').trim() : ''
}

const appVersion = readTrim('VERSION') || '0.0.0'
const workerUrl = readTrim('scripts/.worker-url').replace(/\/+$/, '')
const deploymentId = readTrim('scripts/.deployment-id')
/** 用 Google 帳號登入的用戶端 ID，和後端用同一份設定；空白就不顯示那顆按鍵 */
const googleId = /^GOOGLE_CLIENT_ID\s*=\s*"([^"]*)"/m.exec(readTrim('worker/wrangler.toml'))?.[1] || ''
const defaultApiUrl = workerUrl || (deploymentId ? `https://script.google.com/macros/s/${deploymentId}/exec` : '')

/**
 * 示範版（npm run demo）：用假資料、不連後端，全部包成一個 HTML，檔案直接打開就能點。
 * 產物放在 web/demo-dist/，不進 git，也不影響 docs/。
 */
const oneFile = {
  name: 'demo-one-file',
  enforce: 'post' as const,
  generateBundle: {
    order: 'post' as const,
    handler(_: unknown, bundle: Record<string, { type: string; code?: string; source?: string | Uint8Array }>) {
      const logo = `data:image/svg+xml;base64,${fs.readFileSync(path.join(import.meta.dirname, 'public/logo.svg')).toString('base64')}`
      const html = bundle['index.html']
      let out = String(html.source)
      for (const [name, x] of Object.entries(bundle)) {
        if (name === 'index.html') continue
        if (name.endsWith('.js')) {
          const code = x.code!.replaceAll('./logo.svg', logo).replaceAll('</script', '<\\/script')
          out = out
            .replace(/<script type="module"[^>]*><\/script>/, '')
            .replace('</body>', () => `<script type="module">${code}</script></body>`)
        } else if (name.endsWith('.css')) {
          out = out.replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${String(x.source)}</style>`)
        }
        delete bundle[name]
      }
      html.source = out
        .replace(/<link rel="(icon|alternate icon|apple-touch-icon|manifest|modulepreload|preconnect)"[^>]*>\s*/g, '')
        .replace('<title>', '<title>示範版｜')
    },
  },
}

/** 離線用的 Service Worker（src/sw/sw.ts）要自己一個檔、不能打包在一起：只拿掉型別，連型別留下的空白也拿掉。 */
const swFile = {
  name: 'service-worker',
  generateBundle(this: { emitFile: (f: { type: 'asset'; fileName: string; source: string }) => void }) {
    const code = stripTypeScriptTypes(fs.readFileSync(path.join(import.meta.dirname, 'src/sw/sw.ts'), 'utf8'))
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: code.replace(/^ +\n|(?<=\S) +(?=[,)])/gm, '') })
  },
}

export default defineConfig(({ command, mode }) => ({
  base: './',
  publicDir: mode === 'demo' ? false : 'public',
  plugins: [
    react(),
    tailwindcss(),
    mode === 'demo' ? oneFile : swFile,
    {
      name: 'inject-autofill-runtime',
      transformIndexHtml(html) {
        const apiUrl = command === 'serve' || mode === 'demo' ? '/api' : defaultApiUrl
        const apiOrigin = command === 'build' && defaultApiUrl ? new URL(defaultApiUrl).origin : ''
        const preconnect = apiOrigin ? `<link rel="preconnect" href="${apiOrigin}">` : ''
        const connectSrc = ["'self'", apiOrigin, 'https://script.google.com', 'https://script.googleusercontent.com'].filter(Boolean).join(' ')
        const csp =
          mode === 'demo'
            ? ''
            : `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src ${connectSrc}; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'" />`
        return html
          .replace('<!--__CSP__-->', csp)
          .replace('<!--__PRECONNECT__-->', preconnect)
          .replace(
            '<!--__RUNTIME_CONFIG__-->',
            `<script>window.API_URL=${JSON.stringify(apiUrl)};window.APP_VERSION=${JSON.stringify(appVersion)};window.GOOGLE_ID=${JSON.stringify(googleId)};</script>`,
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
    outDir: mode === 'demo' ? path.resolve(import.meta.dirname, 'demo-dist') : path.resolve(repoRoot, 'docs'),
    emptyOutDir: mode === 'demo',
    assetsDir: 'assets',
    rollupOptions: {
      output: mode === 'demo' ? { codeSplitting: false } : {
        manualChunks(id) {
          if (id.includes('node_modules/react')) return 'vendor-react'
          if (id.includes('node_modules/@tanstack')) return 'vendor-query'
          if (id.includes('node_modules/lucide-react')) return 'vendor-icons'
        },
      },
    },
  },
}))
