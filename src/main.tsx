import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { embedded } from './data.ts'
import './style.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App snapshot={embedded.snapshot} isSample={embedded.isSample} />
  </StrictMode>,
)
