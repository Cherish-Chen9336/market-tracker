import { useEffect, useState } from 'react'
import { WIDE_FROM } from './SettingsPanel.tsx'

const isCompact = () => typeof window !== 'undefined' && window.innerWidth < WIDE_FROM

/** True on a phone-width screen; follows the window when it is resized or turned, so values taken from it never go stale. */
export function useCompact(): boolean {
  const [compact, setCompact] = useState(isCompact)
  useEffect(() => {
    const onResize = () => setCompact(isCompact())
    onResize()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return compact
}
