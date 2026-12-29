import { openAISession, openAISessionChanged } from './openAIClient.ts'

export type OpenAISessionState = {
  configured: boolean
  status: 'checking' | 'confirmed' | 'unreachable' | 'ended'
}

export const initialOpenAISession: OpenAISessionState = { configured: false, status: 'checking' }

// Only retry the read-only canvas session check. Generation and chat requests
// must never be replayed, even when the browser reconnects.
const recheckEvent = 'canvas-openai-recheck'
export function recheckOpenAISession() {
  window.dispatchEvent(new Event(recheckEvent))
}

const retryDelays = [1000, 3000, 8000, 20000]

export function watchOpenAISession(onChange: (state: OpenAISessionState) => void) {
  let state = initialOpenAISession
  let pending: AbortController | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let retries = 0
  let channel: BroadcastChannel | undefined
  try { channel = new window.BroadcastChannel(openAISessionChanged) }
  catch { /* Focus and visibility changes still synchronize restricted browsers. */ }

  function update(next: OpenAISessionState) {
    if (state.configured === next.configured && state.status === next.status) return
    state = next
    onChange(next)
  }

  function cancel() {
    clearTimeout(timer)
    pending?.abort()
    pending = undefined
    retries = 0
  }

  async function check() {
    if (pending) return
    clearTimeout(timer)
    const request = new AbortController()
    pending = request
    try {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(25_000)])
      const configured = await openAISession('GET', '', signal)
      if (request.signal.aborted) return
      retries = 0
      const ended = !configured && (state.configured || state.status === 'ended')
      update({ configured, status: ended ? 'ended' : 'confirmed' })
    } catch {
      if (request.signal.aborted) return
      update({ ...state, status: 'unreachable' })
      if (retries < retryDelays.length) timer = setTimeout(check, retryDelays[retries++])
    } finally {
      if (pending === request) pending = undefined
    }
  }

  function refresh() {
    retries = 0
    void check()
  }
  function reconnect() {
    cancel()
    void check()
  }
  function visible() {
    if (document.visibilityState === 'visible') refresh()
  }
  function changed(event: Event) {
    // Invalidate any GET started before a save, clear, or authentication error.
    cancel()
    const value = (event as CustomEvent).detail
    if (typeof value === 'boolean') {
      update({ configured: value, status: 'confirmed' })
    } else {
      update({ configured: false, status: 'ended' })
      void check()
    }
    // Other tabs verify their own cookies. No key or session ID leaves this tab.
    channel?.postMessage('refresh')
  }
  if (channel) channel.onmessage = reconnect
  window.addEventListener('focus', refresh)
  window.addEventListener('online', reconnect)
  window.addEventListener('pageshow', refresh)
  window.addEventListener(recheckEvent, reconnect)
  window.addEventListener(openAISessionChanged, changed)
  document.addEventListener('visibilitychange', visible)
  void check()
  return () => {
    cancel()
    channel?.close()
    window.removeEventListener('focus', refresh)
    window.removeEventListener('online', reconnect)
    window.removeEventListener('pageshow', refresh)
    window.removeEventListener(recheckEvent, reconnect)
    window.removeEventListener(openAISessionChanged, changed)
    document.removeEventListener('visibilitychange', visible)
  }
}
