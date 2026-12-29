import { useEffect, useState } from 'react'
import { initialOpenAISession, watchOpenAISession } from './openAISession'

export function useOpenAIConfigured() {
  const [session, setSession] = useState(initialOpenAISession)
  useEffect(() => watchOpenAISession(setSession), [])
  return session
}
