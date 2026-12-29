import { Info, X } from 'lucide-react'
import { useEffect, useImperativeHandle, useState, type Ref } from 'react'
import './CanvasToast.css'

// Keep transient messages outside the graph state. Repeating the visible
// message neither stacks notifications nor restarts the announcement.
export default function CanvasToast({ ref }: { ref: Ref<(message: string) => void> }) {
  const [message, setMessage] = useState('')
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  useImperativeHandle(ref, () => setMessage, [])

  function dismiss() {
    setMessage('')
    setHovered(false)
    setFocused(false)
  }

  useEffect(() => {
    if (!message || hovered || focused) return
    const timer = window.setTimeout(() => setMessage(''), Math.min(10000, 3200 + message.length * 70))
    return () => window.clearTimeout(timer)
  }, [message, hovered, focused])

  return (
    <div className="canvas-toast-layer">
      <div className="canvas-toast" data-visible={!!message}
        onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
        {message && <Info size={16} aria-hidden="true" />}
        <span role="status" aria-live="polite" aria-atomic="true">{message}</span>
        {message && <button type="button" aria-label="关闭提示" onClick={dismiss}><X size={15} aria-hidden="true" /></button>}
      </div>
    </div>
  )
}
