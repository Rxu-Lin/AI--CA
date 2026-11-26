import { Check, Copy, Loader2, ScanText, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import './ReversePromptStudio.css'

export type ReversePromptTarget = { nodeId: string; imageUrl: string; versionIndex?: number }

type Props = {
  imageUrl: string
  caption: string
  savedText: string
  originalPrompt?: string
  configured: boolean
  onRun: (signal: AbortSignal) => Promise<string>
  onSave: (text: string) => void
  onSettings: () => void
  onClose: () => void
}

export default function ReversePromptStudio({ imageUrl, caption, savedText, originalPrompt, configured, onRun, onSave, onSettings, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const activeRun = useRef<AbortController | null>(null)
  const lastSaved = useRef(savedText)
  const [text, setText] = useState(savedText)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState<'result' | 'original' | null>(null)

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => {
      activeRun.current?.abort()
      element?.close()
    }
  }, [])

  function save(value: string) {
    if (value === lastSaved.current) return
    lastSaved.current = value
    onSave(value)
  }

  function close() {
    activeRun.current?.abort()
    save(text)
    onClose()
  }

  async function run() {
    if (!configured || activeRun.current) return
    const controller = new AbortController()
    activeRun.current = controller
    setBusy(true)
    setError('')
    setCopied(null)
    try {
      const result = await onRun(controller.signal)
      if (controller.signal.aborted) return
      setText(result)
      save(result)
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '读图失败，请重试。')
    } finally {
      activeRun.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  async function copy(value: string, kind: 'result' | 'original') {
    try {
      try {
        await navigator.clipboard.writeText(value)
      } catch {
        const field = document.createElement('textarea')
        field.value = value
        field.className = 'reverse-prompt-clipboard'
        const previous = document.activeElement as HTMLElement | null
        dialog.current?.appendChild(field)
        try {
          field.focus({ preventScroll: true })
          field.select()
          if (!document.execCommand('copy')) throw new Error('clipboard')
        } finally {
          field.remove()
          previous?.focus({ preventScroll: true })
        }
      }
      setCopied(kind)
      setError('')
    } catch {
      if (kind === 'result') editor.current?.select()
      setError(kind === 'result' ? '已选中提示词，请使用系统复制快捷键。' : '无法复制原提示词，请检查浏览器的剪贴板权限。')
    }
  }

  return (
    <dialog className="reverse-prompt-studio" ref={dialog} aria-labelledby="reverse-prompt-title"
      onCancel={event => { event.preventDefault(); close() }} onKeyDown={event => event.stopPropagation()}>
      <header className="reverse-prompt-header">
        <h2 id="reverse-prompt-title"><ScanText size={19} />提示词反推</h2>
        <button type="button" aria-label="关闭提示词反推" onClick={close}><X size={18} /></button>
      </header>
      <div className="reverse-prompt-body">
        <figure>
          <div className="reverse-prompt-image"><img src={imageUrl} alt="用于反推提示词的参考图" draggable={false} /></div>
          <figcaption>{caption}</figcaption>
        </figure>
        <div className="reverse-prompt-editor">
          <div className="reverse-prompt-label">
            <label htmlFor="reverse-prompt-text">反推提示词</label>
            <span>GPT-6.1 Terra</span>
          </div>
          <textarea id="reverse-prompt-text" ref={editor} value={text} readOnly={busy}
            placeholder="点击 Run，根据左侧图片生成中文提示词。"
            onChange={event => { setText(event.target.value); setCopied(null) }}
            onBlur={event => save(event.currentTarget.value)} />
          {originalPrompt && <button type="button" className="reverse-prompt-original" onClick={() => void copy(originalPrompt, 'original')}>
            {copied === 'original' ? <Check size={14} /> : <Copy size={14} />}
            {copied === 'original' ? '已复制原提示词' : '复制原提示词'}
          </button>}
          {!configured && <div className="reverse-prompt-notice">请在 API 设置中选择 API Mart 并填写 Key。
            <button type="button" onClick={() => { save(text); onSettings() }}>打开 API 设置</button>
          </div>}
          {error && <p className="reverse-prompt-error" role="alert">{error}</p>}
        </div>
      </div>
      <footer className="reverse-prompt-footer">
        <span role="status">{busy ? '正在分析图片…' : copied ? '已复制到剪贴板' : ''}</span>
        <button type="button" className="reverse-prompt-copy" disabled={!text.trim()} onClick={() => void copy(text, 'result')}>
          {copied === 'result' ? <Check size={15} /> : <Copy size={15} />}复制提示词
        </button>
        <button type="button" className="generation-submit generation-submit-run" disabled={!configured || busy}
          aria-label="运行提示词反推" title="使用 GPT-6.1 Terra 反推提示词" onClick={() => void run()}>
          {busy ? <Loader2 size={16} className="export-spinner" /> : 'Run'}
        </button>
      </footer>
    </dialog>
  )
}
