import { useRef, useState } from 'react'
import { Check, Copy, FilePlus2 } from 'lucide-react'
import type { ResultVersion } from './resultVersions'

type Props = {
  version: ResultVersion
  number: number
  model?: string
  onReturn?: () => void
  onReuse?: () => void
}

// The history view never commits changes or runs a request with the live draft.
export default function VersionPrompt({ version, number, model, onReturn, onReuse }: Props) {
  const field = useRef<HTMLTextAreaElement>(null)
  const [copyState, setCopyState] = useState<'ready' | 'copied' | 'selected'>('ready')
  const prompt = version.prompt ?? ''
  const label = `版本 ${number} 的提示词`
  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt)
      setCopyState('copied')
    } catch {
      field.current?.select()
      setCopyState('selected')
    }
  }
  return (
    <div className="version-prompt nodrag nopan nowheel">
      <div className="version-prompt-header">
        <strong>版本 {number} · 提示词</strong>
        <button type="button" disabled={!prompt} onClick={copy} aria-live="polite">
          {copyState === 'copied' ? <Check size={14} /> : <Copy size={14} />}
          {copyState === 'copied' ? '已复制' : copyState === 'selected' ? '已选中，请手动复制' : '复制提示词'}
        </button>
      </div>
      <textarea ref={field} aria-label={label} readOnly rows={4} value={prompt}
        onKeyDown={event => event.stopPropagation()} placeholder="此版本未记录提示词" />
      {onReturn && (
        <div className="version-prompt-actions">
          <span title={model}>{model}</span>
          <button type="button" onClick={onReturn}>返回编辑</button>
          {onReuse && <button type="button" className="version-prompt-reuse" onClick={onReuse}
            title="在右侧新建生成框，保留当前草稿">
            <FilePlus2 size={14} />按此版参数新建
          </button>}
        </div>
      )}
    </div>
  )
}
