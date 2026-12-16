import { useEffect, useState } from 'react'
import { openAISession, openAISessionChanged } from './openAIClient'

export function useOpenAIConfigured() {
  const [configured, setConfigured] = useState(false)
  useEffect(() => {
    let revision = 0
    const refresh = () => {
      const current = ++revision
      void openAISession('GET').then(value => {
        if (current === revision) setConfigured(value)
      }).catch(() => { if (current === revision) setConfigured(false) })
    }
    refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener(openAISessionChanged, refresh)
    return () => {
      revision++
      window.removeEventListener('focus', refresh)
      window.removeEventListener(openAISessionChanged, refresh)
    }
  }, [])
  return configured
}
