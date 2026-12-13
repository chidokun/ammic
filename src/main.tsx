import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './ui/styles.css'
import { App } from './ui/App'
import { AppController } from './ui/controller'
import { renderOffline } from './audio/offline'
import { encodeWav16 } from './audio/samples'

const controller = new AppController()

// Hook kiểm thử/chẩn đoán (đọc trạng thái, không phát âm).
;(window as unknown as Record<string, unknown>).__ammic = { controller, renderOffline, encodeWav16 }

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App controller={controller} />
  </StrictMode>,
)
void controller.init()
