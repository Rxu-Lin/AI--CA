import { createContext, useContext } from 'react'
import type { wireActivity, Trace } from './wireActivity'

type Activity = ReturnType<typeof wireActivity> & {
  trace: (target?: Trace) => void
  pick: (id: string) => void
}

export const WireContext = createContext<Activity | null>(null)

export function useWireActivity() {
  const activity = useContext(WireContext)
  if (!activity) throw new Error('Wire controls require a WireScope')
  return activity
}
