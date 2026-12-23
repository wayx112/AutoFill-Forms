import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './styles/tokens.css'
import './styles/ui.css'
import './styles/motion.css'
import { PrefsProvider } from '@/stores/prefs'
import { initPillDropdown } from '@/components/ui/pillDropdown'
import { watchTaps } from '@/lib/motion'
import App from './App'

initPillDropdown()
watchTaps()

const root = createRoot(document.getElementById('root')!)

function mount(key = 0) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  })
  root.render(
    <StrictMode key={key}>
      <QueryClientProvider client={queryClient}>
        <PrefsProvider>
          <App />
        </PrefsProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
}

if (import.meta.env.MODE === 'demo') {
  // 示範版：假後端、假資料。正式建置時這一段整個不會打包
  void import('./demo/install').then(({ installDemo }) => {
    let n = 0
    installDemo(() => mount(++n))
    mount()
  })
} else {
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        /* 有些環境不能註冊，不影響使用 */
      })
    })
  }
  mount()
}
